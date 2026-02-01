import { getSymbols, type GetOptions } from "../get-core";

export async function getCommand(args: string[]): Promise<void> {
  if (args.length === 0) {
    console.error("get requires a symbol name.");
    process.exit(1);
  }

  const { symbol, options, json } = parseGetArgs(args);

  if (!symbol) {
    console.error("get requires a symbol name.");
    process.exit(1);
  }

  let results;
  try {
    results = await getSymbols(symbol, options);
  } catch (error) {
    console.error(`Get failed: ${stringifyError(error)}`);
    process.exit(1);
  }

  if (json) {
    console.log(
      JSON.stringify(
        {
          symbol,
          type: options.type ?? null,
          file_path: options.filePath ?? null,
          include_content: options.includeContent ?? true,
          include_comments: options.includeComments ?? true,
          limit: options.limit ?? 20,
          results,
        },
        null,
        2
      )
    );
    return;
  }

  if (results.length === 0) {
    console.log("No matches.");
    return;
  }

  console.log(`Found ${results.length} result(s).`);
  for (const row of results) {
    console.log(
      `${row.file_path}:${row.start_line}-${row.end_line} ` +
        `${row.symbol_type} ${row.symbol_name}`
    );
    if (row.signature) {
      console.log(`  ${row.signature}`);
    }
    if (row.line_span && (row.symbol_type === "class" || row.symbol_type === "function")) {
      console.log(`  lines: ${row.line_span}`);
    }
    if (row.leading_comment) {
      console.log(`  comment: ${row.leading_comment}`);
    }
    if (row.docstring) {
      console.log(`  doc: ${row.docstring}`);
    }
    if (row.trailing_comment) {
      console.log(`  comment: ${row.trailing_comment}`);
    }
    if (row.data_type) {
      console.log(`  type: ${row.data_type}`);
    }
    if (row.methods && row.methods.length > 0) {
      console.log(`  methods: ${row.methods.join(", ")}`);
    }
    if (row.content) {
      console.log(row.content);
    }
  }
}

function parseGetArgs(
  args: string[]
): { symbol: string; options: GetOptions; json: boolean } {
  let symbol = "";
  const options: GetOptions = {};
  let json = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--json":
      case "-j":
        json = true;
        break;
      case "--type":
      case "-t":
        options.type = args[i + 1];
        if (!options.type) {
          console.error("--type requires a value.");
          process.exit(1);
        }
        i += 1;
        break;
      case "--file":
      case "-f":
        options.filePath = args[i + 1];
        if (!options.filePath) {
          console.error("--file requires a value.");
          process.exit(1);
        }
        i += 1;
        break;
      case "--limit":
      case "-l": {
        const value = Number(args[i + 1]);
        if (!Number.isFinite(value) || value <= 0) {
          console.error("--limit requires a positive number.");
          process.exit(1);
        }
        options.limit = Math.floor(value);
        i += 1;
        break;
      }
      case "--no-content":
        options.includeContent = false;
        break;
      case "--no-comments":
        options.includeComments = false;
        break;
      default:
        if (!symbol) {
          symbol = arg;
        } else {
          symbol += ` ${arg}`;
        }
        break;
    }
  }

  return { symbol: symbol.trim(), options, json };
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
