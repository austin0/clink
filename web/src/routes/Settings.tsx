import { Fingerprint, Gauge, Link2Off, Plus, Power, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Notice, Section, Spinner, cx, timeAgo } from "../components/ui";
import { api, type BlinkStatus, type BridgeStatus, type Passkey, type PerfResults } from "../lib/api";
import { passkeyErrorMessage, registerPasskey } from "../lib/passkeys";

function Passkeys() {
  const [keys, setKeys] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<{ passkeys: Passkey[] }>("/auth/passkeys").then((r) => setKeys(r.passkeys)), []);
  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    setBusy("add");
    setError(null);
    try {
      await registerPasskey();
      await load();
    } catch (e) {
      setError(passkeyErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await api(`/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title="Passkeys"
      description="The only way in. Add one for each device you watch from, so losing one doesn't lock you out."
      actions={
        <Button size="sm" variant="primary" busy={busy === "add"} onClick={add} icon={<Plus className="size-4" />}>
          Add passkey
        </Button>
      }
    >
      {error && <div className="mb-3"><Notice>{error}</Notice></div>}
      {!keys ? (
        <Spinner />
      ) : (
        <ul className="divide-y divide-border">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 py-2.5">
              <Fingerprint className="size-4 text-fg-subtle" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {k.name}
                  {k.current && <Badge tone="accent">This session</Badge>}
                </div>
                <div className="text-xs text-fg-subtle">
                  Added {timeAgo(k.createdAt)}
                  {k.lastUsedAt ? ` · last used ${timeAgo(k.lastUsedAt)}` : ""}
                </div>
              </div>
              <Button size="icon" variant="ghost" aria-label={`Remove ${k.name}`} disabled={keys.length <= 1} busy={busy === k.id} onClick={() => remove(k.id)}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function BlinkAccount() {
  const [status, setStatus] = useState<BlinkStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus((await api<{ blink: BlinkStatus }>("/api/blink")).blink);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const unlink = async () => {
    if (!confirm("Unlink Blink? clink forgets the Blink sign-in and you'll need to link it again.")) return;
    setLoading(true);
    try {
      await api("/api/blink/logout", { json: {} });
      setStatus(null);
      location.assign("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  return (
    <Section title="Blink account" description="clink keeps Blink's sign-in token, never your password.">
      {error && <div className="mb-3"><Notice>{error}</Notice></div>}
      {status ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <div className="font-medium">{status.account ?? "Not linked"}</div>
            <div className="text-xs text-fg-subtle">
              {status.ready ? `${status.camera_count} cameras` : status.last_error ?? status.state}
            </div>
          </div>
          {status.ready && (
            <Button size="sm" variant="danger" busy={loading} onClick={unlink} icon={<Link2Off className="size-4" />}>
              Unlink
            </Button>
          )}
        </div>
      ) : (
        <Button size="sm" busy={loading} onClick={check}>
          Check account (wakes the bridge)
        </Button>
      )}
    </Section>
  );
}

const ms = (v?: number) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);
const median = (xs: number[]) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

function Bridge() {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [perf, setPerf] = useState<PerfResults | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [s, p] = await Promise.all([api<BridgeStatus>("/api/status"), api<PerfResults>("/api/perf")]);
    setStatus(s);
    setPerf(p);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const pick = async (tier: "basic" | "lite") => {
    setBusy(tier);
    await api("/api/perf/tier", { json: { tier } });
    await load();
    setBusy(null);
  };
  const stop = async () => {
    setBusy("stop");
    await api("/api/perf/stop", { json: {} });
    await load();
    setBusy(null);
  };

  return (
    <Section
      title="Bridge"
      description="The container that talks to Blink. It sleeps when nobody is watching, so you only pay while it runs."
      actions={
        <Button size="sm" variant="secondary" busy={busy === "stop"} onClick={stop} icon={<Power className="size-4" />}>
          Put to sleep
        </Button>
      }
    >
      {!status || !perf ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-fg-muted">Size for this browser:</span>
            {(["basic", "lite"] as const).map((t) => (
              <button
                key={t}
                onClick={() => pick(t)}
                disabled={busy !== null}
                className={cx(
                  "cursor-pointer rounded-lg border px-3 py-1 text-sm transition-colors",
                  status.tier === t ? "border-accent bg-accent-soft text-accent" : "border-border hover:border-border-strong",
                )}
              >
                {t}
                {t === status.configuredTier && <span className="ml-1 text-xs text-fg-subtle">(default)</span>}
              </button>
            ))}
            <Badge tone={status.bridgeRunning ? "success" : "neutral"} className="ml-auto">
              {status.bridgeRunning ? "Awake" : "Asleep"}
            </Badge>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 text-xs text-fg-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Size</th>
                  <th className="px-3 py-2 font-medium">Wake → bridge up</th>
                  <th className="px-3 py-2 font-medium">Wake → Blink ready</th>
                  <th className="px-3 py-2 font-medium">Open → first video</th>
                  <th className="px-3 py-2 font-medium">CPU while live</th>
                  <th className="px-3 py-2 font-medium">Peak memory</th>
                  <th className="px-3 py-2 font-medium">Runs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(["basic", "lite"] as const).map((t) => {
                  const r = perf.results[t];
                  const cold = r?.coldStarts ?? [];
                  const runs = r?.liveRuns ?? [];
                  const num = (xs: (number | undefined)[]) => xs.filter((x): x is number => x != null);
                  return (
                    <tr key={t}>
                      <td className="px-3 py-2 font-medium">{t}</td>
                      <td className="px-3 py-2 tabular-nums">{ms(median(num(cold.map((c) => c.portReadyMs))))}</td>
                      <td className="px-3 py-2 tabular-nums">{ms(median(num(cold.map((c) => c.blinkReadyMs))))}</td>
                      <td className="px-3 py-2 tabular-nums">{ms(median(num(runs.map((x) => x.firstMediaMs))))}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {median(num(runs.map((x) => x.avgCpuPct))) != null ? `${median(num(runs.map((x) => x.avgCpuPct)))}% of a vCPU` : "—"}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {median(num(runs.map((x) => x.peakRssMib))) != null ? `${median(num(runs.map((x) => x.peakRssMib)))} MiB` : "—"}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-fg-muted">
                        {cold.length} wakes · {runs.length} streams
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-subtle">
            <Gauge className="size-3.5" /> Medians. To measure a cold start, put the bridge to sleep, then open a camera.
          </p>
        </>
      )}
    </Section>
  );
}

export function Settings() {
  return (
    <div className="mx-auto max-w-3xl animate-fade-in space-y-5">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      <Passkeys />
      <BlinkAccount />
      <Bridge />
    </div>
  );
}
