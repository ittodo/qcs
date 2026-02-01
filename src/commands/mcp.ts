export async function mcpCommand(): Promise<void> {
  await import("../mcp/server");
}
