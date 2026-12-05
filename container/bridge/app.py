"""clink bridge: Blink session, camera API and live view, inside a Cloudflare Container.

The bridge is only ever reached through clink's Worker, which authenticates the
viewer first. As a second lock, every request must carry the per-start key the
Worker passes in BRIDGE_KEY; without it the bridge answers 404 to everything.
"""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import json
import logging
import os
import shutil
import time
from pathlib import Path

from aiohttp import WSMsgType, web

from .blink_service import BlinkManager
from .camera_settings import SettingsError
from .live import LiveManager

VERSION = "0.1.0"
LOGGER = logging.getLogger("clink.bridge")


class Bridge:
    def __init__(self) -> None:
        data_dir = Path(os.environ.get("BLINK_DATA_DIR", "/data"))
        data_dir.mkdir(parents=True, exist_ok=True)
        self.data_dir = data_dir
        self.key = os.environ.get("BRIDGE_KEY", "").strip()
        self.max_live_seconds = int(os.environ.get("MAX_LIVE_SECONDS", "285"))
        # The container's disk is wiped between runs; the Worker hands the last
        # saved Blink session back in and reads refreshed ones from /internal/session.
        seed = os.environ.get("BLINK_SESSION_JSON", "").strip()
        session_file = data_dir / "blink_session.json"
        if seed and not session_file.exists():
            session_file.write_text(seed, encoding="utf-8")
            os.chmod(session_file, 0o600)
        self.manager = BlinkManager(data_dir)
        self.live = LiveManager(
            self.manager.camera_lookup,
            self.max_live_seconds,
            audio_lookup=self.manager.record_audio,
        )

    def health(self) -> dict:
        return {
            "ok": True,
            "version": VERSION,
            "blink": self.manager.status(),
            "live": len(self.live.active()),
        }


BRIDGE: Bridge | None = None


def _bridge() -> Bridge:
    assert BRIDGE is not None
    return BRIDGE


def _json_error(message: str, status: int) -> web.Response:
    return web.json_response({"ok": False, "error": message}, status=status)


@web.middleware
async def key_middleware(request: web.Request, handler):
    key = BRIDGE.key if BRIDGE else ""
    supplied = request.headers.get("X-Bridge-Key", "")
    if not key or not supplied or not hmac.compare_digest(supplied, key):
        raise web.HTTPNotFound()
    return await handler(request)


@web.middleware
async def error_middleware(request: web.Request, handler):
    try:
        return await handler(request)
    except web.HTTPException:
        raise
    except asyncio.CancelledError:
        raise
    except Exception:  # noqa: BLE001 - API errors must stay JSON
        LOGGER.exception("Unhandled error on %s %s", request.method, request.path)
        return _json_error("The bridge hit an internal error.", 500)


async def _json_body(request: web.Request) -> dict | None:
    if request.content_type != "application/json":
        return None
    try:
        payload = await request.json()
    except ValueError:
        return None
    return payload if isinstance(payload, dict) else None


# ------------------------------------------------------------------ status
async def health(request: web.Request) -> web.Response:
    return web.json_response(_bridge().health())


# ----------------------------------------------------------------- cameras
async def cameras(request: web.Request) -> web.Response:
    manager = _bridge().manager
    if manager.state != "ready":
        return web.json_response(
            {"ok": False, "error": "Blink account is not linked.", "blink": manager.status()},
            status=409,
        )
    return web.json_response({"ok": True, "cameras": manager.cameras()})


async def camera_thumbnail(request: web.Request) -> web.Response:
    image = await _bridge().manager.thumbnail(request.match_info["camera_id"])
    if not image:
        return web.Response(status=404, text="No thumbnail")
    return web.Response(body=image, content_type="image/jpeg", headers={"Cache-Control": "no-store"})


async def camera_settings(request: web.Request) -> web.Response:
    try:
        result = await _bridge().manager.camera_settings(request.match_info["camera_id"])
    except Exception as exc:  # noqa: BLE001 - report Blink errors to the page
        LOGGER.warning("Could not read camera settings: %s", exc)
        return _json_error("Could not read this camera's options.", 502)
    if result is None:
        return _json_error("Camera not found.", 404)
    return web.json_response({"ok": True, **result})


