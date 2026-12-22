"""Synthetic deterministic reference tests; not MetaTrader or historical P&L."""
import dataclasses
import unittest
from backend.app.strategy.fvg_v3 import Bar, Rules, scan, quote_ready

FORMED=1800000000  # exactly a five-minute boundary
NOW=FORMED+180

def scenario(mirror=False):
    m5=[Bar(FORMED-(80-i)*300,100,102,98,100) for i in range(80)]
    def put(i,o,h,l,c): m5[i]=Bar(m5[i].time,o,h,l,c)
    put(72,100,102,96,99)
    put(73,100,104,99,101)
    put(76,99,102,95,98) # sweep prior low, close above it
    put(77,99,101,98,100)
    put(78,100,111,99,110) # closes across pivot high, displacement
    put(79,110,112,105,111) # gap 101..105, midpoint 103
    m1=[Bar(NOW-(100-i)*60,104.5,105,104,104.5) for i in range(100)]
    m1[-3]=Bar(FORMED,104,105,102.8,103.2)
    m1[-2]=Bar(FORMED+60,103.2,107,103,106)
    m1[-1]=Bar(FORMED+120,106,106.1,102.9,103.1)
    if mirror:
        def flip(b): return Bar(b.time,200-b.open,200-b.low,200-b.high,200-b.close)
        m5=[flip(b) for b in m5]; m1=[flip(b) for b in m1]
    return list(reversed(m5)),list(reversed(m1))

class FvgReferenceTests(unittest.TestCase):
    def test_bull_and_bear_complete_sequence(self):
        for mirror in (False,True):
            m5,m1=scenario(mirror)
            f=scan(m5,m1,"BEARISH" if mirror else "BULLISH",NOW,0.01)
            self.assertTrue(f.history and f.bias and f.sweep and f.choch and f.displacement and f.gap and f.touched and f.confirmed and not f.invalid,f)
            self.assertEqual(f.formed,FORMED)
            self.assertEqual(f.touch_time,FORMED+60)
            self.assertEqual(f.confirm_time,FORMED+120)
            self.assertEqual(f.midpoint,97 if mirror else 103)
            self.assertTrue(quote_ready(f,NOW,96.95 if mirror else 103.00,97 if mirror else 103.05))
            self.assertLess(f.stop,f.low) if not mirror else self.assertGreater(f.stop,f.high)

    def test_no_neutral_or_wrong_bias(self):
        a,b=scenario()
        for bias in ("NEUTRAL","BEARISH"):
            self.assertFalse(scan(a,b,bias,NOW,0.01).gap)

    def test_sweep_is_required(self):
        a,b=scenario(); a[3]=dataclasses.replace(a[3],low=97)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertFalse(f.gap)
        self.assertFalse(f.sweep)

    def test_break_and_displacement_are_required(self):
        a,b=scenario()
        a[1]=dataclasses.replace(a[1],open=99,close=103.5)
        self.assertFalse(scan(a,b,"BULLISH",NOW,0.01).gap)
        a,b=scenario(); a[1]=dataclasses.replace(a[1],open=104.3,close=104.5)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertTrue(f.choch); self.assertFalse(f.displacement); self.assertFalse(f.gap)

    def test_touch_then_distinct_confirmation(self):
        a,b=scenario()
        for i in range(3): b[i]=Bar(b[i].time,105,106,104,105)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertTrue(f.gap); self.assertFalse(f.touched); self.assertFalse(f.confirmed)
        a,b=scenario()
        b[1]=Bar(b[1].time,103.2,104.2,102.9,103.5)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertTrue(f.touched); self.assertFalse(f.confirmed)
        self.assertFalse(quote_ready(f,NOW,103,103.05))
        # A touch candle may have a large close, but cannot self-confirm.
        a,b=scenario(); b[2]=Bar(b[2].time,103,107,102.8,106)
        b[1]=Bar(b[1].time,106,106.2,103.1,103.9)
        self.assertFalse(scan(a,b,"BULLISH",NOW,0.01).confirmed)

    def test_quote_tolerance_duplicate_invalidation(self):
        a,b=scenario()
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertFalse(quote_ready(f,NOW,104,104.1)); self.assertFalse(f.invalid)
        self.assertFalse(quote_ready(f,NOW,103,103.05,attempted=FORMED))
        self.assertFalse(quote_ready(f,NOW,100.9,101)); self.assertTrue(f.invalid)
        a,b=scenario(); b[0]=dataclasses.replace(b[0],low=100.9)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertTrue(f.invalid); self.assertFalse(quote_ready(f,NOW,103,103.05))

    def test_incomplete_stale_future_and_expired(self):
        a,b=scenario()
        self.assertFalse(scan(a,b[:10],"BULLISH",NOW,0.01).history)
        self.assertFalse(scan(a,b,"BULLISH",NOW-61,0.01).history)
        self.assertFalse(scan(a,b,"BULLISH",NOW+60,0.01).history)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertFalse(quote_ready(f,FORMED+600,103,103.05)); self.assertTrue(f.invalid)
        b.pop(1)
        f=scan(a,b,"BULLISH",NOW,0.01)
        self.assertFalse(f.replay_complete); self.assertFalse(quote_ready(f,NOW,103,103.05))

    def test_scale_invariance_and_no_chasing(self):
        a,b=scenario()
        def scale(c): return Bar(c.time,c.open/100,c.high/100,c.low/100,c.close/100)
        f=scan(list(map(scale,a)),list(map(scale,b)),"BULLISH",NOW,0.0001)
        self.assertAlmostEqual(f.midpoint,1.03)
        self.assertTrue(quote_ready(f,NOW,1.03,1.0305))
        self.assertFalse(quote_ready(f,NOW,1.04,1.0401))

if __name__=="__main__": unittest.main()
