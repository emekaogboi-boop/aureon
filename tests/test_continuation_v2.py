"""Deterministic shared BR/BB fixture scenarios (not historical performance)."""
import unittest
from dataclasses import replace
from pathlib import Path
from backend.app.strategy.fvg_v3 import Bar
from backend.app.strategy.continuation_v2 import *
from backend.app.backtester.tick_replay import Replay
from backend.app.backtester.tick_archive import Tick
from backend.app.backtester.research_inputs import SimulationConfig
from decimal import Decimal as D
import json

NOW=1800000000
def flat(now,step,n):
    return [Bar(now-(i+1)*step,100,101,99,100) for i in range(n)]
def put(bars,i,o,h,l,c):
    bars[i]=Bar(bars[i].time,o,h,l,c)
def bias_bars(now,step,n):
    b=flat(now,step,n)
    for i,h in ((5,110),(11,106)):put(b,i,100,h,99,100)
    for i,l in ((8,96),(14,92)):put(b,i,100,101,l,100)
    return b
def mirror(b):
    return [Bar(x.time,200-x.open,200-x.low,200-x.high,200-x.close) for x in b]
def advance(b,step,o,h,l,c):
    return [Bar(b[0].time+step,o,h,l,c),*b[:-1]]
def quote(d):
    return (106,106.05) if d>0 else (93.95,94)
def orient(b,d):return b if d>0 else mirror(b)
def br_setup(d=1):
    h1=bias_bars(NOW,3600,49);m15=flat(NOW,900,44);m5=flat(NOW,300,24)
    put(m15,4,100,105,99,100);put(m15,0,102,111,101,110)
    return [orient(x,d) for x in (h1,m15,m5)]

