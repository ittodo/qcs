import { dbExists, openDatabase, resolveDbPath } from "./db";

export type StatusResult = {
  dbPath: string;
  files: number;
  symbols: number;
  byType: Array<{ symbol_type: string; count: number }>;
  embeddings: Array<{ model: string; count: number }>;
};

export function getStatus(): StatusResult {
  if (!dbExists()) {
    throw new Error("No index found. Run `qcs add` first.");
  }

  const db = openDatabase();
  const totals = db
    .query(
      "SELECT COUNT(*) AS symbols, COUNT(DISTINCT file_path) AS files FROM code_symbols"
    )
    .get() as { symbols: number; files: number };

  const byType = db
    .query(
      "SELECT symbol_type, COUNT(*) AS count FROM code_symbols GROUP BY symbol_type ORDER BY count DESC"
    )
    .all() as Array<{ symbol_type: string; count: number }>;

  const embeddings = db
    .query(
      "SELECT model, COUNT(*) AS count FROM content_vectors GROUP BY model ORDER BY count DESC"
    )
    .all() as Array<{ model: string; count: number }>;

  return {
    dbPath: resolveDbPath(),
    files: totals.files,
    symbols: totals.symbols,
    byType,
    embeddings,
  };
}
