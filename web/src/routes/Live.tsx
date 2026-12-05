import { ArrowLeft, Camera as CameraIcon, Maximize2, Minimize2, RotateCw, SlidersHorizontal, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { Button, Spinner, cx } from "../components/ui";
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
  const v = Number(localStorage.getItem(key));
  return Number.isFinite(v) && localStorage.getItem(key) !== null ? v : fallback;
}

export function Live() {
  const { id = "" } = useParams();
  const location = useLocation();
  const name = (location.state as { name?: string } | null)?.name ?? "Live view";
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const live = useLiveStream(id, video);
  const [muted, setMuted] = useState(() => localStorage.getItem("clink.muted") === "1");
  const [tools, setTools] = useState(false);
  const [brightness, setBrightness] = useState(() => storedNumber(`clink.brightness.${id}`, 1));
  const [contrast, setContrast] = useState(() => storedNumber(`clink.contrast.${id}`, 1));
  const [sharp, setSharp] = useState(() => localStorage.getItem(`clink.sharp.${id}`) === "1");
  const [fullscreen, setFullscreen] = useState(false);
  const now = useNow(live.phase === "live");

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
  const loading = live.phase !== "live" && live.phase !== "error" && live.phase !== "ended";

  return (
    <div className="animate-fade-in">
      <svg width="0" height="0" className="absolute" aria-hidden>
        <filter id="clink-sharpen">
          <feConvolveMatrix order="3" kernelMatrix="0 -0.5 0 -0.5 3 -0.5 0 -0.5 0" preserveAlpha="true" />
        </filter>
      </svg>

      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/" className="inline-flex size-9 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Back to cameras">
            <ArrowLeft className="size-5" />
          </Link>
          <h1 className="truncate text-lg font-semibold tracking-tight">{name}</h1>
          {live.phase === "live" && (
            <span className="inline-flex animate-pulse-live items-center gap-1.5 rounded-full bg-live-soft px-2.5 py-0.5 text-xs font-semibold tracking-wide text-live">
              <span className="size-1.5 rounded-full bg-live" />
              LIVE
            </span>
          )}
        </div>
        {live.phase === "live" && (
          <div className="hidden text-right text-xs text-fg-muted sm:block">
            <div className="font-mono tabular-nums">
              {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} left
            </div>
            <div className="text-fg-subtle">then clink reconnects</div>
          </div>
        )}
      </div>

      <div ref={stage} className={cx("group relative overflow-hidden bg-black", fullscreen ? "h-full w-full" : "aspect-video rounded-2xl border border-border shadow-[var(--shadow)]")}>
        <video ref={video} className="live-video size-full object-contain" style={{ filter }} playsInline autoPlay muted={muted} />

        {live.phase === "live" && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10">
            <div className="h-full bg-live/80 transition-[width] duration-500" style={{ width: `${(remaining / BLINK_LIMIT_S) * 100}%` }} />
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="w-64 animate-rise-in space-y-2.5">
              {STEPS.map((step, i) => {
                const current = STEPS.findIndex((s) => s.phase.includes(live.phase));
                const done = i < current;
                const active = i === current;
                return (
                  <div key={step.label} className={cx("flex items-center gap-3 text-sm", done ? "text-white/50" : active ? "text-white" : "text-white/30")}>
                    {active ? <Spinner className="size-4 text-white" /> : <span className={cx("size-4 rounded-full border-2", done ? "border-accent bg-accent" : "border-white/30")} />}
                    {step.label}
                  </div>
                );
              })}
              {live.message && <p className="pt-1 text-xs text-white/60">{live.message}</p>}
            </div>
          </div>
        )}

        {(live.phase === "error" || live.phase === "ended") && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70">
            <div className="max-w-sm px-6 text-center">
              <p className="text-sm text-white">{live.message}</p>
              {live.retryable && (
                <Button variant="primary" className="mt-4" onClick={live.retry} icon={<RotateCw className="size-4" />}>
                  Try again
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="absolute right-3 top-3 flex gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
          {live.audioAvailable && (
            <ToolButton label={muted ? "Unmute" : "Mute"} onClick={() => setMuted((m) => !m)}>
              {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </ToolButton>
          )}
          <ToolButton label="Picture" onClick={() => setTools((t) => !t)} active={tools}>
            <SlidersHorizontal className="size-4" />
          </ToolButton>
          <ToolButton label="Snapshot" onClick={snapshot}>
            <CameraIcon className="size-4" />
          </ToolButton>
          <ToolButton label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </ToolButton>
        </div>

        {tools && (
          <div className="absolute right-3 top-14 w-60 animate-rise-in rounded-xl border border-white/10 bg-black/70 p-4 text-white backdrop-blur-md">
            <Slider label="Brightness" value={brightness} min={0.5} max={2.5} onChange={setBrightness} />
            <Slider label="Contrast" value={contrast} min={0.5} max={2} onChange={setContrast} />
            <label className="mt-3 flex cursor-pointer items-center justify-between text-xs">
              Sharpen
              <input type="checkbox" checked={sharp} onChange={(e) => setSharp(e.target.checked)} className="accent-[var(--accent)]" />
            </label>
            <button
              className="mt-3 text-xs text-white/60 underline-offset-2 hover:underline"
              onClick={() => {
                setBrightness(1);
                setContrast(1);
                setSharp(false);
              }}
            >
              Reset
            </button>
          </div>
        )}
      </div>

      <p className="mt-3 text-xs text-fg-subtle">
        Blink ends every live view after about five minutes; clink starts a new one for you. Leaving this page stops the stream.
      </p>
    </div>
  );
}

function ToolButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx("inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-white backdrop-blur-md transition-colors", active ? "bg-white/30" : "bg-black/45 hover:bg-black/65")}
    >
      {children}
    </button>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="mb-2.5 block text-xs">
      <span className="flex justify-between">
        {label}
        <span className="font-mono tabular-nums text-white/60">{Math.round(value * 100)}%</span>
      </span>
      <input type="range" min={min} max={max} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-[var(--accent)]" />
    </label>
  );
}
