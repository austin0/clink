export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch(path, {
    ...init,
    method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
    headers,
    body,
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string };
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event("clink:signed-out"));
    throw new ApiError(data.error ?? data.message ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

// ------------------------------------------------------------------- types
export interface AuthState {
  signedIn: boolean;
  hasPasskeys: boolean;
  setupConfigured: boolean;
}

export interface BlinkStatus {
  state: string;
  ready: boolean;
  account: string | null;
  camera_count: number;
  last_error: string | null;
}

export interface Camera {
  id: string;
  name: string;
  display_name: string;
  kind: "doorbell" | "outdoor" | "mini" | "camera" | string;
  model: string;
  online: boolean;
  status: string;
  battery: string | null;
  wifi_strength: number | null;
  wifi_bars: number | null;
  temperature_c: number | null;
  motion: boolean;
  armed: boolean;
  last_motion: string | null;
  thumbnail_path: string;
}

export interface System {
  name: string;
  armed: boolean;
}

export interface Control {
  id: string;
  label: string;
  kind: "bool" | "range" | "select" | "text";
  value: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

export interface CameraSettings {
  editable: boolean;
  note?: string;
  controls: Control[];
}

export interface BridgeStatus {
  tier: "basic" | "lite";
  configuredTier: "basic" | "lite";
  bridgeRunning: boolean;
}

export interface Passkey {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt?: number;
  current: boolean;
}

export interface ColdStart {
  tier: string;
  at: string;
  portReadyMs?: number;
  blinkReadyMs?: number;
  blinkState?: string;
  error?: string;
}

export interface LiveRun {
  tier: string;
  camera: string;
  at: string;
  firstMediaMs?: number;
  durationMs?: number;
  bytes: number;
  mbps?: number;
  avgCpuPct?: number;
  peakRssMib?: number;
  samples: number;
}

export interface PerfResults {
  tier: string;
  results: Record<string, { running: boolean; coldStarts: ColdStart[]; liveRuns: LiveRun[] }>;
}
