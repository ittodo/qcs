import { embedIndex } from "../embeddings";
import { getSymbols } from "../get-core";
import { indexPaths } from "../indexer";
import { searchSymbols, type SearchOrder } from "../search-core";
import { getStatus } from "../status-core";

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: unknown;
};

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
};

type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
};

type ToolCallParams = {
  name: string;
  arguments?: Record<string, unknown>;
};

const PROTOCOL_VERSION = "2025-11-25";
const SUPPORTED_VERSIONS = new Set([PROTOCOL_VERSION, "2024-11-05"]);

const tools: ToolDefinition[] = [
  {
    name: "qcs.add",
    description:
      "Index files under the provided paths. Supports incremental updates.",
    inputSchema: {
      type: "object",
      properties: {
        paths: { type: "array", items: { type: "string" } },
        changedOnly: { type: "boolean" },
        prune: { type: "boolean" },
      },
      required: ["paths"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        root: { type: "string" },
        filesTotal: { type: "number" },
        filesIndexed: { type: "number" },
        filesSkipped: { type: "number" },
        filesPruned: { type: "number" },
        symbolsIndexed: { type: "number" },
        warnings: { type: "array", items: { type: "string" } },
        errors: { type: "array", items: { type: "string" } },
      },
    },
  },
  {
    name: "qcs.search",
    description: "Search indexed symbols using full-text search.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        type: { type: "string" },
        types: { type: "array", items: { type: "string" } },
        limit: { type: "number" },
        order: { type: "string", enum: ["score", "path", "symbol"] },
        include_methods: { type: "boolean" },
        include_snippet: { type: "boolean" },
        snippet_tokens: { type: "number" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        type: { type: ["string", "null"] },
        types: { type: ["array", "null"], items: { type: "string" } },
        order: { type: "string" },
        limit: { type: "number" },
        include_snippet: { type: "boolean" },
        results: {
          type: "array",
          items: {
            type: "object",
            properties: {
              file_path: { type: "string" },
              symbol_name: { type: "string" },
              symbol_type: { type: "string" },
              parent_symbol: { type: ["string", "null"] },
              language: { type: "string" },
              signature: { type: ["string", "null"] },
              start_line: { type: "number" },
              end_line: { type: "number" },
              score: { type: "number" },
              methods: { type: ["array", "null"], items: { type: "string" } },
              snippet: { type: ["string", "null"] },
            },
          },
        },
      },
    },
  },
  {
    name: "qcs.get",
    description: "Fetch symbol content by name (optionally filtered).",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        type: { type: "string" },
        file_path: { type: "string" },
        limit: { type: "number" },
        include_content: { type: "boolean" },
        include_comments: { type: "boolean" },
      },
      required: ["symbol"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        type: { type: ["string", "null"] },
        file_path: { type: ["string", "null"] },
        include_content: { type: "boolean" },
        include_comments: { type: "boolean" },
        limit: { type: "number" },
        results: {
          type: "array",
          items: {
            type: "object",
            properties: {
              file_path: { type: "string" },
              symbol_name: { type: "string" },
              symbol_type: { type: "string" },
              language: { type: "string" },
              signature: { type: ["string", "null"] },
              docstring: { type: ["string", "null"] },
              start_line: { type: "number" },
              end_line: { type: "number" },
              line_span: { type: "number" },
              leading_comment: { type: ["string", "null"] },
              trailing_comment: { type: ["string", "null"] },
              data_type: { type: ["string", "null"] },
              methods: { type: ["array", "null"], items: { type: "string" } },
              content: { type: "string" },
            },
          },
        },
      },
    },
  },
  {
    name: "qcs.embed",
    description: "Generate embeddings for indexed symbols.",
    inputSchema: {
      type: "object",
      properties: {
        provider: { type: "string" },
        model: { type: "string" },
        dimension: { type: "number" },
        dryRun: { type: "boolean" },
        limit: { type: "number" },
        batchSize: { type: "number" },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        provider: { type: "string" },
        model: { type: "string" },
        dimension: { type: "number" },
        totalCandidates: { type: "number" },
        embedded: { type: "number" },
        skipped: { type: "number" },
        dryRun: { type: "boolean" },
        message: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "qcs.status",
    description: "Show index status and embedding counts.",
    inputSchema: { type: "object", additionalProperties: false },
    outputSchema: {
      type: "object",
      properties: {
        dbPath: { type: "string" },
        files: { type: "number" },
        symbols: { type: "number" },
        byType: {
          type: "array",
          items: {
            type: "object",
            properties: {
              symbol_type: { type: "string" },
              count: { type: "number" },
            },
          },
        },
        embeddings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              model: { type: "string" },
              count: { type: "number" },
            },
          },
        },
      },
    },
  },
];

let initialized = false;

const stdin = process.stdin;
stdin.setEncoding("utf8");

let buffer = "";
stdin.on("data", (chunk) => {
  buffer += chunk;
  let idx = buffer.indexOf("\n");
  while (idx !== -1) {
    const raw = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    idx = buffer.indexOf("\n");
    if (!raw) {
      continue;
    }
    handleMessage(raw);
  }
});

stdin.on("end", () => {
  process.exit(0);
});

function handleMessage(raw: string): void {
  let message: JsonRpcRequest;
  try {
    message = JSON.parse(raw) as JsonRpcRequest;
  } catch (error) {
    return;
  }

  if (!message || message.jsonrpc !== "2.0" || !message.method) {
    return;
  }

  const id = message.id ?? null;
  if (message.method === "initialize") {
    const response = handleInitialize(message.params);
    sendResult(id, response);
    return;
  }

  if (message.method === "notifications/initialized") {
    initialized = true;
    return;
  }

  if (message.method === "ping") {
    sendResult(id, {});
    return;
  }

  if (!initialized) {
    sendError(id, -32002, "Server not initialized.");
    return;
  }

  switch (message.method) {
    case "tools/list":
      sendResult(id, { tools });
      return;
    case "tools/call":
      handleToolCall(id, message.params);
      return;
    default:
      sendError(id, -32601, `Unknown method: ${message.method}`);
      return;
  }
}

