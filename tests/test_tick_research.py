"""Fixture-only deterministic tests; no provider network or broker orders."""
import dataclasses
import hashlib
import json
import lzma
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import unittest
from decimal import Decimal as D
from backend.app.backtester.tick_archive import Archive,Tick,RECORD,decode,url_for,parse_date
from backend.app.backtester.research_inputs import SimulationConfig,Calendar,calendar_from,closures_from
from backend.app.backtester.tick_replay import Replay,ClosedBars,m15_bias
from backend.app.backtester.research_cli import run_period
from backend.app.strategy.fvg_v3 import Bar,Setup

EPOCH=parse_date("2025-01-07")
CONFIG=SimulationConfig.load(json.loads(Path("docs/research/xauusd.simulation.example.json").read_text()))
CFG=dataclasses.replace(CONFIG,source_reviewed=True,starting_balance=D("10000"),point=D(".01"),tick_size=D(".01"),min_stop_points=D(1),
                        max_spread_points=D(30),slippage_ticks=D(1),deviation_points=D(2),contract_size=D(100),
                        commission_roundtrip_per_lot=D(2),overnight_cost_per_lot_utc_day=D(3))
def packed(records):
    return lzma.compress(b"".join(RECORD.pack(*x) for x in records))
def valid():
    return packed([(0,100100,100000,1,1),(1000,100200,100100,1,1)])
def cache(archive,epoch,data=None):
    data=data or valid()
    path=archive.path(epoch);path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
    archive.put(epoch,("VERIFIED",hashlib.sha256(data).hexdigest(),len(data),decode(data,epoch,archive.divisor,materialize=False),"TEST FIXTURE ONLY"))
def prepared(calendar=None,direction=1):
    e=Replay(CFG,EPOCH,EPOCH+86400,calendar)
    now=EPOCH+8*3600
    e.setup=Setup(history=True,bias=True,gap=True,confirmed=True,replay_complete=True,ready=True,direction=direction,
                  formed=now-300,touch_time=now-240,confirm_time=now-180,low=98,high=102,midpoint=100,atr=3,stop=98 if direction==1 else 102)
    return e,now

