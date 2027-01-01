import { createFileRoute } from "@tanstack/react-router";
import { aiAppResponse } from "@/lib/ai-apps/server";

const handle = ({ request }: { request: Request }) => aiAppResponse(request);

/** Funkwiz inside Claude, ChatGPT and other AI apps. See docs/AI_APPS.md. */
export const Route = createFileRoute("/mcp")({
  server: { handlers: { GET: handle, POST: handle, DELETE: handle } },
});
