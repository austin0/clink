import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Plays a camera's live view: fragmented MP4 over a WebSocket into Media
 * Source Extensions, held about half a second behind the newest frame.
 *
 * Bridge messages (JSON text frames): status{state,message}, ready{video_codec,
 * audio_codec}, error{message,retryable}, ended{message,retryable}. Every
 * binary frame is a piece of the MP4 stream, starting with the init segment.
 */
export type Phase = "connecting" | "waking" | "receiving" | "live" | "reconnecting" | "ended" | "error";

export interface LiveState {
  phase: Phase;
  message: string;
  audioAvailable: boolean;
  liveSince: number | null;
  retryable: boolean;
}

// Live edge tuning, from the original player (one fragment per frame).
const TARGET = 0.5;
const LOW = 0.25;
const SLOW_RATE = 0.9;
const DRIFT = 1.0;
const CATCH_UP_RATE = 1.15;
const JUMP = 1.5;
const TRIM_AFTER = 30;
const KEEP_BEHIND = 10;
const MAX_QUEUE = 600;
const MAX_AUTO_RECONNECTS = 6;

function maintainEdge(video: HTMLVideoElement, sb: SourceBuffer): boolean {
  const ranges = sb.buffered;
  if (!ranges.length) return false;
  const start = ranges.start(0);
  const end = ranges.end(ranges.length - 1);
  let now = video.currentTime;
  let inside = false;
  for (let i = 0; i < ranges.length; i++) {
    if (now >= ranges.start(i) && now <= ranges.end(i)) {
      inside = true;
      break;
    }
    if (now < ranges.start(i)) {
      video.currentTime = ranges.start(i);
      now = video.currentTime;
      inside = true;
      break;
    }
  }
  const lag = end - now;
  const setRate = (r: number) => {
    if (video.playbackRate !== r) video.playbackRate = r;
  };
  if (lag > JUMP || !inside) {
    video.currentTime = Math.max(start, end - TARGET);
    now = video.currentTime;
    setRate(1);
  } else if (lag > DRIFT) setRate(CATCH_UP_RATE);
  else if (lag < LOW) setRate(SLOW_RATE);
  else if ((video.playbackRate > 1 && lag <= TARGET) || (video.playbackRate < 1 && lag >= TARGET)) setRate(1);
  if (!sb.updating && now - start > TRIM_AFTER) {
    sb.remove(start, now - KEEP_BEHIND);
    return true;
  }
  return false;
}

