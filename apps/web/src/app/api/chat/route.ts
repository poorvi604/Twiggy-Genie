import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getAiProvider } from "@/lib/ai/provider";
import type { ChatMemory, OrchestratorEvent } from "@/lib/ai/types";
import { parseChatRequestBody, type ValidatedChatBody } from "@/lib/chat-request";
import { withMcpClient } from "@/lib/mcp-client";
import { SESSION_COOKIE_NAME, getOrCreateSession } from "@/lib/session";
import { getWebEnv } from "@/lib/env";

export async function POST(req: Request) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    console.warn("[chat] Invalid JSON request body");
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Invalid JSON chat request body" } },
      { status: 400 }
    );
  }

  let body: ValidatedChatBody;
  try {
    body = parseChatRequestBody(raw);
  } catch (error) {
    if (error instanceof ZodError) {
      const safeIssues = error.issues.map((issue) => ({
        code: issue.code,
        path: issue.path.join(".") || "root",
      }));
      console.warn("[chat] Zod validation failed:", JSON.stringify(safeIssues));
    } else {
      console.warn("[chat] Unexpected request validation error");
    }
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid chat request payload" } },
      { status: 400 }
    );
  }

  let session: Awaited<ReturnType<typeof getOrCreateSession>>;
  try {
    session = await getOrCreateSession();
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: error instanceof Error ? error.message : "Failed to establish user session",
        },
      },
      { status: 502 }
    );
  }

  const encoder = new TextEncoder();
  const provider = getAiProvider();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: OrchestratorEvent | { type: "done" }) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        await withMcpClient(session.token, async (callMcpTool, mcpSession) => {
          await provider.runTurn({
            messages: body.messages,
            user: session.user,
            memory: body.memory as ChatMemory,
            callMcpTool,
            listMcpTools: mcpSession.listTools,
            emit: send,
          });
        });
      } catch (error) {
        send({
          type: "error",
          message:
            error instanceof Error
              ? error.message
              : "Failed to communicate with Twiggy MCP Server",
        });
      } finally {
        send({ type: "done" });
        controller.close();
      }
    },
  });

  const headers = new Headers({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });

  if (session.isNew) {
    const { nodeEnv } = getWebEnv();
    const secureAttr = nodeEnv === "production" ? "; Secure" : "";
    headers.set(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(session.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secureAttr}`
    );
  }

  return new Response(stream, { status: 200, headers });
}
