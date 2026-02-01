import { dbExists, openDatabase } from "./db";
import { readTextFile } from "./fs";
import { languageForFile } from "./languages";
import type { LanguageId } from "./types";

export type GetOptions = {
  type?: string;
  filePath?: string;
  limit?: number;
  includeContent?: boolean;
  includeComments?: boolean;
};

export type GetResult = {
  file_path: string;
  symbol_name: string;
  symbol_type: string;
  language: LanguageId;
  signature: string | null;
  docstring: string | null;
  start_line: number;
  end_line: number;
  line_span: number;
  leading_comment: string | null;
  trailing_comment: string | null;
  data_type: string | null;
  methods: string[] | null;
  content?: string;
};

export async function getSymbols(
  symbol: string,
  options: GetOptions = {}
): Promise<GetResult[]> {
  if (!dbExists()) {
    throw new Error("No index found. Run `qcs add` first.");
  }

  const db = openDatabase();
  const includeContent = options.includeContent ?? true;
  const includeComments = options.includeComments ?? true;
  const limit = options.limit ?? 20;

  const { sql, params } = buildSymbolQuery(
    includeContent,
    symbol,
    options,
    limit,
    "="
  );
  let rows = db.query(sql).all(...params) as Array<
    GetResult & { content?: string }
  >;

  if (rows.length === 0 && !symbol.includes(".")) {
    const fallback = buildSymbolQuery(
      includeContent,
      symbol,
      options,
      limit,
      "like"
    );
    rows = db.query(fallback.sql).all(...fallback.params) as Array<
      GetResult & { content?: string }
    >;
  }

  if (rows.length === 0) {
    return [];
  }

  const fileCache = new Map<string, string[]>();
  const results: GetResult[] = [];

  for (const row of rows) {
    const filePath = row.file_path;
    let lines: string[] | null = null;

    if (includeComments) {
      if (!fileCache.has(filePath)) {
        try {
          const text = await readTextFile(filePath);
          fileCache.set(filePath, text.split(/\r?\n/));
        } catch {
          fileCache.set(filePath, []);
        }
      }
      lines = fileCache.get(filePath) ?? null;
    }

    const language =
      row.language ?? languageForFile(filePath) ?? ("typescript" as LanguageId);
    const lineSpan = row.end_line - row.start_line + 1;
    const leadingComment =
      includeComments && lines
        ? collectLeadingComment(lines, row.start_line, language)
        : null;
    const trailingComment =
      includeComments && lines
        ? collectTrailingComment(lines, row.end_line, language)
        : null;
    const dataType = extractDataType(
      row.symbol_type,
      row.signature ?? row.content ?? "",
      row.symbol_name,
      language
    );

    let methods: string[] | null = null;
    if (
      row.symbol_type === "class" ||
      row.symbol_type === "record" ||
      row.symbol_type === "interface" ||
      row.symbol_type === "type"
    ) {
      methods = selectMethodNames(db, row.symbol_name, row.file_path);
    }

    results.push({
      file_path: row.file_path,
      symbol_name: row.symbol_name,
      symbol_type: row.symbol_type,
      language,
      signature: row.signature,
      docstring: row.docstring,
      start_line: row.start_line,
      end_line: row.end_line,
      line_span: lineSpan,
      leading_comment: leadingComment,
      trailing_comment: trailingComment,
      data_type: dataType,
      methods,
      content: includeContent ? row.content : undefined,
    });
  }

  return results;
}

function buildSymbolQuery(
  includeContent: boolean,
  symbol: string,
  options: GetOptions,
  limit: number,
  mode: "=" | "like"
): { sql: string; params: unknown[] } {
  let sql =
    "SELECT file_path, symbol_name, symbol_type, language, signature, docstring, start_line, end_line";
  if (includeContent) {
    sql += ", content";
  }
  sql += " FROM code_symbols WHERE symbol_name ";

  const params: unknown[] = [];
  if (mode === "like") {
    sql += "LIKE ?";
    params.push(`%.${symbol}`);
  } else {
    sql += "= ?";
    params.push(symbol);
  }

  if (options.type) {
    sql += " AND symbol_type = ?";
    params.push(options.type);
  }

  if (options.filePath) {
    sql += " AND file_path = ?";
    params.push(options.filePath);
  }

  sql += " ORDER BY file_path, start_line LIMIT ?";
  params.push(limit);

  return { sql, params };
}

