export interface McpAuthContext {
  userId: string;
  kind: "eval" | "demo" | "user";
  /** Held strictly in memory for forwarding to Commerce API — never logged or returned. */
  token: string;
}

declare global {
  namespace Express {
    interface Request {
      mcpAuth?: McpAuthContext;
    }
  }
}

export {};
