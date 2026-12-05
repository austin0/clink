"""A viewer joining a running session must start on a keyframe."""

from __future__ import annotations

import asyncio
import random
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from bridge.live import LiveManager, LiveSession
from bridge.mp4_codec import FragmentSplitter, moov_end


class FakeWebSocket:
    closed = False

    def __init__(self) -> None:
        self.sent: list[bytes] = []

    async def send_json(self, payload) -> None:
        pass

    async def send_bytes(self, payload: bytes) -> None:
        self.sent.append(payload)


class ReconnectDuringStopTests(unittest.IsolatedAsyncioTestCase):
    async def test_stopping_session_is_not_reused(self) -> None:
        manager = LiveManager(lambda camera_id: object())
        stopping = LiveSession(camera=None, manager=manager)
        stopping._stopping = True
        manager._sessions["1"] = stopping
        with (
            patch.object(LiveSession, "stop", AsyncMock()) as stop,
            patch.object(LiveSession, "start"),
        ):
            session = await manager.get_or_create("1", exclusive=False)
        stop.assert_awaited_once()
        self.assertIsNot(session, stopping)


class LateJoinDeliveryTests(unittest.IsolatedAsyncioTestCase):
    async def _drain(self) -> None:
        for _ in range(5):
            await asyncio.sleep(0)

    async def test_late_client_starts_on_cached_gop(self) -> None:
        session = LiveSession(camera=None, manager=None)
        session.ready_info = {"type": "ready"}
        session.init_bytes = b"INIT"
        session._broadcast_fragment(b"old", False)  # before any keyframe
        session._broadcast_fragment(b"KEY", True)
        session._broadcast_fragment(b"p1", False)
        ws = FakeWebSocket()
        client = await session.add_client(ws)
        session._broadcast_fragment(b"p2", False)
        await self._drain()
        client.pump.cancel()
        self.assertEqual(ws.sent, [b"INIT", b"KEYp1", b"p2"])

    async def test_late_client_without_gop_waits_for_keyframe(self) -> None:
        session = LiveSession(camera=None, manager=None)
        session.ready_info = {"type": "ready"}
        session.init_bytes = b"INIT"
        ws = FakeWebSocket()
        client = await session.add_client(ws)
        session._broadcast_fragment(b"p1", False)
        session._broadcast_fragment(b"KEY", True)
        session._broadcast_fragment(b"p2", False)
        await self._drain()
        client.pump.cancel()
        self.assertEqual(ws.sent, [b"INIT", b"KEY", b"p2"])


class RealStreamTests(unittest.TestCase):
    def test_splitter_and_every_late_join_point_decodes(self) -> None:
        if not shutil.which("ffmpeg"):
            self.skipTest("ffmpeg is required")
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "source.mp4"
            subprocess.run(
                [
                    "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=4",
                    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=16000:duration=4",
                    "-c:v", "libx264", "-preset", "ultrafast", "-g", "30",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "32k", "-ac", "1",
                    "-f", "mp4", "-movflags",
                    "frag_every_frame+empty_moov+default_base_moof+delay_moov",
                    str(source),
                ],
                check=True,
            )
            data = source.read_bytes()
            end = moov_end(data)
            init = data[:end]
            rng = random.Random(7)
            splitter = FragmentSplitter(init)
            fragments = []
            pos = end
            while pos < len(data):
                size = rng.randint(1, 9000)
                fragments += splitter.feed(data[pos : pos + size])
                pos += size

            for fragment, _ in fragments:
                self.assertEqual(fragment[4:8], b"moof")
            keys = [i for i, (_, key) in enumerate(fragments) if key]
            # One keyframe a second for 4 s; audio fragments sit in between.
            self.assertEqual(len(keys), 4, keys)
            self.assertEqual(keys[0], 0)
            for index in keys[1:]:
                late = root / "late.mp4"
                late.write_bytes(init + b"".join(f for f, _ in fragments[index:]))
                result = subprocess.run(
                    ["ffmpeg", "-v", "error", "-i", str(late), "-f", "null", "-"],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stderr, "")


if __name__ == "__main__":
    unittest.main()
