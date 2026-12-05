import { BatteryLow, FileCheck2, Upload, BatteryMedium, BatteryFull, Bell, Moon, Play, RefreshCw, Shield, ShieldOff, Thermometer, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Badge, Button, Card, Input, Label, Notice, Spinner, Switch, cx, timeAgo } from "../components/ui";
import { ApiError, api, type Camera, type System } from "../lib/api";

function BatteryIcon({ level }: { level: string | null }) {
  if (!level) return null;
  const l = level.toLowerCase();
  const Icon = l === "low" ? BatteryLow : l === "ok" || l === "good" ? BatteryFull : BatteryMedium;
  return (
    <span className={cx("inline-flex items-center gap-1", l === "low" && "text-danger")} title={`Battery: ${level}`}>
      <Icon className="size-3.5" />
      {level}
    </span>
  );
}

function CameraCard({ camera, cacheBust }: { camera: Camera; cacheBust: number }) {
  const [imgOk, setImgOk] = useState(true);
  const lastMotion = timeAgo(camera.last_motion);
  return (
    <Card className="group overflow-hidden transition-[border-color,transform] duration-200 hover:border-border-strong">
      <Link to={`/live/${encodeURIComponent(camera.id)}`} state={{ name: camera.display_name || camera.name }} className="block">
        <div className="relative aspect-video bg-bg-subtle">
          {imgOk ? (
            <img
              src={`/api/cameras/${encodeURIComponent(camera.id)}/thumbnail?v=${cacheBust}`}
              alt=""
              loading="lazy"
              onError={() => setImgOk(false)}
              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-fg-subtle">
              <Moon className="size-6" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0" />
          <div className="absolute left-3 top-3 flex gap-1.5">
            {!camera.online && <Badge tone="danger">Offline</Badge>}
            {camera.motion && <Badge tone="live">Motion</Badge>}
          </div>
          <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 truncate font-semibold text-white">
                {camera.kind === "doorbell" && <Bell className="size-4 shrink-0" />}
                <span className="truncate">{camera.display_name || camera.name}</span>
              </div>
              {lastMotion && <div className="text-xs text-white/70">Motion {lastMotion}</div>}
            </div>
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition-colors group-hover:bg-live">
              <Play className="size-4 translate-x-px fill-current" />
            </span>
          </div>
        </div>
      </Link>
      <div className="flex items-center gap-4 px-4 py-2.5 text-xs text-fg-muted">
        <BatteryIcon level={camera.battery} />
        {camera.wifi_bars != null ? (
          <span className="inline-flex items-center gap-1" title={`Wi-Fi ${camera.wifi_strength ?? ""}`}>
            <Wifi className="size-3.5" />
            {camera.wifi_bars}/5
          </span>
        ) : (
          <WifiOff className="size-3.5" />
        )}
        {camera.temperature_c != null && (
          <span className="inline-flex items-center gap-1">
            <Thermometer className="size-3.5" />
            {Math.round(camera.temperature_c)}°C
          </span>
        )}
        <span className="ml-auto">{camera.armed ? "Motion on" : "Motion off"}</span>
      </div>
    </Card>
  );
}

function ImportToken({ onLinked }: { onLinked: () => void }) {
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
      <p className="text-sm text-fg-muted">
        Use a saved Blink session, such as <code className="font-mono text-[12px] text-fg">blink_session.json</code> from
        blinkpy, Home Assistant or Blink / Live. Any password in it is ignored.
      </p>
      {!pasting && (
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
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors",
            dragging ? "border-accent bg-accent-soft" : fileName ? "border-accent/60 bg-accent-soft" : "border-border-strong hover:border-accent hover:bg-surface-2",
          )}
        >
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
          {fileName ? (
            <>
              <FileCheck2 className="size-7 text-accent" />
              <span className="text-sm font-medium">{fileName}</span>
              <span className="text-xs text-fg-muted">Click to choose a different file</span>
            </>
          ) : (
            <>
              <Upload className="size-7 text-fg-subtle" />
              <span className="text-sm font-medium">Choose your session file</span>
              <span className="text-xs text-fg-muted">or drop it here</span>
            </>
          )}
        </label>
      )}
      {pasting && (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          placeholder='{"host": "rest-…immedia-semi.com", "refresh_token": "…", …}'
          className="w-full resize-y rounded-lg border border-border bg-bg-subtle px-3 py-2 font-mono text-[12px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring"
        />
      )}
      <button
        type="button"
        onClick={() => {
          setPasting((p) => !p);
          setText("");
          setFileName(null);
          setError(null);
        }}
        className="cursor-pointer text-xs text-fg-muted underline-offset-2 hover:text-fg hover:underline"
      >
        {pasting ? "Choose a file instead" : "Or paste the session text instead"}
      </button>
      {error && <Notice>{error}</Notice>}
      <Button type="submit" variant="primary" className="w-full justify-center" busy={busy} disabled={!text.trim()}>
        Use this session
      </Button>
    </form>
  );
}