class ArchiveTests(unittest.TestCase):
    def test_strict_decoder(self):
        self.assertEqual(decode(valid(),EPOCH,1000),[Tick(EPOCH*1000,100,100.1),Tick(EPOCH*1000+1000,100.1,100.2)])
        for data in [b"not compressed",lzma.compress(b"123"),valid()+b"x",
                     packed([(3600000,100,90,1,1)]),packed([(1,90,100,1,1)]),
                     packed([(4,100,90,1,1),(2,100,90,1,1)]),packed([(0,100,90,float("nan"),1)])]:
            with self.assertRaises((ValueError,lzma.LZMAError)):decode(data,EPOCH,1000)
    def test_urls_zero_indexed_month_and_alias(self):
        self.assertIn("/XAUUSD/2025/00/07/00h_ticks.bi5",url_for("XAUUSD",EPOCH))
        self.assertIn("/USATECHIDXUSD/",url_for("NASDAQ100",EPOCH))
        with TemporaryDirectory() as d:
            with self.assertRaises(ValueError):Archive(d,"BTCUSD")
            with self.assertRaises(ValueError):Archive(d,"XAUUSD",100)
    def test_404_empty_not_proof_of_market_closure(self):
        from urllib.error import HTTPError
        with TemporaryDirectory() as d,Archive(d,"XAUUSD") as a:
            with patch("urllib.request.urlopen",side_effect=HTTPError("https://unused",404,"missing",None,None)):
                result=a.download_one(EPOCH,retries=1)
            self.assertEqual(result[0],"NOT_FOUND")
            a.put(EPOCH,result)
            self.assertFalse(a.audit(EPOCH,EPOCH+3600)["complete"])
            self.assertFalse(a.path(EPOCH).exists())
            cache(a,EPOCH+3600)
            audit=a.audit(EPOCH,EPOCH+7200,{EPOCH:"reviewed fixture closure"})
            self.assertTrue(audit["complete"]);self.assertEqual(audit["ticks"],2)
    def test_corrupt_cache_never_verified(self):
        with TemporaryDirectory() as d,Archive(d,"XAUUSD") as a:
            cache(a,EPOCH)
            self.assertTrue(a.audit(EPOCH,EPOCH+3600)["complete"])
            a.path(EPOCH).write_bytes(b"bad")
            report=a.audit(EPOCH,EPOCH+3600)
            self.assertFalse(report["complete"]);self.assertEqual(report["counts"]["CORRUPT"],1)
            with self.assertRaises(ValueError):a.cached(EPOCH)
    def test_no_data_no_report_and_strict_inputs(self):
        with TemporaryDirectory() as d,Archive(d,"XAUUSD") as a:
            with self.assertRaisesRegex(RuntimeError,"No genuine"):run_period(a,CFG,EPOCH,EPOCH+3600,EPOCH,{},None,False,"full",Path(d)/"r.json")
            cache(a,EPOCH)
            with self.assertRaisesRegex(RuntimeError,"calendar|news"):run_period(a,CFG,EPOCH,EPOCH+3600,EPOCH,{},None,False,"full",Path(d)/"r.json")
            report=run_period(a,CFG,EPOCH,EPOCH+3600,EPOCH,{},None,True,"full",Path(d)/"r.json")
            self.assertEqual(report["status"],"DIAGNOSTIC");self.assertEqual(report["metrics"]["totalTrades"],0)
            self.assertIsNone(report["metrics"]["winRate"])
    def test_calendar_coverage_and_news_currency(self):
        with TemporaryDirectory() as d:
            p=Path(d)/"news.json"
            raw={"source":"fixture","reviewed":True,"start_utc":"2025-01-06T23:55:00Z","end_utc_exclusive":"2025-01-07T01:05:00Z",
                 "events":[{"currency":"USD","impact":"HIGH","scheduled_utc":"2025-01-07T00:15:00Z"},{"currency":"EUR","impact":"HIGH","scheduled_utc":"2025-01-07T00:45:00Z"}]}
            p.write_text(json.dumps(raw))
            c=calendar_from(p,"XAUUSD",EPOCH,EPOCH+3600)
            self.assertTrue(c.blocked(EPOCH+600));self.assertTrue(c.blocked(EPOCH+1200))
            self.assertFalse(c.blocked(EPOCH+1201));self.assertFalse(c.blocked(EPOCH+2700))
            self.assertTrue(calendar_from(p,"EURUSD",EPOCH,EPOCH+3600).blocked(EPOCH+2700))
            raw["reviewed"]=False;p.write_text(json.dumps(raw))
            with self.assertRaises(ValueError):calendar_from(p,"EURUSD",EPOCH,EPOCH+3600)
    def test_closure_file_requires_review_and_symbol(self):
        with TemporaryDirectory() as d:
            p=Path(d)/"closures.json"
            raw={"symbol":"XAUUSD","source":"fixture","reviewed":True,"closed_ranges":[{"start_utc":"2025-01-07T00:00:00Z","end_utc_exclusive":"2025-01-07T01:00:00Z","reason":"fixture closure"}]}
            p.write_text(json.dumps(raw))
            self.assertIn(EPOCH,closures_from(p,"XAUUSD",EPOCH,EPOCH+7200)[0])
            with self.assertRaises(ValueError):closures_from(p,"BTCUSD",EPOCH,EPOCH+7200)