function joinQueue(queue: Uint8Array[]): Uint8Array {
  if (queue.length === 1) return queue.shift()!;
  const total = queue.reduce((n, q) => n + q.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  while (queue.length) {
    const part = queue.shift()!;
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function useLiveStream(cameraId: string, video: React.RefObject<HTMLVideoElement | null>) {
  const [state, setState] = useState<LiveState>({
    phase: "connecting",
    message: "Waking the bridge…",
    audioAvailable: false,
    liveSince: null,
    retryable: false,
  });
  const [attempt, setAttempt] = useState(0);
  const autoReconnects = useRef(0);

  const retry = useCallback(() => {
    autoReconnects.current = 0;
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    let disposed = false;
    let ms: MediaSource | null = null;
    let sb: SourceBuffer | null = null;
    let objectUrl: string | null = null;
    const queue: Uint8Array[] = [];
    const update = (patch: Partial<LiveState>) => {
      if (!disposed) setState((s) => ({ ...s, ...patch }));
    };

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/api/live/${encodeURIComponent(cameraId)}`);
    ws.binaryType = "arraybuffer";
    update({
      phase: attempt > 0 && autoReconnects.current > 0 ? "reconnecting" : "connecting",
      message: autoReconnects.current > 0 ? "Reconnecting…" : "Waking the bridge…",
      retryable: false,
    });

    const fail = (message: string, retryable: boolean) => {
      update({ phase: "error", message, retryable });
      try {
        ws.close();
      } catch {
        /* closed */
      }
    };

    const pump = () => {
      if (disposed || !sb || !ms || ms.readyState !== "open" || sb.updating) return;
      try {
        if (maintainEdge(el, sb)) return;
      } catch {
        /* try again on the next update */
      }
      if (!queue.length) {
        if (el.paused && sb.buffered.length) {
          void el.play().then(
            () => update({ phase: "live", message: "", liveSince: Date.now() }),
            () => {
              // Autoplay with sound was blocked: start muted instead.
              el.muted = true;
              void el.play().then(() => update({ phase: "live", message: "", liveSince: Date.now() }));
            },
          );
        }
        return;
      }
      const chunk = joinQueue(queue);
      try {
        sb.appendBuffer(chunk as BufferSource);
      } catch (err) {
        if ((err as Error).name === "QuotaExceededError" && sb.buffered.length) {
          const end = sb.buffered.end(sb.buffered.length - 1);
          sb.remove(0, Math.max(0, end - 8));
          queue.unshift(chunk);
          return;
        }
        fail(`The browser rejected the video: ${(err as Error).message}`, true);
      }
    };

    const setupMedia = (videoCodec: string, audioCodec: string) => {
      let mime = `video/mp4; codecs="${videoCodec}${audioCodec ? `,${audioCodec}` : ""}"`;
      let audio = Boolean(audioCodec);
      if (!MediaSource.isTypeSupported(mime) && audioCodec) {
        mime = `video/mp4; codecs="${videoCodec}"`;
        audio = false;
      }
      if (!MediaSource.isTypeSupported(mime)) {
        fail(`This browser can't play ${videoCodec}.`, false);
        return;
      }
      update({ audioAvailable: audio });
      ms = new MediaSource();
      objectUrl = URL.createObjectURL(ms);
      el.src = objectUrl;
      ms.addEventListener("sourceopen", () => {
        if (disposed || !ms) return;
        try {
          sb = ms.addSourceBuffer(mime);
          sb.mode = "segments";
          sb.addEventListener("updateend", pump);
          pump();
        } catch (err) {
          fail(`Could not start the video buffer: ${(err as Error).message}`, true);
        }
      });
    };

    ws.onmessage = (event) => {
      if (typeof event.data === "string") {
        let msg: { type?: string; state?: string; message?: string; retryable?: boolean; video_codec?: string; audio_codec?: string };
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.type === "status") {
          update({ phase: "waking", message: msg.message || "Waking the camera…" });
        } else if (msg.type === "ready") {
          update({ phase: "receiving", message: "Receiving picture…" });
          setupMedia(msg.video_codec || "avc1.42E01E", msg.audio_codec || "");
        } else if (msg.type === "error") {
          fail(msg.message || "The live view failed.", msg.retryable !== false);
        } else if (msg.type === "ended") {
          if (msg.retryable && autoReconnects.current < MAX_AUTO_RECONNECTS) {
            // Blink ends every live view after about five minutes: start a new one.
            autoReconnects.current += 1;
            update({ phase: "reconnecting", message: "Blink ended the view. Reconnecting…" });
            setAttempt((n) => n + 1);
          } else {
            update({ phase: "ended", message: msg.message || "The live view ended.", retryable: true });
          }
        }
        return;
      }
      if (queue.length > MAX_QUEUE) {
        fail("The browser couldn't keep up with the live video.", true);
        return;
      }
      queue.push(new Uint8Array(event.data as ArrayBuffer));
      pump();
    };
    ws.onerror = () => {
      if (!disposed) fail("Lost the connection to the bridge.", true);
    };
    ws.onclose = (event) => {
      if (disposed) return;
      setState((s) =>
        s.phase === "live" || s.phase === "receiving" || s.phase === "waking" || s.phase === "connecting"
          ? { ...s, phase: "error", message: event.reason || "The live view closed.", retryable: true }
          : s,
      );
    };

    return () => {
      disposed = true;
      ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "stop" }));
        ws.close();
      } catch {
        /* closed */
      }
      el.removeAttribute("src");
      el.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [cameraId, attempt, video]);

  return { ...state, retry };
}
