/**
 * Passkey sign-in. There are no passwords and no accounts: the deployment has
 * one owner, who registers passkeys. The first passkey needs SETUP_CODE; later
 * ones can only be added while signed in. Every camera route requires a
 * session cookie that maps to a stored, unexpired session.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AuthSession, StoredCredential } from "./bridge";
import type { Env } from "./env";

export const SESSION_COOKIE = "__Host-clink_session";
const CHALLENGE_COOKIE = "__Host-clink_challenge";
const SESSION_TTL_MS = 30 * 24 * 3_600_000;
const CHALLENGE_TTL_MS = 5 * 60_000;
const MAX_SETUP_FAILURES_PER_HOUR = 10;
const MIN_SETUP_CODE_LENGTH = 16;

type C = Context<{ Bindings: Env }>;

function state(env: Env) {
  return env.BRIDGE.getByName("state");
}

function randomToken(bytes = 32): string {
  return isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return isoBase64URL.fromBuffer(new Uint8Array(digest));
}

/** Constant-time comparison of two strings via their hashes. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  let diff = ha.length ^ hb.length;
  for (let i = 0; i < Math.min(ha.length, hb.length); i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

function rp(c: C) {
  const url = new URL(c.req.url);
  return { rpID: url.hostname, origin: url.origin };
}

function setupCodeUsable(env: Env): boolean {
  return (env.SETUP_CODE ?? "").length >= MIN_SETUP_CODE_LENGTH;
}

/** Apply a RESET_PASSKEYS change, if any. Cheap: one storage read per call. */
export async function applyPendingReset(env: Env): Promise<void> {
  if (env.RESET_PASSKEYS) await state(env).applyReset(env.RESET_PASSKEYS);
}

export async function currentSession(c: C): Promise<{ hash: string; session: AuthSession } | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const session = await state(c.env).getAuthSession(hash);
  return session ? { hash, session } : null;
}