async def camera_settings_update(request: web.Request) -> web.Response:
    payload = await _json_body(request)
    if payload is None:
        return _json_error("Send a JSON object.", 400)
    camera_id = request.match_info["camera_id"]
    try:
        result = await _bridge().manager.update_camera_settings(camera_id, payload.get("changes"))
    except SettingsError as exc:
        return _json_error(str(exc), 400)
    except RuntimeError as exc:
        return _json_error(str(exc), 502)
    if result is None:
        return _json_error("Camera not found.", 404)
    # "Record audio" may have been switched back on; let live view try it again.
    _bridge().live.clear_silent(camera_id)
    return web.json_response({"ok": True, **result})


async def systems(request: web.Request) -> web.Response:
    return web.json_response({"ok": True, "systems": _bridge().manager.systems()})


async def system_arm(request: web.Request) -> web.Response:
    payload = await _json_body(request)
    armed = payload.get("armed") if payload else None
    if not isinstance(armed, bool):
        return _json_error("armed must be true or false.", 400)
    manager = _bridge().manager
    result = await manager.set_armed(request.match_info["name"], armed)
    if result is None:
        return _json_error("System not found.", 404)
    if not result:
        return _json_error("Blink did not accept that change.", 502)
    return web.json_response({"ok": True, "systems": manager.systems()})


# ------------------------------------------------------------ Blink account
async def blink_status(request: web.Request) -> web.Response:
    return web.json_response({"ok": True, "blink": _bridge().manager.status()})


async def blink_login(request: web.Request) -> web.Response:
    payload = await _json_body(request)
    if payload is None:
        return web.json_response({"status": "error", "message": "Send a JSON object."}, status=400)
    result = await _bridge().manager.begin_login(
        str(payload.get("email", "")), str(payload.get("password", ""))
    )
    return web.json_response(result, status=200 if result["status"] != "error" else 400)


async def blink_verify(request: web.Request) -> web.Response:
    payload = await _json_body(request)
    if payload is None:
        return web.json_response({"status": "error", "message": "Send a JSON object."}, status=400)
    result = await _bridge().manager.verify_2fa(str(payload.get("code", "")))
    return web.json_response(result, status=200 if result["status"] != "error" else 400)


async def blink_import(request: web.Request) -> web.Response:
    payload = await _json_body(request)
    if payload is None:
        return web.json_response({"status": "error", "message": "Send a JSON object."}, status=400)
    result = await _bridge().manager.import_session(payload.get("session"))
    return web.json_response(result, status=200 if result["status"] != "error" else 400)


async def blink_logout(request: web.Request) -> web.Response:
    await _bridge().live.close()
    await _bridge().manager.reset()
    return web.json_response({"ok": True})


# --------------------------------------------------------------- live view
async def live_ws(request: web.Request) -> web.StreamResponse:
    bridge = _bridge()
    camera_id = request.match_info["camera_id"]
    try:
        audio_track = 1 if int(request.query.get("audio_track", "0")) else 0
    except ValueError:
        audio_track = 0

    ws = web.WebSocketResponse(heartbeat=20, compress=False, max_msg_size=0)
    await ws.prepare(request)

    if bridge.manager.camera_lookup(camera_id) is None:
        await ws.send_json(
            {"type": "error", "message": "Camera not found, or Blink is not linked.", "retryable": False}
        )
        await ws.close(code=1008)
        return ws

    try:
        session = await bridge.live.get_or_create(
            camera_id, audio_track, exclusive=request.query.get("multi") != "1"
        )
    except Exception as exc:  # noqa: BLE001 - report to the viewer
        LOGGER.warning("Could not create live session: %s", exc)
        await ws.send_json(
            {"type": "error", "message": str(exc) or "Could not start the live view.", "retryable": True}
        )
        await ws.close(code=1011)
        return ws

    client = await session.add_client(ws)
    if client is None:
        await ws.close(code=1012)
        return ws
    try:
        async for message in ws:
            if message.type == WSMsgType.TEXT:
                try:
                    payload = json.loads(message.data)
                except ValueError:
                    continue
                if payload.get("type") == "stop":
                    break
            elif message.type in (WSMsgType.CLOSE, WSMsgType.CLOSED, WSMsgType.ERROR):
                break
    finally:
        await session.remove_client(client)
        if not ws.closed:
            await ws.close()
    return ws


