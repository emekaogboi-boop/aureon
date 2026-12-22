"""Single-strategy research replay with chronological bid/ask ticks and explicit costs.

An isolated simulation, not an order-enabled engine or proof of MQL parity.
"""
from collections import deque,Counter
from dataclasses import dataclass
from decimal import Decimal, ROUND_FLOOR, ROUND_CEILING
from datetime import datetime, timezone
import math
from .tick_archive import Tick, iso
from .research_inputs import SimulationConfig, Calendar, decimal
from backend.app.strategy.fvg_v3 import Bar, Setup, Rules, scan, quote_ready
from backend.app.strategy.continuation_v2 import FVG,BREAK_RETEST,BREAKER_BLOCK,REVISIONS,BreakRetest,BreakerBlock

D=Decimal
ZERO=D(0)

class ClosedBars:
    def __init__(self,seconds,capacity):
        self.seconds=seconds
        self.closed=deque(maxlen=capacity)
        self.active=None
    def push(self,now,price):
        t=now-now%self.seconds
        b=self.active
        if b is not None and b.time==t:
            if price!=b.close:
                self.active=Bar(t,b.open,max(b.high,price),min(b.low,price),price)
            return False
        if b is not None:
            self.closed.appendleft(b)
        self.active=Bar(t,price,price,price,price)
        return b is not None
    def fresh(self,now,n):
        return len(self.closed)>=n and 0<=now-self.closed[0].time-self.seconds<self.seconds

def m15_bias(bars,rules=Rules()):
    """Same confirmed chronological swings and close fallback as MarketStructure.mqh."""
    highs=[];lows=[]
    for i in range(rules.left,len(bars)-rules.right):
        b=bars[i]
        neighbors=list(bars[i-rules.left:i])+list(bars[i+1:i+rules.right+1])
        if all(b.high>x.high for x in neighbors): highs.append(b.high)
        if all(b.low<x.low for x in neighbors): lows.append(b.low)
    if not highs or not lows:return "NEUTRAL"
    h,l=highs[-1],lows[-1]
    if len(highs)>1 and len(lows)>1:
        if h>highs[-2] and l>lows[-2]:return "BULLISH"
        if h<highs[-2] and l<lows[-2]:return "BEARISH"
    if bars[-1].close>h:return "BULLISH"
    if bars[-1].close<l:return "BEARISH"
    return "NEUTRAL"

def align(v,step,up):
    return (v/step).to_integral_value(rounding=ROUND_CEILING if up else ROUND_FLOOR)*step

@dataclass
class Position:
    direction:int
    entry_ms:int
    entry:Decimal
    stop:Decimal
    target:Decimal
    lots:Decimal
    risk:Decimal
    setup:dict
    entry_day:int
    financing:Decimal=ZERO
    initial_stop:Decimal|None=None
    breakeven_armed:bool=False

