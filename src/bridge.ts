import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

export type Tier = "basic" | "lite";
export const TIERS: Tier[] = ["basic", "lite"];

const PORT = 8080;
const SESSION_SYNC_MS = 60_000;
const MAX_LOG = 100;

export interface StoredCredential {
  id: string;
  publicKey: string; // base64url
  counter: number;
  transports?: string[];
  name: string;
  createdAt: number;
  lastUsedAt?: number;
}

export interface AuthSession {
  credentialId: string;
  createdAt: number;
  expiresAt: number;
}

export interface Challenge {
  challenge: string;
  kind: "register" | "login";
  expiresAt: number;
}

export interface ColdStart {
  tier: Tier;
  at: string;
  /** start() until the bridge answers /health. */
  portReadyMs?: number;
  /** start() until the saved Blink session is restored (or found missing). */
  blinkReadyMs?: number;
  blinkState?: string;
  error?: string;
}

export interface LiveRun {
  tier: Tier;
  camera: string;
  at: string;
  /** Socket open → first video bytes (Blink relay + remux start-up). */
  firstMediaMs?: number;
  durationMs?: number;
  bytes: number;
  mbps?: number;
  /** Bridge + ffmpeg CPU over the stream, as % of one vCPU. */
  avgCpuPct?: number;
  peakRssMib?: number;
  samples: number;
}

/**
 * One class, three roles by name:
 *  - "state": passkeys, login sessions, the saved Blink session and a small
 *    cache of the camera list and thumbnails. Never starts a container.
 *  - "basic" / "lite": owns the bridge container at that instance size.
 */
