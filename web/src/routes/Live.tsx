import { ArrowLeft, Camera as CameraIcon, Maximize2, Minimize2, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import { Badge, Button, Dot, Notice, Panel, Segmented, Spinner, Switch, cx } from "../components/ui";
import { api, type Camera, type CameraSettings, type Control } from "../lib/api";
import { useLiveStream, type Phase } from "../lib/useLiveStream";

const BLINK_LIMIT_S = 285;
const STEPS: { phase: Phase[]; label: string }[] = [
  { phase: ["connecting", "reconnecting"], label: "Waking the bridge" },
  { phase: ["waking"], label: "Waking the camera" },
  { phase: ["receiving"], label: "Receiving picture" },
];

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function storedNumber(key: string, fallback: number) {
  const raw = localStorage.getItem(key);
  const v = Number(raw);
  return raw !== null && Number.isFinite(v) ? v : fallback;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function Live() {
  const { id = "" } = useParams();
  const location = useLocation();
  const passed = (location.state as { name?: string } | null)?.name;
  const [looked, setLooked] = useState<string | null>(null);
  const name = passed ?? looked ?? "Live view";
  // Opened from a link or bookmark: get the name from the (cached) camera list.
  useEffect(() => {
    if (passed) return;
    api<{ cameras: Camera[] }>("/api/cameras").then(
      (r) => {
        const c = r.cameras.find((x) => x.id === id);
        if (c) setLooked(c.display_name || c.name);
      },
      () => undefined,
    );
  }, [passed, id]);
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const live = useLiveStream(id, video);
  const [muted, setMuted] = useState(() => localStorage.getItem("clink.muted") === "1");
  const [brightness, setBrightness] = useState(() => storedNumber(`clink.brightness.${id}`, 1));
  const [contrast, setContrast] = useState(() => storedNumber(`clink.contrast.${id}`, 1));
  const [sharp, setSharp] = useState(() => localStorage.getItem(`clink.sharp.${id}`) === "1");
  const [fullscreen, setFullscreen] = useState(false);
  const isLive = live.phase === "live";
  const now = useNow(isLive);

  useEffect(() => {
    if (video.current) video.current.muted = muted;
    localStorage.setItem("clink.muted", muted ? "1" : "0");
  }, [muted, live.phase]);
  useEffect(() => {
    localStorage.setItem(`clink.brightness.${id}`, String(brightness));
    localStorage.setItem(`clink.contrast.${id}`, String(contrast));
    localStorage.setItem(`clink.sharp.${id}`, sharp ? "1" : "0");
  }, [id, brightness, contrast, sharp]);
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.current?.requestFullscreen();
  };

  const snapshot = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.filter = `brightness(${brightness}) contrast(${contrast})`;
    ctx.drawImage(v, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name.replace(/[^\w-]+/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, "image/png");
  };

  const elapsed = live.liveSince ? Math.floor((now - live.liveSince) / 1000) : 0;
  const remaining = Math.max(0, BLINK_LIMIT_S - elapsed);
  const filter = `brightness(${brightness}) contrast(${contrast})${sharp ? " url(#clink-sharpen)" : ""}`;
  const loading = !isLive && live.phase !== "error" && live.phase !== "ended";
  const adjusted = brightness !== 1 || contrast !== 1 || sharp;

  return (
    <div className="animate-fade-in">
      <svg width="0" height="0" className="absolute" aria-hidden>
        <filter id="clink-sharpen">
          <feConvolveMatrix order="3" kernelMatrix="0 -0.5 0 -0.5 3 -0.5 0 -0.5 0" preserveAlpha="true" />
        </filter>
      </svg>

      <div className="mb-5 flex items-center gap-3">
        <Link to="/" className="inline-flex size-8 items-center justify-center rounded-md border border-border text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg" aria-label="Back to cameras">
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="truncate text-[20px] font-semibold tracking-tight">{name}</h1>
        {isLive ? (
          <Badge tone="live" className="font-semibold tracking-wide">
            <Dot tone="live" pulse /> LIVE
          </Badge>
        ) : loading ? (
          <Badge>Connecting</Badge>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* ------------------------------------------------------------ stage */}
        <div
          ref={stage}
          className={cx("group relative self-start overflow-hidden bg-black", fullscreen ? "h-full w-full" : "aspect-video rounded-xl border border-border shadow-[var(--shadow)]")}
        >
          <video ref={video} className="live-video size-full object-contain" style={{ filter }} playsInline autoPlay muted={muted} />

          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/65 backdrop-blur-sm">
              <ol className="w-60 animate-rise-in space-y-3">
                {STEPS.map((step, i) => {
                  const current = STEPS.findIndex((s) => s.phase.includes(live.phase));
                  const done = i < current;
                  const active = i === current;
                  return (
                    <li key={step.label} className={cx("flex items-center gap-3 text-[13px]", done ? "text-white/50" : active ? "text-white" : "text-white/30")}>
                      {active ? (
                        <Spinner className="text-white" />
                      ) : (
                        <span className={cx("flex size-4 items-center justify-center rounded-full border", done ? "border-accent bg-accent" : "border-white/25")} />
                      )}
                      {step.label}
                    </li>
                  );
                })}
              </ol>
              {live.message && <p className="absolute inset-x-0 bottom-6 px-6 text-center text-[12px] text-white/55">{live.message}</p>}
            </div>
          )}

          {(live.phase === "error" || live.phase === "ended") && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/75">
              <div className="max-w-sm px-6 text-center">
                <p className="text-[14px] text-white">{live.message}</p>
                {live.retryable && (
                  <Button variant="primary" className="mt-4" onClick={live.retry} icon={<RotateCw />}>
                    Try again
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* bottom control bar */}
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-3 pb-3 pt-10 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            {isLive && <span className="tabular mr-auto font-mono text-[12px] text-white/80">{clock(remaining)} left</span>}
            {!isLive && <span className="mr-auto" />}
            {live.audioAvailable && (
              <StageButton label={muted ? "Unmute" : "Mute"} onClick={() => setMuted((m) => !m)}>
                {muted ? <VolumeX /> : <Volume2 />}
              </StageButton>
            )}
            <StageButton label="Save a snapshot" onClick={snapshot} disabled={!isLive}>
              <CameraIcon />
            </StageButton>
            <StageButton label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize2 /> : <Maximize2 />}
            </StageButton>
          </div>
          {isLive && (
            <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
              <div className="h-full bg-live transition-[width] duration-500" style={{ width: `${(remaining / BLINK_LIMIT_S) * 100}%` }} />
            </div>
          )}
        </div>

        {/* ------------------------------------------------------------ side */}
        <aside className="space-y-4">
          <Panel title="Stream">
            <div className="px-4 py-3.5">
              <div className="flex items-baseline justify-between">
                <span className={cx("tabular font-mono text-[26px] font-semibold tracking-tight", !isLive && "text-fg-subtle")}>{isLive ? clock(remaining) : "0:00"}</span>
                <span className="text-[12px] text-fg-muted">{isLive ? "until Blink ends it" : loading ? "starting…" : "stopped"}</span>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full bg-live transition-[width] duration-500" style={{ width: isLive ? `${(remaining / BLINK_LIMIT_S) * 100}%` : "0%" }} />
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-fg-subtle">
                Blink ends every live view after about five minutes. clink starts a new one straight away. Leaving this page stops the stream.
              </p>
            </div>
          </Panel>

          <Panel
            title="Picture"
            actions={
              adjusted && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RotateCcw />}
                  onClick={() => {
                    setBrightness(1);
                    setContrast(1);
                    setSharp(false);
                  }}
                >
                  Reset
                </Button>
              )
            }
          >
            <div className="space-y-4 px-4 py-4">
              <Slider label="Brightness" value={brightness} min={0.5} max={2.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setBrightness} />
              <Slider label="Contrast" value={contrast} min={0.5} max={2} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setContrast} />
              <div className="flex items-center justify-between text-[13px]">
                Sharpen
                <Switch label="Sharpen" checked={sharp} onChange={setSharp} />
              </div>
              <p className="text-[12px] text-fg-subtle">Only changes how it looks here, not the camera. Saved per camera on this device.</p>
            </div>
          </Panel>

          <CameraOptions id={id} ready={isLive} />
        </aside>
      </div>
    </div>
  );
}

function StageButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/25 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

function Slider({ label, value, min, max, step, format, onChange, onCommit, disabled }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; onCommit?: (v: number) => void; disabled?: boolean }) {
  return (
    <label className={cx("block text-[13px]", disabled && "opacity-50")}>
      <span className="flex justify-between">
        {label}
        <span className="tabular font-mono text-[12px] text-fg-muted">{format(value)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
        className="mt-2 w-full cursor-pointer accent-[var(--accent)]"
      />
    </label>
  );
}

/** The camera's own settings, from Blink. Loaded once the stream is up, as the bridge is awake then. */
function CameraOptions({ id, ready }: { id: string; ready: boolean }) {
  const [settings, setSettings] = useState<CameraSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || settings) return;
    api<CameraSettings>(`/api/cameras/${encodeURIComponent(id)}/settings`).then(setSettings, (e) => setError((e as Error).message));
  }, [ready, id, settings]);

  const change = async (control: Control, value: unknown) => {
    setSaving(control.id);
    setError(null);
    setSettings((s) => s && { ...s, controls: s.controls.map((c) => (c.id === control.id ? { ...c, value } : c)) });
    try {
      const res = await api<Partial<CameraSettings>>(`/api/cameras/${encodeURIComponent(id)}/settings`, { json: { changes: { [control.id]: value } } });
      if (res.controls) setSettings((s) => s && { ...s, ...res, controls: res.controls! });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Panel title="Camera" description={settings?.editable === false ? undefined : "Saved to the camera through Blink."}>
      <div className="px-4 py-4">
        {error && (
          <div className="mb-3">
            <Notice tone="warning">{error}</Notice>
          </div>
        )}
        {!settings ? (
          <p className="flex items-center gap-2 text-[12.5px] text-fg-muted">{ready ? <><Spinner /> Loading…</> : "Available once the stream starts."}</p>
        ) : (
          <div className="space-y-4">
            {settings.note && <p className="text-[12px] text-fg-subtle">{settings.note}</p>}
            {settings.controls.map((c) => (
              <ControlInput key={c.id} control={c} disabled={!settings.editable || saving === c.id} onChange={(v) => change(c, v)} />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

function ControlInput({ control, disabled, onChange }: { control: Control; disabled: boolean; onChange: (v: unknown) => void }) {
  const [draft, setDraft] = useState(Number(control.value ?? control.min ?? 0));
  useEffect(() => setDraft(Number(control.value ?? control.min ?? 0)), [control.value, control.min]);
  if (control.kind === "bool") {
    return (
      <div className="flex items-center justify-between gap-3 text-[13px]">
        {control.label}
        <Switch label={control.label} checked={Boolean(control.value)} disabled={disabled} onChange={onChange} />
      </div>
    );
  }
  if (control.kind === "range") {
    return (
      <Slider
        label={control.label}
        value={draft}
        min={control.min ?? 0}
        max={control.max ?? 10}
        step={control.step ?? 1}
        format={(v) => String(v)}
        disabled={disabled}
        onChange={setDraft}
        onCommit={(v) => v !== control.value && onChange(v)}
      />
    );
  }
  if (control.kind === "select" && control.options) {
    return (
      <div className="text-[13px]">
        <div className="mb-2">{control.label}</div>
        {control.options.length <= 3 ? (
          <Segmented label={control.label} className="flex w-full" value={String(control.value)} onChange={(v) => !disabled && onChange(v)} options={control.options.map((o) => ({ value: o, label: <span className="capitalize">{o}</span> }))} />
        ) : (
          <select
            value={String(control.value)}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            className="h-8 w-full cursor-pointer rounded-md border border-border bg-bg-subtle px-2 text-[13px] capitalize text-fg focus:border-accent focus:outline-none"
          >
            {control.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <span className="text-fg-muted">{control.label}</span>
      <span className="truncate">{String(control.value ?? "—")}</span>
    </div>
  );
}
