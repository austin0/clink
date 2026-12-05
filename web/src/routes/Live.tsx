import { Camera as CameraIcon, Maximize2, Minimize2, RotateCcw, RotateCw, SlidersHorizontal, Square, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Notice, Segmented, Spinner, Switch, cx } from "../components/ui";
import { api, type CameraSettings, type Control } from "../lib/api";
import { useLiveStream, type Phase } from "../lib/useLiveStream";

export const BLINK_LIMIT_S = 285;
const STEPS: { phase: Phase[]; label: string }[] = [
  { phase: ["connecting", "reconnecting"], label: "Waking the bridge" },
  { phase: ["waking"], label: "Waking the camera" },
  { phase: ["receiving"], label: "Receiving picture" },
];

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function storedNumber(key: string, fallback: number) {
  const raw = localStorage.getItem(key);
  const v = Number(raw);
  return raw !== null && Number.isFinite(v) ? v : fallback;
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** CCTV-style corner marks around the picture. */
export function Brackets() {
  const c = "absolute size-5 border-white/35";
  return (
    <div className="pointer-events-none absolute inset-3" aria-hidden>
      <span className={cx(c, "left-0 top-0 border-l-2 border-t-2 rounded-tl-md")} />
      <span className={cx(c, "right-0 top-0 border-r-2 border-t-2 rounded-tr-md")} />
      <span className={cx(c, "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-md")} />
      <span className={cx(c, "bottom-0 right-0 border-b-2 border-r-2 rounded-br-md")} />
    </div>
  );
}

/** The on-screen display: camera name and status on the left, a ticking clock on the right. */
export function Osd({ name, status }: { name: string; status: ReactNode }) {
  const now = useNow();
  const d = new Date(now);
  return (
    <div className="pointer-events-none absolute inset-x-5 top-5 flex sm:inset-x-6 sm:top-6 items-start justify-between gap-4 font-mono text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]">
      <div className="min-w-0">
        <div className="truncate text-[12px] font-semibold uppercase tracking-[0.14em] sm:text-[13px]">{name}</div>
        <div className="mt-1.5 flex items-center gap-2 text-[11px] uppercase tracking-[0.12em] text-white/75">{status}</div>
      </div>
      <div className="shrink-0 text-right">
        <div className="tabular text-[13px] font-semibold tracking-wider">{d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</div>
        <div className="tabular mt-1.5 hidden text-[11px] uppercase tracking-[0.12em] text-white/70 sm:block">{d.toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" })}</div>
      </div>
    </div>
  );
}

/**
 * The live picture for one camera, with its controls. Mount it with key={id}
 * so switching cameras starts a fresh stream.
 */
export function LiveStage({ id, name, onStop, stageRef }: { id: string; name: string; onStop: () => void; stageRef: RefObject<HTMLDivElement | null> }) {
  const video = useRef<HTMLVideoElement>(null);
  const live = useLiveStream(id, video);
  const [muted, setMuted] = useState(() => localStorage.getItem("clink.muted") === "1");
  const [brightness, setBrightness] = useState(() => storedNumber(`clink.brightness.${id}`, 1));
  const [contrast, setContrast] = useState(() => storedNumber(`clink.contrast.${id}`, 1));
  const [sharp, setSharp] = useState(() => localStorage.getItem(`clink.sharp.${id}`) === "1");
  const [tools, setTools] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const isLive = live.phase === "live";
  const now = useNow(500);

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
    else void stageRef.current?.requestFullscreen();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "f" || e.key === "F") toggleFullscreen();
      if (e.key === "m" || e.key === "M") setMuted((m) => !m);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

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
  const current = STEPS.findIndex((s) => s.phase.includes(live.phase));

  return (
    <div className="group/stage absolute inset-0">
      <svg width="0" height="0" className="absolute" aria-hidden>
        <filter id="clink-sharpen">
          <feConvolveMatrix order="3" kernelMatrix="0 -0.5 0 -0.5 3 -0.5 0 -0.5 0" preserveAlpha="true" />
        </filter>
      </svg>
      <video ref={video} className="live-video size-full object-contain" style={{ filter }} playsInline autoPlay muted={muted} />

      <Brackets />
      <Osd
        name={name}
        status={
          isLive ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-live px-1.5 py-px font-semibold text-white">
                <span className="size-1.5 animate-pulse rounded-full bg-white" /> Live
              </span>
              <span className="tabular">{clock(remaining)} left</span>
            </>
          ) : loading ? (
            <span>Connecting…</span>
          ) : (
            <span>Stopped</span>
          )
        }
      />

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
          <ol className="w-56 space-y-3 font-mono text-[12px] uppercase tracking-[0.1em]">
            {STEPS.map((step, i) => (
              <li key={step.label} className={cx("flex items-center gap-3", i < current ? "text-white/45" : i === current ? "text-white" : "text-white/25")}>
                {i === current ? <Spinner className="text-white" /> : <span className={cx("size-4 rounded-full border", i < current ? "border-accent bg-accent" : "border-white/25")} />}
                {step.label}
              </li>
            ))}
          </ol>
          {live.message && <p className="absolute inset-x-0 bottom-16 px-6 text-center text-[12px] text-white/55">{live.message}</p>}
        </div>
      )}

      {(live.phase === "error" || live.phase === "ended") && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/75">
          <div className="max-w-sm px-6 text-center">
            <p className="text-[14px] text-white">{live.message}</p>
            {live.retryable && (
              <button onClick={live.retry} className="mt-4 inline-flex h-9 cursor-pointer items-center gap-2 rounded-full bg-white px-4 text-[13px] font-semibold text-black hover:bg-white/90">
                <RotateCw className="size-4" /> Try again
              </button>
            )}
          </div>
        </div>
      )}

      {/* control bar */}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/75 to-transparent px-4 pb-4 pt-14 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/stage:opacity-100 sm:group-focus-within/stage:opacity-100">
        <button onClick={onStop} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur-md hover:bg-white/25" title="Stop (Esc)">
          <Square className="size-3.5 fill-current" /> Stop
        </button>
        <span className="mr-auto" />
        {live.audioAvailable && (
          <StageButton label={muted ? "Unmute (M)" : "Mute (M)"} onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX /> : <Volume2 />}
          </StageButton>
        )}
        <StageButton label="Picture" onClick={() => setTools((t) => !t)} active={tools || adjusted}>
          <SlidersHorizontal />
        </StageButton>
        <StageButton label="Save a snapshot" onClick={snapshot} disabled={!isLive}>
          <CameraIcon />
        </StageButton>
        <StageButton label={fullscreen ? "Exit full screen (F)" : "Full screen (F)"} onClick={toggleFullscreen}>
          {fullscreen ? <Minimize2 /> : <Maximize2 />}
        </StageButton>
      </div>
      {isLive && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/10">
          <div className="h-full bg-live transition-[width] duration-500" style={{ width: `${(remaining / BLINK_LIMIT_S) * 100}%` }} />
        </div>
      )}

      {tools && (
        <div className="absolute bottom-16 right-4 w-64 animate-rise-in space-y-4 rounded-xl border border-white/10 bg-black/75 p-4 text-white backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium">Picture</span>
            {adjusted && (
              <button
                className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-white/60 hover:text-white"
                onClick={() => {
                  setBrightness(1);
                  setContrast(1);
                  setSharp(false);
                }}
              >
                <RotateCcw className="size-3" /> Reset
              </button>
            )}
          </div>
          <Slider dark label="Brightness" value={brightness} min={0.5} max={2.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setBrightness} />
          <Slider dark label="Contrast" value={contrast} min={0.5} max={2} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setContrast} />
          <div className="flex items-center justify-between text-[13px]">
            Sharpen
            <Switch label="Sharpen" checked={sharp} onChange={setSharp} />
          </div>
          <p className="text-[11.5px] text-white/50">Only changes how it looks on this device.</p>
        </div>
      )}
    </div>
  );
}

