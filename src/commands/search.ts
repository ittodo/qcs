import { searchSymbols, type SearchOrder } from "../search-core";

type SearchOptions = {
  types?: string[];
  json?: boolean;
  limit?: number;
  order?: SearchOrder;
  includeMethods?: boolean;
  includeSnippet?: boolean;
  snippetTokens?: number;
};

export async function searchCommand(args: string[]): Promise<void> {
  if (args.length === 0) {
    console.error("search requires a query.");
    process.exit(1);
  }

  const { query, options } = parseSearchArgs(args);

  if (!query) {
    console.error("search requires a query.");
    process.exit(1);
  }

  const limit = options.limit ?? 25;
  const order = options.order ?? "score";
  const includeMethods = options.includeMethods ?? options.json ?? false;
  const includeSnippet = options.includeSnippet ?? options.json ?? true;
  const snippetTokens = options.snippetTokens ?? 16;

  let rows: ReturnType<typeof searchSymbols>;
  try {
    rows = searchSymbols(query, {
      types: options.types,
      limit,
      order,
      includeMethods,
      includeSnippet,
      snippetTokens,
    });
  } catch (error) {
    console.error(`Search failed: ${stringifyError(error)}`);
    process.exit(1);
  }

  if (rows.length === 0) {
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            query,
            types: options.types ?? null,
            order,
            limit,
            include_methods: includeMethods,
            include_snippet: includeSnippet,
            results: [],
          },
          null,
          2
        )
      );
      return;
    }
    console.log("No matches.");
    return;
  }

  if (options.json) {
    const payload = {
      query,
      types: options.types ?? null,
      order,
      limit,
      include_methods: includeMethods,
      include_snippet: includeSnippet,
      results: rows.map((row) => ({
        file_path: row.file_path,
        symbol_name: row.symbol_name,
        symbol_type: row.symbol_type,
        parent_symbol: row.parent_symbol ?? null,
        language: row.language,
        signature: row.signature,
        start_line: row.start_line,
        end_line: row.end_line,
        score: row.score,
        methods: row.methods ?? null,
        snippet: row.snippet ?? null,
      })),
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(`Found ${rows.length} result(s).`);
  for (const row of rows) {
    console.log(
      `${row.file_path}:${row.start_line}-${row.end_line} ` +
        `${row.symbol_type} ${row.symbol_name}`
    );
    if (row.signature) {
      console.log(`  ${row.signature}`);
    }
    if (includeSnippet && row.snippet) {
      console.log(`  ${row.snippet}`);
    }
  }
}

function parseSearchArgs(args: string[]): { query: string; options: SearchOptions } {
  const queryParts: string[] = [];
  const types: string[] = [];
  let json = false;
  let limit: number | undefined;
  let order: SearchOptions["order"];
  let includeMethods: boolean | undefined;
  let includeSnippet: boolean | undefined;
  let snippetTokens: number | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--json":
      case "-j":
        json = true;
        break;
      case "--type":
      case "-t": {
        const raw = args[i + 1];
        if (!raw) {
          console.error("--type requires a value.");
          process.exit(1);
        }
        const nextTypes = raw
          .split(",")
          .map((value) => value.trim())
          .filter((value) => value.length > 0);
        types.push(...nextTypes);
        i += 1;
        break;
      }
      case "--types": {
        const raw = args[i + 1];
        if (!raw) {
          console.error("--types requires a value.");
          process.exit(1);
        }
        const nextTypes = raw
          .split(",")
          .map((value) => value.trim())
          .filter((value) => value.length > 0);
        types.push(...nextTypes);
        i += 1;
        break;
      }
      case "--limit":
      case "-l": {
        const value = Number(args[i + 1]);
        if (!Number.isFinite(value) || value <= 0) {
          console.error("--limit requires a positive number.");
          process.exit(1);
        }
        limit = Math.floor(value);
        i += 1;
        break;
      }
      case "--order": {
        const value = args[i + 1];
        if (!value) {
          console.error("--order requires a value.");
          process.exit(1);
        }
        order = normalizeOrder(value);
        if (!order) {
          console.error("--order must be one of: score, path, symbol.");
          process.exit(1);
        }
        i += 1;
        break;
      }
      case "--methods":
        includeMethods = true;
        break;
      case "--no-methods":
        includeMethods = false;
        break;
      case "--snippet":
        includeSnippet = true;
        break;
      case "--no-snippet":
        includeSnippet = false;
        break;
      case "--snippet-tokens": {
        const value = Number(args[i + 1]);
        if (!Number.isFinite(value) || value <= 0) {
          console.error("--snippet-tokens requires a positive number.");
          process.exit(1);
        }
        snippetTokens = Math.floor(value);
        i += 1;
        break;
      }
      default:
        queryParts.push(arg);
        break;
    }
  }

  const query = queryParts.join(" ").trim();
  const uniqueTypes =
    types.length > 0
      ? Array.from(
          new Set(
            types
              .flatMap((value) => value.split(","))
              .map((value) => value.trim())
              .filter((value) => value.length > 0)
          )
        )
      : undefined;
  return {
    query,
    options: {
      types: uniqueTypes,
      json,
      limit,
      order,
      includeMethods,
      includeSnippet,
      snippetTokens,
    },
  };
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function normalizeOrder(value: string): SearchOptions["order"] | null {
  switch (value.toLowerCase()) {
    case "score":
      return "score";
    case "path":
    case "file":
      return "path";
    case "symbol":
    case "name":
      return "symbol";
    default:
      return null;
  }
}
