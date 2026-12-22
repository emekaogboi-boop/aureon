import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.scripts import mt5_supabase_sync as bridge
from backend.scripts.demo_gate import atomic_write, gate_line, master_enabled, strategy_flags, verify_demo_account, STRATEGIES


def controls(**changes):
    profile = {"id": "demo-a", "category": "PERSONAL_DEMO", "mt5_login": 12345, "mt5_server": "Broker-Demo"}
    profile.update(changes)
    return [{"strategy_id": "ACCOUNT_MANAGER_STATE",
             "display_name": json.dumps({"active_profile_id": "other-profile", "profiles": [profile]})}]
            

def verify(rows=None, **changes):
    args = dict(controls=controls() if rows is None else rows, login=12345, server="Broker-Demo",
                trade_mode=0, profile_id="demo-a", expected_login="12345", expected_server="Broker-Demo")
    args.update(changes)
    return verify_demo_account(**args)


class DemoGateTests(unittest.TestCase):
    def test_exact_per_bridge_identity(self):
        self.assertTrue(verify()["verified"])

    def test_account_modes_and_identity(self):
        for changes in ({"trade_mode": 1}, {"trade_mode": 2}, {"trade_mode": None}, {"trade_mode": False},
                        {"login": 54321}, {"server": "Broker-Live"}, {"expected_login": ""},
                        {"expected_server": ""}, {"profile_id": ""}, {"profile_id": "wrong"},
                        {"login": 0}, {"server": "Broker|Demo"}, {"expected_login": True}):
            with self.subTest(changes=changes):
                self.assertFalse(verify(**changes)["verified"])

    def test_missing_bad_or_duplicate_profiles(self):
        bad_rows = [[], [{}], controls() * 2,
                    [{"strategy_id": "ACCOUNT_MANAGER_STATE", "display_name": "invalid"}],
                    [{"strategy_id": "ACCOUNT_MANAGER_STATE", "display_name": "{}"}],
                    controls(category="PROP_FIRM"), controls(category="PERSONAL_LIVE"),
                    controls(mt5_login=0), controls(mt5_login="garbage"), controls(mt5_server="")]
        for rows in bad_rows:
            with self.subTest(rows=rows):
                self.assertFalse(verify(rows)["verified"])
        dupe = controls()
        state = json.loads(dupe[0]["display_name"])
        state["profiles"] *= 2
        dupe[0]["display_name"] = json.dumps(state)
        self.assertFalse(verify(dupe)["verified"])

    def test_remote_controls_are_explicit(self):
        self.assertFalse(master_enabled([]))
        self.assertFalse(master_enabled([{"algo_enabled": "false"}]))
        self.assertFalse(master_enabled([{"algo_enabled": True}, {"algo_enabled": True}]))
        self.assertTrue(master_enabled([{"algo_enabled": True}]))
        self.assertEqual(strategy_flags([]), (False, False, False))
        self.assertEqual(strategy_flags([{"strategy_id": STRATEGIES[0], "enabled": True},
                                         {"strategy_id": STRATEGIES[1], "enabled": "true"}]), (True, False, False))

    def test_gate_wire_format(self):
        news = {"feed_healthy": True, "entry_blocked": False, "in_blackout": False}
        line = gate_line(1700000000, verify(), True, (True, False, True), news)
        self.assertEqual(line, "AUREON_GATE_V1|1700000000|12345|Broker-Demo|demo-a|1|1|0|1|0|0")
        self.assertEqual(gate_line(1700000000, verify(login=1), True, (True, True, True), news), "")
        self.assertEqual(gate_line(1700000000, verify(), False, (True, True, True), news).split("|")[5:], ["0","0","0","0","0","0"])
        self.assertEqual(gate_line(1700000000, verify(), True, (True, True, True), {}).split("|")[5:], ["0","0","0","0","1","0"])
        blackout = {"feed_healthy": True, "entry_blocked": True, "in_blackout": True, "should_flatten_open": True}
        self.assertEqual(gate_line(1700000000, verify(), True, (True, True, True), blackout).split("|")[5:], ["0","0","0","0","1","1"])

    def test_local_arm_default_and_legacy_gate(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, {"AUREON_DEMO_ENTRY_ENABLED": ""}):
            folder = Path(d)
            rows = [{"strategy_id": key, "enabled": True} for key in STRATEGIES]
            news = {"feed_healthy": True, "entry_blocked": False, "in_blackout": False}
            bridge.write_gate_state_file(folder, True, rows, False, 0.0, news, verify(), issued_epoch=1700000000)
            self.assertEqual((folder / "aureon_demo_gate_v1.txt").read_text().split("|")[5], "0")
            self.assertFalse(json.loads((folder / "aureon_gate_state.json").read_text())["algo_enabled"])
            with patch.dict(os.environ, {"AUREON_DEMO_ENTRY_ENABLED": "true"}):
                bridge.write_gate_state_file(folder, True, rows, False, 0.0, news, verify(), issued_epoch=1700000000)
                self.assertEqual((folder / "aureon_demo_gate_v1.txt").read_text().split("|")[5], "0")
                self.assertTrue(json.loads((folder / "aureon_gate_state.json").read_text())["validation_lock"])
                bridge.write_gate_state_file(folder, True, rows, True, 0.0, news, verify(), issued_epoch=1700000000)
                self.assertEqual((folder / "aureon_demo_gate_v1.txt").read_text().split("|")[5], "0")
            atomic_write(folder / "aureon_demo_gate_v1.txt", "")
            self.assertEqual((folder / "aureon_demo_gate_v1.txt").read_text(), "")

    def test_no_terminal_fallback(self):
        with patch.dict(os.environ, {"MT5_TERMINAL_PATH": "", "MT5_MQL5_FILES_DIR": "", "APPDATA": ""}):
            self.assertIsNone(bridge.find_mt5_terminal_exe())
            self.assertIsNone(bridge.find_mql5_files_dir())
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, {"MT5_MQL5_FILES_DIR": d + "/missing", "APPDATA": d}):
            self.assertIsNone(bridge.find_mql5_files_dir("not-a-terminal"))

    def test_mql_static_contract_not_runtime(self):
        root = Path(__file__).resolve().parents[1] / "trading-engine/MQL5"
        ea = (root / "AureonEngine.mq5").read_text()
        gate = (root / "Include/DemoGate.mqh").read_text()
        safety = (root / "Include/SafetyController.mqh").read_text()
        self.assertIn("ACCOUNT_TRADE_MODE)==ACCOUNT_TRADE_MODE_DEMO", safety)
        self.assertIn("InpDemoOrdersEnabled  = false", ea)
        self.assertEqual(ea.count("if(!CanSubmitStrategy("), 2)
        self.assertIn("const bool AUREON_PHASE5_VALIDATION_LOCK=true", ea)
        self.assertEqual(ea.count("g_executionEngine.Buy("), 1)
        self.assertEqual(ea.count("g_executionEngine.Sell("), 1)
        self.assertIn("age<0 || age>30", gate)
        self.assertIn("f[3]!=server || f[4]!=profile", gate)
        self.assertIn("StringSplit(raw,StringGetCharacter", gate)
        self.assertIn("!=11", gate)


if __name__ == "__main__":
    unittest.main()