class ContinuationTests(unittest.TestCase):
    def test_br_long_short_retreat_and_confirmation(self):
        for d in (1,-1):
            h1,m15,m5=br_setup(d);e=BreakRetest();bid,ask=quote(d)
            self.assertIsNone(e.evaluate(h1,m15,m5,NOW,bid,ask,0,0,.5,2))
            self.assertTrue(e.active);self.assertEqual(e.direction,d)
            self.assertEqual(e.stage,"waiting_post_break_m5")
            m=advance(m5,300,104,107,103.8,106.4) if d>0 else advance(m5,300,96,96.2,93,93.6)
            signal=e.evaluate(h1,m15,m,NOW+300,bid,ask,0,0,.5,2)
            self.assertIsNotNone(signal);self.assertEqual(signal.direction,d)
            self.assertEqual(signal.stop,103.6 if d>0 else 96.4)
            self.assertTrue(e.active) # merely observing a signal does not consume the setup
            self.assertIsNone(e.evaluate(h1,m15,m,NOW+300,bid,ask,2,0,.5,2))
            self.assertEqual(e.stage,"strategy_trade_limit")
            self.assertIsNone(e.evaluate(h1,m15,m,NOW+300,bid,ask,1,NOW,.5,2))
            self.assertEqual(e.stage,"strategy_cooldown")
            e.confirm_fill()
            self.assertIsNone(e.evaluate(h1,m15,m,NOW+300,bid,ask,0,0,.5,2))
    def test_br_invalidation_and_missing_history(self):
        h1,m15,m5=br_setup();e=BreakRetest()
        e.evaluate(h1,m15,m5,NOW,106,106.05,0,0,.5,2)
        bad=advance(m5,300,104,105,100,101)
        self.assertIsNone(e.evaluate(h1,m15,bad,NOW+300,106,106.05,0,0,.5,2))
        self.assertEqual(e.stage,"retest_invalidated");self.assertFalse(e.active)
        e=BreakRetest();self.assertIsNone(e.evaluate(h1[:4],m15,m5,NOW,106,106.05,0,0,.5,2))
        self.assertEqual(e.stage,"waiting_history")
    def test_signal_cannot_confirm_its_own_pivot(self):
        # Index 2 has two newer candles, one of which is signal index 0.
        m=flat(NOW,900,44);put(m,2,100,105,99,100)
        self.assertIsNotNone(next(pivots(m,True,start=2),None))
        self.assertIsNone(confirmed_pivot(m,True,37))
    def test_corrected_bearish_fallback_and_hysteresis(self):
        h=bias_bars(NOW,3600,49);put(h,5,100,105,99,100);put(h,0,100,101,90,95)
        self.assertEqual(trend(h,0),-1) # lower recent high, close below latest swing low
        self.assertEqual(trend(h,1),0)
    def test_breaker_full_conversion_reaction_then_later_m5_both_directions(self):
        for d in (1,-1):
            h4=bias_bars(NOW,14400,39);h1=flat(NOW,3600,49)
            put(h1,4,100,101,95,100);put(h1,1,100,104,99,103);put(h1,0,100,101,93,94)
            m15=flat(NOW,900,29);m5=flat(NOW,300,24)
            h4,h1,m15,m5=[orient(x,d) for x in (h4,h1,m15,m5)]
            e=BreakerBlock();bid,ask=quote(d)
            self.assertIsNone(e.evaluate(h4,h1,m15,m5,NOW,bid,ask,0,0,.5,2))
            self.assertTrue(any(x is not None for x in e.blocks));self.assertFalse(e.active)
            h1=advance(h1,3600,94,108,93,106) if d>0 else advance(h1,3600,106,107,92,94)
            t=NOW+3600
            # Latest M15/M5 at conversion (both before conversion), cannot react to future block.
            m15=flat(t,900,29);m5=flat(t,300,24)
            self.assertIsNone(e.evaluate(h4,h1,m15,m5,t,bid,ask,0,0,.5,2))
            self.assertTrue(e.active);self.assertEqual(e.stage,"waiting_reaction")
            m15=advance(m15,900,100,104,99,103) if d>0 else advance(m15,900,100,101,96,97)
            t+=900;m5=flat(t,300,24)
            self.assertIsNone(e.evaluate(h4,h1,m15,m5,t,bid,ask,0,0,.5,2))
            self.assertEqual(e.stage,"waiting_post_reaction_m5")
            m5=advance(m5,300,102,105,101,104) if d>0 else advance(m5,300,98,99,95,96)
            signal=e.evaluate(h4,h1,m15,m5,t+300,bid,ask,0,0,.5,2)
            self.assertIsNotNone(signal);self.assertEqual(signal.direction,d)
            self.assertEqual(signal.stop,98.8 if d>0 else 101.2)
            self.assertTrue(e.active);e.confirm_fill();self.assertFalse(e.active)
    def test_continuation_breakeven_and_costs(self):
        cfg=SimulationConfig.load(json.loads(Path("docs/research/xauusd.simulation.example.json").read_text()))
        cfg=replace(cfg,starting_balance=D(100000),point=D(".01"),tick_size=D(".01"),min_stop_points=D(1),freeze_points=D(1),
                    max_spread_points=D(20),slippage_ticks=D(1),deviation_points=D(2))
        e=Replay(cfg,NOW,NOW+3600,None,strategy=BREAK_RETEST)
        e.setup=Signal(1,99,NOW,{"breakout_level":100})
        self.assertIsNone(e.entry(Tick(NOW*1000,100,100.1)))
        stop=e.pos.stop;entry=e.pos.entry
        e.on_tick(Tick((NOW+1)*1000,float(entry+(entry-stop)+D(".05")),float(entry+(entry-stop)+D(".1"))))
        self.assertTrue(e.pos.breakeven_armed)
        self.assertEqual(e.pos.stop,entry)
        e.on_tick(Tick((NOW+2)*1000,float(entry-D(".01")),float(entry+D(".04"))))
        self.assertEqual(e.trades[0]["exit_reason"],"BREAKEVEN_STOP")
        self.assertEqual(e.trades[0]["strategy_revision"],BREAK_RETEST)
        self.assertLess(D(e.trades[0]["net_pnl"]),0) # spread/slippage and fees remain
    def test_native_contract_keeps_simulation_boundary(self):
        root=Path("trading-engine/MQL5/Include")
        br=(root/"BreakRetest.mqh").read_text(encoding="utf-8-sig")
        bb=(root/"BreakerBlock.mqh").read_text(encoding="utf-8-sig")
        for s in (br,bb):
            self.assertIn("return EvaluateRates(",s)
            self.assertIn("ContinuationHistoryValid",s)
            self.assertIn("for(int p = 4;",s)
            pure=s.split("// Evaluation only.",1)[1]
            self.assertNotIn("CopyRates(",pure);self.assertNotIn("SymbolInfoInteger(",pure)
        self.assertIn("h2p <= h1p",br);self.assertIn("h2 <= h1",bb)

if __name__=="__main__":unittest.main()
