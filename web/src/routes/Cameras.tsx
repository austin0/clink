import { BatteryFull, BatteryLow, BatteryMedium, Bell, Camera as CameraIcon, FileCheck2, KeyRound, Link2, Moon, Play, RefreshCw, Shield, ShieldOff, Thermometer, Upload } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Badge, Button, Dot, Input, Kbd, Label, Notice, PageHeader, Panel, Segmented, Skeleton, Spinner, Switch, cx, timeAgo } from "../components/ui";
import { ApiError, api, type Camera, type System } from "../lib/api";

// ------------------------------------------------------------------ pieces
function Battery({ level }: { level: string | null }) {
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

function SignalBars({ bars }: { bars: number | null }) {
  const n = bars ?? 0;
  return (
    <span className="inline-flex items-center gap-1.5" title={bars == null ? "No signal reported" : `Wi-Fi ${bars} of 5`}>
      <span className="flex h-3 items-end gap-[2px]" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={cx("w-[3px] rounded-[1px]", i <= n ? (n <= 1 ? "bg-warning" : "bg-fg-muted") : "bg-border-strong")} style={{ height: `${i * 20}%` }} />
        ))}
      </span>
      <span className="tabular">{bars == null ? "—" : `${bars}/5`}</span>
    </span>
  );
}

function CameraTile({ camera, cacheBust }: { camera: Camera; cacheBust: number }) {
  const [imgOk, setImgOk] = useState(true);
  const name = camera.display_name || camera.name;
  const lastMotion = timeAgo(camera.last_motion);
  return (
    <Link
      to={`/live/${encodeURIComponent(camera.id)}`}
      state={{ name }}
      className="group block overflow-hidden rounded-xl border border-border bg-surface transition-[border-color,box-shadow] duration-200 hover:border-border-strong hover:shadow-[var(--shadow)] focus-visible:border-accent"
    >
      <div className="relative aspect-video overflow-hidden bg-black">
        {imgOk ? (
          <img
            src={`/api/cameras/${encodeURIComponent(camera.id)}/thumbnail?v=${cacheBust}`}
            alt=""
            loading="lazy"
            onError={() => setImgOk(false)}
            className="size-full object-cover transition-[transform,opacity] duration-500 group-hover:scale-[1.03] group-hover:opacity-80"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-white/30">
            <Moon className="size-7" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-black/30" />

        <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2 py-0.5 text-[11.5px] font-medium text-white backdrop-blur-md">
            <Dot tone={camera.online ? "success" : "warning"} />
            {camera.online ? "Online" : "Offline"}
          </span>
          {camera.motion && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-live px-2 py-0.5 text-[11.5px] font-semibold text-white">Motion</span>
          )}
        </div>

        <span className="absolute left-1/2 top-1/2 inline-flex size-14 -translate-x-1/2 -translate-y-1/2 scale-90 items-center justify-center rounded-full bg-white text-black opacity-0 shadow-lg transition-[opacity,transform] duration-200 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100">
          <Play className="size-5 translate-x-px fill-current" />
        </span>

        <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[15px] font-semibold text-white">
              {camera.kind === "doorbell" && <Bell className="size-4 shrink-0" />}
              <span className="truncate">{name}</span>
            </div>
            <div className="mt-0.5 text-[12px] text-white/65">{lastMotion ? `Last motion ${lastMotion}` : "No recent motion"}</div>
          </div>
          <span className="shrink-0 rounded-md bg-black/45 px-2 py-1 text-[11.5px] font-medium text-white/90 backdrop-blur-md transition-colors group-hover:bg-white group-hover:text-black">
            Watch live
          </span>
        </div>
      </div>
      <div className="flex items-center gap-4 border-t border-border px-4 py-2.5 text-[12px] text-fg-muted">
        <Battery level={camera.battery} />
        <SignalBars bars={camera.wifi_bars} />
        {camera.temperature_c != null && (
          <span className="tabular inline-flex items-center gap-1" title="Camera temperature">
            <Thermometer className="size-3.5" />
            {Math.round(camera.temperature_c)}°C
          </span>
        )}
        <Badge tone={camera.armed ? "accent" : "neutral"} className="ml-auto">
          {camera.armed ? <Shield /> : <ShieldOff />}
          {camera.armed ? "Motion on" : "Motion off"}
        </Badge>
      </div>
    </Link>
  );
}

function Systems({ onClose }: { onClose: () => void }) {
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
      className="mb-6 animate-rise-in"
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
        <ul className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0">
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

function LinkBlink({ onLinked }: { onLinked: () => void }) {
  const [mode, setMode] = useState<"password" | "session">("password");
  return (
    <div className="mx-auto max-w-[440px] animate-rise-in pt-4 sm:pt-10">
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

// -------------------------------------------------------------------- page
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

  const count = cameras?.length ?? 0;
  const online = cameras?.filter((c) => c.online).length ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        eyebrow={
          <>
            <CameraIcon /> {cameras ? `${count} camera${count === 1 ? "" : "s"} · ${online} online` : "Cameras"}
          </>
        }
        title="Cameras"
        description={
          cachedAt
            ? `Snapshots from ${timeAgo(cachedAt)}, saved while the bridge sleeps. Refresh to wake it and fetch new ones.`
            : "Pick a camera to watch it live."
        }
        actions={
          <>
            <Button variant={showSystems ? "secondary" : "outline"} onClick={() => setShowSystems((v) => !v)} icon={<Shield />}>
              Arm / disarm
            </Button>
            <Button variant="outline" busy={refreshing} onClick={() => void load(true)} icon={<RefreshCw />}>
              Refresh
            </Button>
          </>
        }
      />
      {showSystems && <Systems onClose={() => setShowSystems(false)} />}
      {error && (
        <div className="mb-5">
          <Notice>{error}</Notice>
        </div>
      )}
      {!cameras ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="overflow-hidden rounded-xl border border-border bg-surface">
              <Skeleton className="aspect-video rounded-none" />
              <div className="flex gap-3 px-4 py-3">
                <Skeleton className="h-3 w-12" />
                <Skeleton className="h-3 w-10" />
              </div>
            </div>
          ))}
        </div>
      ) : count === 0 ? (
        <Panel bodyClassName="px-6 py-14 text-center">
          <CameraIcon className="mx-auto mb-3 size-6 text-fg-subtle" />
          <p className="text-[14px] font-medium">No cameras</p>
          <p className="mt-1 text-[13px] text-fg-muted">Blink reports no cameras on this account.</p>
        </Panel>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {cameras.map((c) => (
            <CameraTile key={c.id} camera={c} cacheBust={bust} />
          ))}
        </div>
      )}
    </div>
  );
}
