import { embedIndex, type EmbedOptions } from "../embeddings";

export async function embedCommand(args: string[]): Promise<void> {
  const options = parseEmbedArgs(args);
  let result;
  try {
    result = await embedIndex(options);
  } catch (error) {
    console.error(`Embed failed: ${stringifyError(error)}`);
    process.exit(1);
  }

  console.log(`Provider: ${result.provider}`);
  console.log(`Model: ${result.model}`);
  if (result.dimension > 0) {
    console.log(`Dimension: ${result.dimension}`);
  }
  console.log(`Candidates: ${result.totalCandidates}`);
  console.log(`Embedded: ${result.embedded}`);

  if (result.skipped > 0) {
    console.log(`Skipped: ${result.skipped}`);
  }

  if (result.message) {
    console.log(result.message);
  }
}

function parseEmbedArgs(args: string[]): EmbedOptions {
  const options: EmbedOptions = {};

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--provider":
      case "-p":
        options.provider = args[i + 1];
        i += 1;
        break;
      case "--model":
      case "-m":
        options.model = args[i + 1];
        i += 1;
        break;
      case "--dim":
        options.dimension = Number(args[i + 1]);
        i += 1;
        break;
      case "--limit":
        options.limit = Number(args[i + 1]);
        i += 1;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--batch":
        options.batchSize = Number(args[i + 1]);
        i += 1;
        break;
      default:
        break;
    }
  }

  return options;
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
