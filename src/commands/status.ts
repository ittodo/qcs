import { getStatus } from "../status-core";

export async function statusCommand(_args: string[]): Promise<void> {
  try {
    const status = getStatus();
    console.log(`DB: ${status.dbPath}`);
    console.log(`Files indexed: ${status.files}`);
    console.log(`Symbols indexed: ${status.symbols}`);

    if (status.byType.length > 0) {
      console.log("By type:");
      for (const row of status.byType) {
        console.log(`- ${row.symbol_type}: ${row.count}`);
      }
    }

    if (status.embeddings.length > 0) {
      console.log("Embeddings:");
      for (const row of status.embeddings) {
        console.log(`- ${row.model}: ${row.count}`);
      }
    }
  } catch (error) {
    console.error(`Status failed: ${stringifyError(error)}`);
    process.exit(1);
  }
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
