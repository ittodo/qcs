import { openDatabase } from "./db";
import { collectSourceFiles } from "./file-discovery";
import { hashContent } from "./hash";
import { readTextFile } from "./fs";
import { extractSymbols } from "./parser";
import type { LanguageId, SymbolRecord } from "./types";
import { stat } from "node:fs/promises";
import path from "node:path";
import { hasGlobPattern, toPosixPath } from "./paths";
import { loadConfig, type QcsConfig } from "./config";

export type IndexResult = {
  root: string;
  filesTotal: number;
  filesIndexed: number;
  filesSkipped: number;
  filesPruned: number;
  symbolsIndexed: number;
  warnings: string[];
  errors: string[];
};

export type IndexOptions = {
  changedOnly?: boolean;
  prune?: boolean;
};

type FileState = {
  content_hash: string;
  mtime_ms: number;
  size: number;
};

type PruneScope = {
  kind: "dir" | "file";
  path: string;
};

export async function indexPaths(
  inputs: string[],
  root = process.cwd(),
  options: IndexOptions = {}
): Promise<IndexResult> {
  const { entries, warnings } = await collectSourceFiles(inputs, root);
  const errors: string[] = [];

  const config = loadConfig(root);
  const db = openDatabase(root);
  const insert = db.prepare(
    `INSERT INTO code_symbols (
      file_path,
      symbol_name,
      symbol_type,
      language,
      signature,
      docstring,
      start_line,
      end_line,
      parent_symbol,
      content,
      content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const deleteEmbeddingsForFile = db.prepare(
    "DELETE FROM content_vectors WHERE symbol_id IN (SELECT id FROM code_symbols WHERE file_path = ?)"
  );
  const deleteForFile = db.prepare(
    "DELETE FROM code_symbols WHERE file_path = ?"
  );
  const deleteFileState = db.prepare(
    "DELETE FROM file_index_state WHERE file_path = ?"
  );
  const selectFileState = db.prepare(
    "SELECT content_hash, mtime_ms, size FROM file_index_state WHERE file_path = ?"
  );
  const upsertFileState = db.prepare(
    `INSERT INTO file_index_state (
      file_path,
      content_hash,
      mtime_ms,
      size,
      last_indexed_at
    ) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(file_path) DO UPDATE SET
      content_hash = excluded.content_hash,
      mtime_ms = excluded.mtime_ms,
      size = excluded.size,
      last_indexed_at = excluded.last_indexed_at`
  );

  const writeFileSymbols = db.transaction(
    (
      filePath: string,
      symbols: SymbolRecord[],
      state: { contentHash: string; mtimeMs: number; size: number; indexedAt: string }
    ) => {
      deleteEmbeddingsForFile.run(filePath);
      deleteForFile.run(filePath);
      for (const symbol of symbols) {
        insert.run(
          symbol.filePath,
          symbol.symbolName,
          symbol.symbolType,
          symbol.language,
          symbol.signature,
          symbol.docstring,
          symbol.startLine,
          symbol.endLine,
          symbol.parentSymbol,
          symbol.content,
          symbol.contentHash
        );
      }
      upsertFileState.run(
        filePath,
        state.contentHash,
        state.mtimeMs,
        state.size,
        state.indexedAt
      );
    }
  );

  const removeFile = db.transaction((filePath: string) => {
    deleteEmbeddingsForFile.run(filePath);
    deleteForFile.run(filePath);
    deleteFileState.run(filePath);
  });

  let filesIndexed = 0;
  let filesSkipped = 0;
  let filesPruned = 0;
  let symbolsIndexed = 0;

  const entrySet = new Set(entries.map((entry) => entry.relPath));
  if (options.prune) {
    const scopes = await resolvePruneScopes(inputs, root);
    filesPruned = pruneMissingFiles(db, entrySet, scopes, removeFile);
  }

  for (const entry of entries) {
    let fileStat;
    try {
      fileStat = await stat(entry.absPath);
    } catch (error) {
      errors.push(`Failed to stat ${entry.relPath}: ${stringifyError(error)}`);
      continue;
    }

    const mtimeMs = Math.floor(fileStat.mtimeMs);
    const size = fileStat.size;
    const previousState = selectFileState.get(entry.relPath) as
      | FileState
      | undefined;

    if (
      options.changedOnly &&
      previousState &&
      previousState.mtime_ms === mtimeMs &&
      previousState.size === size
    ) {
      filesSkipped += 1;
      continue;
    }

    let source: string;
    try {
      source = await readTextFile(entry.absPath);
    } catch (error) {
      errors.push(`Failed to read ${entry.relPath}: ${stringifyError(error)}`);
      continue;
    }

    const contentHash = hashContent(source);
    if (
      options.changedOnly &&
      previousState &&
      previousState.content_hash === contentHash
    ) {
      upsertFileState.run(
        entry.relPath,
        contentHash,
        mtimeMs,
        size,
        new Date().toISOString()
      );
      filesSkipped += 1;
      continue;
    }

    let parsedSymbols: Awaited<ReturnType<typeof extractSymbols>>;
    try {
      const effectiveLanguage = resolveLanguageForContent(
        entry.relPath,
        entry.language,
        source
      );
      const modulePrefix = computeModulePrefix(
        entry.relPath,
        effectiveLanguage,
        config
      );
      parsedSymbols = await extractSymbols(
        source,
        effectiveLanguage,
        entry.absPath,
        modulePrefix
      );
    } catch (error) {
      errors.push(
        `Failed to parse ${entry.relPath}: ${stringifyError(error)}`
      );
      continue;
    }

    const records: SymbolRecord[] = parsedSymbols.map((symbol) => ({
      ...symbol,
      filePath: entry.relPath,
      contentHash: hashContent(symbol.content),
    }));

    try {
      writeFileSymbols(entry.relPath, records, {
        contentHash,
        mtimeMs,
        size,
        indexedAt: new Date().toISOString(),
      });
      filesIndexed += 1;
      symbolsIndexed += records.length;
    } catch (error) {
      errors.push(
        `Failed to index ${entry.relPath}: ${stringifyError(error)}`
      );
    }
  }

  return {
    root,
    filesTotal: entries.length,
    filesIndexed,
    filesSkipped,
    filesPruned,
    symbolsIndexed,
    warnings,
    errors,
  };
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function computeModulePrefix(
  relPath: string,
  language: LanguageId,
  config: QcsConfig
): string | null {
  if (language === "csharp" || language === "cpp" || language === "c") {
    return null;
  }

  const roots = (config.moduleRoots ?? []).map(normalizeRoot).filter(Boolean);
  let normalized = relPath;

  if (roots.length > 0) {
    const sorted = roots.sort((a, b) => b.length - a.length);
    for (const root of sorted) {
      if (normalized === root) {
        normalized = "";
        break;
      }
      if (normalized.startsWith(`${root}/`)) {
        normalized = normalized.slice(root.length + 1);
        break;
      }
    }
  }

  let withoutExt = normalized.replace(/\.[^.]+$/, "");
  if (language === "python" && withoutExt.endsWith("/__init__")) {
    withoutExt = withoutExt.slice(0, -"/__init__".length);
  }
  if (language === "typescript" && withoutExt.endsWith("/index")) {
    withoutExt = withoutExt.slice(0, -"/index".length);
  }
  if (
    language === "rust" &&
    (withoutExt.endsWith("/mod") ||
      withoutExt.endsWith("/lib") ||
      withoutExt.endsWith("/main"))
  ) {
    withoutExt = withoutExt.replace(/\/(mod|lib|main)$/, "");
  }
  if (language === "go") {
    const lastSlash = withoutExt.lastIndexOf("/");
    if (lastSlash !== -1) {
      withoutExt = withoutExt.slice(0, lastSlash);
    } else {
      withoutExt = "";
    }
  }

  const parts = withoutExt.split("/").filter((part) => part.length > 0);
  if (parts.length === 0) {
    return config.modulePrefix ?? null;
  }
  const modulePath = parts.join(".");
  if (config.modulePrefix) {
    return `${config.modulePrefix}.${modulePath}`;
  }
  return modulePath;
}

function resolveLanguageForContent(
  relPath: string,
  language: LanguageId,
  source: string
): LanguageId {
  if (language !== "cpp" || !isHeaderFile(relPath)) {
    return language;
  }
  return detectHeaderLanguage(source);
}

function isHeaderFile(relPath: string): boolean {
  return path.extname(relPath).toLowerCase() === ".h";
}

function detectHeaderLanguage(source: string): LanguageId {
  const cppPatterns = [
    /\bnamespace\b/,
    /\bclass\b/,
    /\btemplate\b/,
    /\btypename\b/,
    /\busing\b/,
    /\bconstexpr\b/,
    /\bnullptr\b/,
    /\bnoexcept\b/,
    /\bpublic\b/,
    /\bprivate\b/,
    /\bprotected\b/,
    /\bstd::\b/,
    /::/,
    /\boperator\b/,
    /\bfriend\b/,
    /\bvirtual\b/,
    /\boverride\b/,
    /\bfinal\b/,
  ];

  for (const pattern of cppPatterns) {
    if (pattern.test(source)) {
      return "cpp";
    }
  }

  return "c";
}

function normalizeRoot(value: string): string {
  let cleaned = value.replace(/\\/g, "/").trim();
  if (cleaned === "." || cleaned === "./") {
    return "";
  }
  if (cleaned.startsWith("./")) {
    cleaned = cleaned.slice(2);
  }
  if (cleaned.endsWith("/")) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
}

async function resolvePruneScopes(
  inputs: string[],
  root: string
): Promise<PruneScope[]> {
  const scopes: PruneScope[] = [];

  for (const input of inputs) {
    if (hasGlobPattern(input)) {
      continue;
    }

    const resolved = path.resolve(root, input);
    const info = await stat(resolved).catch(() => null);
    if (!info) {
      continue;
    }

    if (info.isDirectory()) {
      const rel = toPosixPath(path.relative(root, resolved));
      scopes.push({ kind: "dir", path: rel });
      continue;
    }

    if (info.isFile()) {
      const rel = toPosixPath(path.relative(root, resolved));
      scopes.push({ kind: "file", path: rel });
    }
  }

  return scopes;
}

function pruneMissingFiles(
  db: ReturnType<typeof openDatabase>,
  currentFiles: Set<string>,
  scopes: PruneScope[],
  removeFile: (filePath: string) => void
): number {
  if (scopes.length === 0) {
    return 0;
  }

  let pruned = 0;
  const selectAll = db.prepare("SELECT file_path FROM file_index_state");
  const selectDir = db.prepare(
    "SELECT file_path FROM file_index_state WHERE file_path = ? OR file_path LIKE ?"
  );
  const selectFile = db.prepare(
    "SELECT file_path FROM file_index_state WHERE file_path = ?"
  );

  for (const scope of scopes) {
    let rows: Array<{ file_path: string }>;
    if (scope.kind === "dir") {
      if (scope.path === "" || scope.path === ".") {
        rows = selectAll.all() as Array<{ file_path: string }>;
      } else {
        const prefix = scope.path.endsWith("/") ? scope.path : `${scope.path}/`;
        rows = selectDir.all(scope.path, `${prefix}%`) as Array<{
          file_path: string;
        }>;
      }
    } else {
      rows = selectFile.all(scope.path) as Array<{ file_path: string }>;
    }

    for (const row of rows) {
      if (!currentFiles.has(row.file_path)) {
        removeFile(row.file_path);
        pruned += 1;
      }
    }
  }

  return pruned;
}
