# Discussion Notes (2026-02-01)

## Goal
- Build a local code search engine that helps AI agents retrieve minimal, precise context to reduce token usage.

## Agent Principles (AGENT.md)
- Symbol-level context is the default (avoid full files).
- Staged context expansion: summary first, then full content only if needed.
- Precision-first search; recall can be improved in later expansion steps.
- Results must be traceable (path + line range + content hash).
- Local-first and deterministic outputs.

## Change Detection (planned)
- Incremental indexing based on mtime + content_hash.
- Remove deleted/moved symbols from index.
- Full reindexing is a last resort.

## AI Usage Pattern
- AI runs search, selects a small set of symbols, then expands only required content.
- JSON/structured output is a future target to automate this flow.

## Embedding Pipeline (implemented stub)
- content_vectors table added; schema version 2.
- Embedding provider interface with default disabled provider.
- mock provider creates deterministic fake vectors for pipeline testing (no semantic quality).
- Real embedding providers (e.g., Ollama or remote APIs) can be added later; not required now.

## Decision
- Keep mock embedding for now; proceed with other implementations next.
## Implementation Notes (2026-02-01)
- Added incremental indexing options: `qcs add --changed` with optional `--prune`.
- Added `file_index_state` to track mtime/size/content_hash for change detection.
- Added search JSON output via `qcs search --json`.
- Added search options: `--limit` and `--order` (score|path|symbol), including JSON output fields.
- Added Rust/Go parsing: structs/types/interfaces, methods, and fields with FQN prefixes.
- Added comment parsing for Rust/Go and field type extraction for Rust/Go in `qcs get`.
- Added C/C++ parsing: namespaces, types, functions, methods, and fields (C treated as a subset of C++).
- Added `.h` heuristic detection to choose C vs C++ based on content (C++ keywords => C++ parser).
- Improved search ranking (weighted BM25), added snippets, and allowed multi-type filters in search.
- Tuned search defaults: stronger symbol-name weighting and longer snippet window.
- Added `qcs mcp` command, setup script, and README instructions for MCP client config.

## MCP Server (2026-02-01)
- Added stdio MCP server at `src/mcp/server.ts`.
- Tools: qcs.add, qcs.search, qcs.embed, qcs.status.
- JSON-RPC over newline-delimited JSON.
- Run with: `bun run src/mcp/server.ts` or `bun run mcp`.
- Added `qcs.get` for symbol-level content fetch (CLI + MCP).
- Enhanced `qcs.get` to include leading/trailing comments, data types for fields/properties, method lists for classes, and line spans.
- Switched symbol names to fully-qualified form (module/namespace + class + member). `qcs.get` still supports suffix fallback for convenience.
- Added `qcs.config.json` with `moduleRoots` to control module/FQN prefixes (default strips `src`).
- Search results now include parent_symbol, language, and optional methods list (JSON/MCP).
