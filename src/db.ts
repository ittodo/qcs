import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { ensureDir } from "./fs";
import { applySchema } from "./schema";

const DB_DIR = ".qcs";
const DB_FILE = "qcs.sqlite";

export function resolveDbPath(root = process.cwd()): string {
  return path.join(root, DB_DIR, DB_FILE);
}

export function dbExists(root = process.cwd()): boolean {
  return existsSync(resolveDbPath(root));
}

export function openDatabase(root = process.cwd()): Database {
  const dbPath = resolveDbPath(root);
  ensureDir(path.dirname(dbPath));
  const db = new Database(dbPath);

  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  applySchema(db);
  return db;
}
