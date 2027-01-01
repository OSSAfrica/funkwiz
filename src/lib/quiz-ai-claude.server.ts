import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { OwnKey } from "./own-key";
import {
  quizDraftOutputSchema,
  quizDraftRequest,
  quizDraftSystemPrompt,
  type GenerateQuizDraftInput,
} from "./quiz-ai";

/** Safe to show. Anthropic’s own words are not: they can repeat part of a key. */
export class OwnKeyError extends Error {}

function problem(error: unknown) {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  )
    return "Anthropic did not accept your Claude key. Check it, or remove it to use Funkwiz’s AI.";
  if (error instanceof Anthropic.NotFoundError)
    return "Your Claude key can’t use that model. Choose another one.";
  if (error instanceof Anthropic.RateLimitError)
    return "Your Claude key has reached its limit. Wait a little, or check your limits with Anthropic.";
  if (error instanceof Anthropic.APIConnectionError)
    return "Claude could not be reached. Try again in a moment.";
  if (error instanceof Anthropic.APIError && error.status) {
    if (error.status === 402 || error.type === "billing_error")
      return "Your Anthropic account needs credit before Claude can write a draft.";
    if (error.status >= 500)
      return "Claude is busy right now. Try again in a moment.";
    return "Claude could not use this request. Check that your Anthropic account has credit, or try a shorter source.";
  }
  return "Claude did not return a valid quiz draft. Try a shorter or clearer source and generate again.";
}

/** Writes a draft with the teacher’s own key, billed to them by Anthropic. */
export async function generateWithOwnKey(
  own: OwnKey,
  input: GenerateQuizDraftInput,
  fetcher?: typeof fetch,
) {
  const client = new Anthropic({
    apiKey: own.key,
    // Nothing from this Worker’s settings may change where a key is sent.
    authToken: null,
    baseURL: "https://api.anthropic.com",
    logLevel: "off",
    openTelemetry: false,
    // The teacher is waiting; one more try is enough.
    maxRetries: 1,
    timeout: 120_000,
    ...(fetcher ? { fetch: fetcher } : {}),
  });
  const { text, images } = quizDraftRequest(input);
  let message;
  try {
    message = await client.messages.parse({
      model: own.model,
      max_tokens: 16_000,
      system: quizDraftSystemPrompt(),
      messages: [
        {
          role: "user",
          content: [
            ...images.map((image) => ({
              type: "image" as const,
              source: {
                type: "base64" as const,
                media_type: image.mimeType,
                data: image.data,
              },
            })),
            { type: "text", text },
          ],
        },
      ],
      output_config: {
        effort: "low",
        format: zodOutputFormat(quizDraftOutputSchema),
      },
    });
  } catch (error) {
    throw new OwnKeyError(problem(error));
  }
  if (message.stop_reason === "refusal")
    throw new OwnKeyError(
      "Claude declined to write about this material. Try a different source.",
    );
  if (message.stop_reason !== "end_turn" || !message.parsed_output)
    throw new OwnKeyError(problem(null));
  return message.parsed_output;
}