class ReplayTests(unittest.TestCase):
    def test_closed_bar_asof_no_future_ticks(self):
        bars=ClosedBars(60,10)
        bars.push(EPOCH,100);bars.push(EPOCH+59,105)
        self.assertEqual(len(bars.closed),0)
        bars.push(EPOCH+60,90)
        self.assertEqual(bars.closed[0],Bar(EPOCH,100,105,100,105))
        self.assertEqual(bars.active.open,90)
        bars.push(EPOCH+180,110)
        self.assertEqual([b.time for b in bars.closed],[EPOCH+60,EPOCH])
    def test_m15_confirmed_chronological_swings(self):
        data=[Bar(EPOCH+i*900,c,c+.1,c-.1,c) for i,c in enumerate([5,4,3,4,5,6,5,4,5,6,7,6,5,6,7,8,7])]
        self.assertEqual(m15_bias(data),"BULLISH")
        self.assertEqual(m15_bias([Bar(b.time,20-b.open,20-b.low,20-b.high,20-b.close) for b in data]),"BEARISH")
    def test_long_ask_entry_bid_gap_exit_costs(self):
        e,now=prepared()
        tick=Tick(now*1000,100,100.1)
        self.assertIsNone(e.entry(tick));p=e.pos
        self.assertEqual(p.entry,D("100.11"))
        self.assertEqual(p.lots%CFG.lot_step,0)
        self.assertLessEqual(p.risk,e.balance*CFG.risk_pct/100)
        e.on_tick(Tick((now+2)*1000,97.5,97.6))
        trade=e.trades[0]
        self.assertEqual(D(trade["exit_price"]),D("97.49"))
        self.assertEqual(trade["exit_reason"],"STOP_LOSS")
        self.assertLess(D(trade["net_r"]),D("-1"))
        self.assertGreater(D(trade["commission"]),0)
    def test_short_bid_entry_ask_stop(self):
        e,now=prepared(direction=-1)
        self.assertIsNone(e.entry(Tick(now*1000,100,100.1)))
        self.assertEqual(e.pos.entry,D("99.99"))
        e.on_tick(Tick((now+1)*1000,101.9,102.2))
        self.assertEqual(e.trades[0]["exit_reason"],"STOP_LOSS")
        self.assertEqual(D(e.trades[0]["exit_price"]),D("102.21"))
    def test_news_block_before_and_after_and_flatten(self):
        e,now=prepared(Calendar(((EPOCH+8*3600+300,EPOCH+8*3600+900),),"fixture","digest"))
        self.assertIsNone(e.entry(Tick(now*1000,100,100.1)))
        e.on_tick(Tick((now+300)*1000,100,100.1))
        self.assertEqual(e.trades[0]["exit_reason"],"NEWS_WINDOW")
        for offset in (300,900):
            r,n=prepared(e.calendar)
            with patch.object(r,"observe",return_value=True):
                r.on_tick(Tick((n+offset)*1000,100,100.1))
            self.assertIsNone(r.pos);self.assertEqual(r.blocked["news_blackout"],1)
    def test_news_crossing_when_no_quote_in_window(self):
        e,now=prepared(Calendar(((EPOCH+8*3600+300,EPOCH+8*3600+900),),"fixture","digest"))
        e.last_tick=now*1000
        e.entry(Tick(now*1000,100,100.1))
        e.on_tick(Tick((now+901)*1000,100,100.1))
        self.assertEqual(e.trades[0]["exit_reason"],"NEWS_DELAYED_FIRST_QUOTE")
    def test_tick_order_and_unresolved_gap_with_open_position(self):
        e,now=prepared()
        e.on_tick(Tick(now*1000,100,100.1))
        with self.assertRaises(ValueError):e.on_tick(Tick((now-1)*1000,100,100.1))
        e,now=prepared()
        e.entry(Tick(now*1000,100,100.1))
        with self.assertRaisesRegex(RuntimeError,"Unresolved data gap"):e.gap()
        self.assertTrue(e.result()["metrics"]["openAtEnd"])
        self.assertEqual(e.result()["metrics"]["totalTrades"],0)
    def test_spread_rejection_and_no_future_terminal_trade(self):
        e,now=prepared()
        self.assertEqual(e.entry(Tick(now*1000,100,101)),"spread")
        e.on_tick(Tick(e.end*1000,100,100.1))
        self.assertEqual(e.observed_ticks,0)

if __name__=="__main__": unittest.main()
