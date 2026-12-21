import unittest
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from backend.scripts import mt5_supabase_sync as bridge

OWNER = "10000000-0000-4000-8000-000000000001"
PROFILE = {"id": "demo-a", "owner_id": OWNER, "category": "PERSONAL_DEMO", "mt5_login": 123, "mt5_server": "Broker-Demo"}

class ProfileIsolation(unittest.TestCase):
    def test_service_bridge_requires_exact_owner_and_profile(self):
        self.assertEqual(bridge.scoped_profile([PROFILE], "demo-a", OWNER), PROFILE)
        for rows, pid, owner in (([], "demo-a", OWNER), ([PROFILE, PROFILE], "demo-a", OWNER),
                                 ([PROFILE], "demo-b", OWNER), ([PROFILE], "demo-a", "garbage"),
                                 ([PROFILE], "demo-a", "10000000-0000-4000-8000-000000000002")):
            self.assertIsNone(bridge.scoped_profile(rows, pid, owner))

    def test_cross_profile_controls_fail_closed(self):
        row = {"profile_id": "demo-a", "enabled": True}
        self.assertEqual(bridge.scoped_controls([row], "demo-a"), [row])
        self.assertEqual(bridge.scoped_controls([row, {"profile_id": "demo-b"}], "demo-a"), [])
        self.assertEqual(bridge.scoped_controls([{"enabled": True}], "demo-a"), [])

    def test_legacy_or_mismatched_radar_autopsy_never_relayed(self):
        with patch.object(bridge, "PROFILE_ID", "demo-a"):
            account = {"verified": True, "mt5_login": 123, "mt5_server": "Broker-Demo"}
            event = {"profile_id": "demo-a", "account_login": 123, "account_server": "Broker-Demo"}
            self.assertTrue(bridge.telemetry_identity_matches(event, account))
            self.assertFalse(bridge.telemetry_identity_matches({"symbol": "XAUUSD"}, account))
            self.assertFalse(bridge.telemetry_identity_matches({**event, "profile_id": "demo-b"}, account))
            self.assertFalse(bridge.telemetry_identity_matches({**event, "account_login": 456}, account))
            self.assertFalse(bridge.telemetry_identity_matches({**event, "account_server": "Broker-Live"}, account))
            self.assertFalse(bridge.telemetry_identity_matches(event, {**account, "verified": False}))

    def test_sync_cycle_scoped_and_release_locked(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)
            account = SimpleNamespace(login=123, server="Broker-Demo", trade_mode=0,
                 balance=1000, equity=1000, trade_allowed=True, trade_expert=True)
            tick = SimpleNamespace(bid=1.0, ask=1.0001, time=int(time.time()))
            fake = SimpleNamespace(initialize=lambda **kw: True, account_info=lambda: account,
                terminal_info=lambda: SimpleNamespace(connected=True, trade_allowed=True),
                symbol_info_tick=lambda sym: tick, positions_get=lambda **kw: [], history_deals_get=lambda *args: [])
            profile = {**PROFILE, "entry_release_enabled": False, "daily_loss_pct": 1, "max_dd_pct": 5, "risk_pct": .25}
            calls = []
            def request(method, endpoint, payload=None, **kw):
                calls.append((method, endpoint, payload))
                if method == "GET" and endpoint.startswith("aureon_accounts?"): return [profile]
                if method == "GET" and endpoint.startswith("aureon_account_commands?"): return [{"profile_id":"demo-a","algo_enabled":True}]
                if method == "GET" and endpoint.startswith("aureon_strategy_controls?"):
                    return [{"profile_id":"demo-a","strategy_id":"STRAT_01_LIQUIDITY_CHOCH_FVG","enabled":True}]
                return None
            with patch.multiple(bridge, PROFILE_ID="demo-a", BOT_ROW_ID="aureon_secure_profile_demo-a", mt5=fake), \
                 patch.dict("os.environ", {"AUREON_OWNER_ID":OWNER,"AUREON_EXPECTED_LOGIN":"123",
                    "AUREON_EXPECTED_SERVER":"Broker-Demo","AUREON_DEMO_ENTRY_ENABLED":"true"}), \
                 patch.object(bridge,"find_mt5_terminal_exe",return_value="fake.exe"), \
                 patch.object(bridge,"find_mql5_files_dir",return_value=path), \
                 patch.object(bridge,"supabase_request",side_effect=request), \
                 patch.object(bridge,"evaluate_news_state",return_value={"feed_healthy":True,"entry_blocked":False,"in_blackout":False}):
                bridge.sync_cycle(0, 0, None, 0)
                line = (path / "aureon_demo_gate_v1.txt").read_text().split("|")
                self.assertEqual(line[5], "0")
                writes = [c for c in calls if c[0] == "POST"]
                self.assertTrue(writes)
                self.assertTrue(all(row["profile_id"]=="demo-a" for _,_,rows in writes for row in rows))
                self.assertFalse(any(ep.startswith("strategy_controls?") for _,ep,_ in calls))
                account.trade_mode=2
                calls.clear()
                with self.assertRaises(RuntimeError): bridge.sync_cycle(0,0,None,0)
                self.assertEqual((path/"aureon_demo_gate_v1.txt").read_text(),"")
                self.assertFalse(any(ep.startswith("trades?") or ep.startswith("bot_status?") for _,ep,_ in calls))

if __name__ == "__main__":
    unittest.main()