function StageButton({ label, onClick, disabled, active, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-white backdrop-blur-md transition-colors disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4",
        active ? "bg-white/30" : "bg-white/10 hover:bg-white/25",
      )}
    >
      {children}
    </button>
  );
}

function Slider({ label, value, min, max, step, format, onChange, onCommit, disabled, dark }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; onCommit?: (v: number) => void; disabled?: boolean; dark?: boolean }) {
  return (
    <label className={cx("block text-[13px]", disabled && "opacity-50")}>
      <span className="flex justify-between">
        {label}
        <span className={cx("tabular font-mono text-[12px]", dark ? "text-white/60" : "text-fg-muted")}>{format(value)}</span>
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

/** The camera's own settings, from Blink. Only loaded while live, when the bridge is awake anyway. */
export function CameraOptions({ id }: { id: string }) {
  const [settings, setSettings] = useState<CameraSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    setSettings(null);
    api<CameraSettings>(`/api/cameras/${encodeURIComponent(id)}/settings`).then(setSettings, (e) => setError((e as Error).message));
  }, [id]);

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
    <div className="space-y-4">
      {error && <Notice tone="warning">{error}</Notice>}
      {!settings ? (
        !error && (
          <p className="flex items-center gap-2 text-[12.5px] text-fg-muted">
            <Spinner /> Asking Blink…
          </p>
        )
      ) : (
        <>
          {settings.note && <p className="text-[12px] text-fg-subtle">{settings.note}</p>}
          {settings.controls.map((c) => (
            <ControlInput key={c.id} control={c} disabled={!settings.editable || saving === c.id} onChange={(v) => change(c, v)} />
          ))}
        </>
      )}
    </div>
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
      <span className="truncate capitalize">{typeof control.value === "boolean" ? (control.value ? "On" : "Off") : String(control.value ?? "—")}</span>
    </div>
  );
}
