"""Pure reference implementation of the Phase 5 FVG validation strategy.

No broker calls or orders. Inputs are CLOSED chart candles, newest first,
using integer market-clock epoch seconds consistently. The research engine
must supply historical as-of M15 bias and bid/ask quotes. This module is a
reference for the forthcoming backtest; the older backtest is NOT v3 parity.
"""
from dataclasses import dataclass
from math import isfinite


@dataclass(frozen=True)
class Bar:
    time: int
    open: float
    high: float
    low: float
    close: float


@dataclass
class Setup:
    history: bool = False
    bias: bool = False
    sweep: bool = False
    choch: bool = False
    displacement: bool = False
    gap: bool = False
    touched: bool = False
    confirmed: bool = False
    invalid: bool = False
    ready: bool = False
    replay_complete: bool = False
    direction: int = 0
    formed: int = 0
    touch_time: int = 0
    confirm_time: int = 0
    low: float = 0
    high: float = 0
    midpoint: float = 0
    atr: float = 0
    tolerance: float = 0
    stop: float = 0
    stage: str = "Waiting for complete closed M5 / M1 history"


@dataclass(frozen=True)
class Rules:
    left: int = 2
    right: int = 2
    displacement: float = 1.5
    gap_atr: float = 0.05
    stop_atr: float = 0.10
    tolerance_atr: float = 0.05
    expiry_sec: int = 3600
    confirmation_sec: int = 300

    def __post_init__(self):
        if not (1 <= self.left <= 5 and 1 <= self.right <= 5 and
                all(isfinite(x) and x > 0 for x in (self.displacement,self.gap_atr,self.stop_atr,self.tolerance_atr)) and
                300 <= self.expiry_sec <= 3600 and 60 <= self.confirmation_sec <= 600):
            raise ValueError("invalid validation rules")


def prior_atr(bars: list[Bar], index: int, period: int = 14) -> float:
    if index < 0 or index + period >= len(bars):
        return 0.0
    return sum(max(bars[i].high-bars[i].low,
                   abs(bars[i].high-bars[i+1].close),
                   abs(bars[i].low-bars[i+1].close)) for i in range(index,index+period))/period


def pivot(bars: list[Bar], before: int, high: bool, rules: Rules):
    for i in range(before+rules.right+1,min(len(bars)-rules.left,before+41)):
        neighbors = list(range(i+1,i+rules.left+1))+list(range(i-rules.right,i))
        if high and all(bars[i].high > bars[j].high for j in neighbors):
            return bars[i].high
        if not high and all(bars[i].low < bars[j].low for j in neighbors):
            return bars[i].low
    return None


def sweep_at(bars: list[Bar], i: int, direction: int, rules: Rules):
    liquidity = pivot(bars,i,direction<0,rules)
    level = pivot(bars,i,direction>0,rules)
    if liquidity is None or level is None:
        return None
    candle=bars[i]
    swept = (candle.low<liquidity<candle.close if direction>0 else candle.close<liquidity<candle.high)
    return level if swept else None


def _valid_bars(bars, n, step, now):
    return (len(bars)>=n and 0<=now-bars[0].time-step<step and
            all(b.time>0 and b.time+step<=now and
                all(isfinite(v) and v>0 for v in (b.open,b.high,b.low,b.close)) and
                b.low<=min(b.open,b.close)<=max(b.open,b.close)<=b.high
                for b in bars) and all(a.time>b.time for a,b in zip(bars,bars[1:])))


