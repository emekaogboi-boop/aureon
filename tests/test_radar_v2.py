"""Read-only bridge and source invariants, no real MT5/Supabase access."""
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
from backend.scripts import mt5_supabase_sync as bridge

ROOT = Path(__file__).resolve().parents[1]

class RadarTests(unittest.TestCase):
    def test_relay_fresh_identity_only_and_clear_stale(self):
        now = datetime.fromtimestamp(1797854400, timezone.utc)
        account = {"verified":True,"mt5_login":123,"mt5_server":"Demo"}
        raw = {"schema_version":2,"profile_id":"demo-a","account_login":123,
               "account_server":"Demo","symbol":"XAUUSDm","observed_epoch":int(now.timestamp()),"evidence":{}}
        with tempfile.TemporaryDirectory() as d, patch.multiple(bridge, PROFILE_ID="demo-a", SYMBOLS=["XAUUSDm"]), patch.object(bridge,"publish_profile_state") as publish:
            f = Path(d)/"aureon_setup_radar_XAUUSDm.json"
            f.write_text(json.dumps(raw))
            bridge.relay_setup_radar_files(Path(d),now,account)
            self.assertEqual(publish.call_args.args[1]["symbols"],{"XAUUSDm":raw})
            for bad in ({**raw,"observed_epoch":raw["observed_epoch"]-36},
                        {**raw,"observed_epoch":raw["observed_epoch"]+3},
                        {**raw,"profile_id":"demo-b"},{**raw,"account_login":456},
                        {**raw,"schema_version":4},{**raw,"evidence":None}):
                f.write_text(json.dumps(bad))
                bridge.relay_setup_radar_files(Path(d),now,account)
                self.assertEqual(publish.call_args.args[1]["symbols"],{})
            f.write_text('{"partial":')
            bridge.relay_setup_radar_files(Path(d),now,account)
            self.assertEqual(publish.call_args.args[1]["symbols"],{})

    def test_observation_timer_never_calls_trade_evaluators(self):
        text = (ROOT/"trading-engine/MQL5/AureonEngine.mq5").read_text()
        observer = text.split("void PublishRadarSnapshot()",1)[1].split("int OnInit()",1)[0]
        for call in (".Evaluate(", ".EvaluateExecutionGate(", ".Buy(", ".Sell(", "CanSubmitStrategy(", ".CloseAllForSymbol(", ".CancelPendingForSymbol("):
            self.assertNotIn(call,observer)
        self.assertIn("if(!g_safetyController.IsBoundDemo())",observer)
        self.assertIn("utcNow-g_lastRadarPublished<5",observer)
        timer = text.split("void OnTimer()", 1)[1]
        self.assertIn("RefreshBridgeGateState();", timer)
        self.assertIn("PublishRadarSnapshot();", timer)
        self.assertIn("!ValidationLocked() && g_safetyController.CanExecuteOrder()",timer)
        self.assertIn("g_bridgeNewsFlatten || g_newsGuard.ShouldFlattenOpen",timer)
        for call in ("SubmitSignal(", "SubmitOrShadow(", ".Evaluate(", ".Buy(", ".Sell(", ".CancelPendingForSymbol("):
            self.assertNotIn(call, timer)
        self.assertEqual(text.count("if(!CanSubmitStrategy("),2)

    def test_phase5_fvg_criteria_are_explicit(self):
        path = ROOT/"trading-engine/MQL5/Include/FVGManager.mqh"
        text = path.read_text()
        for criterion in ("liquidity_sweep","choch","displacement","midpoint_retrace","m1_confirmation"):
            self.assertIn('t.Add("'+criterion+'"',text)
        self.assertNotIn('"NOT_IMPLEMENTED"',text)
        self.assertIn("if(!ch || !disp || impulse==0) continue",text)
        self.assertIn("f.touchTime=m1[i].time+60; continue",text)
        self.assertIn("MathAbs(price-f.midpoint)<=f.tolerance",text)
        self.assertIn("version in (2, 3, 4, 5, 6)", (ROOT/"backend/scripts/mt5_supabase_sync.py").read_text())

if __name__ == "__main__":
    unittest.main()
