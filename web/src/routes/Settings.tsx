import { Fingerprint, Link2Off, Monitor, Moon, Plus, Power, RefreshCw, Settings as SettingsIcon, Sun, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTheme } from "../lib/theme";
import { Badge, Button, Dot, Notice, PageHeader, Panel, Row, Segmented, Skeleton, Spinner, timeAgo } from "../components/ui";
import { api, type BlinkStatus, type BridgeStatus, type Passkey } from "../lib/api";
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
  const remove = async (k: Passkey) => {
    if (!confirm(`Remove the passkey "${k.name}"? Devices using it will be signed out.`)) return;
    setBusy(k.id);
    setError(null);
    try {
      await api(`/auth/passkeys/${encodeURIComponent(k.id)}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel
      title="Passkeys"
      description="The only way in. Add one on each device you watch from, so losing one doesn't lock you out."
      actions={
        <Button variant="primary" busy={busy === "add"} onClick={add} icon={<Plus />}>
          Add passkey
        </Button>
      }
    >
      {error && (
        <div className="border-b border-border p-4">
          <Notice>{error}</Notice>
        </div>
      )}
      {!keys ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-24" />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-fg-muted">
                <Fingerprint className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  <span className="truncate">{k.name}</span>
                  {k.current && <Badge tone="accent">This device</Badge>}
                </div>
                <div className="text-[12px] text-fg-muted">
                  Added {timeAgo(k.createdAt)}
                  {k.lastUsedAt ? ` · last used ${timeAgo(k.lastUsedAt)}` : ""}
                </div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove ${k.name}`}
                title={keys.length <= 1 ? "You can't remove your only passkey" : `Remove ${k.name}`}
                disabled={keys.length <= 1}
                busy={busy === k.id}
                onClick={() => remove(k)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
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
    if (!confirm("Unlink Blink? clink forgets the Blink sign-in, and you'll need to link it again to see your cameras.")) return;
    setLoading(true);
    try {
      await api("/api/blink/logout", { json: {} });
      location.assign("/");
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };
  return (
    <Panel
      title="Blink account"
      description="clink keeps Blink's sign-in token, never your password."
      actions={
        status?.ready ? (
          <Button variant="danger" busy={loading} onClick={unlink} icon={<Link2Off />}>
            Unlink
          </Button>
        ) : (
          <Button variant="outline" busy={loading} onClick={check} icon={<RefreshCw />}>
            {status ? "Check again" : "Check"}
          </Button>
        )
      }
    >
      {error && (
        <div className="border-b border-border p-4">
          <Notice>{error}</Notice>
        </div>
      )}
      {status ? (
        <dl>
          <Row label="Account">{status.account ?? <span className="text-fg-muted">Not linked</span>}</Row>
          <Row label="Status">
            <Dot tone={status.ready ? "success" : "warning"} />
            {status.ready ? "Connected" : (status.last_error ?? status.state)}
          </Row>
          {status.ready && <Row label="Cameras">{status.camera_count}</Row>}
        </dl>
      ) : (
        <p className="px-4 py-3.5 text-[13px] text-fg-muted">Checking asks Blink directly, so it wakes the bridge for a few minutes.</p>
      )}
    </Panel>
  );
}

const SIZES = { lite: "Lite · 1/16 vCPU, 256 MiB", basic: "Basic · ¼ vCPU, 1 GiB" };

function Bridge() {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<BridgeStatus>("/api/status").then(setStatus), []);
  useEffect(() => {
    void load();
  }, [load]);
  const sleep = async () => {
    setBusy(true);
    try {
      await api("/api/bridge/sleep", { json: {} });
      await load();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      title="Bridge"
      description="The container that talks to Blink. It sleeps when nobody's watching, so it only costs anything while awake."
      actions={
        status?.bridgeRunning && (
          <Button variant="outline" busy={busy} onClick={sleep} icon={<Power />}>
            Sleep now
          </Button>
        )
      }
    >
      {!status ? (
        <div className="p-4">
          <Spinner />
        </div>
      ) : (
        <dl>
          <Row label="Status">
            <Dot tone={status.bridgeRunning ? "success" : "neutral"} pulse={status.bridgeRunning} />
            {status.bridgeRunning ? "Awake" : "Asleep"}
            <span className="text-fg-subtle">{status.bridgeRunning ? "· sleeps a few minutes after the last viewer leaves" : "· wakes when you open a camera"}</span>
          </Row>
          <Row label="Size">{SIZES[status.size]}</Row>
        </dl>
      )}
    </Panel>
  );
}

function Appearance() {
  const [theme, setTheme] = useTheme();
  return (
    <Panel title="Appearance">
      <dl>
        <Row label="Theme">
          <Segmented
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: "dark", label: <><Moon /> Dark</> },
              { value: "light", label: <><Sun /> Light</> },
            ]}
          />
          <span className="hidden items-center gap-1 text-[12px] text-fg-subtle sm:inline-flex">
            <Monitor className="size-3.5" /> Saved on this device
          </span>
        </Row>
      </dl>
    </Panel>
  );
}

export function Settings() {
  return (
    <div className="mx-auto max-w-3xl animate-fade-in px-4 py-7 sm:px-6 sm:py-10">
      <PageHeader
        eyebrow={
          <>
            <SettingsIcon /> Settings
          </>
        }
        title="Settings"
      />
      <div className="space-y-5">
        <Passkeys />
        <BlinkAccount />
        <Bridge />
        <Appearance />
      </div>
    </div>
  );
}
