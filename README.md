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

## MCP Server
Run the MCP server:
```bash
bun run src/cli.ts mcp
```

### Claude Desktop (Windows)
Use the setup script:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-mcp.ps1 -Client claude
```

Or add this to your MCP client config:
```json
{
  "mcpServers": {
    "qcs": {
      "command": "bun",
      "args": ["run", "src/cli.ts", "mcp"],
      "cwd": "D:\\Rust\\qcs"
    }
  }
}
```
Replace the `cwd` value with your local QCS path.

### Codex / Other MCP Clients
Use the same `mcpServers` block above in your client config file. Paths vary by
client, so update the file location accordingly.

To update a custom config file with the script:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-mcp.ps1 -Client custom -ConfigPath "C:\\path\\to\\config.json"
```

## Notes
- Configure module prefixes in `qcs.config.json` (default strips `src`).
- Embeddings are optional; search works without them.

## Acknowledgements
Inspired by QMD (MIT License): `https://github.com/tobi/qmd`
