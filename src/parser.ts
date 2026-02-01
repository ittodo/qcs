import { Parser, Language, type SyntaxNode } from "web-tree-sitter";
import { createRequire } from "node:module";
import type { LanguageId, SymbolType } from "./types";

const require = createRequire(import.meta.url);
const coreWasmPath = require.resolve("web-tree-sitter/web-tree-sitter.wasm");
const languageWasmPaths = {
  typescript: require.resolve("tree-sitter-typescript/tree-sitter-typescript.wasm"),
  tsx: require.resolve("tree-sitter-typescript/tree-sitter-tsx.wasm"),
  python: require.resolve("tree-sitter-python/tree-sitter-python.wasm"),
  csharp: require.resolve("tree-sitter-c-sharp/tree-sitter-c_sharp.wasm"),
  rust: require.resolve("tree-sitter-rust/tree-sitter-rust.wasm"),
  go: require.resolve("tree-sitter-go/tree-sitter-go.wasm"),
  cpp: require.resolve("tree-sitter-cpp/tree-sitter-cpp.wasm"),
  c: require.resolve("tree-sitter-c/tree-sitter-c.wasm"),
} as const;

type ParsedSymbol = {
  symbolName: string;
  symbolType: SymbolType;
  language: LanguageId;
  signature: string;
  docstring: string | null;
  startLine: number;
  endLine: number;
  parentSymbol: string | null;
  content: string;
};

let initPromise: Promise<void> | null = null;
const languageCache = new Map<string, Promise<Language>>();
const parserCache = new Map<string, Promise<Parser>>();

export async function extractSymbols(
  source: string,
  languageId: LanguageId,
  filePath: string,
  modulePrefix?: string | null
): Promise<ParsedSymbol[]> {
  const parser = await getParser(languageId, filePath);
  const tree = parser.parse(source);
  if (!tree) {
    return [];
  }
  const lines = source.split(/\r?\n/);
  const prefix = modulePrefix ?? null;

  switch (languageId) {
    case "typescript":
      return extractTypeScriptSymbols(source, lines, tree.rootNode, prefix);
    case "python":
      return extractPythonSymbols(source, lines, tree.rootNode, prefix);
    case "csharp":
      return extractCSharpSymbols(source, lines, tree.rootNode);
    case "rust":
      return extractRustSymbols(source, lines, tree.rootNode, prefix);
    case "go":
      return extractGoSymbols(source, lines, tree.rootNode, prefix);
    case "cpp":
      return extractCppSymbols(source, lines, tree.rootNode, prefix);
    case "c":
      return extractCSymbols(source, lines, tree.rootNode, prefix);
    default:
      return [];
  }
}

async function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = Parser.init({
      locateFile: () => coreWasmPath,
    });
  }
  await initPromise;
}

async function getParser(languageId: LanguageId, filePath: string): Promise<Parser> {
  const key =
    languageId === "typescript" && filePath.toLowerCase().endsWith(".tsx")
      ? "tsx"
      : languageId;

  const cached = parserCache.get(key);
  if (cached) {
    return cached;
  }

  const parserPromise = (async () => {
    await ensureInitialized();
    const language = await loadLanguage(key);
    const parser = new Parser();
    parser.setLanguage(language);
    return parser;
  })();

  parserCache.set(key, parserPromise);
  return parserPromise;
}

async function loadLanguage(key: string): Promise<Language> {
  const cached = languageCache.get(key);
  if (cached) {
    return cached;
  }

  const wasmPath =
    key === "tsx"
      ? languageWasmPaths.tsx
      : key === "typescript"
      ? languageWasmPaths.typescript
      : key === "python"
      ? languageWasmPaths.python
      : key === "rust"
      ? languageWasmPaths.rust
      : key === "go"
      ? languageWasmPaths.go
      : key === "cpp"
      ? languageWasmPaths.cpp
      : key === "c"
      ? languageWasmPaths.c
      : languageWasmPaths.csharp;

  const languagePromise = Language.load(wasmPath);
  languageCache.set(key, languagePromise);
  return languagePromise;
}

function extractTypeScriptSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode,
  modulePrefix: string | null
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];

  const walk = (
    current: SyntaxNode,
    parentType: string | null,
    namespacePrefix: string | null
  ): void => {
    switch (current.type) {
      case "namespace_declaration":
      case "module_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const combined = combinePrefix(namespacePrefix, name);
          for (const child of current.namedChildren) {
            walk(child, parentType, combined);
          }
          return;
        }
        break;
      }
      case "class_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "class",
            "typescript",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "interface_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "interface",
            "typescript",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "type_alias_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "typescript",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "enum_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "typescript",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      case "function_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "function",
            "typescript",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      case "method_definition": {
        if (!parentType || current.parent?.type !== "class_body") {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "method",
              "typescript",
              parentType
            )
          );
        }
        break;
      }
      case "public_field_definition": {
        if (!parentType || current.parent?.type !== "class_body") {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "typescript",
              parentType
            )
          );
        }
        break;
      }
      case "property_signature": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "property",
              "typescript",
              parentType
            )
          );
        }
        break;
      }
      case "index_signature": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source) ?? "index";
        symbols.push(
          buildSymbol(
            source,
            lines,
            current,
            name,
            "indexer",
            "typescript",
            parentType
          )
        );
        break;
      }
      case "method_signature":
      case "abstract_method_signature": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "method",
              "typescript",
              parentType
            )
          );
        }
        break;
      }
      case "variable_declarator": {
        const name = nodeName(current, source);
        const value = current.childForFieldName("value");
        if (name && value && isFunctionLike(value)) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "function",
            "typescript",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType, namespacePrefix);
    }
  };

  walk(node, null, null);
  return symbols;
}

function extractPythonSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode,
  modulePrefix: string | null
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];

  const walk = (current: SyntaxNode, parentType: string | null): void => {
    switch (current.type) {
      case "class_definition": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "class",
            "python",
            null
          );
          const qualified = qualifyName(modulePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent);
          }
          return;
        }
        break;
      }
      case "function_definition": {
        const name = nodeName(current, source);
        if (name) {
          const isClassMember =
            parentType !== null && isPythonClassScopeNode(current);
          const symbolType = isClassMember ? "method" : "function";
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            symbolType,
            "python",
            isClassMember ? parentType : null
          );
          if (!isClassMember) {
            const qualified = qualifyName(modulePrefix, name);
            symbol.symbolName = qualified;
            symbol.parentSymbol = null;
          }
          symbols.push(symbol);
        }
        break;
      }
      case "assignment":
      case "augmented_assignment": {
        if (parentType === null || !isPythonClassScopeNode(current)) {
          break;
        }
        const names = collectPythonAssignmentNames(current, source);
        for (const name of names) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "python",
              parentType
            )
          );
        }
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType);
    }
  };

  walk(node, null);
  return symbols;
}

function extractCSharpSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];

  const walk = (
    current: SyntaxNode,
    parentType: string | null,
    namespacePrefix: string | null
  ): void => {
    switch (current.type) {
      case "namespace_declaration":
      case "file_scoped_namespace_declaration": {
        const name = nodeName(current, source);
        const combined = combinePrefix(namespacePrefix, name);
        for (const child of current.namedChildren) {
          walk(child, parentType, combined);
        }
        return;
      }
      case "class_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "class",
            "csharp",
            null
          );
          const qualified = qualifyName(namespacePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "record_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "record",
            "csharp",
            null
          );
          const qualified = qualifyName(namespacePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "interface_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "interface",
            "csharp",
            null
          );
          const qualified = qualifyName(namespacePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "struct_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "csharp",
            null
          );
          const qualified = qualifyName(namespacePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "enum_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "csharp",
            null
          );
          const qualified = qualifyName(namespacePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      case "method_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbolType = parentType ? "method" : "function";
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              symbolType,
              "csharp",
              parentType
            )
          );
        }
        break;
      }
      case "indexer_declaration": {
        if (!parentType) {
          break;
        }
        symbols.push(
          buildSymbol(
            source,
            lines,
            current,
            "this[]",
            "indexer",
            "csharp",
            parentType
          )
        );
        break;
      }
      case "event_declaration": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "event",
              "csharp",
              parentType
            )
          );
        }
        break;
      }
      case "property_declaration": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "property",
              "csharp",
              parentType
            )
          );
        }
        break;
      }
      case "field_declaration": {
        if (!parentType) {
          break;
        }
        const names = collectCSharpFieldNames(current, source);
        for (const name of names) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "csharp",
              parentType
            )
          );
        }
        break;
      }
      case "event_field_declaration": {
        if (!parentType) {
          break;
        }
        const names = collectCSharpFieldNames(current, source);
        for (const name of names) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "event",
              "csharp",
              parentType
            )
          );
        }
        break;
      }
      case "constructor_declaration": {
        if (!parentType) {
          break;
        }
        const name = "constructor";
        symbols.push(
          buildSymbol(
            source,
            lines,
            current,
            name,
            "method",
            "csharp",
            parentType
          )
        );
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType, namespacePrefix);
    }
  };

  walk(node, null, null);
  return symbols;
}

function extractRustSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode,
  modulePrefix: string | null
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];

  const walk = (
    current: SyntaxNode,
    parentType: string | null,
    namespacePrefix: string | null
  ): void => {
    switch (current.type) {
      case "mod_item": {
        const name = nodeName(current, source);
        const combined = combinePrefix(namespacePrefix, name);
        for (const child of current.namedChildren) {
          walk(child, parentType, combined);
        }
        return;
      }
      case "struct_item":
      case "enum_item":
      case "type_item": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "rust",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "trait_item": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "interface",
            "rust",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "impl_item": {
        const implTarget = extractRustImplTarget(
          current,
          source,
          modulePrefix,
          namespacePrefix
        );
        if (implTarget) {
          for (const child of current.namedChildren) {
            walk(child, implTarget, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "function_item": {
        const name = nodeName(current, source);
        if (name) {
          const symbolType = parentType ? "method" : "function";
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            symbolType,
            "rust",
            parentType
          );
          if (!parentType) {
            const qualified = qualifyName(
              combinePrefix(modulePrefix, namespacePrefix),
              name
            );
            symbol.symbolName = qualified;
            symbol.parentSymbol = null;
          }
          symbols.push(symbol);
        }
        break;
      }
      case "function_signature_item": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "method",
              "rust",
              parentType
            )
          );
        }
        break;
      }
      case "field_declaration": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "rust",
              parentType
            )
          );
        }
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType, namespacePrefix);
    }
  };

  walk(node, null, null);
  return symbols;
}

function extractGoSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode,
  modulePrefix: string | null
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];
  const packageName = findGoPackageName(node, source);
  const prefix = mergeGoPrefix(modulePrefix, packageName);

  const walk = (current: SyntaxNode, parentType: string | null): void => {
    switch (current.type) {
      case "type_spec": {
        const name = nodeName(current, source);
        if (name) {
          const typeNode = current.childForFieldName("type");
          const symbolType =
            typeNode && typeNode.type === "interface_type" ? "interface" : "type";
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            symbolType,
            "go",
            null
          );
          const qualified = qualifyName(prefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          if (typeNode) {
            for (const child of typeNode.namedChildren) {
              walk(child, nextParent);
            }
          }
          return;
        }
        break;
      }
      case "function_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "function",
            "go",
            null
          );
          const qualified = qualifyName(prefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      case "method_declaration": {
        const name = nodeName(current, source);
        if (name) {
          const parent = extractGoReceiverType(current, source, prefix);
          if (parent) {
            symbols.push(
              buildSymbol(
                source,
                lines,
                current,
                name,
                "method",
                "go",
                parent
              )
            );
          }
        }
        break;
      }
      case "method_elem": {
        if (!parentType) {
          break;
        }
        const name = nodeName(current, source);
        if (name) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "method",
              "go",
              parentType
            )
          );
        }
        break;
      }
      case "field_declaration": {
        if (!parentType) {
          break;
        }
        const names = collectGoFieldNames(current, source);
        for (const name of names) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "go",
              parentType
            )
          );
        }
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType);
    }
  };

  walk(node, null);
  return symbols;
}

function extractCppSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode,
  modulePrefix: string | null
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];

  const walk = (
    current: SyntaxNode,
    parentType: string | null,
    namespacePrefix: string | null
  ): void => {
    switch (current.type) {
      case "namespace_definition": {
        const raw = nodeName(current, source);
        const name = raw ? raw.replace(/::/g, ".") : null;
        const combined = combinePrefix(namespacePrefix, name);
        for (const child of current.namedChildren) {
          walk(child, parentType, combined);
        }
        return;
      }
      case "class_specifier": {
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "class",
            "cpp",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "struct_specifier":
      case "enum_specifier":
      case "union_specifier": {
        if (current.parent?.type === "type_definition") {
          if (parentType) {
            for (const child of current.namedChildren) {
              walk(child, parentType, namespacePrefix);
            }
          }
          return;
        }
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "cpp",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            name
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent, namespacePrefix);
          }
          return;
        }
        break;
      }
      case "type_definition": {
        const alias = extractCTypedefAlias(current, source);
        if (alias) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            alias,
            "type",
            "cpp",
            null
          );
          const qualified = qualifyName(
            combinePrefix(modulePrefix, namespacePrefix),
            alias
          );
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);

          const nextParent = qualified;
          for (const child of current.namedChildren) {
            if (
              child.type === "struct_specifier" ||
              child.type === "union_specifier" ||
              child.type === "enum_specifier"
            ) {
              walk(child, nextParent, namespacePrefix);
            }
          }
        }
        return;
      }
      case "function_definition": {
        const declarator = current.childForFieldName("declarator");
        if (parentType && declarator) {
          const name = findDirectName(declarator, source, [
            "field_identifier",
            "identifier",
            "destructor_name",
            "operator_name",
          ]);
          if (name) {
            symbols.push(
              buildSymbol(
                source,
                lines,
                current,
                name,
                "method",
                "cpp",
                parentType
              )
            );
          }
          break;
        }
        const info = extractCppDeclaratorInfo(declarator, source);
        if (info) {
          const symbolType = info.parent ? "method" : "function";
          const symbol = buildSymbol(
            source,
            lines,
            current,
            info.name,
            symbolType,
            "cpp",
            info.parent
          );
          if (!info.parent) {
            const qualified = qualifyName(
              combinePrefix(modulePrefix, namespacePrefix),
              info.name
            );
            symbol.symbolName = qualified;
            symbol.parentSymbol = null;
          }
          symbols.push(symbol);
        }
        break;
      }
      case "declaration": {
        const declarator = current.namedChildren.find(
          (child) => child.type === "function_declarator"
        );
        const info = extractCppDeclaratorInfo(declarator, source);
        if (info) {
          const symbolType = info.parent ? "method" : "function";
          const symbol = buildSymbol(
            source,
            lines,
            current,
            info.name,
            symbolType,
            "cpp",
            info.parent
          );
          if (!info.parent) {
            const qualified = qualifyName(
              combinePrefix(modulePrefix, namespacePrefix),
              info.name
            );
            symbol.symbolName = qualified;
            symbol.parentSymbol = null;
          }
          symbols.push(symbol);
        }
        break;
      }
      case "field_declaration": {
        if (!parentType) {
          break;
        }
        const methodName = extractCppMethodNameFromField(current, source);
        if (methodName) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              methodName,
              "method",
              "cpp",
              parentType
            )
          );
          break;
        }
        const names = collectCppFieldNames(current, source);
        for (const name of names) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "cpp",
              parentType
            )
          );
        }
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType, namespacePrefix);
    }
  };

  walk(node, null, null);
  return symbols;
}

