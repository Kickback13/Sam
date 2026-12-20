import { handleTool } from "@/features/receptionist/server/tools";

/** POST /api/receptionist/tools/{token}/{availability|book} — AI agent tools (ADR-057). */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/receptionist/tools/[token]/[tool]">,
) {
  const { token, tool } = await params;
  return handleTool(request, token, tool);
}
