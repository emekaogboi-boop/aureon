import json
import os
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
from backend.scripts import mt5_supabase_sync as bridge
from backend.scripts.demo_gate import STRATEGIES
from backend.app.news import calendar_provider as calendar

class PilotTests(unittest.TestCase):
    def test_native_source_requires_explicit_scope_and_persists_uncertainty_before_send(self):
        source = (Path(__file__).resolve().parents[1]/"trading-engine/MQL5/AureonEngine.mq5").read_text()
        scope = source.split("bool ValidationLocked()",1)[1].split("const int AUREON_DEVIATION_POINTS",1)[0]
        for required in ('InpEnableDemoPortfolioTest','g_activeSymbol=="XAUUSDm"','g_activeSymbol=="BTCUSDm"','g_activeSymbol=="EURUSDm"','g_activeSymbol=="USTECm"','InpExecutionMode=="DEMO"',
                         'InpExpectedProfileId=="local-validation-261"','InpRiskPersonalPct<=1.0','InpEnableNewsGuard'):
            self.assertIn(required,scope)
        submit = source.split("bool SubmitSignal(",1)[1].split("string ShadowGateReason()",1)[0]
        self.assertLess(submit.index("if(!PersistPilotSubmission())"),submit.index("g_executionEngine.Buy("))
        self.assertIn("GlobalVariableSet(PilotOrderLatchKey(),1.0)",source.split("bool PersistPilotSubmission()",1)[1].split("bool ClearVerifiedSubmission()",1)[0])
        self.assertIn("!protectedFill || !ClearVerifiedSubmission()",submit)
        self.assertNotIn("PositionsTotal()!=0",submit)
        self.assertIn("PilotPortfolioBudget(lastPilot",submit)
        self.assertIn("PilotPortfolioExposure",submit)
        self.assertIn("ACCOUNT_MARGIN_MODE_RETAIL_HEDGING",scope)
        self.assertIn("actualLoss<=remaining && actualLoss<=loss",submit)
        self.assertIn("bool verified=ok && !g_executionUncertain",submit)

    def test_scoped_continuous_gate_and_legacy_lock(self):
        profile = {"id":bridge.PILOT_PROFILE,"category":"PERSONAL_DEMO","entry_release_enabled":True,"risk_basis":"EQUITY","dd_mode":"STATIC","risk_pct":1,"daily_loss_pct":10,"max_dd_pct":10}
        account = {"verified":True,"profile_id":profile["id"],"mt5_login":1234,"mt5_server":"Fixture-Demo","active_profile":profile}
        controls = [{"strategy_id":s,"enabled":True} for s in STRATEGIES]
        news = {"feed_healthy":True,"entry_blocked":False,"in_blackout":False}
        with tempfile.TemporaryDirectory() as folder, patch.object(bridge,"PROFILE_ID",profile["id"]), patch.object(bridge,"SYMBOL","XAUUSDm"), patch.object(bridge,"MAGIC_NUMBER",20261218), patch.dict(os.environ,{"AUREON_DEMO_ENTRY_ENABLED":"true","AUREON_DEMO_FORWARD_V266":"false"}):
            path=Path(folder)
            def gate(a=account,n=news,stale=False):
                bridge.write_gate_state_file(path,True,controls,stale,0,n,a,issued_epoch=1800000000)
                self.assertEqual((path/"aureon_demo_gate_v1.txt").read_text().split("|")[5],"0")
                return (path/bridge.PILOT_GATE_FILE).read_text().split("|")[5]
            self.assertEqual(gate(),"0")
            with patch.dict(os.environ,{"AUREON_DEMO_FORWARD_V266":"true"}):
                self.assertEqual(gate(),"1")
                self.assertEqual(gate(stale=True),"0")
                self.assertEqual(gate(n={}),"0")
                self.assertEqual(gate({**account,"active_profile":{**profile,"entry_release_enabled":False}}),"0")
                self.assertEqual(gate({**account,"active_profile":{**profile,"category":"PROP_FIRM"}}),"0")
                self.assertEqual(gate({**account,"active_profile":{**profile,"max_dd_pct":11}}),"0")
                self.assertEqual(gate({**account,"active_profile":{**profile,"daily_loss_pct":11}}),"0")
                with patch.object(bridge,"SYMBOL","BTCUSDm"):
                    self.assertEqual(gate(),"1")
                with patch.object(bridge,"SYMBOLS",["XAUUSDm","US30m"]):
                    self.assertEqual(gate(),"0")
                marker=path/"aureon_forward_uncertain_v265_1234.txt"
                marker.write_text("fixture")
                self.assertEqual(gate(),"0")
                marker.unlink()
                self.assertEqual(gate(),"1")
                self.assertEqual((path/bridge.OLD_PILOT_GATE_FILE).read_text(),"")

