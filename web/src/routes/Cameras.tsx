import { BatteryFull, BatteryLow, BatteryMedium, FileCheck2, KeyRound, Link2, Shield, ShieldOff, Upload } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Input, Kbd, Label, Notice, Panel, Segmented, Spinner, Switch, cx } from "../components/ui";
import { api, type System } from "../lib/api";

// ------------------------------------------------------------------ pieces
export function Battery({ level }: { level: string | null }) {
  if (!level) return null;
  const l = level.toLowerCase();
  const Icon = l === "low" ? BatteryLow : l === "ok" || l === "good" ? BatteryFull : BatteryMedium;
  return (
    <span className={cx("inline-flex items-center gap-1.5", l === "low" && "text-danger")} title={`Battery ${level}`}>
      <Icon className="size-3.5" />
      <span className="capitalize">{level}</span>
    </span>
  );
}

export function SignalBars({ bars }: { bars: number | null }) {
  const n = bars ?? 0;
  return (
    <span className="inline-flex items-center gap-1.5" title={bars == null ? "No signal reported" : `Wi-Fi ${bars} of 5`}>
      <span className="flex h-3 items-end gap-[2px]" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={cx("w-[3px] rounded-[1px] bg-current", i > n && "opacity-25")} style={{ height: `${i * 20}%` }} />
        ))}
      </span>
      <span className="tabular">{bars == null ? "—" : `${bars}/5`}</span>
    </span>
  );
}

