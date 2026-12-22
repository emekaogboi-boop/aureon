"""Explicit assumptions and independently reviewed history inputs for research."""
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
import hashlib
import json
from bisect import bisect_right
from .tick_archive import hours, iso, FEEDS

def instant(value):
    if not isinstance(value,str) or not value.endswith("Z"): raise ValueError("Use explicit UTC timestamps ending in Z")
    d=datetime.fromisoformat(value[:-1]+"+00:00")
    if d.microsecond: raise ValueError("Whole-second timestamps required")
    return int(d.timestamp())

def read_json(path):
    p=Path(path)
    if p.stat().st_size>16*1024*1024: raise ValueError("Input file exceeds 16 MiB")
    raw=p.read_bytes()
    value=json.loads(raw)
    if not isinstance(value,dict): raise ValueError("Expected JSON object")
    return value,hashlib.sha256(raw).hexdigest()

def decimal(value):
    if isinstance(value,bool): raise ValueError("Boolean is not a number")
    try: v=Decimal(str(value))
    except (InvalidOperation,ValueError): raise ValueError("Invalid decimal")
    if not v.is_finite(): raise ValueError("Non-finite amount")
    return v

@dataclass(frozen=True)
class SimulationConfig:
    symbol:str
    currency:str
    specification_source:str
    source_reviewed:bool
    point:Decimal
    tick_size:Decimal
    contract_size:Decimal
    min_lot:Decimal
    max_lot:Decimal
    lot_step:Decimal
    min_stop_points:Decimal
    max_spread_points:Decimal
    commission_roundtrip_per_lot:Decimal
    overnight_cost_per_lot_utc_day:Decimal
    leverage:Decimal
    slippage_ticks:Decimal
    deviation_points:Decimal
    starting_balance:Decimal
    risk_pct:Decimal
    max_open_risk_pct:Decimal
    daily_loss_pct:Decimal
    max_drawdown_pct:Decimal
    rr:Decimal
    max_entries_per_day:int
    consecutive_losses:int
    freeze_points:Decimal=Decimal(0)

    @classmethod
    def load(cls,raw):
        fields=cls.__dataclass_fields__
        if set(raw)-set(fields) or set(fields)-set(raw)-{"freeze_points"}: raise ValueError("Config must specify: "+", ".join(fields))
        raw={"freeze_points":0,**raw}
        values={}
        for k in fields:
            v=raw[k]
            if k in ("symbol","currency","specification_source"):
                if not isinstance(v,str) or not v.strip() or len(v)>300: raise ValueError("Invalid "+k)
            elif k=="source_reviewed":
                if type(v) is not bool: raise ValueError("source_reviewed must be boolean")
            elif k in ("max_entries_per_day","consecutive_losses"):
                if type(v) is not int or not 1<=v<=100: raise ValueError("Invalid "+k)
            else: v=decimal(v)
            values[k]=v
        c=cls(**values)
        if c.symbol not in FEEDS or c.currency!="USD": raise ValueError("Only known instruments with linear USD profit and USD simulation account supported")
        positive=("point","tick_size","contract_size","min_lot","max_lot","lot_step","max_spread_points","leverage","starting_balance","risk_pct","max_open_risk_pct","daily_loss_pct","max_drawdown_pct","rr")
        nonnegative=("freeze_points","min_stop_points","commission_roundtrip_per_lot","overnight_cost_per_lot_utc_day","slippage_ticks","deviation_points")
        if any(getattr(c,k)<=0 for k in positive) or any(getattr(c,k)<0 for k in nonnegative):
            raise ValueError("Invalid positive/nonnegative parameters")
        if c.risk_pct>c.max_open_risk_pct or c.max_open_risk_pct>100 or max(c.daily_loss_pct,c.max_drawdown_pct)>100 or c.max_lot<c.min_lot or c.min_lot%c.lot_step!=0 or c.slippage_ticks*c.tick_size>c.deviation_points*c.point:
            raise ValueError("Invalid risk, volume or deviation assumptions")
        return c

    def report(self):
        return {k:str(v) if isinstance(v,Decimal) else v for k,v in asdict(self).items()}

