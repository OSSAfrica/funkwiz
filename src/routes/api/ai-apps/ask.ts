import { createFileRoute } from "@tanstack/react-router";
import { askResponse } from "@/lib/ai-apps/server";

export const Route = createFileRoute("/api/ai-apps/ask")({
  server: { handlers: { GET: ({ request }) => askResponse(request) } },
});
