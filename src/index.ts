import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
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
import { TIERS, type Tier } from "./bridge";
import type { Env } from "./env";

export { Bridge } from "./bridge";

const TIER_COOKIE = "__Host-clink_tier";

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
function configuredTier(env: Env): Tier {
  return env.INSTANCE_TYPE === "lite" ? "lite" : "basic";
}

function tierFor(c: Parameters<typeof authState>[0]): Tier {
  const picked = getCookie(c, TIER_COOKIE);
  return picked === "basic" || picked === "lite" ? picked : configuredTier(c.env);
}

function bridgeFor(env: Env, tier: Tier) {
  return env.BRIDGE.getByName(tier);
}

/** Pass a request to the bridge container, without the viewer's cookies. */
function forward(c: Parameters<typeof authState>[0], tier: Tier): Promise<Response> {
  const req = new Request(c.req.raw);
  req.headers.delete("Cookie");
  req.headers.set("X-Clink-Tier", tier);
  return bridgeFor(c.env, tier).fetch(req);
}

/**
 * Camera list and thumbnails: answer from the cache while the bridge sleeps,
 * so opening the dashboard costs nothing. ?fresh=1 wakes it.
 */
async function cachedOrForward(c: Parameters<typeof authState>[0], cacheKey: string) {
  const tier = tierFor(c);
  const state = c.env.BRIDGE.getByName("state");
  const fresh = c.req.query("fresh") === "1";
  if (!fresh && !(await bridgeFor(c.env, tier).isRunning())) {
    const hit = await state.getCache(cacheKey);
    if (hit) {
      return new Response(hit.body, {
        headers: { "Content-Type": hit.type, "X-Clink-Cached-At": String(hit.at) },
      });
    }
  }
  const res = await forward(c, tier);
  if (res.ok) {
    const body = await res.arrayBuffer();
    const type = res.headers.get("Content-Type") ?? "application/octet-stream";
    c.executionCtx.waitUntil(state.putCache(cacheKey, body, type));
    return new Response(body, { status: res.status, headers: { "Content-Type": type } });
  }
  return res;
}

app.get("/api/status", async (c) => {
  const tier = tierFor(c);
  return c.json({
    ok: true,
    tier,
    configuredTier: configuredTier(c.env),
    bridgeRunning: await bridgeFor(c.env, tier).isRunning(),
  });
});

app.get("/api/cameras", (c) => cachedOrForward(c, "cameras"));
app.get("/api/cameras/:id/thumbnail", (c) => cachedOrForward(c, `thumb:${c.req.param("id")}`));

// Profiling: compare instance sizes. Results come from the Durable Objects.
app.get("/api/perf", async (c) => {
  const entries = await Promise.all(
    TIERS.map(async (tier) => [tier, { running: await bridgeFor(c.env, tier).isRunning(), ...(await bridgeFor(c.env, tier).perfLog()) }] as const),
  );
  return c.json({ ok: true, tier: tierFor(c), results: Object.fromEntries(entries) });
});

app.post("/api/perf/tier", async (c) => {
  const body = await c.req.json<{ tier?: string }>().catch(() => ({}) as { tier?: string });
  if (body.tier !== "basic" && body.tier !== "lite") return c.json({ ok: false, error: "tier must be basic or lite." }, 400);
  setCookie(c, TIER_COOKIE, body.tier, { path: "/", secure: true, httpOnly: true, sameSite: "Strict", maxAge: 86400 * 30 });
  return c.json({ ok: true, tier: body.tier });
});

app.post("/api/perf/stop", async (c) => {
  const body = await c.req.json<{ tier?: string }>().catch(() => ({}) as { tier?: string });
  const tiers: Tier[] = body.tier === "basic" || body.tier === "lite" ? [body.tier] : TIERS;
  await Promise.all(tiers.map((tier) => bridgeFor(c.env, tier).stop()));
  return c.json({ ok: true, stopped: tiers });
});

// Everything else under /api goes to the bridge (cameras, settings, systems,
// Blink account linking, live view).
app.all("/api/*", (c) => forward(c, tierFor(c)));

app.all("/auth/*", (c) => c.json({ ok: false, error: "Not found." }, 404));

export default app;
