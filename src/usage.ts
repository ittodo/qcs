export function usageText(): string {
  return [
    "qcs - Quick Code Search",
    "",
    "Usage:",
    "  qcs add <path> [more paths] [--changed] [--prune|--no-prune]",
    "  qcs embed [--provider <name>] [--model <name>] [--dry-run]",
    "  qcs search <query> [--type <symbolType[,symbolType...]>] [--types <symbolType,...>] [--json] [--limit <n>] [--order score|path|symbol] [--methods] [--snippet] [--snippet-tokens <n>]",
    "  qcs get <symbol> [--type <symbolType>] [--file <path>] [--json] [--limit <n>] [--no-content] [--no-comments]",
    "  qcs mcp",
    "  qcs status",
    "",
    "Examples:",
    "  qcs add .",
    "  qcs add src/**/*.cs",
    "  qcs search \"order validation\"",
    "  qcs search \"IPaymentGateway\" --type interface",
    "  qcs search \"User.name\" --type property",
    "  qcs search \"User\" --type class,interface --snippet",
    "  qcs search \"Store.this\" --type indexer",
    "  qcs search \"indexPaths\" --json --limit 5 --order path",
    "  qcs get \"src.indexer.indexPaths\"",
    "  qcs embed --provider mock --dim 128"
  ].join("\n");
}
