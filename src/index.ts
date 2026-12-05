import { Hono } from "hono";
import {
  applyPendingReset,
  authState,
  currentSession,
  deletePasskey,
  listPasskeys,
  loginOptions,
  loginVerify,
  logout,
  registerOptions,
  registerVerify,
} from "./auth";
import type { Tier } from "./bridge";
import type { Env } from "./env";

export { Bridge } from "./bridge";


const app = new Hono<{ Bindings: Env }>();

// ------------------------------------------------------------ every request
app.use("*", async (c, next) => {
  await applyPendingReset(c.env);
  const url = new URL(c.req.url);
  const method = c.req.method;
  const isUpgrade = c.req.header("Upgrade")?.toLowerCase() === "websocket";
  // Cookies are SameSite=Strict, and on top of that anything that changes
  // state or opens a live stream must come from this site's own pages.
  if (method !== "GET" && method !== "HEAD" || isUpgrade) {
    if (c.req.header("Origin") !== url.origin) {
      return c.json({ ok: false, error: "Cross-site request refused." }, 403);
    }
  }
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
  c.header("Strict-Transport-Security", "max-age=31536000");
});

// --------------------------------------------------------------------- auth
app.get("/auth/state", authState);
app.post("/auth/register/options", registerOptions);
app.post("/auth/register/verify", registerVerify);
app.post("/auth/login/options", loginOptions);
app.post("/auth/login/verify", loginVerify);
app.post("/auth/logout", logout);

// Everything below needs a signed-in owner.
app.use("/auth/passkeys/*", requireSession);
app.use("/auth/passkeys", requireSession);
app.use("/api/*", requireSession);

app.get("/auth/passkeys", listPasskeys);
app.delete("/auth/passkeys/:id", deletePasskey);

async function requireSession(c: Parameters<typeof authState>[0], next: () => Promise<void>) {
  if (!(await currentSession(c))) return c.json({ ok: false, error: "Sign in first." }, 401);
  await next();
}

// ------------------------------------------------------------------- bridge
/** Bridge size from INSTANCE_TYPE: lite (the default) or basic. */
function bridgeTier(env: Env): Tier {
  return env.INSTANCE_TYPE === "basic" ? "basic" : "lite";
}

function bridgeFor(env: Env) {
  return env.BRIDGE.getByName(bridgeTier(env));
}

/** Pass a request to the bridge container, without the viewer's cookies. */
function forward(c: Parameters<typeof authState>[0]): Promise<Response> {
  const req = new Request(c.req.raw);
  req.headers.delete("Cookie");
  req.headers.set("X-Clink-Tier", bridgeTier(c.env));
  return bridgeFor(c.env).fetch(req);
}

/**
 * Camera list and thumbnails: answer from the cache while the bridge sleeps,
 * so opening the dashboard costs nothing. ?fresh=1 wakes it.
 */
async function cachedOrForward(c: Parameters<typeof authState>[0], cacheKey: string) {
  const state = c.env.BRIDGE.getByName("state");
  const fresh = c.req.query("fresh") === "1";
  if (!fresh && !(await bridgeFor(c.env).isRunning())) {
    const hit = await state.getCache(cacheKey);
    if (hit) {
      return new Response(hit.body, {
        headers: { "Content-Type": hit.type, "X-Clink-Cached-At": String(hit.at) },
      });
    }
  }
  const res = await forward(c);
  if (res.ok) {
    const body = await res.arrayBuffer();
    const type = res.headers.get("Content-Type") ?? "application/octet-stream";
    c.executionCtx.waitUntil(state.putCache(cacheKey, body, type));
    return new Response(body, { status: res.status, headers: { "Content-Type": type } });
  }
  return res;
}

app.get("/api/status", async (c) => {
  return c.json({ ok: true, size: bridgeTier(c.env), bridgeRunning: await bridgeFor(c.env).isRunning() });
});

app.get("/api/cameras", (c) => cachedOrForward(c, "cameras"));
app.get("/api/cameras/:id/thumbnail", (c) => cachedOrForward(c, `thumb:${c.req.param("id")}`));

/** Put the bridge to sleep now instead of waiting for IDLE_MINUTES. */
app.post("/api/bridge/sleep", async (c) => {
  // Both sizes, in case INSTANCE_TYPE changed while one was awake.
  await Promise.all((["lite", "basic"] as const).map((t) => c.env.BRIDGE.getByName(t).stop()));
  return c.json({ ok: true });
});

// Belt and braces: never pass on a path that could be read as leaving /api
// (encoded slashes, backslashes or dot segments). URL parsing already stops
// these reaching the bridge's internal routes; this makes it explicit.
app.use("/api/*", async (c, next) => {
  const raw = new URL(c.req.url).pathname;
  if (/%2f|%5c|\\|(^|\/)\.\.?(\/|$)|%2e/i.test(raw)) return c.json({ ok: false, error: "Not found." }, 404);
  await next();
});

// Everything else under /api goes to the bridge (cameras, settings, systems,
// Blink account linking, live view).
app.all("/api/*", (c) => forward(c));

app.all("/auth/*", (c) => c.json({ ok: false, error: "Not found." }, 404));

export default app;
