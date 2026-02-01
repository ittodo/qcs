export type SymbolType =
  | "class"
  | "method"
  | "function"
  | "type"
  | "interface"
  | "property"
  | "field"
  | "event"
  | "indexer"
  | "record";

export type LanguageId =
  | "csharp"
  | "typescript"
  | "python"
  | "rust"
  | "go"
  | "cpp"
  | "c";

export type SymbolRecord = {
  filePath: string;
  symbolName: string;
  symbolType: SymbolType;
  language: LanguageId;
  signature: string;
  docstring: string | null;
  startLine: number;
  endLine: number;
  parentSymbol: string | null;
  content: string;
  contentHash: string;
};

export type FileEntry = {
  absPath: string;
  relPath: string;
  language: LanguageId;
};
