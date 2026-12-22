"""Closed-bar research reference for the Phase 8 native BR/BB evaluators.

Newest closed candle is index 0 (native series index 1). All decisions are
made only at a new closed M5, with no broker calls or order side effects.
"""
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from math import isfinite
from .fvg_v3 import Bar, prior_atr

BREAK_RETEST="BREAK_RETEST_V2"
BREAKER_BLOCK="BREAKER_BLOCK_V2"
FVG="FVG_V3"
REVISIONS=(FVG,BREAK_RETEST,BREAKER_BLOCK)

def valid_history(bars,minimum,step,now):
    return (len(bars)>=minimum and 0<=now-bars[0].time-step<step and
        all(b.time>0 and b.time+step<=now and all(isfinite(v) for v in (b.open,b.high,b.low,b.close))
            and 0<b.low<=min(b.open,b.close)<=max(b.open,b.close)<=b.high for b in bars)
        and all(a.time>b.time for a,b in zip(bars,bars[1:])))

def pivots(bars,high,start=2,stop=None):
    # Native older neighbors strictly lower/higher, newer neighbors allowed equal.
    stop=min(len(bars)-2,stop if stop is not None else len(bars)-2)
    for i in range(start,stop):
        v=bars[i].high if high else bars[i].low
        older=[bars[j].high if high else bars[j].low for j in (i+1,i+2)]
        newer=[bars[j].high if high else bars[j].low for j in (i-1,i-2)]
        if (all(v>x for x in older) and all(v>=x for x in newer)) if high else (all(v<x for x in older) and all(v<=x for x in newer)):
            yield bars[i].time,v

def trend(bars,previous=0):
    highs=list(pivots(bars,True))[:2];lows=list(pivots(bars,False))[:2]
    if len(highs)<2 or len(lows)<2:return 0
    recent_h,older_h=highs[0][1],highs[1][1]
    recent_l,older_l=lows[0][1],lows[1][1]
    bull=(recent_h>older_h and recent_l>older_l) or (bars[0].close>recent_h and recent_l>=older_l)
    bear=(recent_h<older_h and recent_l<older_l) or (bars[0].close<recent_l and recent_h<=older_h)
    target=1 if bull and not bear else -1 if bear and not bull else 0
    return 0 if previous and target==-previous else target

def confirmed_pivot(bars,high,stop):
    # Newer confirming bars must exist before the crossing candle opened.
    return next(pivots(bars,high,start=3,stop=stop),None)

def normalized(price,digits):
    return float(Decimal(str(price)).quantize(Decimal(1).scaleb(-digits),rounding=ROUND_HALF_UP))

def gate(now,bid,ask,entries,last_fill,max_spread):
    if entries<0 or entries>=2:return "strategy_trade_limit"
    if ask-bid>max_spread:return "strategy_spread"
    if last_fill and now-last_fill<1800:return "strategy_cooldown"
    return None

@dataclass(frozen=True)
class Signal:
    direction:int
    stop:float
    formed:int
    evidence:dict

class BreakRetest:
    def __init__(self):
        self.bias=0;self.active=False;self.direction=0
        self.level=0.;self.formed=0;self.pivot_time=0;self.touched=False;self.extreme=0.
        self.last_m15=0;self.consumed={1:0,-1:0};self.stage="waiting_history"
    def confirm_fill(self):
        self.active=False
    def evaluate(self,h1,m15,m5,now,bid,ask,entries,last_fill,max_spread,digits):
        self.stage="waiting_history"
        if not (isfinite(bid) and isfinite(ask) and 0<bid<=ask
                and valid_history(h1,37,3600,now) and valid_history(m15,39,900,now) and valid_history(m5,19,300,now)):return None
        self.bias=trend(h1,self.bias)
        b=m15[0];c=m5[0]
        if b.time>self.last_m15:
            self.last_m15=b.time
            atr=prior_atr(m15,1)
            if atr>0 and abs(b.close-b.open)>=atr and self.bias:
                p=confirmed_pivot(m15,self.bias>0,37)
                if p and p[0]!=self.consumed[self.bias] and (
                    b.open<=p[1]<b.close if self.bias>0 else b.close<p[1]<=b.open):
                    self.consumed[self.bias]=p[0];self.active=True;self.direction=self.bias
                    self.level=p[1];self.pivot_time=p[0];self.formed=b.time+900;self.touched=False;self.extreme=0.
        if not self.active:
            self.stage="waiting_bias" if not self.bias else "waiting_displacement_break";return None
        d=self.direction
        if d!=self.bias:
            self.active=False;self.stage="bias_invalidated";return None
        if c.time<self.formed:self.stage="waiting_post_break_m5";return None
        if c.time-self.formed>=3600:
            self.active=False;self.stage="retest_expired";return None
        atr=prior_atr(m5,1)
        if atr<=0:self.stage="waiting_atr";return None
        band=.10*atr
        if d*(c.close-self.level)<-band:
            self.active=False;self.stage="retest_invalidated";return None
        if c.low<=self.level+band and c.high>=self.level-band:
            value=c.low if d>0 else c.high
            self.extreme=value if not self.touched else (min(self.extreme,value) if d>0 else max(self.extreme,value))
            self.touched=True
        blocked=gate(now,bid,ask,entries,last_fill,max_spread)
        if blocked:self.stage=blocked;return None
        if not self.touched:self.stage="waiting_retest";return None
        if not (d*(c.close-c.open)>=.5*atr and d*(c.close-self.level)>0):
            self.stage="waiting_confirmation";return None
        stop=normalized(self.extreme-d*.10*atr,digits)
        if d*((ask if d>0 else bid)-stop)<=0:self.stage="invalid_stop";return None
        self.stage="signal_ready"
        return Signal(d,stop,self.formed,{"pivot_time":self.pivot_time,"breakout_close":self.formed,
                      "breakout_level":self.level,"retest_extreme":self.extreme,"confirmation_close":c.time+300,
                      "atr_m5":atr,"h1_bias":self.bias})

