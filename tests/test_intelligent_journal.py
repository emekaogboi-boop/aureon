import unittest
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace as NS
from backend.scripts.journal_reconcile import reconcile, JournalSync

NOW=datetime(2026,12,21,tzinfo=timezone.utc)
IDENTITY={"profile_id":"demo-a","account_login":123,"account_server":"Broker-Demo"}
MAGIC=20261218
PID=9007199254740993
def deal(ticket,entry,type,volume,price,profit=0,commission=0,swap=0,fee=0,magic=MAGIC,reason=3,comment="STRAT_01_FVG@123",pid=PID):
    return NS(ticket=ticket,position_id=pid,order=ticket+10000,entry=entry,type=type,
              time=1760000000+ticket%1000,symbol="XAUUSD",volume=volume,price=price,
              profit=profit,commission=commission,swap=swap,fee=fee,magic=magic,reason=reason,comment=comment)
ENTRY=deal(1,0,0,1,3000,commission=-2)
PART=deal(2,1,1,.4,3005,profit=20,commission=-1,magic=0,reason=0)
EXIT=deal(3,1,1,.6,3010,profit=60,commission=-1,swap=-2,fee=-.5,magic=0,reason=5)
EVIDENCE={"position_id":str(PID),"deal_id":"1","order_id":"10001","symbol":"XAUUSD","currency":"USD","strategy_id":"STRAT_01_LIQUIDITY_CHOCH_FVG",
          "revision":"FVG_V3","direction":"LONG","filled_volume":1,"filled_price":3000,"initial_risk":50,"stop":2995,"trace":{"criteria":[]}}
def row(deals,position=None,evidence=None,managed=False):
    return reconcile(IDENTITY,PID,deals,position,evidence or {},MAGIC,"USD",NOW,managed)
class JournalTests(unittest.TestCase):
    def test_partial_exit_still_open_and_manual_exit_counted(self):
        p=NS(identifier=PID,volume=.6,symbol="XAUUSD",type=0,profit=18)
        r=row([ENTRY,PART],p)
        self.assertEqual(r["status"],"OPEN")
        self.assertEqual(r["pnl"],"17")
        self.assertEqual(r["remaining_lots"],"0.6")
        self.assertIsNone(r["pnl_r"])
        self.assertEqual(r["facts"]["floating_pnl"],"18")
    def test_all_fills_linked_costs_and_duplicate(self):
        r=row([EXIT,ENTRY,PART,PART],evidence={"1":EVIDENCE})
        self.assertEqual(r["position_id"],str(PID))
        self.assertEqual(r["status"],"CLOSED")
        self.assertEqual(float(r["pnl"]),73.5)
        self.assertEqual(float(r["pnl_r"]),1.47)
        self.assertEqual(r["facts"]["exit_reasons"],["Desktop terminal","Take profit"])
        self.assertEqual(float(r["exit_price"]),3008)
        self.assertEqual(r["revision"],"FVG_V3")
    def test_unknown_estimate_not_guessed(self):
        r=row([ENTRY,PART,EXIT])
        self.assertEqual(r["status"],"CLOSED")
        self.assertIsNone(r["pnl_r"])
        self.assertEqual(r["revision"],"UNKNOWN")
        r=row([ENTRY,PART,EXIT],evidence={"1":{**EVIDENCE,"position_id":"7"}})
        self.assertIsNone(r["pnl_r"])
        r=row([ENTRY,PART,EXIT],evidence={"1":{**EVIDENCE,"initial_risk":None}})
        self.assertEqual(r["status"],"CLOSED")
        self.assertIsNone(r["pnl_r"])
    def test_incomplete_reversal_and_conflicting_duplicates(self):
        for deals in ([ENTRY,PART],[EXIT],[ENTRY,deal(2,2,1,1,3002)],
                      [ENTRY,PART,deal(2,1,1,.5,3006)],[ENTRY,deal(2,1,1,1,3002,pid=5)]):
            r=row(deals,managed=True)
            self.assertEqual(r["status"],"INCOMPLETE")
            self.assertIsNone(r["pnl"])
    def test_mixed_ownership_and_unknown_strategy(self):
        self.assertIsNone(row([deal(1,0,0,1,3000,magic=0),EXIT]))
        r=row([ENTRY,deal(2,0,0,.1,3000,magic=0),EXIT])
        self.assertEqual(r["status"],"INCOMPLETE")
        r=row([deal(1,0,0,1,3000,comment="not identified"),PART,EXIT])
        self.assertEqual(r["strategy_id"],"UNCLASSIFIED")
    def test_multiple_entries_needs_all_risk_evidence(self):
        r=row([deal(1,0,0,.4,3000),deal(4,0,0,.6,3000),deal(5,1,1,1,3005,profit=50)],
              evidence={"1":{**EVIDENCE,"filled_volume":.4}})
        self.assertEqual(r["status"],"CLOSED")
        self.assertIsNone(r["pnl_r"])
    def test_scan_empty_sync_and_binding(self):
        account=NS(login=123,server="Broker-Demo",trade_mode=0)
        broker=NS(account_info=lambda:account,positions_get=lambda:[],history_deals_get=lambda *a,**kw:[])
        calls=[]
        def request(method,path,payload=None,**kw):
            if method=="GET": return []
            calls.extend(payload)
        with TemporaryDirectory() as folder:
            j=JournalSync()
            j.run(broker,request,Path(folder),IDENTITY,MAGIC,"USD",NOW)
            self.assertEqual(calls[-1]["status"],"SYNCED")
            self.assertTrue(all(r["profile_id"]=="demo-a" for r in calls))
            account.trade_mode=2
            with self.assertRaises(RuntimeError):
                j.run(broker,request,Path(folder),IDENTITY,MAGIC,"USD",NOW)
    def test_foreign_entry_file_is_not_uploaded(self):
        account=NS(login=123,server="Broker-Demo",trade_mode=0)
        broker=NS(account_info=lambda:account,positions_get=lambda:[],history_deals_get=lambda *a,**kw:[])
        import json
        with TemporaryDirectory() as folder:
            path=Path(folder)/"aureon_entry_demo-a_1.json"
            path.write_text(json.dumps({**IDENTITY,**EVIDENCE,"profile_id":"demo-b"}))
            calls=[]
            def request(method,endpoint,payload=None,**kw):
                if method=="GET": return []
                calls.append(endpoint)
            JournalSync().run(broker,request,Path(folder),IDENTITY,MAGIC,"USD",NOW)
            self.assertTrue(path.exists())
            self.assertFalse(any("evidence" in c for c in calls))
if __name__=="__main__": unittest.main()