function handleInitialize(params: unknown): Record<string, unknown> {
  const clientVersion =
    typeof params === "object" && params
      ? (params as { protocolVersion?: string }).protocolVersion
      : undefined;
  const protocolVersion = SUPPORTED_VERSIONS.has(clientVersion ?? "")
    ? clientVersion
    : PROTOCOL_VERSION;

  return {
    protocolVersion,
    capabilities: {
      tools: { listChanged: false },
    },
    serverInfo: {
      name: "qcs-mcp",
      version: "0.1.0",
    },
  };
}

function handleToolCall(id: number | string | null, params: unknown): void {
  if (!params || typeof params !== "object") {
    sendError(id, -32602, "Invalid params.");
    return;
  }

  const { name, arguments: args } = params as ToolCallParams;
  if (!name) {
    sendError(id, -32602, "Tool name is required.");
    return;
  }

  runTool(name, args ?? {})
    .then((result) => {
      sendResult(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(result),
          },
        ],
        structuredContent: result,
        isError: false,
      });
    })
    .catch((error) => {
      sendResult(id, {
        content: [
          {
            type: "text",
            text: `Error: ${stringifyError(error)}`,
          },
        ],
        isError: true,
      });
    });
}

async function runTool(
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  switch (name) {
    case "qcs.add":
      return await toolAdd(args);
    case "qcs.search":
      return toolSearch(args);
    case "qcs.get":
      return await toolGet(args);
    case "qcs.embed":
      return await toolEmbed(args);
    case "qcs.status":
      return toolStatus();
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function toolAdd(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const paths = Array.isArray(args.paths)
    ? args.paths.filter((value) => typeof value === "string")
    : [];
  if (paths.length === 0) {
    throw new Error("paths is required.");
  }

  const changedOnly = Boolean(args.changedOnly);
  const prune =
    typeof args.prune === "boolean" ? args.prune : changedOnly ? true : undefined;

  return await indexPaths(paths, process.cwd(), {
    changedOnly,
    prune,
  });
}

function toolSearch(args: Record<string, unknown>): Record<string, unknown> {
  const query = typeof args.query === "string" ? args.query : "";
  if (!query) {
    throw new Error("query is required.");
  }

  const type = typeof args.type === "string" ? args.type : undefined;
  const types = Array.isArray(args.types)
    ? args.types.filter((value) => typeof value === "string")
    : undefined;
  const limit =
    typeof args.limit === "number" && args.limit > 0
      ? Math.floor(args.limit)
      : undefined;
  const order = normalizeOrder(args.order);
  const includeMethods =
    typeof args.include_methods === "boolean" ? args.include_methods : true;
  const includeSnippet =
    typeof args.include_snippet === "boolean" ? args.include_snippet : true;
  const snippetTokens =
    typeof args.snippet_tokens === "number" && args.snippet_tokens > 0
      ? Math.floor(args.snippet_tokens)
      : undefined;

  const results = searchSymbols(query, {
    type,
    types,
    limit,
    order,
    includeMethods,
    includeSnippet,
    snippetTokens,
  });

  return {
    query,
    type: type ?? null,
    types: types ?? null,
    order: order ?? "score",
    limit: limit ?? 25,
    include_methods: includeMethods,
    include_snippet: includeSnippet,
    results,
  };
}

async function toolGet(
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const symbol = typeof args.symbol === "string" ? args.symbol : "";
  if (!symbol) {
    throw new Error("symbol is required.");
  }

  const type = typeof args.type === "string" ? args.type : undefined;
  const filePath =
    typeof args.file_path === "string" ? args.file_path : undefined;
  const limit =
    typeof args.limit === "number" && args.limit > 0
      ? Math.floor(args.limit)
      : undefined;
  const includeContent =
    typeof args.include_content === "boolean"
      ? args.include_content
      : true;
  const includeComments =
    typeof args.include_comments === "boolean"
      ? args.include_comments
      : true;

  const results = await getSymbols(symbol, {
    type,
    filePath,
    limit,
    includeContent,
    includeComments,
  });

  return {
    symbol,
    type: type ?? null,
    file_path: filePath ?? null,
    include_content: includeContent,
    include_comments: includeComments,
    limit: limit ?? 20,
    results,
  };
}

async function toolEmbed(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  return await embedIndex({
    provider: toStringOrUndefined(args.provider),
    model: toStringOrUndefined(args.model),
    dimension: toNumberOrUndefined(args.dimension),
    dryRun: Boolean(args.dryRun),
    limit: toNumberOrUndefined(args.limit),
    batchSize: toNumberOrUndefined(args.batchSize),
  });
}

function toolStatus(): Record<string, unknown> {
  return getStatus();
}

function normalizeOrder(value: unknown): SearchOrder | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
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
      return undefined;
  }
}

function toNumberOrUndefined(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined;
  }
  return value;
}

function toStringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function stringifyError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function sendResult(id: number | string | null, result: unknown): void {
  const response: JsonRpcResponse = {
    jsonrpc: "2.0",
    id,
    result,
  };
  send(response);
}

function sendError(id: number | string | null, code: number, message: string): void {
  const response: JsonRpcResponse = {
    jsonrpc: "2.0",
    id,
    error: { code, message },
  };
  send(response);
}

function send(response: JsonRpcResponse): void {
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
