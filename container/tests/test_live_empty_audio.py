"""A camera with "Record audio" off must still play, just without sound."""

from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from bridge.live import LiveManager, LiveSession
from tests.test_live_pipeline import FakeCamera, FakeManager, FakeRelay, FakeWebSocket

EMPTY_AUDIO_STDERR = [
    "[mpegts @ 0x1] Could not find codec parameters for stream 2 "
    "(Audio: aac ([15][0][0][0] / 0x000F), 0 channels): unspecified sample format",
    "[mp4 @ 0x2] sample rate not set",
    "Could not write header for output file #0 (incorrect codec parameters ?): Invalid argument",
]


class SilentAwareManager(FakeManager):
    def __init__(self) -> None:
        super().__init__()
        self.silent: list[str] = []

    def mark_silent(self, camera) -> None:
        self.silent.append(str(camera.camera_id))


class EmptyAudioTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not shutil.which("ffmpeg"):
            raise unittest.SkipTest("ffmpeg is required")
        cls.temp = tempfile.TemporaryDirectory()
        cls.ts = Path(cls.temp.name) / "video.ts"
        subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15:duration=2",
                "-c:v", "libx264", "-preset", "ultrafast", "-g", "15",
                "-pix_fmt", "yuv420p", "-f", "mpegts", str(cls.ts),
            ],
            check=True,
        )

    @classmethod
    def tearDownClass(cls) -> None:
        cls.temp.cleanup()

    async def test_retries_without_audio_after_empty_audio_track(self) -> None:
        manager = SilentAwareManager()
        session = LiveSession(FakeCamera(FakeRelay(self.ts)), manager, max_seconds=60)
        ws = FakeWebSocket()
        await session.add_client(ws)

        real_read_init = LiveSession._read_init
        calls = 0

        async def first_attempt_fails(self, reader):
            nonlocal calls
            calls += 1
            if calls == 1:
                # Simulate ffmpeg rejecting Blink's 0-channel AAC track.
                self._stderr_tail.extend(EMPTY_AUDIO_STDERR)
                return b"", None
            return await real_read_init(self, reader)

        with patch.dict(os.environ, {"BLINK_AUDIO": "1"}), patch.object(
            LiveSession, "_read_init", first_attempt_fails
        ):
            session.start()
            for _ in range(200):
                if session.ready_info:
                    break
                await asyncio.sleep(0.05)
            await session.stop("test done")

        self.assertEqual(calls, 2)
        self.assertEqual(manager.silent, ["42"])
        self.assertFalse(session.audio_enabled)
        self.assertIsNotNone(session.ready_info)
        self.assertIsNone(session.ready_info["audio_codec"])
        self.assertFalse(any(m.get("type") == "error" for m in ws.json))

    async def test_record_audio_off_skips_the_audio_attempt(self) -> None:
        class SettingAwareManager(SilentAwareManager):
            async def record_audio(self, camera) -> bool:
                return False

        manager = SettingAwareManager()
        session = LiveSession(FakeCamera(FakeRelay(self.ts)), manager, max_seconds=60)
        ws = FakeWebSocket()
        await session.add_client(ws)
        with patch.dict(os.environ, {"BLINK_AUDIO": "1"}):
            session.start()
            for _ in range(200):
                if session.ready_info:
                    break
                await asyncio.sleep(0.05)
            await session.stop("test done")

        self.assertEqual(manager.silent, ["42"])
        self.assertIsNotNone(session.ready_info)
        self.assertIsNone(session.ready_info["audio_codec"])
        statuses = [m for m in ws.json if m.get("type") == "status"]
        self.assertEqual(len(statuses), 1, "no second camera wake")

    async def test_manager_skips_audio_for_known_silent_camera(self) -> None:
        camera = FakeCamera(FakeRelay(self.ts))
        manager = LiveManager(lambda _id: camera)
        manager.mark_silent(camera)
        with patch.object(LiveSession, "start", lambda self: None):
            session = await manager.get_or_create("42")
            self.assertFalse(session.audio_enabled)
            manager.clear_silent("42")
            session2 = await manager.get_or_create("42", audio_track=1)
            self.assertTrue(session2.audio_enabled)


if __name__ == "__main__":
    unittest.main()