class Replay:
    def __init__(self,cfg:SimulationConfig,start,end,calendar:Calendar|None,rules=Rules(),strategy=FVG):
        if strategy not in REVISIONS:raise ValueError("Unsupported research strategy")
        self.strategy=strategy
        self.digits=max(0,-cfg.point.normalize().as_tuple().exponent)
        if strategy!=FVG and (self.digits>8 or cfg.point!=D(1).scaleb(-self.digits)):
            raise ValueError("Continuation replay requires broker point=10^-digits (0–8 digits)")
        self.cfg=cfg; self.start=start;self.end=end;self.calendar=calendar;self.rules=rules
        self.balance=cfg.starting_balance;self.peak=self.balance;self.equity=self.balance
        self.drawdown=ZERO;self.daily_equity=self.balance;self.day=None;self.daily_entries=0;self.loss_streak=0
        self.pos=None;self.trades=[];self.blocked=Counter();self.exit_counts=Counter();self.daily_curve={}
        self.invalid=set();self.attempted=0;self.last_tick=None;self.last_m15_bias="NEUTRAL"
        self.observed_ticks=0;self.setup_scans=0;self.last_fill=0;self.stage_counts=Counter()
        self.reset_history()
    def reset_history(self):
        self.m1=ClosedBars(60,100);self.m5=ClosedBars(300,80);self.m15=ClosedBars(900,100);self.setup=Setup()
        self.last_m15_bias="NEUTRAL";self.invalid=set()
        if self.strategy!=FVG:
            self.h1=ClosedBars(3600,49);self.h4=ClosedBars(14400,39)
            self.continuation=BreakRetest() if self.strategy==BREAK_RETEST else BreakerBlock()
    def gap(self):
        # Unknown missing hour is not a market closure. Never guess a fill across it.
        if self.pos is not None:
            raise RuntimeError("Unresolved data gap while a simulated position is open; no performance report")
        self.reset_history();self.last_tick=None;self.blocked["unresolved_data_gap"]+=1
    def session(self,now):
        # MT5 native FVG 07:00–17:00 UTC + instrument-specific overlap.
        d=datetime.fromtimestamp(now,timezone.utc)
        minute=d.hour*60+d.minute
        if self.cfg.symbol!="BTCUSD" and d.weekday()>=5:return False
        if self.strategy==FVG:
            return (810<=minute<1020) if self.cfg.symbol=="NASDAQ100" else (420<=minute<1020)
        return (810<=minute<1200) if self.cfg.symbol=="NASDAQ100" else True
    def observe(self,tick):
        now=tick.time_ms//1000
        changed1=self.m1.push(now,tick.bid);changed5=self.m5.push(now,tick.bid);changed15=self.m15.push(now,tick.bid)
        if self.strategy!=FVG:
            self.h1.push(now,tick.bid);self.h4.push(now,tick.bid)
            if not changed5:return False
            self.setup_scans+=1
            # Native continuation strategies evaluate once per newly closed M5, not once per tick.
            # Before a new UTC day's first quote or during warmup, entries are zero.
            entries=self.daily_entries if now>=self.start and now//86400==self.day else 0
            args=(list(self.h1.closed),list(self.m15.closed)[:44 if self.strategy==BREAK_RETEST else 29],
                  list(self.m5.closed)[:24],now,tick.bid,tick.ask,entries,self.last_fill,
                  float(self.cfg.max_spread_points*self.cfg.point),self.digits)
            signal=self.continuation.evaluate(*args) if self.strategy==BREAK_RETEST else self.continuation.evaluate(list(self.h4.closed),*args)
            if now>=self.start:self.stage_counts[self.continuation.stage]+=1
            if signal is not None:self.setup=signal
            return signal is not None
        if changed15:
            self.last_m15_bias=m15_bias(list(reversed(self.m15.closed)),self.rules)
        if changed1 and (changed5 or changed15 or not self.setup.history or self.setup.gap):
            self.setup_scans+=1
            if self.m15.fresh(now,30):
                self.setup=scan(list(self.m5.closed),list(self.m1.closed),self.last_m15_bias,now,float(self.cfg.tick_size),self.rules)
            else:self.setup=Setup()
        if changed1:
            self.invalid={f for f in self.invalid if now-f<self.rules.expiry_sec}
        if not self.m1.fresh(now,90) or not self.m5.fresh(now,64) or not self.m15.fresh(now,30):
            self.setup=Setup();return False
        f=self.setup
        if not f.gap:return False
        if f.formed in self.invalid:f.invalid=True
        ready=quote_ready(f,now,tick.bid,tick.ask,self.attempted,self.rules)
        if f.invalid:self.invalid.add(f.formed)
        return ready
    def entry(self,tick):
        c=self.cfg;f=self.setup;d=f.direction
        bid,ask=decimal(tick.bid),decimal(tick.ask)
        spread=(ask-bid)/c.point
        if spread>c.max_spread_points:return "spread"
        quote=ask if d>0 else bid
        slip=c.slippage_ticks*c.tick_size
        entry=quote+d*slip
        stop=align(decimal(f.stop),c.tick_size,d<0)
        distance=d*(quote-stop)
        min_dist=max(c.tick_size,c.min_stop_points*c.point)
        if entry<=0 or stop<=0 or distance<=0 or (bid-stop if d>0 else stop-ask)<min_dist:return "stop_level"
        target=align(quote+d*c.rr*distance,c.tick_size,d>0)
        if target<=0 or d*(target-entry)<=0:return "target_level"
        worst=quote+d*c.deviation_points*c.point
        # Reserve both adverse entry deviation and modeled stop slippage; fees also included in budget.
        risk_per_lot=(d*(worst-stop)+slip)*c.contract_size+c.commission_roundtrip_per_lot
        cap=self.equity*min(c.risk_pct,c.max_open_risk_pct)/100
        margin_per_lot=abs(worst)*c.contract_size/c.leverage
        if risk_per_lot<=0 or margin_per_lot<=0:return "sizing"
        lots=align(min(c.max_lot,cap/risk_per_lot,self.equity/margin_per_lot),c.lot_step,False)
        if lots<c.min_lot:return "minimum_volume"
        risk=d*(entry-stop)*c.contract_size*lots
        if risk<=0:return "sizing"
        if self.strategy==FVG:
            evidence={"formed_utc":iso(f.formed),"touch_utc":iso(f.touch_time),"confirm_utc":iso(f.confirm_time),
                      "gap_low":f.low,"gap_high":f.high,"midpoint":f.midpoint,"atr":f.atr,"bias":self.last_m15_bias}
        else:evidence=dict(f.evidence)
        evidence["entry_spread_points"]=float(spread)
        self.pos=Position(d,tick.time_ms,entry,stop,target,lots,risk,evidence,tick.time_ms//86400000,initial_stop=stop)
        self.daily_entries+=1;self.attempted=f.formed;self.last_fill=tick.time_ms//1000
        if self.strategy!=FVG:self.continuation.confirm_fill()
        return None
    def mark(self,tick):
        p=self.pos
        if p is None:return self.balance
        c=self.cfg
        quote=decimal(tick.bid if p.direction>0 else tick.ask)
        return self.balance+p.direction*(quote-p.entry)*p.lots*c.contract_size-c.commission_roundtrip_per_lot*p.lots-p.financing
    def close(self,tick,reason,price):
        p=self.pos;c=self.cfg
        if price<=0: raise RuntimeError("Invalid modeled exit price")
        gross=p.direction*(price-p.entry)*p.lots*c.contract_size
        commission=c.commission_roundtrip_per_lot*p.lots
        pnl=gross-commission-p.financing
        self.balance+=pnl
        self.loss_streak=self.loss_streak+1 if pnl<0 else 0
        self.exit_counts[reason]+=1
        self.trades.append({"strategy_revision":self.strategy,"direction":"LONG" if p.direction>0 else "SHORT","entry_ms":p.entry_ms,"exit_ms":tick.time_ms,
            "entry_price":str(p.entry),"exit_price":str(price),"stop":str(p.initial_stop if p.initial_stop is not None else p.stop),"final_stop":str(p.stop),"breakeven_armed":p.breakeven_armed,"target":str(p.target),"lots":str(p.lots),
            "gross_pnl":str(gross),"commission":str(commission),"financing":str(p.financing),"net_pnl":str(pnl),
            "initial_risk":str(p.risk),"net_r":str(pnl/p.risk),"exit_reason":reason,"setup":p.setup})
        self.pos=None
    def on_tick(self,tick):
        now=tick.time_ms//1000
        if now>=self.end:return
        if not (math.isfinite(tick.bid) and math.isfinite(tick.ask) and 0<tick.bid<=tick.ask):raise ValueError("Bad replay quote")
        if self.last_tick is not None and tick.time_ms<self.last_tick:raise ValueError("Out-of-order replay")
        prior=self.last_tick;self.last_tick=tick.time_ms
        ready=self.observe(tick)
        if now<self.start:return
        self.observed_ticks+=1
        day=now//86400
        if self.day!=day:
            self.daily_entries=0;self.loss_streak=0;self.day=day
            if self.pos:
                self.pos.financing=self.cfg.overnight_cost_per_lot_utc_day*self.pos.lots*(day-self.pos.entry_day)
            self.daily_equity=self.mark(tick)
        closed_now=False
        if self.pos:
            p=self.pos;d=p.direction
            quote=decimal(tick.bid if d>0 else tick.ask)
            slip=self.cfg.slippage_ticks*self.cfg.tick_size
            # Native protective levels get precedence; stop gaps fill at the worse executable quote.
            if d*(quote-p.stop)<=0:
                self.close(tick,"BREAKEVEN_STOP" if p.breakeven_armed else "STOP_LOSS",quote-d*slip);closed_now=True
            elif d*(quote-p.target)>=0:
                self.close(tick,"TAKE_PROFIT",p.target);closed_now=True
            elif self.calendar and (self.calendar.blocked(now) or (prior is not None and self.calendar.crossed(prior//1000,now))):
                self.close(tick,"NEWS_WINDOW" if self.calendar.blocked(now) else "NEWS_DELAYED_FIRST_QUOTE",quote-d*slip);closed_now=True
            elif self.strategy!=FVG and not p.breakeven_armed:
                # Match native +1R BE trigger, outward tick alignment, stop/freeze distance.
                risk=d*(p.entry-p.stop)
                be=align(p.entry,self.cfg.tick_size,d<0)
                minimum=max(self.cfg.tick_size,self.cfg.min_stop_points*self.cfg.point,self.cfg.freeze_points*self.cfg.point)
                if risk>0 and d*(quote-p.entry)>=risk and d*(quote-be)>=minimum and d*(be-p.stop)>0:
                    p.stop=be;p.breakeven_armed=True
        self.equity=self.mark(tick)
        self.track(now)
        if ready and self.pos is None and not closed_now:
            cause=None
            if not self.session(now):cause="outside_session"
            elif self.calendar and self.calendar.blocked(now):cause="news_blackout"
            elif self.daily_entries>=(self.cfg.max_entries_per_day if self.strategy==FVG else 2):cause="daily_trade_limit"
            elif self.strategy!=FVG and self.last_fill and now-self.last_fill<1800:cause="strategy_cooldown"
            elif self.strategy==FVG and self.loss_streak>=self.cfg.consecutive_losses:cause="consecutive_loss_limit"
            elif self.equity<=0 or self.equity<=self.daily_equity*(1-max(D(".1"),self.cfg.daily_loss_pct-D(".15"))/100):cause="daily_loss_limit"
            elif self.drawdown>=self.cfg.max_drawdown_pct:cause="max_drawdown_limit"
            else:cause=self.entry(tick)
            if cause:self.blocked[cause]+=1
            else:
                self.equity=self.mark(tick);self.track(now)
    def track(self,now):
        self.peak=max(self.peak,self.equity)
        dd=(self.peak-self.equity)/self.peak*100 if self.peak>0 else ZERO
        self.drawdown=max(self.drawdown,dd)
        self.daily_curve[now//86400]={"timestamp":iso(now),"equity":float(self.equity),"drawdown":float(dd)}
    def result(self):
        pnls=[D(t["net_pnl"]) for t in self.trades]
        wins=sum(p>0 for p in pnls);losses=sum(p<0 for p in pnls)
        gain=sum((p for p in pnls if p>0),ZERO);loss=-sum((p for p in pnls if p<0),ZERO)
        n=len(pnls)
        net=sum(pnls,ZERO)
        points=[{"timestamp":iso(self.start),"equity":float(self.cfg.starting_balance),"drawdown":0.0},*self.daily_curve.values()]
        return {"metrics":{"totalTrades":n,"wins":wins,"losses":losses,"breakeven":n-wins-losses,
            "winRate":wins/n*100 if n else None,"profitFactor":float(gain/loss) if loss else None,
            "netPnl":float(net),"maxDrawdown":float(self.drawdown),
            "expectancy":float(sum((D(t["net_r"]) for t in self.trades),ZERO)/n) if n else None,
            "finalBalance":float(self.balance),"endingMarkedEquity":float(self.equity),"openAtEnd":self.pos is not None},
            "curve":points,"trades":self.trades,"exit_counts":dict(self.exit_counts),"blocked_tick_counts":dict(self.blocked),
            "observed_ticks":self.observed_ticks,"setup_scans":self.setup_scans,"setup_stage_counts":dict(self.stage_counts)}
