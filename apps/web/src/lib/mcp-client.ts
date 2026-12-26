import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getWebEnv } from "./env";

export interface McpToolCallResult {
  ok: boolean;
  text: string;
  structuredContent?: Record<string, unknown>;
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpClientSession {
  listTools: () => Promise<McpToolDefinition[]>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<McpToolCallResult>;
}

/**
 * Runs an isolated authenticated Streamable HTTP MCP session against
 * Twiggy MCP Server (`/mcp`), using the caller's server-side Bearer token.
 * The token never leaves the Next.js server.
 */
export async function withMcpClient<T>(
  token: string,
  fn: (
    callTool: (name: string, args: Record<string, unknown>) => Promise<McpToolCallResult>,
    session: McpClientSession
  ) => Promise<T>
): Promise<T> {
  const { mcpServerUrl } = getWebEnv();
  const client = new Client({
    name: "twiggy-genie-web",
    version: "0.1.0",
  });

  const transport = new StreamableHTTPClientTransport(new URL(mcpServerUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  await client.connect(transport);

  try {
    const listTools = async (): Promise<McpToolDefinition[]> => {
      const res = await client.listTools();
      return res.tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: (t.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,
      }));
    };

    const callTool = async (
      name: string,
      args: Record<string, unknown>
    ): Promise<McpToolCallResult> => {
      const result = await client.callTool({
        name,
        arguments: args,
      });

      const textParts = Array.isArray(result.content)
        ? result.content
            .filter((c): c is { type: "text"; text: string } => c.type === "text" && typeof c.text === "string")
            .map((c) => c.text)
        : [];

      const structured =
        result.structuredContent && typeof result.structuredContent === "object"
          ? (result.structuredContent as Record<string, unknown>)
          : undefined;

      return {
        ok: !result.isError,
        text: textParts.join("\n"),
        structuredContent: structured,
      };
    };

    return await fn(callTool, { listTools, callTool });
  } finally {
    await transport.terminateSession().catch(() => {});
    await client.close().catch(() => {});
  }
}