async def live_stop(request: web.Request) -> web.Response:
    stopped = await _bridge().live.stop_camera(request.match_info["camera_id"])
    return web.json_response({"ok": True, "stopped": stopped})


# ---------------------------------------------------------------- internal
async def internal_session(request: web.Request) -> web.Response:
    session_file = _bridge().data_dir / "blink_session.json"
    if not session_file.is_file():
        return web.Response(status=204)
    return web.Response(
        text=session_file.read_text(encoding="utf-8"),
        content_type="application/json",
        headers={"Cache-Control": "no-store"},
    )


def proc_tree_stats() -> dict:
    """RSS and CPU time of this process and its children (ffmpeg)."""

    tick = os.sysconf("SC_CLK_TCK")
    page = os.sysconf("SC_PAGE_SIZE")
    me = os.getpid()
    procs = []
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/stat", encoding="utf-8") as fh:
                stat = fh.read()
        except OSError:
            continue
        fields = stat[stat.rindex(")") + 2 :].split()
        if int(entry) != me and int(fields[1]) != me:
            continue
        procs.append(
            {
                "name": stat[stat.index("(") + 1 : stat.rindex(")")],
                "cpu_s": (int(fields[11]) + int(fields[12])) / tick,
                "rss_mib": int(fields[21]) * page / 1048576,
            }
        )
    system: dict = {}
    with contextlib.suppress(OSError):
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                key, _, rest = line.partition(":")
                if key in {"MemTotal", "MemAvailable"}:
                    system[key] = int(rest.split()[0]) / 1024
    return {
        "time": time.time(),
        "processes": procs,
        "rss_mib": sum(p["rss_mib"] for p in procs),
        "cpu_s": sum(p["cpu_s"] for p in procs),
        "system": system,
    }


async def internal_perf(request: web.Request) -> web.Response:
    return web.json_response(proc_tree_stats())


# --------------------------------------------------------------- lifecycle
async def on_startup(app: web.Application) -> None:
    global BRIDGE
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    if not shutil.which("ffmpeg"):
        LOGGER.error("ffmpeg is missing; live view will not work")
    BRIDGE = Bridge()
    if not BRIDGE.key:
        LOGGER.error("BRIDGE_KEY is not set; every request will be refused")
    LOGGER.info("clink bridge %s starting", VERSION)
    await BRIDGE.manager.initialize()
    LOGGER.info("Blink state: %s", BRIDGE.manager.state)


async def on_cleanup(app: web.Application) -> None:
    if BRIDGE is None:
        return
    await BRIDGE.live.close()
    await BRIDGE.manager.close()


def create_app() -> web.Application:
    app = web.Application(middlewares=[key_middleware, error_middleware])
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    r = app.router
    r.add_get("/health", health)
    r.add_get("/api/cameras", cameras)
    r.add_get("/api/cameras/{camera_id}/thumbnail", camera_thumbnail)
    r.add_get("/api/cameras/{camera_id}/settings", camera_settings)
    r.add_post("/api/cameras/{camera_id}/settings", camera_settings_update)
    r.add_get("/api/systems", systems)
    r.add_post("/api/systems/{name}/arm", system_arm)
    r.add_get("/api/blink", blink_status)
    r.add_post("/api/blink/login", blink_login)
    r.add_post("/api/blink/verify", blink_verify)
    r.add_post("/api/blink/import", blink_import)
    r.add_post("/api/blink/logout", blink_logout)
    r.add_get("/api/live/{camera_id}", live_ws)
    r.add_post("/api/live/{camera_id}/stop", live_stop)
    r.add_get("/internal/session", internal_session)
    r.add_get("/internal/perf", internal_perf)
    return app


if __name__ == "__main__":
    web.run_app(
        create_app(),
        host=os.environ.get("BIND", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8080")),
        access_log=None,
    )
