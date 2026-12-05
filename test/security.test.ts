import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/env";

const ORIGIN = "https://clink.test";

async function call(
  path: string,
  init: RequestInit & { json?: unknown; origin?: string | null; cookie?: string; envOverride?: Partial<Env> } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const method = init.method ?? (init.json !== undefined ? "POST" : "GET");
  if (init.origin !== null && (method !== "GET" || headers.get("Upgrade"))) headers.set("Origin", init.origin ?? ORIGIN);
  if (init.cookie) headers.set("Cookie", init.cookie);
  let body = init.body;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set("Content-Type", "application/json");
  }
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers, body }),
    { ...(env as unknown as Env), ...init.envOverride },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

describe("camera routes are closed without a session", () => {
  for (const path of [
    "/api/cameras",
    "/api/cameras/1/thumbnail",
    "/api/cameras/1/settings",
    "/api/systems",
    "/api/blink",
    "/api/status",
    "/api/bridge/sleep",
    "/api/anything/else",
  ]) {
    it(`GET ${path} → 401`, async () => {
      expect((await call(path)).status).toBe(401);
    });
  }

  it("a made-up session cookie is refused", async () => {
    const res = await call("/api/cameras", { cookie: "__Host-clink_session=forged" });
    expect(res.status).toBe(401);
  });

  it("the live WebSocket needs a session", async () => {
    const res = await call("/api/live/1", { headers: { Upgrade: "websocket" } });
    expect(res.status).toBe(401);
  });

  it("passkey management needs a session", async () => {
    expect((await call("/auth/passkeys")).status).toBe(401);
    expect((await call("/auth/passkeys/x", { method: "DELETE" })).status).toBe(401);
  });
});

describe("cross-site requests are refused", () => {
  it("POST without an Origin", async () => {
    const res = await call("/auth/register/options", { json: {}, origin: null });
    expect(res.status).toBe(403);
  });

  it("POST from another site", async () => {
    const res = await call("/auth/login/options", { json: {}, origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("WebSocket from another site, even before the session check", async () => {
    const res = await call("/api/live/1", { headers: { Upgrade: "websocket" }, origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });
});

describe("first passkey needs the setup code", () => {
  it("reports state without leaking anything", async () => {
    const res = await call("/auth/state");
    expect(await res.json()).toEqual({ ok: true, signedIn: false, hasPasskeys: false, setupConfigured: true });
  });

  it("wrong code → 401, and no challenge is issued", async () => {
    const res = await call("/auth/register/options", { json: { setupCode: "nope" } });
    expect(res.status).toBe(401);
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("right code → registration options", async () => {
    const res = await call("/auth/register/options", { json: { setupCode: "correct-horse-battery-staple" } });
    expect(res.status).toBe(200);
    const body = await res.json<{ options: { challenge: string; rp: { id: string } } }>();
    expect(body.options.rp.id).toBe("clink.test");
    expect(res.headers.get("Set-Cookie")).toContain("__Host-clink_challenge=");
    expect(res.headers.get("Set-Cookie")).toContain("HttpOnly");
  });

  it("no setup code configured → setup is impossible", async () => {
    const res = await call("/auth/register/options", {
      json: { setupCode: "" },
      envOverride: { SETUP_CODE: undefined },
    });
    expect(res.status).toBe(409);
  });

  it("a short setup code is not accepted as configured", async () => {
    const res = await call("/auth/register/options", {
      json: { setupCode: "short" },
      envOverride: { SETUP_CODE: "short" },
    });
    expect(res.status).toBe(409);
  });

  it("verify without a challenge cookie is rejected", async () => {
    const res = await call("/auth/register/verify", { json: { response: { id: "x" } } });
    expect(res.status).toBe(400);
  });

  it("wrong codes are rate limited", async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await call("/auth/register/options", { json: { setupCode: `guess-${i}` } })).status;
    }
    expect(last).toBe(429);
    // Even the right code is refused while locked.
    const res = await call("/auth/register/options", { json: { setupCode: "correct-horse-battery-staple" } });
    expect(res.status).toBe(429);
  });
});

describe("sign-in", () => {
  it("login options never reveal registered credentials", async () => {
    const res = await call("/auth/login/options", { json: {} });
    const body = await res.json<{ options: { allowCredentials?: unknown[] } }>();
    expect(body.options.allowCredentials ?? []).toEqual([]);
  });

  it("an unknown passkey cannot sign in", async () => {
    const opts = await call("/auth/login/options", { json: {} });
    const cookie = opts.headers.get("Set-Cookie")!.split(";")[0];
    const res = await call("/auth/login/verify", { json: { response: { id: "unknown" } }, cookie });
    expect(res.status).toBe(401);
  });
});

describe("paths that try to leave /api are refused", () => {
  for (const path of ["/api/..%2finternal/session", "/api/%2E%2E%2Finternal/session", "/api/x%5c..%5cinternal"]) {
    it(path, async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}${path}`), env as unknown as Env, createExecutionContext());
      expect(res.status).not.toBe(200);
    });
  }
});
