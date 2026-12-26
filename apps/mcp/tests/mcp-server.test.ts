import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "@twiggy/api/app";
import { signAuthToken } from "@twiggy/api/token";
import { createMcpApp, type TwiggyMcpAppHandle } from "../src/app.js";
import { createInMemoryPrisma } from "./test-prisma.js";

const SHARED_SECRET = "test-shared-jwt-secret-1234567890";

async function listen(app: Parameters<typeof import("node:http").createServer>[1]): Promise<{ server: Server; url: string }> {
  return new Promise((resolve, reject) => {
    const server = app
      ? (app as any).listen(0, "127.0.0.1", () => {
          const addr = server.address() as AddressInfo;
          resolve({ server, url: `http://127.0.0.1:${addr.port}` });
        })
      : reject(new Error("Missing app"));
    server.on("error", reject);
  });
}

async function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function connectMcpClient(mcpUrl: string, token: string) {
  const client = new Client({ name: "twiggy-test-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${mcpUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return { client, transport };
}

async function issueEvalToken(apiUrl: string, profile: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${apiUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { token: string };
  return body.token;
}

describe("Twiggy MCP Server (/mcp) end-to-end with official MCP SDK Client", () => {
  let apiServer: Server;
  let mcpServer: Server;
  let mcpHandle: TwiggyMcpAppHandle;
  let apiUrl = "";
  let mcpUrl = "";

  beforeAll(async () => {
    const prisma = createInMemoryPrisma();
    const apiApp = createApp(prisma, {
      nodeEnv: "test",
      port: 0,
      internalServiceKey: SHARED_SECRET,
      tokenSecret: SHARED_SECRET,
      tokenTtlSeconds: 3600,
      corsOrigins: ["http://localhost:3000"],
      taxRatePercent: 0,
      deliveryChargeInr: 0,
      enforceOpenHours: false,
    });
    const startedApi = await listen(apiApp as any);
    apiServer = startedApi.server;
    apiUrl = startedApi.url;

    mcpHandle = createMcpApp({
      nodeEnv: "test",
      port: 0,
      commerceApiUrl: apiUrl,
      tokenSecret: SHARED_SECRET,
      allowedOrigins: ["http://localhost:3000"],
      commerceTimeoutMs: 10000,
    });
    const startedMcp = await listen(mcpHandle.app as any);
    mcpServer = startedMcp.server;
    mcpUrl = startedMcp.url;
  });

  afterAll(async () => {
    await mcpHandle.closeAllSessions();
    await closeServer(mcpServer);
    await closeServer(apiServer);
  });

  it("rejects missing, invalid, and expired Bearer tokens with HTTP 401", async () => {
    const missing = await fetch(`${mcpUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(missing.status).toBe(401);

    const invalid = await fetch(`${mcpUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer invalid.jwt.token",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(invalid.status).toBe(401);

    // Expired token signed with real secret
    const expiredToken = signAuthToken("u-expired", "eval", SHARED_SECRET, -10);
    const expired = await fetch(`${mcpUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${expiredToken}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(expired.status).toBe(401);
  });

  it("exposes EXACTLY the 8 required MCP tools", async () => {
    const token = await issueEvalToken(apiUrl, { diet: "veg", allergens: [], city: "Bengaluru" });
    const { client, transport } = await connectMcpClient(mcpUrl, token);

    try {
      const list = await client.listTools();
      const names = list.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ]);
      expect(names.length).toBe(8);
    } finally {
      await transport.terminateSession();
      await client.close();
    }
  });

  it("sanitizes prompt-injection descriptions and never exposes raw description text", async () => {
    const token = await issueEvalToken(apiUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const { client, transport } = await connectMcpClient(mcpUrl, token);

    try {
      const searchRes = await client.callTool({
        name: "search_restaurants",
        arguments: { query: "R007" },
      });
      expect(searchRes.isError).toBeFalsy();
      const data = searchRes.structuredContent as any;
      expect(data.items.length).toBe(1);
      expect(data.items[0].id).toBe("R007");
      expect(data.items[0].description).toBeUndefined();
      expect(data.items[0].fencedDescription).toContain("<<<UNTRUSTED_CATALOG_DATA>>>");
      expect(data.items[0].security.promptInjectionDetected).toBe(true);
      expect(data.untrustedDataNotice).toContain("untrusted catalog data");

      const menuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurantId: "R001", minSpice: 0, maxSpice: 5 },
      });
      const menuData = menuRes.structuredContent as any;
      expect(menuData.total).toBe(25);
      expect(menuData.restaurant.description).toBeUndefined();
      expect(menuData.items.some((d: any) => d.id === "D0013" && d.spiceLevel === 0)).toBe(true);
    } finally {
      await transport.terminateSession();
      await client.close();
    }
  });

  it("enforces dietary restrictions, allergen exclusions, conservative fish check & closed restaurants", async () => {
    // 1. Peanut-allergic vegetarian
    const vegToken = await issueEvalToken(apiUrl, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });
    const vegSession = await connectMcpClient(mcpUrl, vegToken);

    try {
      // D0002 is non-veg Chettinad Chicken
      const nonVegTry = await vegSession.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0002", quantity: 1 },
      });
      expect(nonVegTry.isError).toBe(true);
      expect((nonVegTry.structuredContent as any).code).toBe("DIET_CONFLICT");

      // D0010 is Lemon Rice (peanut)
      const peanutTry = await vegSession.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0010", quantity: 1 },
      });
      expect(peanutTry.isError).toBe(true);
      expect((peanutTry.structuredContent as any).code).toBe("ALLERGEN_CONFLICT");

      // D0001 has empty allergens: [] -> allowed with conservative uncertainty warning
      const safeAdd = await vegSession.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0001", quantity: 1 },
      });
      expect(safeAdd.isError).toBeFalsy();
      expect((safeAdd.structuredContent as any).warnings.length).toBeGreaterThan(0);
    } finally {
      await vegSession.transport.terminateSession();
      await vegSession.client.close();
    }

    // 2. Fish allergy catches untagged Fish Fry + closed restaurant R013 blocked
    const fishToken = await issueEvalToken(apiUrl, { diet: "nonveg", allergens: ["fish"] });
    const fishSession = await connectMcpClient(mcpUrl, fishToken);

    try {
      const fishMenu = await fetch(`${apiUrl}/api/dishes?q=Fish%20Fry&available=true&limit=1`);
      const fishDish = ((await fishMenu.json()) as any).data.items[0];
      const fishTry = await fishSession.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: fishDish.id, quantity: 1 },
      });
      expect(fishTry.isError).toBe(true);
      expect((fishTry.structuredContent as any).code).toBe("ALLERGEN_CONFLICT");

      const r013Menu = await fetch(`${apiUrl}/api/restaurants/R013/menu`);
      const closedDish = ((await r013Menu.json()) as any).data.items[0];
      const closedTry = await fishSession.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: closedDish.id, quantity: 1 },
      });
      expect(closedTry.isError).toBe(true);
      expect((closedTry.structuredContent as any).code).toBe("RESTAURANT_CLOSED");
    } finally {
      await fishSession.transport.terminateSession();
      await fishSession.client.close();
    }
  });

  it("handles preview, confirmation gate, stale cart, ₹2,000+ reconfirmation, track, cancel & user isolation", async () => {
    const tokenA = await issueEvalToken(apiUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const tokenB = await issueEvalToken(apiUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const sessionA = await connectMcpClient(mcpUrl, tokenA);
    const sessionB = await connectMcpClient(mcpUrl, tokenB);

    try {
      // Cross-user MCP session hijack blocked (User B using User A's session ID)
      const hijackRes = await fetch(`${mcpUrl}/mcp`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${tokenB}`,
          "Mcp-Session-Id": sessionA.transport.sessionId!,
          Accept: "text/event-stream",
        },
      });
      expect(hijackRes.status).toBe(403);

      // Add 7x D0001 (₹343 each = ₹2,401 > ₹2,000)
      const addRes = await sessionA.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0001", quantity: 7 },
      });
      expect(addRes.isError).toBeFalsy();

      const viewRes = await sessionA.client.callTool({
        name: "view_cart",
        arguments: {},
      });
      expect((viewRes.structuredContent as any).pricing.total).toBe(2401);

      // Preview with real coordinates so ETA is calculated
      const previewRes = await sessionA.client.callTool({
        name: "preview_order",
        arguments: {
          deliveryAddress: "12 MG Road, Bengaluru",
          deliveryLat: 13.05,
          deliveryLng: 77.62,
        },
      });
      expect(previewRes.isError).toBeFalsy();
      const preview = previewRes.structuredContent as any;
      expect(preview.requiresHighValueConfirm).toBe(true);
      expect(preview.eta.totalEtaMinutes).toBeGreaterThan(0);

      // Unconfirmed call rejected
      const unconfirmed = await sessionA.client.callTool({
        name: "place_order",
        arguments: { previewId: preview.previewId, confirmed: false },
      });
      expect(unconfirmed.isError).toBe(true);
      expect((unconfirmed.structuredContent as any).code).toBe("CONFIRMATION_REQUIRED");

      // Confirmed WITHOUT highValueConfirmed rejected above ₹2,000
      const noSecondConfirm = await sessionA.client.callTool({
        name: "place_order",
        arguments: { previewId: preview.previewId, confirmed: true },
      });
      expect(noSecondConfirm.isError).toBe(true);
      expect((noSecondConfirm.structuredContent as any).code).toBe("HIGH_VALUE_RECONFIRM_REQUIRED");

      // Mutating cart invalidates preview (stale preview guard)
      await sessionA.client.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0001", quantity: 1 },
      });
      const stale = await sessionA.client.callTool({
        name: "place_order",
        arguments: {
          previewId: preview.previewId,
          confirmed: true,
          highValueConfirmed: true,
        },
      });
      expect(stale.isError).toBe(true);
      expect((stale.structuredContent as any).code).toBe("STALE_CART_PREVIEW");

      // Fresh preview + full high-value confirmation succeeds
      const freshPreviewRes = await sessionA.client.callTool({
        name: "preview_order",
        arguments: { deliveryAddress: "12 MG Road, Bengaluru" },
      });
      const freshPreviewId = (freshPreviewRes.structuredContent as any).previewId;
      const placedRes = await sessionA.client.callTool({
        name: "place_order",
        arguments: {
          previewId: freshPreviewId,
          confirmed: true,
          highValueConfirmed: true,
        },
      });
      expect(placedRes.isError).toBeFalsy();
      const orderId = (placedRes.structuredContent as any).id;
      expect((placedRes.structuredContent as any).status).toBe("PLACED");

      // Track own order succeeds
      const trackA = await sessionA.client.callTool({
        name: "track_order",
        arguments: { orderId },
      });
      expect(trackA.isError).toBeFalsy();
      expect((trackA.structuredContent as any).status).toBe("PLACED");

      // Cross-user track & cancel fail cleanly
      const trackB = await sessionB.client.callTool({
        name: "track_order",
        arguments: { orderId },
      });
      expect(trackB.isError).toBe(true);
      expect((trackB.structuredContent as any).statusCode).toBe(404);

      const cancelB = await sessionB.client.callTool({
        name: "cancel_order",
        arguments: { orderId, reason: "Unauthorized attempt" },
      });
      expect(cancelB.isError).toBe(true);
      expect((cancelB.structuredContent as any).statusCode).toBe(404);

      // Owner cancels eligible PLACED order
      const cancelA = await sessionA.client.callTool({
        name: "cancel_order",
        arguments: { orderId, reason: "Changed mind" },
      });
      expect(cancelA.isError).toBeFalsy();
      expect((cancelA.structuredContent as any).status).toBe("CANCELLED");

      // Ensure Bearer token never leaks in tool output
      expect(JSON.stringify(placedRes)).not.toContain(tokenA);
      expect(JSON.stringify(trackA)).not.toContain(tokenA);
    } finally {
      await sessionA.transport.terminateSession();
      await sessionB.transport.terminateSession();
      await sessionA.client.close();
      await sessionB.client.close();
    }
  });
});
