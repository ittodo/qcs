import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";

export function ensureDir(path: string): void {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
  }
}

export async function readTextFile(path: string): Promise<string> {
  return await readFile(path, "utf8");
}
