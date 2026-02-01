import { indexPaths, type IndexOptions } from "../indexer";
import { normalizePaths } from "../paths";

export async function addCommand(args: string[]): Promise<void> {
  if (args.length === 0) {
    console.error("add requires at least one path.");
    process.exit(1);
  }

  const { paths, options } = parseAddArgs(args);
  if (paths.length === 0) {
    console.error("add requires at least one path.");
    process.exit(1);
  }
  const result = await indexPaths(paths, process.cwd(), options);

  console.log(`Indexed ${result.filesIndexed} file(s).`);
  console.log(`Symbols indexed: ${result.symbolsIndexed}.`);
  if (result.filesSkipped > 0) {
    console.log(`Skipped (unchanged): ${result.filesSkipped}.`);
  }
  if (result.filesPruned > 0) {
    console.log(`Pruned (missing): ${result.filesPruned}.`);
  }

  if (result.warnings.length > 0) {
    console.log("Warnings:");
    for (const warning of result.warnings) {
      console.log(`- ${warning}`);
    }
  }

  if (result.errors.length > 0) {
    console.error("Errors:");
    for (const error of result.errors) {
      console.error(`- ${error}`);
    }
    process.exit(1);
  }
}

function parseAddArgs(args: string[]): { paths: string[]; options: IndexOptions } {
  const paths: string[] = [];
  const options: IndexOptions = {};
  let pruneOverride: boolean | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--changed":
      case "--incremental":
        options.changedOnly = true;
        break;
      case "--prune":
        pruneOverride = true;
        break;
      case "--no-prune":
        pruneOverride = false;
        break;
      default:
        paths.push(arg);
        break;
    }
  }

  if (options.changedOnly) {
    options.prune = pruneOverride ?? true;
  } else if (pruneOverride !== undefined) {
    options.prune = pruneOverride;
  }

  return { paths: normalizePaths(paths), options };
}
