import type { Bridge } from "./bridge";

export interface Env {
  /** Set by the version_metadata binding; changes on every deploy. */
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
  BRIDGE: DurableObjectNamespace<Bridge>;
  ASSETS: Fetcher;
  /** One-time code that allows registering the first passkey. */
  SETUP_CODE?: string;
  /** Recovery: set to a new value to wipe all passkeys and sessions. */
  RESET_PASSKEYS?: string;
  INSTANCE_TYPE?: string;
  IDLE_MINUTES?: string;
}