function selectMethodNames(
  db: ReturnType<typeof openDatabase>,
  parentSymbol: string,
  filePath: string
): string[] {
  const rows = db
    .query(
      "SELECT symbol_name FROM code_symbols WHERE parent_symbol = ? AND file_path = ? AND symbol_type = ? ORDER BY start_line"
    )
    .all(parentSymbol, filePath, "method") as Array<{ symbol_name: string }>;

  return rows.map((row) => {
    const parts = row.symbol_name.split(".");
    return parts[parts.length - 1] ?? row.symbol_name;
  });
}

type CommentStyle = {
  linePrefixes: string[];
  block: boolean;
};

const COMMENT_STYLES: Record<LanguageId, CommentStyle> = {
  typescript: { linePrefixes: ["///", "//"], block: true },
  csharp: { linePrefixes: ["///", "//"], block: true },
  python: { linePrefixes: ["#"], block: false },
  rust: { linePrefixes: ["///", "//!", "//"], block: true },
  go: { linePrefixes: ["//"], block: true },
  cpp: { linePrefixes: ["///", "//"], block: true },
  c: { linePrefixes: ["//"], block: true },
};

function collectLeadingComment(
  lines: string[],
  startLine: number,
  language: LanguageId
): string | null {
  const style = COMMENT_STYLES[language];
  const collected: string[] = [];
  let idx = startLine - 2;
  let inBlock = false;

  while (idx >= 0) {
    const raw = lines[idx] ?? "";
    const line = raw.trim();
    if (line.length === 0) {
      break;
    }

    if (inBlock) {
      collected.push(stripBlockComment(line));
      if (line.includes("/*")) {
        inBlock = false;
      }
      idx -= 1;
      continue;
    }

    if (style.block && line.includes("*/")) {
      inBlock = true;
      collected.push(stripBlockComment(line));
      idx -= 1;
      continue;
    }

    const lineComment = stripLineComment(line, style.linePrefixes);
    if (lineComment !== null) {
      collected.push(lineComment);
      idx -= 1;
      continue;
    }

    if (style.block && isBlockCommentLine(line)) {
      collected.push(stripBlockComment(line));
      if (!line.includes("/*")) {
        inBlock = true;
      }
      idx -= 1;
      continue;
    }

    break;
  }

  if (collected.length === 0) {
    return null;
  }

  const text = collected.reverse().join("\n").trim();
  return text.length > 0 ? text : null;
}

function collectTrailingComment(
  lines: string[],
  endLine: number,
  language: LanguageId
): string | null {
  const style = COMMENT_STYLES[language];
  const collected: string[] = [];
  let idx = endLine;
  let inBlock = false;

  while (idx < lines.length) {
    const raw = lines[idx] ?? "";
    const line = raw.trim();
    if (line.length === 0) {
      break;
    }

    if (inBlock) {
      collected.push(stripBlockComment(line));
      if (line.includes("*/")) {
        break;
      }
      idx += 1;
      continue;
    }

    const lineComment = stripLineComment(line, style.linePrefixes);
    if (lineComment !== null) {
      collected.push(lineComment);
      idx += 1;
      continue;
    }

    if (style.block && line.startsWith("/*")) {
      collected.push(stripBlockComment(line));
      if (!line.includes("*/")) {
        inBlock = true;
      }
      idx += 1;
      continue;
    }

    break;
  }

  if (collected.length === 0) {
    return null;
  }

  const text = collected.join("\n").trim();
  return text.length > 0 ? text : null;
}

