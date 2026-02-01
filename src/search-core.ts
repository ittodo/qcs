import { dbExists, openDatabase } from "./db";
import type { LanguageId } from "./types";

export type SearchOrder = "score" | "path" | "symbol";

export type SearchOptions = {
  type?: string;
  types?: string[];
  limit?: number;
  order?: SearchOrder;
  includeMethods?: boolean;
  includeSnippet?: boolean;
  snippetTokens?: number;
};

export type SearchRow = {
  file_path: string;
  symbol_name: string;
  symbol_type: string;
  parent_symbol: string | null;
  language: LanguageId;
  signature: string | null;
  start_line: number;
  end_line: number;
  score: number;
  methods?: string[];
  snippet?: string | null;
};

export function searchSymbols(
  query: string,
  options: SearchOptions = {}
): SearchRow[] {
  if (!dbExists()) {
    throw new Error("No index found. Run `qcs add` first.");
  }

  const db = openDatabase();
  const limit = options.limit ?? 25;
  const order = options.order ?? "score";
  const orderClause = resolveOrderClause(order);

  const includeSnippet = options.includeSnippet ?? false;
  const snippetTokens = options.snippetTokens ?? DEFAULT_SNIPPET_TOKENS;
  const rankWeights = DEFAULT_RANK_WEIGHTS;
  const types = normalizeTypes(options);

  let sql =
    "SELECT s.file_path, s.symbol_name, s.symbol_type, s.parent_symbol, s.language, s.signature, s.start_line, s.end_line, " +
    `bm25(code_symbols_fts, ${rankWeights.join(", ")}) AS score`;
  if (includeSnippet) {
    sql += `, ${buildSnippetExpression(snippetTokens)} AS snippet`;
  }
  sql +=
    " FROM code_symbols_fts " +
    "JOIN code_symbols s ON code_symbols_fts.rowid = s.id " +
    "WHERE code_symbols_fts MATCH ?";
  const params: unknown[] = [query];

  if (types.length > 0) {
    const placeholders = types.map(() => "?").join(", ");
    sql += ` AND s.symbol_type IN (${placeholders})`;
    params.push(...types);
  }

  sql += ` ORDER BY ${orderClause} LIMIT ?;`;
  params.push(limit);

  const rows = db.query(sql).all(...params) as SearchRow[];

  if (!options.includeMethods) {
    return rows;
  }

  const methodStmt = db.prepare(
    "SELECT symbol_name FROM code_symbols WHERE parent_symbol = ? AND file_path = ? AND symbol_type = ? ORDER BY start_line"
  );

  for (const row of rows) {
    if (
      row.symbol_type !== "class" &&
      row.symbol_type !== "record" &&
      row.symbol_type !== "interface" &&
      row.symbol_type !== "type"
    ) {
      continue;
    }
    const methodRows = methodStmt.all(row.symbol_name, row.file_path, "method") as Array<{
      symbol_name: string;
    }>;
    row.methods = methodRows.map((method) => {
      const parts = method.symbol_name.split(".");
      return parts[parts.length - 1] ?? method.symbol_name;
    });
  }

  return rows;
}

function resolveOrderClause(order: SearchOrder): string {
  switch (order) {
    case "path":
      return "s.file_path, s.start_line";
    case "symbol":
      return "s.symbol_name";
    case "score":
    default:
      return "score";
  }
}

function normalizeTypes(options: SearchOptions): string[] {
  const types: string[] = [];
  if (options.type) {
    types.push(options.type);
  }
  if (options.types) {
    types.push(...options.types);
  }
  return Array.from(
    new Set(
      types
        .flatMap((value) => value.split(","))
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value.length > 0)
    )
  );
}

const DEFAULT_SNIPPET_TOKENS = 16;
const DEFAULT_RANK_WEIGHTS = [8.0, 4.0, 2.0, 1.0];

function buildSnippetExpression(tokens: number): string {
  const safeTokens =
    Number.isFinite(tokens) && tokens > 0 ? Math.floor(tokens) : DEFAULT_SNIPPET_TOKENS;
  const ellipsis = "'...'";
  const start = "'[['";
  const end = "']]'";
  const snippetContent = `snippet(code_symbols_fts, 3, ${start}, ${end}, ${ellipsis}, ${safeTokens})`;
  const snippetSignature = `snippet(code_symbols_fts, 1, ${start}, ${end}, ${ellipsis}, ${safeTokens})`;
  const snippetDocstring = `snippet(code_symbols_fts, 2, ${start}, ${end}, ${ellipsis}, ${safeTokens})`;
  const snippetName = `snippet(code_symbols_fts, 0, ${start}, ${end}, ${ellipsis}, ${safeTokens})`;
  return `COALESCE(NULLIF(${snippetContent}, ''), NULLIF(${snippetSignature}, ''), NULLIF(${snippetDocstring}, ''), NULLIF(${snippetName}, ''))`;
}
