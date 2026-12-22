import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from backend.scripts.shadow_sync import ShadowSync, read_candidate


class ShadowSyncTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.args = ("demo-1", 123, "Server-Demo", ["XAUUSDm"])
        self.key = "aureon_shadow_demo-1_123_Server-Demo_XAUUSDm_1_1700000000_L"
        self.path = self.folder / (self.key + "_open.json")
        self.end = self.folder / (self.key + "_outcome.json")
        self.data = dict(profile_id="demo-1", account_login=123, account_server="Server-Demo", symbol="XAUUSDm",
                         key=self.key, strategy_id="STRAT_01_LIQUIDITY_CHOCH_FVG", formation_server_epoch=1700000000,
                         observed_epoch=1700000300, direction="LONG", entry=100, stop=98, target=104,
                         levels_valid=True, reason="Phase 5 validation lock", spread_points=12)
        self.write_open()

    def write_open(self):
        self.path.write_text(json.dumps(self.data), encoding="utf-8")

    def write_outcome(self, **kwargs):
        result = {k: self.data[k] for k in ("profile_id", "account_login", "account_server", "symbol", "key")}
        result.update(status="TARGET_TOUCHED", ended_epoch=1700000400, exit_quote=104.1)
        result.update(kwargs)
        self.end.write_text(json.dumps(result), encoding="utf-8")

    def test_idempotent_update_and_restart(self):
        request = Mock()
        sync = ShadowSync()
        self.assertEqual(sync.sync(self.folder, *self.args, request), 1)
        first = request.call_args.args[2][0]
        self.assertEqual(first["event_type"], "shadow_blocked_setup")
        self.assertTrue(first["metadata"]["simulation_only"])
        self.assertEqual(first["metadata"]["planned_rr"], 2)
        self.assertEqual(sync.sync(self.folder, *self.args, request), 0)
        self.write_outcome()
        self.assertEqual(sync.sync(self.folder, *self.args, request), 1)
        last = request.call_args.args[2][0]
        self.assertEqual(first["id"], last["id"])
        self.assertEqual(last["metadata"]["status"], "TARGET_TOUCHED")
        self.assertEqual(ShadowSync().sync(self.folder, *self.args, request), 1)
        self.assertEqual(request.call_args.args[2][0]["id"], first["id"])
        self.assertEqual(request.call_args.args[1], "autopsy_events?on_conflict=id")

    def test_failed_write_retries(self):
        request = Mock(side_effect=RuntimeError("offline"))
        sync = ShadowSync()
        with self.assertRaises(RuntimeError):
            sync.sync(self.folder, *self.args, request)
        request.side_effect = None
        self.assertEqual(sync.sync(self.folder, *self.args, request), 1)

    def test_wrong_account_and_malformed_files_never_upload(self):
        request = Mock()
        self.assertEqual(ShadowSync().sync(self.folder, "other", 123, "Server-Demo", ["XAUUSDm"], request), 0)
        self.write_outcome(exit_quote=103)
        self.assertEqual(ShadowSync().sync(self.folder, *self.args, request), 0)
        request.assert_not_called()

    def test_interrupted_and_invalid_levels_have_no_fabricated_result(self):
        self.data["levels_valid"] = False
        self.data["stop"] = 101
        self.write_open()
        self.write_outcome(status="UNTRACKABLE_LEVELS", exit_quote=0)
        row = read_candidate(self.path, *self.args)
        self.assertIsNone(row["metadata"]["planned_rr"])
        self.assertIsNone(row["metadata"]["observed_exit_quote"])
        self.assertEqual(row["metadata"]["status"], "UNTRACKABLE_LEVELS")

    def test_observation_cannot_submit_or_unlock_orders(self):
        root = Path(__file__).resolve().parents[1]
        engine = (root / "trading-engine/MQL5/AureonEngine.mq5").read_text()
        shadow = (root / "trading-engine/MQL5/Include/ShadowLog.mqh").read_text()
        self.assertIn("AUREON_PHASE5_VALIDATION_LOCK=true", engine)
        self.assertIn("if(bridgeEnabled) filled=SubmitSignal", engine)
        self.assertIn('if(InpEnableShadowLog && reason!=""', engine)
        self.assertIn("g_shadow.Record(", engine)
        self.assertEqual(engine.count("SubmitOrShadow("), 4)
        for call in ("OrderSend(", ".Buy(", ".Sell(", "ConfirmFill(", "PositionModify(", "CalculateLotSize("):
            self.assertNotIn(call, shadow)

    def test_short_quote_stop(self):
        self.key = self.key[:-1] + "S"
        self.path.unlink()
        self.path = self.folder / (self.key + "_open.json")
        self.end = self.folder / (self.key + "_outcome.json")
        self.data.update(key=self.key, direction="SHORT", stop=102, target=96)
        self.write_open()
        self.write_outcome(status="STOP_TOUCHED", exit_quote=102.5)
        self.assertEqual(read_candidate(self.path, *self.args)["metadata"]["status"], "STOP_TOUCHED")


if __name__ == "__main__":
    unittest.main()