function LinkBlink({ onLinked }: { onLinked: () => void }) {
  const [mode, setMode] = useState<"password" | "token">("password");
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
    <div className="mx-auto max-w-md animate-rise-in py-10">
      <Card className="p-6">
        <h2 className="text-lg font-semibold">Link your Blink account</h2>
        {mode === "token" ? (
          <div className="mt-4">
            <ImportToken onLinked={onLinked} />
          </div>
        ) : (
        <>
        <p className="mt-1 text-sm text-fg-muted">
          {step === "login"
            ? "Sign in once. Your password goes straight to Blink and is never stored; clink keeps only Blink's sign-in token."
            : "Blink sent a code to your email or phone. Enter it to finish."}
        </p>
        <form onSubmit={submit} className="mt-5 space-y-3">
          {step === "login" ? (
            <>
              <div>
                <Label htmlFor="blink-email">Blink email</Label>
                <Input id="blink-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="blink-password">Blink password</Label>
                <Input id="blink-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </>
          ) : (
            <div>
              <Label htmlFor="blink-code">Verification code</Label>
              <Input id="blink-code" inputMode="numeric" autoComplete="one-time-code" autoFocus required value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
          )}
          {error && <Notice>{error}</Notice>}
          <Button type="submit" variant="primary" className="w-full justify-center" busy={busy}>
            {step === "login" ? "Continue" : "Verify"}
          </Button>
        </form>
        </>
        )}
        <div className="mt-5 border-t border-border pt-4">
          <button
            type="button"
            onClick={() => {
              setMode((m) => (m === "password" ? "token" : "password"));
              setError(null);
            }}
            className="cursor-pointer text-sm font-medium text-accent hover:underline"
          >
            {mode === "password" ? "Already have a Blink token?" : "Sign in with email and password instead"}
          </button>
        </div>
        <p className="mt-3 text-xs text-fg-subtle">The first request wakes the bridge, which can take a few seconds.</p>
      </Card>
    </div>
  );
}

function Systems() {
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
  if (error) return <Notice tone="warning">{error}</Notice>;
  if (!systems) return <Spinner className="size-4" />;
  return (
    <div className="flex flex-wrap gap-2">
      {systems.map((s) => (
        <div key={s.name} className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2">
          {s.armed ? <Shield className="size-4 text-accent" /> : <ShieldOff className="size-4 text-fg-subtle" />}
          <span className="text-sm font-medium">{s.name}</span>
          <span className="text-xs text-fg-muted">{s.armed ? "Armed" : "Disarmed"}</span>
          <Switch label={`Arm ${s.name}`} checked={s.armed} disabled={busy === s.name} onChange={(v) => toggle(s.name, v)} />
        </div>
      ))}
    </div>
  );
}

export function Cameras() {
  const [cameras, setCameras] = useState<Camera[] | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [needsLink, setNeedsLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showSystems, setShowSystems] = useState(false);
  const [bust, setBust] = useState(() => Date.now());

  const load = useCallback(async (fresh: boolean) => {
    setError(null);
    if (fresh) setRefreshing(true);
    try {
      const res = await fetch(`/api/cameras${fresh ? "?fresh=1" : ""}`, { credentials: "same-origin" });
      if (res.status === 401) {
        window.dispatchEvent(new Event("clink:signed-out"));
        return;
      }
      const data = (await res.json()) as { cameras?: Camera[]; error?: string };
      if (res.status === 409) {
        setNeedsLink(true);
        return;
      }
      if (!res.ok) throw new ApiError(data.error ?? "Could not load cameras.", res.status);
      setNeedsLink(false);
      setCameras(data.cameras ?? []);
      const at = res.headers.get("X-Clink-Cached-At");
      setCachedAt(at ? Number(at) : null);
      setBust(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (needsLink) return <LinkBlink onLinked={() => void load(true)} />;

  return (
    <div className="animate-fade-in">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Cameras</h1>
          <p className="mt-0.5 text-sm text-fg-muted">
            {cachedAt ? `Snapshot from ${timeAgo(cachedAt)}. The bridge is asleep until you watch or refresh.` : "Pick a camera to watch it live."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowSystems((v) => !v)} icon={<Shield className="size-4" />}>
            Arm / disarm
          </Button>
          <Button variant="secondary" size="sm" busy={refreshing} onClick={() => void load(true)} icon={<RefreshCw className="size-4" />}>
            Refresh
          </Button>
        </div>
      </div>
      {showSystems && (
        <div className="mb-5 animate-rise-in">
          <Systems />
        </div>
      )}
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      {!cameras ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="aspect-video animate-shimmer rounded-xl bg-surface-2" />
          ))}
        </div>
      ) : cameras.length === 0 ? (
        <Card className="p-8 text-center text-sm text-fg-muted">Blink reports no cameras on this account.</Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cameras.map((c) => (
            <CameraCard key={c.id} camera={c} cacheBust={bust} />
          ))}
        </div>
      )}
    </div>
  );
}
