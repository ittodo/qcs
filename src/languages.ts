import path from "node:path";
import type { LanguageId } from "./types";

const extensionMap = new Map<string, LanguageId>([
  [".ts", "typescript"],
  [".tsx", "typescript"],
  [".mts", "typescript"],
  [".cts", "typescript"],
  [".py", "python"],
  [".cs", "csharp"],
  [".rs", "rust"],
  [".go", "go"],
  [".cpp", "cpp"],
  [".cc", "cpp"],
  [".cxx", "cpp"],
  [".hpp", "cpp"],
  [".hh", "cpp"],
  [".hxx", "cpp"],
  [".h", "cpp"],
  [".c", "c"],
]);

export function languageForFile(filePath: string): LanguageId | null {
  const ext = path.extname(filePath).toLowerCase();
  return extensionMap.get(ext) ?? null;
}

export function supportedExtensions(): string[] {
  return Array.from(extensionMap.keys());
}