@dataclass
class OrderBlock:
    kind:int
    low:float
    high:float
    created:int

class BreakerBlock:
    def __init__(self):
        self.bias=0;self.blocks=[None]*8;self.active=False;self.direction=0
        self.low=0.;self.high=0.;self.converted=0;self.created=0;self.reaction_close=0
        self.last_h1=0;self.last_m15=0;self.consumed={1:0,-1:0};self.stage="waiting_history"
    def confirm_fill(self):
        self.active=False
    def evaluate(self,h4,h1,m15,m5,now,bid,ask,entries,last_fill,max_spread,digits):
        self.stage="waiting_history"
        if not (isfinite(bid) and isfinite(ask) and 0<bid<=ask and valid_history(h4,14,14400,now)
            and valid_history(h1,37,3600,now) and valid_history(m15,19,900,now) and valid_history(m5,19,300,now)):return None
        self.bias=trend(h4,self.bias)
        h=h1[0];b=m15[0];c=m5[0]
        if h.time>self.last_h1:
            self.last_h1=h.time;close=h.time+3600
            if self.active and close-self.converted>=48*3600:self.active=False
            for i,ob in enumerate(self.blocks):
                if ob is None:continue
                if close-ob.created>=48*3600:self.blocks[i]=None;continue
                if ((ob.kind==-1 and self.bias==1 and h.close>ob.high) or
                    (ob.kind==1 and self.bias==-1 and h.close<ob.low)):
                    self.active=True;self.direction=self.bias;self.low=ob.low;self.high=ob.high
                    self.created=ob.created;self.converted=close;self.reaction_close=0
                    self.blocks[i]=None
            # First opposing candle in the five preceding closed H1 bars.
            for d in (1,-1):
                p=confirmed_pivot(h1,d>0,34)
                if p and p[0]!=self.consumed[d] and d*(h.close-p[1])>0 and d*(h1[1].close-p[1])<=0:
                    self.consumed[d]=p[0]
                    ob_bar=next((x for x in h1[1:6] if d*(x.close-x.open)<0),None)
                    if ob_bar and None in self.blocks:
                        self.blocks[self.blocks.index(None)]=OrderBlock(d,ob_bar.low,ob_bar.high,close)
                    break
        if not self.active:self.stage="waiting_bias" if not self.bias else "waiting_conversion";return None
        d=self.direction;mid=(self.low+self.high)/2
        if d!=self.bias:
            self.active=False;self.stage="bias_invalidated";return None
        if b.time>self.last_m15 and b.time>=self.converted:
            self.last_m15=b.time
            if b.time-self.converted>=12*900 and not self.reaction_close:
                self.active=False;self.stage="reaction_expired";return None
            atr=prior_atr(m15,1)
            if (atr>0 and not self.reaction_close and b.low<=self.high and b.high>=self.low
                and d*(b.close-b.open)>=.5*atr and d*(b.close-mid)>0):
                self.reaction_close=b.time+900
        if c.time>=self.converted and (c.close<self.low if d>0 else c.close>self.high):
            self.active=False;self.stage="breaker_invalidated";return None
        atr=prior_atr(m5,1)
        if not self.reaction_close:self.stage="waiting_reaction";return None
        if c.time<self.reaction_close or atr<=0:self.stage="waiting_post_reaction_m5";return None
        blocked=gate(now,bid,ask,entries,last_fill,max_spread)
        if blocked:self.stage=blocked;return None
        if not (d*(c.close-c.open)>0 and d*(c.close-mid)>0):self.stage="waiting_confirmation";return None
        stop=normalized((self.low if d>0 else self.high)-d*.10*atr,digits)
        if d*((ask if d>0 else bid)-stop)<=0:self.stage="invalid_stop";return None
        self.stage="signal_ready"
        return Signal(d,stop,self.converted,{"order_block_created":self.created,"converted_close":self.converted,
                      "zone_low":self.low,"zone_high":self.high,"midpoint":mid,
                      "reaction_close":self.reaction_close,"confirmation_close":c.time+300,
                      "atr_m5":atr,"h4_bias":self.bias})