def scan(m5: list[Bar], m1: list[Bar], bias: str, now: int, tick_size: float, rules: Rules = Rules()) -> Setup:
    f=Setup()
    f.history=bool(isfinite(tick_size) and tick_size>0 and _valid_bars(m5,64,300,now) and _valid_bars(m1,90,60,now))
    if not f.history:
        return f
    f.direction={"BULLISH":1,"BEARISH":-1}.get(bias,0)
    f.bias=bool(f.direction)
    if not f.bias:
        f.stage="Waiting for directional M15 bias"
        return f
    best=0
    d=f.direction
    for impulse in range(min(12,rules.expiry_sec//300)+1):
        atr=prior_atr(m5,impulse+1)
        if atr<=0: continue
        for s in range(impulse+1,impulse+7):
            level=sweep_at(m5,s,d,rules)
            if level is None or m5[impulse].time-m5[s].time!=(s-impulse)*300: continue
            c=m5[impulse]
            ch=c.close>level>=m5[impulse+1].close if d>0 else c.close<level<=m5[impulse+1].close
            disp=d*(c.close-c.open)>=rules.displacement*atr
            strength=(3 if disp else 2) if ch else 1
            if strength>best:
                best=strength; f.sweep=True; f.choch=ch; f.displacement=ch and disp
            if not ch or not disp or impulse==0: continue
            newest,oldest=m5[impulse-1],m5[impulse+1]
            if newest.time-oldest.time!=600: continue
            lo,hi=(oldest.high,newest.low) if d>0 else (newest.high,oldest.low)
            if hi-lo<max(2*tick_size,rules.gap_atr*atr): continue
            formed=newest.time+300
            if now-formed>=rules.expiry_sec: continue
            f.sweep=f.choch=f.displacement=f.gap=True
            f.formed=formed; f.low=lo; f.high=hi; f.midpoint=(lo+hi)/2; f.atr=atr
            f.tolerance=min((hi-lo)/2,max(2*tick_size,rules.tolerance_atr*atr))
            f.stop=lo-max(2*tick_size,rules.stop_atr*atr) if d>0 else hi+max(2*tick_size,rules.stop_atr*atr)
            break
        if f.gap: break
    if not f.sweep:
        f.sweep=sweep_at(m5,0,d,rules) is not None
    if not f.gap:
        f.stage=("Waiting for M5 liquidity sweep" if not f.sweep else
                 "Sweep detected; waiting for CHOCH close" if not f.choch else
                 "CHOCH detected; waiting for displacement" if not f.displacement else
                 "Displacement confirmed; waiting for M5 fair value gap")
        return f
    expected=f.formed
    for i in range(len(m1)-16,-1,-1):
        c=m1[i]
        if c.time<f.formed: continue
        if c.time!=expected:
            f.stage="M5 gap armed; M1 history has a missing interval"
            return f
        expected+=60
        if (c.low<f.low if d>0 else c.high>f.high):
            f.invalid=True; f.stage="M5 gap invalidated beyond far edge"
            return f
        touches=c.low<=f.midpoint if d>0 else c.high>=f.midpoint
        if not f.touched and touches:
            f.touched=True; f.touch_time=c.time+60; continue
        if not f.touched or f.confirmed: continue
        atr1=prior_atr(m1,i+1)
        reclaim=(c.close>max(f.midpoint,m1[i+1].high) if d>0 else c.close<min(f.midpoint,m1[i+1].low))
        if atr1>0 and reclaim and d*(c.close-c.open)>=0.50*atr1:
            f.confirmed=True; f.confirm_time=c.time+60
    f.replay_complete=expected==m1[0].time+60
    if not f.replay_complete: f.stage="M5 gap armed; waiting for complete M1 history"
    elif not f.touched: f.stage="M5 gap armed; waiting for midpoint retracement"
    elif not f.confirmed: f.stage="M5 midpoint touched; waiting for M1 confirmation"
    elif now-f.confirm_time>=rules.confirmation_sec:
        f.invalid=True; f.stage="M1 confirmation expired; waiting for new M5 setup"
    else: f.stage="M1 confirmed; waiting for executable midpoint retest"
    return f


def quote_ready(f: Setup, now: int, bid: float, ask: float, attempted: int = 0, rules: Rules = Rules()) -> bool:
    f.ready=False
    if not f.gap or f.invalid or not f.replay_complete or not isfinite(bid) or not isfinite(ask) or bid<=0 or ask<bid:
        return False
    if now-f.formed>=rules.expiry_sec or (f.confirmed and now-f.confirm_time>=rules.confirmation_sec):
        f.invalid=True; f.stage="Setup expired"; return False
    if (bid<f.low if f.direction>0 else ask>f.high):
        f.invalid=True; f.stage="Live quote invalidated M5 zone"; return False
    if not f.confirmed: return False
    if attempted>=f.formed:
        f.stage="Setup already attempted; waiting for new M5 gap"; return False
    price=ask if f.direction>0 else bid
    f.ready=f.low<=price<=f.high and abs(price-f.midpoint)<=f.tolerance
    f.stage="All FVG criteria met; final execution gates still apply" if f.ready else "M1 confirmed; waiting for executable midpoint retest"
    return f.ready
