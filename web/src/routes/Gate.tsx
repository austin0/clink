import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Input, Kbd, Label, Notice, Wordmark } from "../components/ui";
import type { AuthState } from "../lib/api";
import { passkeyErrorMessage, registerPasskey, signInWithPasskey } from "../lib/passkeys";

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden px-5 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(600px 300px at 50% -10%, var(--accent-soft), transparent 70%), radial-gradient(400px 220px at 85% 110%, var(--live-soft), transparent 70%)",
        }}
      />
      <div className="relative w-full max-w-[400px] animate-rise-in">
        <div className="mb-6 flex justify-center">
          <Wordmark large />
        </div>
        <div className="rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow)]">{children}</div>
        <p className="mt-5 text-center text-[12px] text-fg-subtle">Your Blink cameras, on your own Cloudflare account.</p>
      </div>
    </div>
  );
}

export function SignIn({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithPasskey();
      onDone();
    } catch (e) {
      setError(passkeyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Frame>
      <div className="mb-5 flex size-10 items-center justify-center rounded-lg border border-accent/25 bg-accent-soft text-accent">
        <Fingerprint className="size-5" />
      </div>
      <h1 className="text-[18px] font-semibold tracking-tight">Sign in</h1>
      <p className="mt-1 text-[13px] text-fg-muted">Use the passkey you registered for this clink.</p>
      {error && <div className="mt-4"><Notice>{error}</Notice></div>}
      <Button variant="primary" size="lg" className="mt-5 w-full" busy={busy} onClick={go} icon={<Fingerprint />}>
        Sign in with a passkey
      </Button>
    </Frame>
  );
}

export function Setup({ state, onDone }: { state: AuthState; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!state.setupConfigured) {
    return (
      <Frame>
        <div className="mb-5 flex size-10 items-center justify-center rounded-lg border border-warning/25 bg-warning-soft text-warning">
          <KeyRound className="size-5" />
        </div>
        <h1 className="text-[18px] font-semibold tracking-tight">Finish setting up</h1>
        <p className="mt-1 text-[13px] text-fg-muted">
          This clink has no passkeys yet, and no setup code to create the first one. Add a{" "}
          <Kbd>SETUP_CODE</Kbd> secret of at least 16
          characters to the Worker, then reload:
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg border border-border bg-bg-subtle p-3 font-mono text-[12px] text-fg">
          npx wrangler secret put SETUP_CODE
        </pre>
        <p className="mt-3 text-[12px] text-fg-subtle">Until then, nobody can sign in, and no camera is reachable.</p>
      </Frame>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await registerPasskey(code.trim());
      onDone();
    } catch (err) {
      setError(passkeyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame>
      <div className="mb-5 flex size-10 items-center justify-center rounded-lg border border-accent/25 bg-accent-soft text-accent">
        <ShieldCheck className="size-5" />
      </div>
      <h1 className="text-[18px] font-semibold tracking-tight">Claim this clink</h1>
      <p className="mt-1 text-[13px] text-fg-muted">
        Enter the setup code you gave the Worker, then create a passkey on this device. After that, only your passkeys can sign
        in and the setup code stops working.
      </p>
      <form onSubmit={submit} className="mt-5">
        <Label htmlFor="setup-code">Setup code</Label>
        <Input id="setup-code" type="password" autoComplete="off" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="SETUP_CODE" />
        {error && <div className="mt-3"><Notice>{error}</Notice></div>}
        <Button type="submit" variant="primary" size="lg" className="mt-4 w-full" busy={busy} disabled={!code.trim()} icon={<Fingerprint />}>
          Create passkey
        </Button>
      </form>
    </Frame>
  );
}
