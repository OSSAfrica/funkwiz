import { chat, type AnyTextAdapter } from "@tanstack/ai";
import {
  cloudflareBindingFetch,
  cloudflareText,
} from "@tanstack/ai-cloudflare";
import { createAnthropicChat } from "@tanstack/ai-anthropic";
import { createOpenaiChat } from "@tanstack/ai-openai";
import type { Ai as CloudflareAi } from "@cloudflare/workers-types";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { hostedMode } from "./auth-policy";
import { parseQuiz } from "./quiz";
import {
  generateQuizDraftInputSchema,
  quizDraftOutputSchema,
  quizDraftSystemPrompt,
} from "./quiz-ai";
import {
  aiUsageToday,
  HOSTED_TOTAL_DAILY_LIMIT,
  configuredDailyLimit,
  reserveGeneration,
  usageScope,
} from "./quiz-ai-usage.server";
import { requireWorkspace } from "./workspace.server";

export const generateQuizDraft = createServerFn({ method: "POST" })
  .validator(generateQuizDraftInputSchema)
  .handler(async ({ data }) => {
    const scope = await requireWorkspace(getRequestHeaders());

    const aiEnabled: string = env.QUIZ_AI_ENABLED;
    if (aiEnabled === "false")
      throw new Error(
        "AI generation is disabled by this Funkwiz installation's operator.",
      );

    if (!env.AI)
      throw new Error(
        "AI generation is not configured for this Funkwiz installation.",
      );

    const model: string = env.QUIZ_AI_MODEL?.trim() || "@cf/qwen/qwen3.8-27b";
    const gatewayId: string | undefined =
      env.QUIZ_AI_GATEWAY_ID?.trim() || undefined;
    if (!model.startsWith("@cf/") && !gatewayId)
      throw new Error(
        "This AI model needs an AI Gateway. Ask the installation operator to configure it.",
      );

    const dailyLimit = configuredDailyLimit(
      env.QUIZ_AI_DAILY_LIMIT,
      hostedMode(env),
    );
    const reservation = await reserveGeneration(env.DB, usageScope(scope), {
      scope: dailyLimit,
      total: configuredDailyLimit(
        (env as { QUIZ_AI_TOTAL_DAILY_LIMIT?: string })
          .QUIZ_AI_TOTAL_DAILY_LIMIT,
        hostedMode(env),
        HOSTED_TOTAL_DAILY_LIMIT,
      ),
    });
    if (reservation === "total-limit")
      throw new Error(
        "Funkwiz has reached its AI generation limit for today. It resets at midnight UTC. You can still write or import questions.",
      );
    if (reservation === "scope-limit")
      throw new Error(
        `This account has reached its daily AI generation limit of ${dailyLimit}. The limit resets at midnight UTC.`,
      );

    let generated: Awaited<ReturnType<typeof generateWithAi>>;
    try {
      generated = await generateWithAi({
        model,
        gatewayId,
        sourceText: data.sourceText,
        images: data.images,
        audience: data.audience,
        questionCount: data.questionCount,
        difficulty: data.difficulty,
      });
    } catch {
      throw new Error(
        "AI could not return a valid quiz draft. Try a shorter or clearer source and generate again.",
      );
    }

    if (generated.questions.length !== data.questionCount)
      throw new Error(
        `The source supported ${generated.questions.length} questions, not ${data.questionCount}. Choose a lower question count or add more source text.`,
      );

    return parseQuiz(generated);
  });

export const getQuizAiUsage = createServerFn({ method: "GET" }).handler(
  async () => {
    const scope = usageScope(await requireWorkspace(getRequestHeaders()));
    return {
      used: await aiUsageToday(env.DB, scope),
      limit: configuredDailyLimit(env.QUIZ_AI_DAILY_LIMIT, hostedMode(env)),
      scope: scope.type,
    };
  },
);

async function generateWithAi({
  model,
  gatewayId,
  sourceText,
  images,
  audience,
  questionCount,
  difficulty,
}: {
  model: string;
  gatewayId: string | undefined;
  sourceText: string;
  images: Array<{
    name: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    data: string;
  }>;
  audience: string;
  questionCount: number;
  difficulty: "introductory" | "intermediate" | "challenging";
}) {
  const binding = env.AI as unknown as CloudflareAi;
  const gateway = gatewayId ? { id: gatewayId } : undefined;
  let adapter: AnyTextAdapter;

  if (model.startsWith("openai/")) {
    const providerModel = model.slice("openai/".length);
    adapter = createOpenaiChat(providerModel as never, "cloudflare-binding", {
      fetch: cloudflareBindingFetch({
        binding,
        vendor: "openai",
        ...(gateway ? { gateway } : {}),
      }),
    }) as unknown as AnyTextAdapter;
  } else if (model.startsWith("anthropic/")) {
    const providerModel = model.slice("anthropic/".length);
    adapter = createAnthropicChat(
      providerModel as never,
      "cloudflare-binding",
      {
        fetch: cloudflareBindingFetch({
          binding,
          vendor: "anthropic",
          ...(gateway ? { gateway } : {}),
        }),
      },
    ) as unknown as AnyTextAdapter;
  } else {
    adapter = cloudflareText(model, {
      // Wrangler and the adapter's peer package currently ship slightly
      // different DOM types for the same runtime Workers AI binding.
      binding,
      ...(gateway ? { gateway } : {}),
    }) as unknown as AnyTextAdapter;
  }

  return chat({
    adapter,
    threadId: crypto.randomUUID(),
    systemPrompts: [quizDraftSystemPrompt()],
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            content: JSON.stringify({
              audience,
              questionCount,
              difficulty,
              sourceMaterial:
                sourceText || "Use the attached image as source material.",
              attachedImageNames: images.map((image) => image.name),
            }),
          },
          ...images.map((image) => ({
            type: "image" as const,
            source: {
              type: "data" as const,
              value: image.data,
              mimeType: image.mimeType,
            },
          })),
        ],
      },
    ],
    outputSchema: quizDraftOutputSchema,
    modelOptions: { temperature: 0.2, max_tokens: 8192 },
  });
}
