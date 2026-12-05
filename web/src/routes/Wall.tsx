import { Bell, Moon, Play, RefreshCw, Shield, ShieldOff, Thermometer } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMatch, useNavigate, useParams } from "react-router";
import { Button, Dot, Notice, Skeleton, cx, timeAgo } from "../components/ui";
import { ApiError, type Camera } from "../lib/api";
import { Battery, LinkBlink, SignalBars, Systems } from "./Cameras";
import { Brackets, CameraOptions, LiveStage, Osd } from "./Live";

const thumbUrl = (id: string, bust: number) => `/api/cameras/${encodeURIComponent(id)}/thumbnail?v=${bust}`;
const label = (c: Camera) => c.display_name || c.name;

function useCameras() {
  const [cameras, setCameras] = useState<Camera[] | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [needsLink, setNeedsLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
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
  return { cameras, cachedAt, needsLink, error, refreshing, bust, load };
}

/** The selected camera before going live: its latest snapshot, full size, with a big "watch" button. */
function SnapshotStage({ camera, bust, cachedAt, onWatch }: { camera: Camera; bust: number; cachedAt: number | null; onWatch: () => void }) {
  const [ok, setOk] = useState(true);
  useEffect(() => setOk(true), [camera.id, bust]);
  const src = thumbUrl(camera.id, bust);
  const lastMotion = timeAgo(camera.last_motion);
  return (
    <div className="group/snap absolute inset-0">
      {ok ? (
        <>
          <img src={src} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-2xl" />
          <img src={src} alt={`Latest snapshot from ${label(camera)}`} onError={() => setOk(false)} className="relative size-full object-contain" />
        </>
      ) : (
        <div className="flex size-full items-center justify-center text-white/25">
          <Moon className="size-10" />
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgb(0_0_0/0.55))]" />
      <Brackets />
      <Osd
        name={label(camera)}
        status={
          <>
            <span className="inline-flex items-center gap-1.5">
              <Dot tone={camera.online ? "success" : "warning"} /> {camera.online ? "Online" : "Offline"}
            </span>
            <span className="hidden text-white/40 sm:inline">·</span>
            <span className="hidden sm:inline">Snapshot {cachedAt ? timeAgo(cachedAt) : "latest"}</span>
          </>
        }
      />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
        <button
          onClick={onWatch}
          disabled={!camera.online}
          className="inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-full bg-white pl-3 pr-5 text-[14px] sm:h-14 sm:gap-3 sm:pl-5 sm:pr-6 sm:text-[15px] font-semibold text-black shadow-[0_10px_40px_-8px_rgb(0_0_0/0.8)] transition-transform hover:scale-[1.04] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-live text-white">
            <Play className="size-4 translate-x-px fill-current" />
          </span>
          {camera.online ? "Watch live" : "Camera offline"}
        </button>
        <span className="hidden rounded-full bg-black/40 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.1em] text-white/70 backdrop-blur-md sm:inline">
          Enter ↵ · wakes the camera, about 5 s
        </span>
      </div>

      <div className="absolute inset-x-6 bottom-6 hidden flex-wrap items-center gap-2 text-[12px] text-white/85 md:flex">
        {[
          camera.battery && <Battery key="b" level={camera.battery} />,
          <SignalBars key="s" bars={camera.wifi_bars} />,
          camera.temperature_c != null && (
            <span key="t" className="tabular inline-flex items-center gap-1">
              <Thermometer className="size-3.5" />
              {Math.round(camera.temperature_c)}°C
            </span>
          ),
          <span key="a" className="inline-flex items-center gap-1">
            {camera.armed ? <Shield className="size-3.5" /> : <ShieldOff className="size-3.5" />}
            Motion {camera.armed ? "on" : "off"}
          </span>,
          <span key="m">{lastMotion ? `Last motion ${lastMotion}` : "No recent motion"}</span>,
        ]
          .filter(Boolean)
          .map((chip, i) => (
            <span key={i} className="inline-flex h-7 items-center rounded-md bg-black/45 px-2.5 backdrop-blur-md">
              {chip}
            </span>
          ))}
      </div>
    </div>
  );
}

function RailTile({ camera, index, bust, active, live, onClick }: { camera: Camera; index: number; bust: number; active: boolean; live: boolean; onClick: () => void }) {
  const [ok, setOk] = useState(true);
  return (
    <button
      onClick={onClick}
      aria-current={active || undefined}
      className={cx(
        "group relative block aspect-video w-60 shrink-0 cursor-pointer overflow-hidden rounded-lg border bg-black text-left transition-[border-color,box-shadow] lg:w-full",
        active ? "border-accent shadow-[0_0_0_3px_var(--accent-soft)]" : "border-border hover:border-border-strong",
      )}
    >
      {ok ? (
        <img src={thumbUrl(camera.id, bust)} alt="" loading="lazy" onError={() => setOk(false)} className={cx("size-full object-cover transition-opacity", active ? "opacity-100" : "opacity-70 group-hover:opacity-100")} />
      ) : (
        <div className="flex size-full items-center justify-center text-white/25">
          <Moon className="size-5" />
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />
      <span className="absolute left-2 top-2 flex size-5 items-center justify-center rounded bg-black/55 font-mono text-[11px] font-semibold text-white/85 backdrop-blur-md">{index + 1}</span>
      <div className="absolute right-2 top-2 flex gap-1">
        {live && (
          <span className="inline-flex items-center gap-1 rounded-sm bg-live px-1.5 py-px font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
            <span className="size-1.5 animate-pulse rounded-full bg-white" /> Live
          </span>
        )}
        {camera.motion && !live && <span className="rounded-sm bg-live px-1.5 py-px font-mono text-[10px] font-semibold uppercase tracking-wider text-white">Motion</span>}
      </div>
      <div className="absolute inset-x-2.5 bottom-2 flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-white">
        <Dot tone={camera.online ? "success" : "warning"} />
        {camera.kind === "doorbell" && <Bell className="size-3 shrink-0" />}
        <span className="truncate">{label(camera)}</span>
      </div>
    </button>
  );
}

export function Wall() {
  const { id } = useParams();
  const isLive = Boolean(useMatch("/live/:id"));
  const navigate = useNavigate();
  const { cameras, cachedAt, needsLink, error, refreshing, bust, load } = useCameras();
  const [showSystems, setShowSystems] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const selected = cameras?.find((c) => c.id === id) ?? cameras?.[0];

  const pick = useCallback((c: Camera) => navigate(`/c/${encodeURIComponent(c.id)}`), [navigate]);
  const watch = useCallback((c: Camera) => navigate(`/live/${encodeURIComponent(c.id)}`), [navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!cameras || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= cameras.length) pick(cameras[n - 1]);
      else if (e.key === "Enter" && !target.closest("button, a") && selected && !isLive && selected.online) watch(selected);
      else if (e.key === "Escape" && selected && isLive && !document.fullscreenElement) pick(selected);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cameras, selected, isLive, pick, watch]);

  if (needsLink) return <LinkBlink onLinked={() => void load(true)} />;

  const online = cameras?.filter((c) => c.online).length ?? 0;

  return (
    <div className="flex flex-col gap-4 p-3 sm:p-4 lg:h-[calc(100dvh-3.5rem)] lg:flex-row">
      {/* ---------------------------------------------------------------- stage */}
      <div ref={stageRef} className="relative aspect-video overflow-hidden rounded-xl border border-border bg-black lg:aspect-auto lg:min-h-0 lg:flex-1">
        {!selected ? (
          cameras && cameras.length === 0 ? (
            <div className="flex size-full items-center justify-center text-[13px] text-white/50">Blink reports no cameras on this account.</div>
          ) : (
            <Skeleton className="size-full rounded-none bg-white/5" />
          )
        ) : isLive ? (
          <LiveStage key={selected.id} id={selected.id} name={label(selected)} stageRef={stageRef} onStop={() => pick(selected)} />
        ) : (
          <SnapshotStage camera={selected} bust={bust} cachedAt={cachedAt} onWatch={() => watch(selected)} />
        )}
      </div>

      {/* ----------------------------------------------------------------- rail */}
      <aside className="flex shrink-0 flex-col gap-3 lg:min-h-0 lg:w-[320px]">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-semibold tracking-tight">Cameras</h1>
            <p className="text-[12px] text-fg-muted">{cameras ? `${online} of ${cameras.length} online` : "Loading…"}</p>
          </div>
          <Button size="sm" variant={showSystems ? "secondary" : "outline"} icon={<Shield />} onClick={() => setShowSystems((v) => !v)}>
            Arm
          </Button>
          <Button size="icon-sm" variant="outline" aria-label="Refresh snapshots" title="Refresh snapshots (wakes the bridge)" busy={refreshing} onClick={() => void load(true)}>
            <RefreshCw />
          </Button>
        </div>

        {error && <Notice>{error}</Notice>}
        {showSystems && <Systems onClose={() => setShowSystems(false)} />}

        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:overflow-x-visible lg:pb-0">
          {!cameras
            ? [0, 1, 2].map((i) => <Skeleton key={i} className="aspect-video w-60 shrink-0 rounded-lg lg:w-full" />)
            : cameras.map((c, i) => <RailTile key={c.id} camera={c} index={i} bust={bust} active={c.id === selected?.id} live={isLive && c.id === selected?.id} onClick={() => pick(c)} />)}

          {isLive && selected && (
            <section className="hidden shrink-0 rounded-xl border border-border bg-surface lg:block">
              <h2 className="border-b border-border px-4 py-2.5 text-[13px] font-medium">{label(selected)} settings</h2>
              <div className="px-4 py-4">
                <CameraOptions id={selected.id} />
              </div>
            </section>
          )}
        </div>

        <p className="hidden shrink-0 font-mono text-[11px] text-fg-subtle lg:block">
          <span className="text-fg-muted">1–{cameras?.length ?? 9}</span> pick · <span className="text-fg-muted">Enter</span> watch · <span className="text-fg-muted">Esc</span> stop ·{" "}
          <span className="text-fg-muted">F</span> full screen · <span className="text-fg-muted">M</span> mute
        </p>
      </aside>
    </div>
  );
}
