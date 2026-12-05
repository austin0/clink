import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { api } from "./api";

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/Linux/.test(ua)) return "Linux";
  return "Passkey";
}

/** Register a passkey. setupCode is only needed for the very first one. */
export async function registerPasskey(setupCode?: string, name = deviceName()): Promise<void> {
  const { options } = await api<{ options: Parameters<typeof startRegistration>[0]["optionsJSON"] }>(
    "/auth/register/options",
    { json: { setupCode } },
  );
  const response = await startRegistration({ optionsJSON: options });
  await api("/auth/register/verify", { json: { response, name } });
}

export async function signInWithPasskey(): Promise<void> {
  const { options } = await api<{ options: Parameters<typeof startAuthentication>[0]["optionsJSON"] }>(
    "/auth/login/options",
    { json: {} },
  );
  const response = await startAuthentication({ optionsJSON: options });
  await api("/auth/login/verify", { json: { response } });
}

export function passkeyErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "NotAllowedError") return "The passkey prompt was closed or timed out.";
    if (error.name === "InvalidStateError") return "This device already has a passkey for clink.";
    return error.message;
  }
  return "Something went wrong.";
}