function extractCSymbols(
  source: string,
  lines: string[],
  node: SyntaxNode,
  modulePrefix: string | null
): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];

  const walk = (current: SyntaxNode, parentType: string | null): void => {
    switch (current.type) {
      case "type_definition": {
        const alias = extractCTypedefAlias(current, source);
        if (alias) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            alias,
            "type",
            "c",
            null
          );
          const qualified = qualifyName(modulePrefix, alias);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);

          const nextParent = qualified;
          for (const child of current.namedChildren) {
            if (
              child.type === "struct_specifier" ||
              child.type === "union_specifier" ||
              child.type === "enum_specifier"
            ) {
              walk(child, nextParent);
            }
          }
        }
        return;
      }
      case "struct_specifier":
      case "union_specifier":
      case "enum_specifier": {
        if (current.parent?.type === "type_definition") {
          if (parentType) {
            for (const child of current.namedChildren) {
              walk(child, parentType);
            }
          }
          return;
        }
        const name = nodeName(current, source);
        if (name) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            name,
            "type",
            "c",
            null
          );
          const qualified = qualifyName(modulePrefix, name);
          symbol.symbolName = qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
          const nextParent = qualified;
          for (const child of current.namedChildren) {
            walk(child, nextParent);
          }
          return;
        }
        break;
      }
      case "function_definition": {
        const declarator = current.childForFieldName("declarator");
        const info = extractCDeclaratorInfo(
          declarator,
          source,
          modulePrefix
        );
        if (info) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            info.name,
            "function",
            "c",
            null
          );
          symbol.symbolName = info.qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      case "declaration": {
        const declarator = current.namedChildren.find(
          (child) => child.type === "function_declarator"
        );
        const info = extractCDeclaratorInfo(
          declarator,
          source,
          modulePrefix
        );
        if (info) {
          const symbol = buildSymbol(
            source,
            lines,
            current,
            info.name,
            "function",
            "c",
            null
          );
          symbol.symbolName = info.qualified;
          symbol.parentSymbol = null;
          symbols.push(symbol);
        }
        break;
      }
      case "field_declaration": {
        if (!parentType) {
          break;
        }
        const names = collectCppFieldNames(current, source);
        for (const name of names) {
          symbols.push(
            buildSymbol(
              source,
              lines,
              current,
              name,
              "field",
              "c",
              parentType
            )
          );
        }
        break;
      }
      default:
        break;
    }

    for (const child of current.namedChildren) {
      walk(child, parentType);
    }
  };

  walk(node, null);
  return symbols;
}

function buildSymbol(
  source: string,
  lines: string[],
  node: SyntaxNode,
  name: string,
  symbolType: SymbolType,
  language: LanguageId,
  parentSymbol: string | null
): ParsedSymbol {
  const content = source.slice(node.startIndex, node.endIndex);
  const signature = extractSignature(content);
  const docstring =
    language === "python"
      ? extractPythonDocstring(node, source) ??
        extractLeadingComment(lines, node.startPosition.row, language)
      : extractLeadingComment(lines, node.startPosition.row, language);
  const symbolName = parentSymbol ? `${parentSymbol}.${name}` : name;

  return {
    symbolName,
    symbolType,
    language,
    signature,
    docstring,
    startLine: node.startPosition.row + 1,
    endLine: node.endPosition.row + 1,
    parentSymbol,
    content,
  };
}

function nodeName(node: SyntaxNode, source: string): string | null {
  const nameNode = node.childForFieldName("name");
  if (!nameNode) {
    return null;
  }
  return source.slice(nameNode.startIndex, nameNode.endIndex);
}

function qualifyName(prefix: string | null, name: string): string {
  if (!prefix) {
    return name;
  }
  return `${prefix}.${name}`;
}

function combinePrefix(prefix: string | null, next: string | null): string | null {
  if (!next) {
    return prefix;
  }
  if (!prefix) {
    return next;
  }
  if (next.startsWith(prefix + ".")) {
    return next;
  }
  return `${prefix}.${next}`;
}

