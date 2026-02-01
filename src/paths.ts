import path from "node:path";

export function normalizePaths(args: string[]): string[] {
  return args.map((arg) => arg.trim()).filter((arg) => arg.length > 0);
}

export function hasGlobPattern(value: string): boolean {
  return /[*?\[]/.test(value);
}

export function toPosixPath(value: string): string {
  return value.split(path.sep).join("/");
}
