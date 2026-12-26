import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CommerceClient } from "../client/commerce-client.js";
import type { McpAuthContext } from "../types/express.d.js";
import { registerTwiggyTools } from "./tools/register-tools.js";

/**
 * Builds an isolated McpServer instance bound to one authenticated session.
 * Registers exactly the 8 required Twiggy Genie food-ordering tools.
 */
export function createTwiggyMcpServer(
  commerceClient: CommerceClient,
  getAuth: () => McpAuthContext
): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "0.1.0",
  });

  registerTwiggyTools(server, commerceClient, getAuth);
  return server;
}