function isPythonClassScopeNode(node: SyntaxNode): boolean {
  let current: SyntaxNode | null = node.parent;
  while (current) {
    if (current.type === "function_definition" || current.type === "lambda") {
      return false;
    }
    if (current.type === "class_definition") {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function collectPythonAssignmentNames(
  node: SyntaxNode,
  source: string
): string[] {
  const left = node.childForFieldName("left");
  if (!left) {
    return [];
  }

  const names = new Set<string>();

  const visit = (current: SyntaxNode): void => {
    if (current.type === "identifier") {
      names.add(source.slice(current.startIndex, current.endIndex));
      return;
    }
    if (current.type === "attribute" || current.type === "subscript") {
      return;
    }
    for (const child of current.namedChildren) {
      visit(child);
    }
  };

  visit(left);
  return Array.from(names);
}

function collectCSharpFieldNames(node: SyntaxNode, source: string): string[] {
  const names: string[] = [];

  const visit = (current: SyntaxNode): void => {
    if (current.type === "variable_declarator") {
      const name = nodeName(current, source);
      if (name) {
        names.push(name);
      }
    }
    for (const child of current.namedChildren) {
      visit(child);
    }
  };

  visit(node);
  return names;
}

function isFunctionLike(node: SyntaxNode): boolean {
  return (
    node.type === "arrow_function" ||
    node.type === "function" ||
    node.type === "function_expression" ||
    node.type === "generator_function"
  );
}

function extractSignature(content: string): string {
  const line = content.split(/\r?\n/, 1)[0] ?? "";
  return line.trim();
}

type CommentStyle = {
  linePrefixes: string[];
  block: boolean;
};

const COMMENT_STYLES: Record<LanguageId, CommentStyle> = {
  typescript: { linePrefixes: ["///", "//"], block: true },
  csharp: { linePrefixes: ["///", "//"], block: true },
  python: { linePrefixes: ["#"], block: false },
  rust: { linePrefixes: ["///", "//!", "//"], block: true },
  go: { linePrefixes: ["//"], block: true },
  cpp: { linePrefixes: ["///", "//"], block: true },
  c: { linePrefixes: ["//"], block: true },
};

function extractLeadingComment(
  lines: string[],
  startLine: number,
  language: LanguageId
): string | null {
  const style = COMMENT_STYLES[language];
  const collected: string[] = [];
  let idx = startLine - 1;
  let inBlock = false;

  while (idx >= 0) {
    const rawLine = lines[idx] ?? "";
    const line = rawLine.trim();
    if (line.length === 0) {
      break;
    }

    if (inBlock) {
      collected.push(stripBlockComment(line));
      if (line.includes("/*")) {
        inBlock = false;
      }
      idx -= 1;
      continue;
    }

    const lineComment = stripLineComment(line, style.linePrefixes);
    if (lineComment !== null) {
      collected.push(lineComment);
      idx -= 1;
      continue;
    }

    if (style.block && isBlockCommentLine(line)) {
      inBlock = !line.includes("/*");
      collected.push(stripBlockComment(line));
      if (line.includes("/*")) {
        inBlock = false;
      }
      idx -= 1;
      continue;
    }

    break;
  }

  if (collected.length === 0) {
    return null;
  }

  const text = collected.reverse().join("\n").trim();
  return text.length > 0 ? text : null;
}

function stripLineComment(line: string, prefixes: string[]): string | null {
  for (const prefix of prefixes) {
    if (line.startsWith(prefix)) {
      return line.slice(prefix.length).trim();
    }
  }
  return null;
}

function isBlockCommentLine(line: string): boolean {
  return line.startsWith("/*") || line.startsWith("*") || line.startsWith("*/");
}

function stripBlockComment(line: string): string {
  return line
    .replace(/^\/\*+/, "")
    .replace(/^\*+/, "")
    .replace(/\*\/$/, "")
    .trim();
}

function extractPythonDocstring(
  node: SyntaxNode,
  source: string
): string | null {
  const body = node.childForFieldName("body");
  if (!body) {
    return null;
  }
  const first = body.namedChildren[0];
  if (!first || first.type !== "expression_statement") {
    return null;
  }
  const stringNode = first.namedChildren[0];
  if (!stringNode) {
    return null;
  }
  if (stringNode.type !== "string" && stringNode.type !== "string_literal") {
    return null;
  }
  const raw = source.slice(stringNode.startIndex, stringNode.endIndex).trim();
  return stripPythonQuotes(raw);
}

function stripPythonQuotes(value: string): string | null {
  const text = value.trim();
  const tripleDouble = text.startsWith('"""') && text.endsWith('"""');
  const tripleSingle = text.startsWith("'''") && text.endsWith("'''");
  if (tripleDouble || tripleSingle) {
    const inner = text.slice(3, -3).trim();
    return inner.length > 0 ? inner : null;
  }
  const single = text.startsWith("'") && text.endsWith("'");
  const double = text.startsWith("\"") && text.endsWith("\"");
  if (single || double) {
    const inner = text.slice(1, -1).trim();
    return inner.length > 0 ? inner : null;
  }
  return text.length > 0 ? text : null;
}

function extractRustImplTarget(
  node: SyntaxNode,
  source: string,
  modulePrefix: string | null,
  namespacePrefix: string | null
): string | null {
  const typeNode = node.childForFieldName("type");
  if (!typeNode) {
    return null;
  }
  const raw = source.slice(typeNode.startIndex, typeNode.endIndex);
  const normalized = normalizeRustTypeText(raw);
  if (!normalized) {
    return null;
  }
  const basePrefix = raw.includes("::")
    ? null
    : combinePrefix(modulePrefix, namespacePrefix);
  return combinePrefix(basePrefix, normalized) ?? normalized;
}

function normalizeRustTypeText(text: string): string | null {
  let value = text.trim();
  if (!value) {
    return null;
  }
  value = value.replace(/^&\s*(mut\s*)?/, "");
  value = value.replace(/^mut\s+/, "");
  value = value.replace(/\bimpl\s+/g, "");
  value = value.replace(/\bdyn\s+/g, "");
  value = value.replace(/<[^>]*>/g, "");
  value = value.replace(/\s+/g, "");
  value = value.replace(/::/g, ".");
  return value.length > 0 ? value : null;
}

function findGoPackageName(node: SyntaxNode, source: string): string | null {
  const stack: SyntaxNode[] = [node];
  while (stack.length > 0) {
    const current = stack.shift();
    if (!current) {
      continue;
    }
    if (current.type === "package_clause") {
      const pkg = current.namedChildren.find(
        (child) => child.type === "package_identifier"
      );
      if (pkg) {
        return source.slice(pkg.startIndex, pkg.endIndex);
      }
    }
    for (const child of current.namedChildren) {
      stack.push(child);
    }
  }
  return null;
}

function mergeGoPrefix(
  modulePrefix: string | null,
  packageName: string | null
): string | null {
  if (!packageName) {
    return modulePrefix ?? null;
  }
  if (!modulePrefix) {
    return packageName;
  }
  if (
    modulePrefix === packageName ||
    modulePrefix.endsWith(`.${packageName}`)
  ) {
    return modulePrefix;
  }
  return `${modulePrefix}.${packageName}`;
}

function extractGoReceiverType(
  node: SyntaxNode,
  source: string,
  prefix: string | null
): string | null {
  const receiver = node.childForFieldName("receiver");
  if (!receiver) {
    return null;
  }
  const param = receiver.namedChildren.find(
    (child) => child.type === "parameter_declaration"
  );
  if (!param) {
    return null;
  }
  const typeNode = param.childForFieldName("type");
  if (!typeNode) {
    return null;
  }
  const typeName = extractGoTypeName(typeNode, source);
  if (!typeName) {
    return null;
  }
  if (typeName.includes(".")) {
    return typeName;
  }
  return combinePrefix(prefix, typeName) ?? typeName;
}

function extractGoTypeName(node: SyntaxNode, source: string): string | null {
  const qualified = findFirstNodeOfType(node, "qualified_type");
  if (qualified) {
    return source.slice(qualified.startIndex, qualified.endIndex);
  }
  const typeId = findLastNodeOfType(node, "type_identifier");
  if (typeId) {
    return source.slice(typeId.startIndex, typeId.endIndex);
  }
  const fallback = findLastNodeOfType(node, "identifier");
  if (fallback) {
    return source.slice(fallback.startIndex, fallback.endIndex);
  }
  return null;
}

function collectGoFieldNames(node: SyntaxNode, source: string): string[] {
  const names: string[] = [];
  for (const child of node.namedChildren) {
    if (child.type === "field_identifier") {
      names.push(source.slice(child.startIndex, child.endIndex));
    }
  }
  return names;
}

function extractCppDeclaratorInfo(
  node: SyntaxNode | null,
  source: string
): { name: string; parent: string | null } | null {
  if (!node) {
    return null;
  }
  const directQualified = node.namedChildren.find(
    (child) => child.type === "qualified_identifier"
  );
  if (directQualified) {
    const full = source.slice(
      directQualified.startIndex,
      directQualified.endIndex
    );
    const parts = full.split("::").filter((part) => part.length > 0);
    if (parts.length === 0) {
      return null;
    }
    const name = parts.pop() ?? "";
    if (parts.length === 0) {
      return { name, parent: null };
    }
    return { name, parent: parts.join(".") };
  }

  const name = findDirectName(node, source, [
    "field_identifier",
    "identifier",
    "destructor_name",
    "operator_name",
  ]);
  if (!name) {
    return null;
  }
  return { name, parent: null };
}

function extractCppMethodNameFromField(
  node: SyntaxNode,
  source: string
): string | null {
  const declarator = node.namedChildren.find(
    (child) => child.type === "function_declarator"
  );
  if (!declarator) {
    return null;
  }
  return (
    findDirectName(declarator, source, [
      "field_identifier",
      "identifier",
      "destructor_name",
      "operator_name",
    ]) ?? null
  );
}

function collectCppFieldNames(node: SyntaxNode, source: string): string[] {
  const names: string[] = [];
  const stack: SyntaxNode[] = [node];
  while (stack.length > 0) {
    const current = stack.shift();
    if (!current) {
      continue;
    }
    if (current.type === "field_identifier") {
      names.push(source.slice(current.startIndex, current.endIndex));
    }
    for (const child of current.namedChildren) {
      stack.push(child);
    }
  }
  return names;
}

function extractCTypedefAlias(
  node: SyntaxNode,
  source: string
): string | null {
  const typeIds = node.namedChildren.filter(
    (child) => child.type === "type_identifier"
  );
  if (typeIds.length === 0) {
    return null;
  }
  const alias = typeIds[typeIds.length - 1];
  return source.slice(alias.startIndex, alias.endIndex);
}

function extractCDeclaratorInfo(
  node: SyntaxNode | null,
  source: string,
  modulePrefix: string | null
): { name: string; qualified: string } | null {
  if (!node) {
    return null;
  }
  const name = findDirectName(node, source, ["identifier"]);
  if (!name) {
    return null;
  }
  const qualified = qualifyName(modulePrefix, name);
  return { name, qualified };
}

function findDirectName(
  node: SyntaxNode,
  source: string,
  types: string[]
): string | null {
  for (const child of node.namedChildren) {
    if (types.includes(child.type)) {
      return source.slice(child.startIndex, child.endIndex);
    }
  }
  return null;
}

function findFirstNodeOfType(
  node: SyntaxNode,
  targetType: string
): SyntaxNode | null {
  const stack: SyntaxNode[] = [node];
  while (stack.length > 0) {
    const current = stack.shift();
    if (!current) {
      continue;
    }
    if (current.type === targetType) {
      return current;
    }
    for (const child of current.namedChildren) {
      stack.push(child);
    }
  }
  return null;
}

function findLastNodeOfType(
  node: SyntaxNode,
  targetType: string
): SyntaxNode | null {
  let match: SyntaxNode | null = null;
  const stack: SyntaxNode[] = [node];
  while (stack.length > 0) {
    const current = stack.shift();
    if (!current) {
      continue;
    }
    if (current.type === targetType) {
      match = current;
    }
    for (const child of current.namedChildren) {
      stack.push(child);
    }
  }
  return match;
}