export class Bridge extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private monitoring: Promise<void> | undefined;
  private lastSync = 0;
  private liveViews = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(this.idleMs()));
      this.observeExit();
    }
  }

  // ================================================================ state RPC
  async getBlinkSession(): Promise<string | null> {
    return (await this.ctx.storage.get<string>("blink:session")) ?? null;
  }

  async putBlinkSession(session: string | null): Promise<void> {
    if (session === null) await this.ctx.storage.delete("blink:session");
    else await this.ctx.storage.put("blink:session", session);
  }

  async listCredentials(): Promise<StoredCredential[]> {
    return [...(await this.ctx.storage.list<StoredCredential>({ prefix: "cred:" })).values()];
  }

  async getCredential(id: string): Promise<StoredCredential | null> {
    return (await this.ctx.storage.get<StoredCredential>(`cred:${id}`)) ?? null;
  }

  async putCredential(cred: StoredCredential): Promise<void> {
    await this.ctx.storage.put(`cred:${cred.id}`, cred);
  }

  /**
   * Register a credential only if the passkey list still has the size the
   * caller saw. Stops two people racing to claim an empty deployment.
   */
  async addCredentialIfCount(cred: StoredCredential, expectedCount: number): Promise<boolean> {
    const current = (await this.listCredentials()).length;
    if (current !== expectedCount) return false;
    await this.ctx.storage.put(`cred:${cred.id}`, cred);
    return true;
  }

  async deleteCredential(id: string): Promise<boolean> {
    const creds = await this.listCredentials();
    if (creds.length <= 1) return false; // never lock the owner out
    await this.ctx.storage.delete(`cred:${id}`);
    const sessions = await this.ctx.storage.list<AuthSession>({ prefix: "sess:" });
    const revoke = [...sessions].filter(([, s]) => s.credentialId === id).map(([k]) => k);
    if (revoke.length) await this.ctx.storage.delete(revoke);
    return true;
  }

  async putChallenge(id: string, challenge: Challenge): Promise<void> {
    await this.ctx.storage.put(`chal:${id}`, challenge);
    await this.ensureSweep();
  }

  /** One-time: a challenge can be used once, then it is gone. */
  async takeChallenge(id: string): Promise<Challenge | null> {
    const key = `chal:${id}`;
    const challenge = await this.ctx.storage.get<Challenge>(key);
    if (!challenge) return null;
    await this.ctx.storage.delete(key);
    return challenge.expiresAt > Date.now() ? challenge : null;
  }

  async putAuthSession(hash: string, session: AuthSession): Promise<void> {
    await this.ctx.storage.put(`sess:${hash}`, session);
    await this.ensureSweep();
  }

  async getAuthSession(hash: string): Promise<AuthSession | null> {
    const session = await this.ctx.storage.get<AuthSession>(`sess:${hash}`);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      await this.ctx.storage.delete(`sess:${hash}`);
      return null;
    }
    return session;
  }

  async deleteAuthSession(hash: string): Promise<void> {
    await this.ctx.storage.delete(`sess:${hash}`);
  }

  /** Failed setup-code attempts in the current hour, across all clients. */
  async setupAttempts(): Promise<number> {
    const rec = await this.ctx.storage.get<{ hour: number; count: number }>("rl:setup");
    const hour = Math.floor(Date.now() / 3_600_000);
    return rec && rec.hour === hour ? rec.count : 0;
  }

  async recordSetupFailure(): Promise<void> {
    const hour = Math.floor(Date.now() / 3_600_000);
    const count = (await this.setupAttempts()) + 1;
    await this.ctx.storage.put("rl:setup", { hour, count });
  }

  /**
   * Recovery: when the RESET_PASSKEYS secret is set to a value not seen
   * before, wipe every passkey and login session so SETUP_CODE works again.
   * Needs access to the Cloudflare account, so it is not a way in for anyone else.
   */
  async applyReset(value: string): Promise<boolean> {
    if ((await this.ctx.storage.get<string>("reset:applied")) === value) return false;
    const keys = [
      ...(await this.ctx.storage.list({ prefix: "cred:" })).keys(),
      ...(await this.ctx.storage.list({ prefix: "sess:" })).keys(),
    ];
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
    await this.ctx.storage.put("reset:applied", value);
    return true;
  }

  async getCache(key: string): Promise<{ body: ArrayBuffer; type: string; at: number } | null> {
    return (await this.ctx.storage.get(`cache:${key}`)) ?? null;
  }

  async putCache(key: string, body: ArrayBuffer, type: string): Promise<void> {
    await this.ctx.storage.put(`cache:${key}`, { body, type, at: Date.now() });
  }

  async clearCache(): Promise<void> {
    const keys = [...(await this.ctx.storage.list({ prefix: "cache:" })).keys()];
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
  }

  /** Expire challenges and sessions in the background. */
  private async ensureSweep(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + 3_600_000);
    }
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const stale: string[] = [];
    for (const [k, v] of await this.ctx.storage.list<{ expiresAt: number }>({ prefix: "chal:" })) {
      if (v.expiresAt <= now) stale.push(k);
    }
    for (const [k, v] of await this.ctx.storage.list<AuthSession>({ prefix: "sess:" })) {
      if (v.expiresAt <= now) stale.push(k);
    }
    for (let i = 0; i < stale.length; i += 128) await this.ctx.storage.delete(stale.slice(i, i + 128));
    const left = await this.ctx.storage.list({ prefix: "sess:", limit: 1 });
    if (left.size) await this.ctx.storage.setAlarm(now + 3_600_000);
  }

  // ============================================================ container RPC
  async isRunning(): Promise<boolean> {
    return Boolean(this.ctx.container?.running);
  }

  async perfLog(): Promise<{ coldStarts: ColdStart[]; liveRuns: LiveRun[] }> {
    return {
      coldStarts: [...(await this.ctx.storage.list<ColdStart>({ prefix: "ev:" })).values()],
      liveRuns: [...(await this.ctx.storage.list<LiveRun>({ prefix: "live:" })).values()],
    };
  }

  async stop(): Promise<void> {
    if (!this.ctx.container?.running) return;
    await this.syncSession(true).catch(() => undefined);
    await this.ctx.container.destroy();
  }

  /**
   * Forward an already-authenticated request to the bridge, starting the
   * container if needed. The Worker strips cookies before it gets here.
   */
  async fetch(request: Request): Promise<Response> {
    const tier = (request.headers.get("X-Clink-Tier") as Tier | null) ?? "basic";
    const url = new URL(request.url);

    this.starting ??= this.ensureStarted(tier).finally(() => {
      this.starting = undefined;
    });
    await this.starting;
    if (Date.now() - this.lastSync > SESSION_SYNC_MS) {
      this.ctx.waitUntil(this.syncSession(false).catch(() => undefined));
    }

    url.protocol = "http:";
    url.host = "bridge";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    forwarded.headers.delete("X-Clink-Tier");
    forwarded.headers.set("X-Bridge-Key", await this.key());

    const live = url.pathname.match(/^\/api\/live\/([^/]+)$/);
    if (live && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return this.relayLive(forwarded, tier, decodeURIComponent(live[1]));
    }
    const response = await this.port().fetch(forwarded);
    if (url.pathname === "/api/blink/logout" && response.ok) {
      await this.state().putBlinkSession(null);
      await this.state().clearCache();
    }
    // A new Blink link: save it now, so it survives the container sleeping.
    if (/^\/api\/blink\/(login|verify|import)$/.test(url.pathname) && response.ok) {
      this.ctx.waitUntil(this.syncSession(true).catch(() => undefined));
    }
    return response;
  }

  private idleMs(): number {
    const minutes = Number(this.env.IDLE_MINUTES ?? "3");
    return Math.max(1, Number.isFinite(minutes) ? minutes : 3) * 60_000;
  }

  private port() {
    return this.ctx.container!.getTcpPort(PORT);
  }

  private state() {
    return this.env.BRIDGE.getByName("state");
  }

  /** Changes with every deploy, so a bridge started before one gets replaced. */
  private deployVersion(): string {
    return this.env.CF_VERSION_METADATA?.id ?? "dev";
  }

  private async key(): Promise<string> {
    return (await this.ctx.storage.get<string>("bridge:key")) ?? "";
  }

  /**
   * A running container keeps the image it started with. After a deploy, swap
   * it for the new one at the next request, unless a live view is playing.
   */
  private async replaceIfOutdated(): Promise<void> {
    const container = this.ctx.container!;
    if (!container.running || this.liveViews > 0) return;
    const started = await this.ctx.storage.get<string>("bridge:version");
    if (started === this.deployVersion()) return;
    console.log(`Bridge started under deploy ${started ?? "unknown"}, now ${this.deployVersion()}; restarting it`);
    await this.syncSession(true).catch(() => undefined);
    await container.destroy();
    for (let i = 0; i < 100 && container.running; i++) await scheduler.wait(100);
  }

  private async ensureStarted(tier: Tier): Promise<void> {
    const container = this.ctx.container!;
    await this.replaceIfOutdated();
    let event: ColdStart | undefined;
    let t0 = 0;
    if (!container.running) {
      await this.ctx.storage.put("bridge:version", this.deployVersion());
      // A fresh random key per start: the bridge refuses any request without it.
      const key = crypto.randomUUID() + crypto.randomUUID();
      await this.ctx.storage.put("bridge:key", key);
      const session = (await this.state().getBlinkSession()) ?? "";
      t0 = Date.now();
      event = { tier, at: new Date(t0).toISOString() };
      container.start({
        image: container.images.base,
        instance: tier,
        enableInternet: true,
        env: {
          BRIDGE_KEY: key,
          BLINK_SESSION_JSON: session,
          MAX_LIVE_SECONDS: "285",
          LOG_LEVEL: "INFO",
        },
      });
    }
    this.observeExit();
    await container.setInactivityTimeout(this.idleMs());

    const key = await this.key();
    let lastError: unknown;
    for (let attempt = 0; attempt < 900; attempt++) {
      try {
        const res = await this.port().fetch("http://bridge/health", {
          headers: { "X-Bridge-Key": key },
          signal: AbortSignal.timeout(1000),
        });
        await res.body?.cancel();
        if (res.ok) {
          if (event) {
            event.portReadyMs = Date.now() - t0;
            await this.record("ev:", event);
            this.ctx.waitUntil(this.waitForBlink(event, t0));
          }
          return;
        }
      } catch (error) {
        lastError = error;
      }
      await scheduler.wait(100);
    }
    if (event) {
      event.error = String(lastError);
      await this.record("ev:", event);
    }
    throw new Error("The bridge did not start", { cause: lastError });
  }

  private async waitForBlink(event: ColdStart, t0: number): Promise<void> {
    const key = await this.key();
    for (let attempt = 0; attempt < 900; attempt++) {
      try {
        const res = await this.port().fetch("http://bridge/health", { headers: { "X-Bridge-Key": key } });
        const health = await res.json<{ blink?: { state?: string } }>();
        const state = health.blink?.state ?? "unknown";
        if (state !== "starting") {
          event.blinkReadyMs = Date.now() - t0;
          event.blinkState = state;
          await this.record("ev:", event);
          await this.syncSession(true);
          return;
        }
      } catch {
        /* keep polling */
      }
      await scheduler.wait(100);
    }
  }

  /** Copy a refreshed Blink session out before the container's disk is wiped. */
  private async syncSession(force: boolean): Promise<void> {
    if (!force && Date.now() - this.lastSync < SESSION_SYNC_MS) return;
    this.lastSync = Date.now();
    if (!this.ctx.container?.running) return;
    const res = await this.port().fetch("http://bridge/internal/session", {
      headers: { "X-Bridge-Key": await this.key() },
    });
    if (res.status !== 200) {
      await res.body?.cancel();
      return;
    }
    const session = await res.text();
    if ((await this.state().getBlinkSession()) !== session) await this.state().putBlinkSession(session);
  }

  async perfSample(): Promise<{ time: number; rss_mib: number; cpu_s: number } | null> {
    if (!this.ctx.container?.running) return null;
    const res = await this.port().fetch("http://bridge/internal/perf", {
      headers: { "X-Bridge-Key": await this.key() },
    });
    return res.ok ? res.json() : null;
  }

  /**
   * Relay the viewer's live WebSocket so each stream can be timed (open →
   * first video) and the container sampled while it plays.
   */
  private async relayLive(forwarded: Request, tier: Tier, camera: string): Promise<Response> {
    const t0 = Date.now();
    const upstreamRes = await this.port().fetch(forwarded);
    const upstream = upstreamRes.webSocket;
    if (!upstream) return upstreamRes;
    upstream.accept();
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();

    const run: LiveRun = { tier, camera, at: new Date(t0).toISOString(), bytes: 0, samples: 0 };
    const samples: { t: number; rss: number; cpu: number }[] = [];
    let open = true;
    this.liveViews += 1;

    const finish = async () => {
      this.liveViews = Math.max(0, this.liveViews - 1);
      run.durationMs = Date.now() - t0;
      if (samples.length > 1) {
        const a = samples[0];
        const b = samples[samples.length - 1];
        const span = (b.t - a.t) / 1000;
        if (span > 0) run.avgCpuPct = Math.round(((b.cpu - a.cpu) / span) * 1000) / 10;
      }
      run.samples = samples.length;
      run.peakRssMib = Math.round(Math.max(0, ...samples.map((s) => s.rss)));
      run.mbps = run.durationMs ? Math.round(((run.bytes * 8) / run.durationMs / 1000) * 100) / 100 : 0;
      await this.record("live:", run);
      await this.syncSession(true).catch(() => undefined);
    };
    const closeBoth = (code: number, reason: string) => {
      if (!open) return;
      open = false;
      const safe = code === 1005 || code === 1006 || code < 1000 ? 1000 : code;
      for (const ws of [server, upstream]) {
        try {
          ws.close(safe, reason);
        } catch {
          /* already closed */
        }
      }
      this.ctx.waitUntil(finish());
    };

    upstream.addEventListener("message", (e) => {
      if (typeof e.data !== "string") {
        run.firstMediaMs ??= Date.now() - t0;
        run.bytes += (e.data as ArrayBuffer).byteLength;
      }
      try {
        server.send(e.data);
      } catch {
        /* viewer went away */
      }
    });
    server.addEventListener("message", (e) => {
      try {
        upstream.send(e.data);
      } catch {
        /* bridge went away */
      }
    });
    upstream.addEventListener("close", (e) => closeBoth(e.code, e.reason));
    server.addEventListener("close", (e) => closeBoth(e.code, e.reason));
    upstream.addEventListener("error", () => closeBoth(1011, "bridge error"));
    server.addEventListener("error", () => closeBoth(1011, "viewer error"));

    this.ctx.waitUntil(
      (async () => {
        while (open) {
          const p = await this.perfSample().catch(() => null);
          if (p) samples.push({ t: p.time * 1000, rss: p.rss_mib, cpu: p.cpu_s });
          await scheduler.wait(5000);
        }
      })(),
    );

    return new Response(null, { status: 101, webSocket: client });
  }

  private async record(prefix: string, entry: { at: string }): Promise<void> {
    await this.ctx.storage.put(`${prefix}${entry.at}`, entry);
    const keys = [...(await this.ctx.storage.list({ prefix })).keys()];
    if (keys.length > MAX_LOG) await this.ctx.storage.delete(keys.slice(0, keys.length - MAX_LOG));
  }

  private observeExit(): void {
    if (this.monitoring) return;
    this.monitoring = this.ctx
      .container!.monitor()
      .then(() => console.log("Bridge container exited"))
      .catch((error: unknown) => console.error("Bridge container failed:", error))
      .finally(() => {
        this.monitoring = undefined;
      });
    this.ctx.waitUntil(this.monitoring);
  }
}