function stripLineComment(line: string, prefixes: string[]): string | null {
  for (const prefix of prefixes) {
    if (line.startsWith(prefix)) {
      return line.slice(prefix.length).trim();
    }
  }
  return null;
}

function isBlockCommentLine(line: string): boolean {
  return line.startsWith("/*") || line.startsWith("*") || line.startsWith("*/");
}

function stripBlockComment(line: string): string {
  return line
    .replace(/^\/\*+/, "")
    .replace(/^\*+/, "")
    .replace(/\*\/$/, "")
    .trim();
}

function extractDataType(
  symbolType: string,
  signature: string,
  symbolName: string,
  language: LanguageId
): string | null {
  if (symbolType !== "property" && symbolType !== "field" && symbolType !== "event") {
    return null;
  }

  const line = signature.split(/\r?\n/, 1)[0] ?? "";
  if (!line) {
    return null;
  }

  switch (language) {
    case "python":
    case "typescript":
      return extractColonType(line);
    case "csharp":
      return extractCSharpType(line, symbolName);
    case "rust":
      return extractRustFieldType(line);
    case "go":
      return extractGoFieldType(line);
    case "cpp":
    case "c":
      return extractCStyleFieldType(line, symbolName);
    default:
      return null;
  }
}

function extractColonType(line: string): string | null {
  const match = line.match(/:\s*([^=;]+)/);
  if (!match) {
    return null;
  }
  const value = match[1]?.trim() ?? "";
  return value.length > 0 ? value : null;
}

function extractRustFieldType(line: string): string | null {
  const value = extractColonType(line);
  if (!value) {
    return null;
  }
  const cleaned = value.replace(/[,;]+$/, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

function extractGoFieldType(line: string): string | null {
  let cleaned = line.trim();
  if (!cleaned) {
    return null;
  }
  cleaned = cleaned.replace(/`[^`]*`/g, "").trim();
  cleaned = cleaned.replace(/\/\/.*$/, "").trim();
  if (!cleaned) {
    return null;
  }
  const match = cleaned.match(
    /^[A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_][\w]*)*\s+(.+)$/
  );
  if (!match) {
    return null;
  }
  const value = match[1]?.trim() ?? "";
  return value.length > 0 ? value : null;
}

function extractCStyleFieldType(line: string, symbolName: string): string | null {
  let cleaned = line.replace(/\/\/.*$/, "");
  cleaned = cleaned.replace(/\/\*.*?\*\//g, "");
  cleaned = cleaned.replace(/=.*/, "");
  cleaned = cleaned.replace(/;\s*$/, "").trim();
  if (!cleaned) {
    return null;
  }

  const nameIndex = cleaned.search(
    new RegExp(`\\b${escapeRegex(symbolName)}\\b`)
  );
  if (nameIndex === -1) {
    return null;
  }

  let before = cleaned.slice(0, nameIndex).trim();
  const lastComma = before.lastIndexOf(",");
  if (lastComma !== -1) {
    before = before.slice(0, lastComma).trim();
    before = before.replace(/\b[A-Za-z_][\w]*\s*$/, "").trim();
  }
  return before.length > 0 ? before : null;
}

function extractCSharpType(line: string, symbolName: string): string | null {
  const clean = line.replace(/\[[^\]]+\]/g, " ").trim();
  const nameIndex = clean.search(new RegExp(`\\b${escapeRegex(symbolName)}\\b`));
  if (nameIndex === -1) {
    return null;
  }
  const prefix = clean.slice(0, nameIndex).trim();
  if (!prefix) {
    return null;
  }
  const withoutModifiers = prefix.replace(
    /\b(public|private|protected|internal|static|readonly|const|event|virtual|override|abstract|sealed|new|required|partial|unsafe|extern|volatile)\b/g,
    ""
  );
  const value = withoutModifiers.trim().replace(/\s+/g, " ");
  return value.length > 0 ? value : null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
