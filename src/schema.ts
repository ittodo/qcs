import type { Database } from "bun:sqlite";

export const SCHEMA_VERSION = 3;

const schemaSql = `
CREATE TABLE IF NOT EXISTS qcs_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS code_symbols (
  id INTEGER PRIMARY KEY,
  file_path TEXT NOT NULL,
  symbol_name TEXT NOT NULL,
  symbol_type TEXT NOT NULL,
  language TEXT NOT NULL,
  signature TEXT,
  docstring TEXT,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  parent_symbol TEXT,
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_code_symbols_file_path ON code_symbols(file_path);
CREATE INDEX IF NOT EXISTS idx_code_symbols_symbol_type ON code_symbols(symbol_type);

CREATE VIRTUAL TABLE IF NOT EXISTS code_symbols_fts USING fts5(
  symbol_name,
  signature,
  docstring,
  content,
  content='code_symbols',
  content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS code_symbols_ai AFTER INSERT ON code_symbols BEGIN
  INSERT INTO code_symbols_fts(
    rowid,
    symbol_name,
    signature,
    docstring,
    content
  ) VALUES (
    new.id,
    new.symbol_name,
    new.signature,
    new.docstring,
    new.content
  );
END;

CREATE TRIGGER IF NOT EXISTS code_symbols_ad AFTER DELETE ON code_symbols BEGIN
  INSERT INTO code_symbols_fts(
    code_symbols_fts,
    rowid,
    symbol_name,
    signature,
    docstring,
    content
  ) VALUES (
    'delete',
    old.id,
    old.symbol_name,
    old.signature,
    old.docstring,
    old.content
  );
END;

CREATE TRIGGER IF NOT EXISTS code_symbols_au AFTER UPDATE ON code_symbols BEGIN
  INSERT INTO code_symbols_fts(
    code_symbols_fts,
    rowid,
    symbol_name,
    signature,
    docstring,
    content
  ) VALUES (
    'delete',
    old.id,
    old.symbol_name,
    old.signature,
    old.docstring,
    old.content
  );
  INSERT INTO code_symbols_fts(
    rowid,
    symbol_name,
    signature,
    docstring,
    content
  ) VALUES (
    new.id,
    new.symbol_name,
    new.signature,
    new.docstring,
    new.content
  );
END;

CREATE TABLE IF NOT EXISTS content_vectors (
  id INTEGER PRIMARY KEY,
  symbol_id INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  model TEXT NOT NULL,
  dimension INTEGER NOT NULL,
  embedding BLOB NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(symbol_id, model)
);

CREATE INDEX IF NOT EXISTS idx_content_vectors_model ON content_vectors(model);

CREATE TABLE IF NOT EXISTS file_index_state (
  file_path TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  mtime_ms INTEGER NOT NULL,
  size INTEGER NOT NULL,
  last_indexed_at TEXT NOT NULL
);
`;

export function applySchema(db: Database): void {
  db.exec(schemaSql);

  const versionRow = db
    .query("SELECT value FROM qcs_meta WHERE key = 'schema_version'")
    .get() as { value?: string } | undefined;

  if (!versionRow?.value) {
    db.query("INSERT INTO qcs_meta (key, value) VALUES ('schema_version', ?)")
      .run(String(SCHEMA_VERSION));
    return;
  }

  const version = Number(versionRow.value);
  if (!Number.isFinite(version)) {
    throw new Error("Invalid schema version in qcs_meta.");
  }

  if (version === SCHEMA_VERSION) {
    return;
  }

  if (version >= 1 && version < SCHEMA_VERSION) {
    db.query("UPDATE qcs_meta SET value = ? WHERE key = 'schema_version'")
      .run(String(SCHEMA_VERSION));
    return;
  }

  throw new Error(
    `Unsupported schema version ${version}. Expected ${SCHEMA_VERSION}.`
  );
}
