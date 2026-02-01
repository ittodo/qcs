import { addCommand } from "./commands/add";
import { embedCommand } from "./commands/embed";
import { getCommand } from "./commands/get";
import { mcpCommand } from "./commands/mcp";
import { searchCommand } from "./commands/search";
import { statusCommand } from "./commands/status";
import { usageText } from "./usage";

const args = process.argv.slice(2);

if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
  console.log(usageText());
  process.exit(0);
}

const [command, ...rest] = args;

switch (command) {
  case "add":
    await addCommand(rest);
    break;
  case "embed":
    await embedCommand(rest);
    break;
  case "search":
    await searchCommand(rest);
    break;
  case "get":
    await getCommand(rest);
    break;
  case "status":
    await statusCommand(rest);
    break;
  case "mcp":
    await mcpCommand();
    break;
  case "help":
    console.log(usageText());
    break;
  case "--version":
  case "-v":
    console.log("qcs 0.1.0");
    break;
  default:
    console.error(`Unknown command: ${command}`);
    console.log(usageText());
    process.exit(1);
}
