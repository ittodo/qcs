import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type QcsConfig = {
  moduleRoots?: string[];
  modulePrefix?: string;
};

const DEFAULT_MODULE_ROOTS = ["src"];

export function loadConfig(root = process.cwd()): QcsConfig {
  const configPath = path.join(root, "qcs.config.json");
  let config: QcsConfig = {};

  if (existsSync(configPath)) {
    try {
      const raw = readFileSync(configPath, "utf8");
      const parsed = JSON.parse(raw) as QcsConfig;
      if (parsed && typeof parsed === "object") {
        config = parsed;
      }
    } catch {
      config = {};
    }
  }

  const envRoots = process.env.QCS_MODULE_ROOTS;
  const envPrefix = process.env.QCS_MODULE_PREFIX;

  const moduleRoots =
    envRoots !== undefined
      ? splitRoots(envRoots)
      : config.moduleRoots ?? DEFAULT_MODULE_ROOTS;

  const modulePrefix =
    envPrefix !== undefined ? envPrefix.trim() || undefined : config.modulePrefix;

  return {
    moduleRoots,
    modulePrefix,
  };
}

function splitRoots(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
