import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as registerPost } from "../src/app/api/auth/register/route";
import { POST as loginPost } from "../src/app/api/auth/login/route";
import { POST as logoutPost } from "../src/app/api/auth/logout/route";

describe("Customer BFF auth routes (/api/auth/register, login, logout)", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("sets HttpOnly twiggy_session cookie on register and never exposes JWT to browser JS", async () => {
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            token: "secret.jwt.token",
            user: { id: "u_1", name: "Aarav", phone: "9876543210", email: "a@b.com" },
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    ) as typeof fetch;

    const req = new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Aarav",
        phone: "9876543210",
        password: "StrongPassword123",
        address: "12 MG Road, Bengaluru",
        city: "Bengaluru",
      }),
    });

    const res = await registerPost(req);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: { user: { id: string }; token?: string } };
    expect(body.data.user.id).toBe("u_1");
    expect(body.data.token).toBeUndefined();

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("twiggy_session=secret.jwt.token");
    expect(setCookie.toLowerCase()).toContain("httponly");
  });

  it("sets HttpOnly twiggy_session cookie on login and clears it on logout", async () => {
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            token: "login.jwt.token",
            user: { id: "u_1", name: "Aarav", phone: "9876543210", email: "a@b.com" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    ) as typeof fetch;

    const loginReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "9876543210", password: "StrongPassword123" }),
    });

    const loginRes = await loginPost(loginReq);
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as { data: { token?: string } };
    expect(loginBody.data.token).toBeUndefined();
    expect(loginRes.headers.get("set-cookie")).toContain("twiggy_session=login.jwt.token");

    const logoutRes = await logoutPost();
    expect(logoutRes.status).toBe(200);
    const logoutCookie = logoutRes.headers.get("set-cookie") ?? "";
    expect(logoutCookie).toContain("twiggy_session=");
    expect(logoutCookie.toLowerCase()).toContain("max-age=0");
  });
});
