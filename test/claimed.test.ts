import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/env";

const ORIGIN = "https://clink.test";
const E = env as unknown as Env;

async function call(path: string, json?: unknown, envOverride: Partial<Env> = {}): Promise<Response> {
  const headers = new Headers({ Origin: ORIGIN });
  if (json !== undefined) headers.set("Content-Type", "application/json");
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: json === undefined ? "GET" : "POST",
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
    }),
    { ...E, ...envOverride },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

describe("once claimed", () => {
  beforeAll(async () => {
    await E.BRIDGE.getByName("state").putCredential({
      id: "existing",
      publicKey: "AAAA",
      counter: 0,
      name: "Owner's phone",
      createdAt: Date.now(),
    });
  });

  it("the setup code no longer registers a passkey", async () => {
    const res = await call("/auth/register/options", { setupCode: "correct-horse-battery-staple" });
    expect(res.status).toBe(403);
  });

  it("state says passkeys exist", async () => {
    const body = await (await call("/auth/state")).json<{ hasPasskeys: boolean }>();
    expect(body.hasPasskeys).toBe(true);
  });

  it("RESET_PASSKEYS wipes passkeys so setup works again, once per value", async () => {
    const reset = { RESET_PASSKEYS: "reset-1" };
    const res = await call("/auth/register/options", { setupCode: "correct-horse-battery-staple" }, reset);
    expect(res.status).toBe(200);
    expect(await E.BRIDGE.getByName("state").listCredentials()).toEqual([]);

    // The same reset value does nothing the second time.
    await E.BRIDGE.getByName("state").putCredential({
      id: "again",
      publicKey: "AAAA",
      counter: 0,
      name: "New phone",
      createdAt: Date.now(),
    });
    await call("/auth/state", undefined, reset);
    expect((await E.BRIDGE.getByName("state").listCredentials()).length).toBe(1);
  });

  it("the only passkey cannot be deleted", async () => {
    expect(await E.BRIDGE.getByName("state").deleteCredential("again")).toBe(false);
  });
});
