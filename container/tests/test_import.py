"""Importing a saved Blink session instead of signing in."""

from __future__ import annotations

import os
import tempfile
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from aiohttp.test_utils import TestClient, TestServer

from bridge import app as bridge_app

SESSION = {
    "host": "rest-e006.immedia-semi.com",
    "refresh_token": "r",
    "token": "t",
    "account_id": 1,
    "password": "must-not-be-kept",
}


class ImportTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"BLINK_DATA_DIR": self.temp.name, "BRIDGE_KEY": "k"}, clear=False)
        self.env.start()
        bridge_app.BRIDGE = None
        self.client = TestClient(TestServer(bridge_app.create_app()), headers={"X-Bridge-Key": "k"})
        await self.client.start_server()
        self.manager = bridge_app.BRIDGE.manager

    async def asyncTearDown(self) -> None:
        await self.client.close()
        self.env.stop()
        self.temp.cleanup()

    async def post(self, session):
        return await self.client.post("/api/blink/import", json={"session": session})

    async def test_rejects_non_object(self) -> None:
        res = await self.post("not json")
        self.assertEqual(res.status, 400)

    async def test_rejects_missing_fields(self) -> None:
        res = await self.post({"token": "t"})
        self.assertEqual(res.status, 400)
        self.assertIn("refresh_token", (await res.json())["message"])

    async def test_accepted_session_is_adopted_without_extra_fields(self) -> None:
        blink = MagicMock()
        blink.start = AsyncMock(return_value=True)
        with patch.object(self.manager, "_new_blink", return_value=blink) as new_blink, \
             patch.object(self.manager, "_adopt", AsyncMock()) as adopt:
            res = await self.post(SESSION)
        self.assertEqual(res.status, 200)
        self.assertEqual((await res.json())["status"], "ready")
        passed = new_blink.call_args.args[0]
        self.assertNotIn("password", passed)
        self.assertEqual(passed["refresh_token"], "r")
        adopt.assert_awaited_once_with(blink)

    async def test_rejected_session_reports_error(self) -> None:
        blink = MagicMock()
        blink.start = AsyncMock(side_effect=RuntimeError("401"))
        with patch.object(self.manager, "_new_blink", return_value=blink):
            res = await self.post(SESSION)
        self.assertEqual(res.status, 400)
        self.assertEqual(self.manager.state, "login_required")

    async def test_needs_bridge_key(self) -> None:
        async with TestClient(TestServer(bridge_app.create_app())) as anon:
            res = await anon.post("/api/blink/import", json={"session": SESSION})
            self.assertEqual(res.status, 404)
