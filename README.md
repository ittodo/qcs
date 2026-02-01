# QCS - Quick Code Search

Local, symbol-aware code search for AI agents. QCS builds a structured index of
functions, classes, and types to return precise results with minimal context.

## Features
- Tree-sitter parsing for symbol-level indexing
- SQLite FTS5 search (BM25) with snippets
- Incremental indexing with change detection
- Optional embeddings pipeline (mock provider available)
- MCP server for agent integration

## Supported Languages
TypeScript, Python, C#, Rust, Go, C, C++

## Quick Start
```bash
bun install
bun run src/cli.ts add .
bun run src/cli.ts search "order validation"
bun run src/cli.ts get "src.indexer.indexPaths"
```

## Notes
- Configure module prefixes in `qcs.config.json` (default strips `src`).
- Embeddings are optional; search works without them.

## Acknowledgements
Inspired by QMD (MIT License): `https://github.com/tobi/qmd`