def closures_from(path,symbol,start,end):
    if not path:return {},None
    doc,digest=read_json(path)
    if doc.get("symbol")!=symbol or doc.get("reviewed") is not True or not isinstance(doc.get("source"),str) or not doc["source"].strip():
        raise ValueError("Closure file must identify reviewed provider schedule and exact symbol")
    result={}
    for r in doc.get("closed_ranges",[]):
        a,b=instant(r["start_utc"]),instant(r["end_utc_exclusive"])
        span=hours(a,b)
        reason=r.get("reason")
        if not isinstance(reason,str) or not reason.strip(): raise ValueError("Closure reason required")
        for epoch in range(max(start,span.start),min(end,span.stop),3600):
            if epoch in result: raise ValueError("Overlapping closure ranges")
            result[epoch]=reason+" | "+doc["source"]+" | "+digest
    return result,digest

@dataclass(frozen=True)
class Calendar:
    intervals:tuple
    source:str
    digest:str
    def __post_init__(self):
        object.__setattr__(self,"starts",tuple(x[0] for x in self.intervals))
    def blocked(self,now):
        i=bisect_right(self.starts,now)-1
        return i>=0 and now<=self.intervals[i][1]
    def crossed(self,previous,now):
        i=bisect_right(self.starts,previous)
        return i<len(self.starts) and self.starts[i]<=now

def calendar_from(path,symbol,start,end):
    if not path:return None
    doc,digest=read_json(path)
    if doc.get("reviewed") is not True or not isinstance(doc.get("source"),str) or not doc["source"].strip():
        raise ValueError("Historical calendar requires reviewed source")
    # Coverage must include the adjacent five-minute windows at both boundaries.
    if instant(doc["start_utc"])>start-300 or instant(doc["end_utc_exclusive"])<end+300:
        raise ValueError("Historical news coverage does not cover requested range plus both boundaries")
    currencies={"USD","EUR"} if symbol=="EURUSD" else {"USD"}
    windows=[]
    if not isinstance(doc.get("events"),list): raise ValueError("News events must be an array")
    for e in doc["events"]:
        when=instant(e["scheduled_utc"])
        if e.get("impact")=="HIGH" and e.get("currency") in currencies:
            windows.append((when-300,when+300))
        elif e.get("impact") not in ("HIGH","MEDIUM","LOW","HOLIDAY") or not isinstance(e.get("currency"),str):
            raise ValueError("Unknown historical news impact/currency")
    # Basic sanity guard: a multi-year US/ECB red-folder archive cannot credibly
    # have empty full calendar months. Coverage/source review still remains an attestation.
    if end-start>=31*86400:
        cursor=datetime.fromtimestamp(start,timezone.utc).replace(day=1,hour=0,minute=0,second=0,microsecond=0)
        event_months={(datetime.fromtimestamp(a+300,timezone.utc).year,datetime.fromtimestamp(a+300,timezone.utc).month) for a,b in windows}
        while int(cursor.timestamp())<end:
            next_month=cursor.replace(year=cursor.year+1,month=1) if cursor.month==12 else cursor.replace(month=cursor.month+1)
            if int(cursor.timestamp())>=start and int(next_month.timestamp())<=end and (cursor.year,cursor.month) not in event_months:
                raise ValueError("Historical calendar lacks relevant HIGH events in full month "+cursor.strftime("%Y-%m"))
            cursor=next_month
    merged=[]
    for a,b in sorted(windows):
        if merged and a<=merged[-1][1]: merged[-1]=(merged[-1][0],max(merged[-1][1],b))
        else: merged.append((a,b))
    return Calendar(tuple(merged),doc["source"],digest)