class Response:
    def __init__(self,payload): self.payload=payload
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def read(self): return json.dumps(self.payload).encode()

class CalendarTests(unittest.TestCase):
    def test_complete_feeds_required_and_malformed_high_impact_rejected(self):
        now=datetime(2026,12,23,tzinfo=timezone.utc)
        event={"country":"USD","impact":"High","title":"Fixture","date":"2026-12-23T10:00:00+00:00"}
        with tempfile.TemporaryDirectory() as folder, patch.object(calendar,"CACHE_PATH",Path(folder)/"cache.json"):
            provider=calendar.NewsCalendarProvider()
            for responses,expected in [([Response([event]),Response([])],"LIVE_SYNCED"),
                                       ([Response([event]),OSError("offline")],"UNAVAILABLE_FEED_LOCK"),
                                       ([Response([{**event,"date":"broken"}]),Response([])],"UNAVAILABLE_FEED_LOCK"),
                                       ([Response([{**event,"date":"2026-12-23T10:00:00"}]),Response([])],"UNAVAILABLE_FEED_LOCK"),
                                       ([OSError("offline"),OSError("offline")],"CACHED_FRESH")]:
                with patch.object(calendar.urllib.request,"urlopen",side_effect=responses):
                    self.assertEqual(provider.fetch_and_cache(now)[1],expected)
            with patch.object(calendar.urllib.request,"urlopen",side_effect=OSError("offline")):
                from datetime import timedelta
                self.assertEqual(provider.fetch_and_cache(now-timedelta(seconds=1))[1],"STALE_FEED_LOCK")
                self.assertEqual(provider.fetch_and_cache(now+timedelta(minutes=31))[1],"STALE_FEED_LOCK")

if __name__=="__main__": unittest.main()

class ConcurrentPortfolioTests(unittest.TestCase):
    def test_multiple_protected_positions_and_unknown_exposure(self):
        from types import SimpleNamespace
        buy=SimpleNamespace(symbol="XAUUSDm",magic=20261218,comment="STRAT_01_FVG@1760000000",
            type=0,sl=99,tp=104,price_current=101,price_open=100,volume=.1)
        sell=SimpleNamespace(**{**vars(buy),"symbol":"BTCUSDm","comment":"STRAT_03_BB@1760000001","type":1,"sl":104,"tp":98})
        with patch.object(bridge,"mt5",SimpleNamespace(POSITION_TYPE_BUY=0,POSITION_TYPE_SELL=1)):
            self.assertTrue(bridge.safe_managed_portfolio([buy,sell],[]))
            self.assertTrue(bridge.safe_managed_portfolio([],[]))
            self.assertFalse(bridge.safe_managed_portfolio([buy],[object()]))
            for bad in ({"sl":0},{"sl":102},{"tp":0},{"magic":0},{"comment":"manual"},{"symbol":"OTHER"},{"price_current":float("nan")}):
                self.assertFalse(bridge.safe_managed_portfolio([buy,SimpleNamespace(**{**vars(buy),**bad})],[]))
            self.assertFalse(bridge.safe_managed_portfolio(None,[]))

    def test_halt_file_is_bound_and_close_only(self):
        from backend.scripts.demo_pilot_risk import write_portfolio_halt, HALT_FILE
        with tempfile.TemporaryDirectory() as folder:
            a={"profile_id":"local-validation-261","mt5_login":1234,"mt5_server":"Fixture-Demo","verified":True}
            write_portfolio_halt(folder,a,1800000000,"DAILY_LOSS_HALT")
            self.assertEqual((Path(folder)/HALT_FILE).read_text().split("|"),
                ["AUREON_HALT_V266","1800000000","1234","Fixture-Demo","local-validation-261",str(1800000000//86400),"DAILY_LOSS_HALT"])
            write_portfolio_halt(folder,a,1800000000,"BASELINE_AND_LIMITS_READY")
            self.assertEqual((Path(folder)/HALT_FILE).read_text(),"")
            write_portfolio_halt(folder,{**a,"verified":False},1800000000,"MAX_DD_HALT")
            self.assertEqual((Path(folder)/HALT_FILE).read_text(),"")
