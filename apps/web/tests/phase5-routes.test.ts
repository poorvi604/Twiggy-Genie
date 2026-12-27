import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { GET as getOrderDetail } from "../src/app/api/orders/[id]/route";
import { POST as reorderOrder } from "../src/app/api/orders/[id]/reorder/route";

describe("Phase 5 — Protected order detail & reorder BFF routes", () => {
  it("rejects unauthenticated requests to /api/orders/[id] and /api/orders/[id]/reorder with 401", async () => {
    const detailRes = await getOrderDetail(new Request("http://localhost:3000/api/orders/ord_1"), {
      params: Promise.resolve({ id: "ord_1" }),
    });
    expect(detailRes.status).toBe(401);

    const reorderRes = await reorderOrder(
      new Request("http://localhost:3000/api/orders/ord_1/reorder", { method: "POST" }),
      { params: Promise.resolve({ id: "ord_1" }) }
    );
    expect(reorderRes.status).toBe(401);
  });
});