export function Systems({ onClose }: { onClose: () => void }) {
  const [systems, setSystems] = useState<System[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ systems: System[] }>("/api/systems").then((r) => setSystems(r.systems), (e) => setError((e as Error).message));
  }, []);
  const toggle = async (name: string, armed: boolean) => {
    setBusy(name);
    setError(null);
    try {
      const r = await api<{ systems: System[] }>(`/api/systems/${encodeURIComponent(name)}/arm`, { json: { armed } });
      setSystems(r.systems);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      className="animate-rise-in"
      title="Arm or disarm"
      description="Armed systems record clips and send alerts when a camera sees motion."
      actions={
        <Button size="sm" variant="ghost" onClick={onClose}>
          Done
        </Button>
      }
    >
      {error ? (
        <div className="p-4">
          <Notice tone="warning">{error}</Notice>
        </div>
      ) : !systems ? (
        <div className="flex items-center gap-2 px-4 py-4 text-[13px] text-fg-muted">
          <Spinner /> Asking Blink…
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {systems.map((s) => (
            <li key={s.name} className="flex items-center gap-3 px-4 py-3">
              <span className={cx("flex size-8 items-center justify-center rounded-md border", s.armed ? "border-accent/30 bg-accent-soft text-accent" : "border-border bg-surface-2 text-fg-subtle")}>
                {s.armed ? <Shield className="size-4" /> : <ShieldOff className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{s.name}</div>
                <div className="text-[12px] text-fg-muted">{s.armed ? "Armed" : "Disarmed"}</div>
              </div>
              {busy === s.name ? <Spinner /> : <Switch label={`Arm ${s.name}`} checked={s.armed} onChange={(v) => toggle(s.name, v)} />}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------ link Blink
function ImportSession({ onLinked }: { onLinked: () => void }) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 64_000) {
      setError("That file is too big to be a Blink session.");
      return;
    }
    setText(await file.text());
    setFileName(file.name);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    let session: unknown;
    try {
      session = JSON.parse(text);
    } catch {
      setError("That isn't valid JSON.");
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ status: string; message?: string }>("/api/blink/import", { json: { session } });
      if (res.status === "ready") {
        setText("");
        onLinked();
      } else setError(res.message ?? "Blink did not accept that session.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[13px] text-fg-muted">
        A saved session such as <Kbd>blink_session.json</Kbd> from blinkpy, Home Assistant or Blink / Live. Any password in it is ignored.
      </p>
      {pasting ? (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          placeholder='{"host": "…immedia-semi.com", "refresh_token": "…", …}'
          className="w-full resize-y rounded-lg border border-border bg-bg-subtle px-3 py-2 font-mono text-[12px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring"
        />
      ) : (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void readFile(e.dataTransfer.files?.[0]);
          }}
          className={cx(
            "flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-8 text-center transition-colors",
            dragging || fileName ? "border-accent bg-accent-soft" : "border-border-strong bg-bg-subtle hover:border-accent hover:bg-surface-2",
          )}
        >
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
          {fileName ? <FileCheck2 className="mb-1 size-6 text-accent" /> : <Upload className="mb-1 size-6 text-fg-subtle" />}
          <span className="text-[13px] font-medium">{fileName ?? "Choose your session file"}</span>
          <span className="text-[12px] text-fg-muted">{fileName ? "Click to choose a different file" : "or drop it here"}</span>
        </label>
      )}
      <button
        type="button"
        onClick={() => {
          setPasting((p) => !p);
          setText("");
          setFileName(null);
          setError(null);
        }}
        className="cursor-pointer text-[12px] text-fg-muted underline-offset-2 hover:text-fg hover:underline"
      >
        {pasting ? "Choose a file instead" : "Paste the text instead"}
      </button>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy} disabled={!text.trim()}>
        Link with this session
      </Button>
    </form>
  );
}

function PasswordSignIn({ onLinked }: { onLinked: () => void }) {
  const [step, setStep] = useState<"login" | "code">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        step === "login"
          ? await api<{ status: string; message?: string }>("/api/blink/login", { json: { email, password } })
          : await api<{ status: string; message?: string }>("/api/blink/verify", { json: { code } });
      setPassword("");
      if (res.status === "2fa_required") setStep("code");
      else if (res.status === "ready") onLinked();
      else setError(res.message ?? "Blink did not accept that.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-[13px] text-fg-muted">
        {step === "login"
          ? "Your password goes straight to Blink and is never stored. clink keeps only Blink's sign-in token."
          : "Blink sent a code to your email or phone. Enter it to finish."}
      </p>
      {step === "login" ? (
        <>
          <div>
            <Label htmlFor="blink-email">Email</Label>
            <Input id="blink-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="blink-password">Password</Label>
            <Input id="blink-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        </>
      ) : (
        <div>
          <Label htmlFor="blink-code">Verification code</Label>
          <Input id="blink-code" inputMode="numeric" autoComplete="one-time-code" autoFocus required value={code} onChange={(e) => setCode(e.target.value)} className="tabular text-center font-mono text-[16px] tracking-[0.3em]" />
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      <Button type="submit" variant="primary" size="lg" className="w-full" busy={busy}>
        {step === "login" ? "Continue" : "Verify"}
      </Button>
    </form>
  );
}

export function LinkBlink({ onLinked }: { onLinked: () => void }) {
  const [mode, setMode] = useState<"password" | "session">("password");
  return (
    <div className="mx-auto max-w-[440px] animate-rise-in px-4 py-10 sm:pt-16">
      <div className="mb-6 text-center">
        <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border border-border bg-surface-2 text-accent">
          <Link2 className="size-5" />
        </span>
        <h1 className="text-[22px] font-semibold tracking-tight">Link your Blink account</h1>
        <p className="mt-1.5 text-[13px] text-fg-muted">One time. After this clink can see your cameras whenever you open it.</p>
      </div>
      <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow)]">
        <Segmented
          label="How to link"
          className="mb-5 flex w-full"
          value={mode}
          onChange={setMode}
          options={[
            { value: "password", label: <><KeyRound /> Email and password</> },
            { value: "session", label: <><FileCheck2 /> Session file</> },
          ]}
        />
        {mode === "password" ? <PasswordSignIn onLinked={onLinked} /> : <ImportSession onLinked={onLinked} />}
      </div>
      <p className="mt-4 text-center text-[12px] text-fg-subtle">The first request wakes the bridge, which takes a few seconds.</p>
    </div>
  );
}