async function startSession(c: C, credentialId: string): Promise<void> {
  const token = randomToken();
  const now = Date.now();
  await state(c.env).putAuthSession(await sha256(token), {
    credentialId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  setCookie(c, SESSION_COOKIE, token, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

async function newChallenge(c: C, challenge: string, kind: "register" | "login"): Promise<void> {
  const id = randomToken(16);
  await state(c.env).putChallenge(id, { challenge, kind, expiresAt: Date.now() + CHALLENGE_TTL_MS });
  setCookie(c, CHALLENGE_COOKIE, id, {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: CHALLENGE_TTL_MS / 1000,
  });
}

async function takeChallenge(c: C, kind: "register" | "login"): Promise<string | null> {
  const id = getCookie(c, CHALLENGE_COOKIE);
  deleteCookie(c, CHALLENGE_COOKIE, { path: "/", secure: true });
  if (!id) return null;
  const challenge = await state(c.env).takeChallenge(id);
  return challenge && challenge.kind === kind ? challenge.challenge : null;
}

function fail(c: C, status: 400 | 401 | 403 | 409 | 429, message: string) {
  return c.json({ ok: false, error: message }, status);
}

// ------------------------------------------------------------------ routes
export async function authState(c: C) {
  const creds = await state(c.env).listCredentials();
  const session = await currentSession(c);
  return c.json({
    ok: true,
    signedIn: Boolean(session),
    hasPasskeys: creds.length > 0,
    // Only meaningful before the first passkey: is setup possible at all?
    setupConfigured: setupCodeUsable(c.env),
  });
}

export async function registerOptions(c: C) {
  const creds = await state(c.env).listCredentials();
  const signedIn = await currentSession(c);
  if (creds.length > 0 && !signedIn) {
    return fail(c, 403, "Sign in with an existing passkey to add another.");
  }
  if (creds.length === 0) {
    if (!setupCodeUsable(c.env)) {
      return fail(c, 409, `Set a SETUP_CODE secret of at least ${MIN_SETUP_CODE_LENGTH} characters first.`);
    }
    if ((await state(c.env).setupAttempts()) >= MAX_SETUP_FAILURES_PER_HOUR) {
      return fail(c, 429, "Too many wrong setup codes. Try again in an hour.");
    }
    const body = await c.req.json<{ setupCode?: string }>().catch(() => ({}) as { setupCode?: string });
    if (!(await safeEqual(String(body.setupCode ?? ""), c.env.SETUP_CODE!))) {
      await state(c.env).recordSetupFailure();
      return fail(c, 401, "That setup code is not right.");
    }
  }
  const { rpID } = rp(c);
  const options = await generateRegistrationOptions({
    rpName: "clink",
    rpID,
    userName: "owner",
    userDisplayName: "clink owner",
    // Fixed user handle: one owner per deployment.
    userID: new Uint8Array(new TextEncoder().encode("clink-owner")),
    attestationType: "none",
    excludeCredentials: creds.map((cred) => ({ id: cred.id, transports: cred.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await newChallenge(c, options.challenge, "register");
  return c.json({ ok: true, options, expectedCount: creds.length });
}

export async function registerVerify(c: C) {
  const body = await c.req
    .json<{ response?: unknown; name?: string; expectedCount?: number }>()
    .catch(() => null);
  const challenge = await takeChallenge(c, "register");
  if (!body?.response || !challenge) return fail(c, 400, "This sign-up has expired. Start again.");

  const creds = await state(c.env).listCredentials();
  const signedIn = await currentSession(c);
  // The options step checked the setup code; this one only proceeds if no
  // passkey appeared in between, or the caller is signed in.
  if (creds.length > 0 && !signedIn) return fail(c, 403, "Sign in with an existing passkey to add another.");

  const { rpID, origin } = rp(c);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response as Parameters<typeof verifyRegistrationResponse>[0]["response"],
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    return fail(c, 400, "The passkey could not be verified.");
  }
  if (!verification.verified) return fail(c, 400, "The passkey could not be verified.");

  const { credential } = verification.registrationInfo;
  const stored: StoredCredential = {
    id: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports,
    name: String(body.name ?? "").slice(0, 60) || "Passkey",
    createdAt: Date.now(),
  };
  const added = await state(c.env).addCredentialIfCount(stored, creds.length);
  if (!added) return fail(c, 409, "Passkeys changed while you were signing up. Try again.");
  await startSession(c, stored.id);
  return c.json({ ok: true });
}

export async function loginOptions(c: C) {
  const { rpID } = rp(c);
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  await newChallenge(c, options.challenge, "login");
  return c.json({ ok: true, options });
}

export async function loginVerify(c: C) {
  const body = await c.req.json<{ response?: { id?: string } }>().catch(() => null);
  const challenge = await takeChallenge(c, "login");
  if (!body?.response?.id || !challenge) return fail(c, 400, "This sign-in has expired. Try again.");
  const cred = await state(c.env).getCredential(String(body.response.id));
  if (!cred) return fail(c, 401, "This passkey is not registered here.");

  const { rpID, origin } = rp(c);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.response as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: cred.id,
        publicKey: isoBase64URL.toBuffer(cred.publicKey),
        counter: cred.counter,
        transports: cred.transports,
      },
    });
  } catch {
    return fail(c, 401, "The passkey could not be verified.");
  }
  if (!verification.verified) return fail(c, 401, "The passkey could not be verified.");

  await state(c.env).putCredential({
    ...cred,
    counter: verification.authenticationInfo.newCounter,
    lastUsedAt: Date.now(),
  });
  await startSession(c, cred.id);
  return c.json({ ok: true });
}

export async function logout(c: C) {
  const current = await currentSession(c);
  if (current) await state(c.env).deleteAuthSession(current.hash);
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
  return c.json({ ok: true });
}

export async function listPasskeys(c: C) {
  const current = await currentSession(c);
  const creds = await state(c.env).listCredentials();
  return c.json({
    ok: true,
    passkeys: creds.map(({ id, name, createdAt, lastUsedAt }) => ({
      id,
      name,
      createdAt,
      lastUsedAt,
      current: current?.session.credentialId === id,
    })),
  });
}

export async function deletePasskey(c: C) {
  const removed = await state(c.env).deleteCredential(c.req.param("id") ?? "");
  if (!removed) return fail(c, 409, "You can't remove your only passkey.");
  return c.json({ ok: true });
}
