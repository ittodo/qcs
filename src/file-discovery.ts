import path from "node:path";
import { stat, readdir } from "node:fs/promises";
import { languageForFile } from "./languages";
import { hasGlobPattern, toPosixPath } from "./paths";
import type { FileEntry } from "./types";

const IGNORE_DIRS = new Set([".git", "node_modules", ".qcs", "dist"]);

export type CollectResult = {
  entries: FileEntry[];
  warnings: string[];
};

export async function collectSourceFiles(
  inputs: string[],
  root = process.cwd()
): Promise<CollectResult> {
  const entries = new Map<string, FileEntry>();
  const warnings: string[] = [];

  for (const input of inputs) {
    if (hasGlobPattern(input)) {
      const matched = await collectFromGlob(input, root, entries);
      if (matched === 0) {
        warnings.push(`No files matched glob: ${input}`);
      }
      continue;
    }

    const resolved = path.resolve(root, input);
    const info = await stat(resolved).catch(() => null);
    if (!info) {
      warnings.push(`Path not found: ${input}`);
      continue;
    }

    if (info.isDirectory()) {
      await walkDirectory(resolved, root, entries);
      continue;
    }

    if (info.isFile()) {
      maybeAddFile(resolved, root, entries);
    }
  }

  return { entries: Array.from(entries.values()), warnings };
}

async function collectFromGlob(
  pattern: string,
  root: string,
  entries: Map<string, FileEntry>
): Promise<number> {
  let count = 0;
  const glob = new Bun.Glob(pattern);
  for await (const match of glob.scan({ cwd: root, absolute: true })) {
    const info = await stat(match).catch(() => null);
    if (!info?.isFile()) {
      continue;
    }
    if (shouldIgnore(match, root)) {
      continue;
    }
    if (maybeAddFile(match, root, entries)) {
      count += 1;
    }
  }
  return count;
}

async function walkDirectory(
  dir: string,
  root: string,
  entries: Map<string, FileEntry>
): Promise<void> {
  if (shouldIgnore(dir, root)) {
    return;
  }

  const children = await readdir(dir, { withFileTypes: true });
  for (const child of children) {
    const childPath = path.join(dir, child.name);
    if (child.isDirectory()) {
      if (IGNORE_DIRS.has(child.name)) {
        continue;
      }
      await walkDirectory(childPath, root, entries);
      continue;
    }

    if (child.isFile()) {
      maybeAddFile(childPath, root, entries);
    }
  }
}

function maybeAddFile(
  absPath: string,
  root: string,
  entries: Map<string, FileEntry>
): boolean {
  const language = languageForFile(absPath);
  if (!language) {
    return false;
  }

  if (shouldIgnore(absPath, root)) {
    return false;
  }

  const relPath = toPosixPath(path.relative(root, absPath));
  if (entries.has(relPath)) {
    return false;
  }

  entries.set(relPath, { absPath, relPath, language });
  return true;
}

function shouldIgnore(absPath: string, root: string): boolean {
  const rel = path.relative(root, absPath);
  const parts = rel.split(path.sep);
  return parts.some((part) => IGNORE_DIRS.has(part));
}
