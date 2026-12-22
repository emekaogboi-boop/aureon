"""Versioned, resumable Dukascopy research cache. Never reads legacy/fixture paths."""
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import hashlib
import lzma
import math
import os
import sqlite3
import shutil
import struct
import time
import urllib.error
import urllib.request

UTC=timezone.utc
HOUR=3600
MAX_COMPRESSED=16*1024*1024
MAX_RAW=64*1024*1024
RECORD=struct.Struct(">IIIff")
# Research feed aliases, distinct from broker symbol names and broker point sizes.
FEEDS={"XAUUSD":"XAUUSD","EURUSD":"EURUSD","BTCUSD":"BTCUSD","NASDAQ100":"USATECHIDXUSD"}
# Third-party feed convention; explicit divisor required for other instruments, independently verify before use.
DIVISORS={"XAUUSD":1000,"EURUSD":100000}
ROOT=Path("data/research-v3")
SOURCE="DUKASCOPY_BI5_V1"

@dataclass(frozen=True)
class Tick:
    time_ms:int
    bid:float
    ask:float

def parse_date(value):
    d=datetime.strptime(value,"%Y-%m-%d").replace(tzinfo=UTC)
    return int(d.timestamp())

def iso(seconds):
    return datetime.fromtimestamp(seconds,UTC).isoformat().replace("+00:00","Z")

def hours(start,end):
    if start%HOUR or end%HOUR or start>=end:
        raise ValueError("Use an increasing, whole-hour UTC [start,end) range")
    return range(start,end,HOUR)

def feed(symbol,divisor=None):
    if symbol not in FEEDS: raise ValueError("Unknown research instrument")
    expected=DIVISORS.get(symbol)
    if expected and divisor not in (None,expected): raise ValueError("Incorrect feed divisor for "+symbol)
    value=expected or divisor
    if type(value) is not int or value not in {1,10,100,1000,10000,100000,1000000}:
        raise ValueError("Explicit independently checked feed price divisor required")
    return FEEDS[symbol],value

def url_for(symbol,epoch):
    name=FEEDS[symbol]
    d=datetime.fromtimestamp(epoch,UTC)
    return f"https://datafeed.dukascopy.com/datafeed/{name}/{d.year:04d}/{d.month-1:02d}/{d.day:02d}/{d.hour:02d}h_ticks.bi5"

def decode(data,epoch,divisor,*,materialize=True):
    """Strict LZMA stream and tick records. No fallback to raw bytes or synthetic bars."""
    if len(data)>MAX_COMPRESSED or not data: raise ValueError("Missing or oversized compressed data")
    decoder=lzma.LZMADecompressor(memlimit=96*1024*1024)
    raw=decoder.decompress(data,max_length=MAX_RAW+1)
    if not decoder.eof or decoder.unused_data or len(raw)>MAX_RAW or len(raw)%RECORD.size:
        raise ValueError("Truncated, oversized or malformed BI5")
    if not raw: return [] if materialize else 0
    previous=-1
    ticks=[]
    count=0
    for ms,ask,bid,av,bv in RECORD.iter_unpack(raw):
        if ms<previous or ms>=3600000 or bid<=0 or ask<bid or not all(math.isfinite(v) and v>=0 for v in (av,bv)):
            raise ValueError("Invalid tick chronology, quote or volume")
        previous=ms
        count+=1
        if materialize: ticks.append(Tick(epoch*1000+ms,bid/divisor,ask/divisor))
    return ticks if materialize else count

class Archive:
    """Single coordinator writes SQLite; bounded workers download one hour at a time."""
    def __init__(self,root,symbol,divisor=None):
        _,self.divisor=feed(symbol,divisor)
        self.symbol=symbol
        self.root=Path(root)/symbol
        self.root.mkdir(parents=True,exist_ok=True)
        self.db=sqlite3.connect(self.root/"manifest.sqlite3")
        self.db.execute("create table if not exists meta (key text primary key,value text not null)")
        self.db.execute("""create table if not exists hours (
            epoch integer primary key,status text not null,sha256 text,bytes integer not null,ticks integer not null,
            detail text not null,checked_utc text not null)""")
        for k,v in {"source":SOURCE,"symbol":symbol,"divisor":str(self.divisor)}.items():
            existing=self.db.execute("select value from meta where key=?",(k,)).fetchone()
            if existing and existing[0]!=v: self.db.close(); raise ValueError("Archive identity changed")
            self.db.execute("insert or ignore into meta values (?,?)",(k,v))
        self.db.commit()
    def close(self): self.db.close()
    def __enter__(self): return self
    def __exit__(self,*exc): self.close()
    def path(self,epoch):
        d=datetime.fromtimestamp(epoch,UTC)
        return self.root/"raw"/f"{d.year:04d}"/f"{d.month:02d}"/f"{d.day:02d}"/f"{d.hour:02d}h.bi5"
    def row(self,epoch):
        return self.db.execute("select status,sha256,bytes,ticks,detail from hours where epoch=?",(epoch,)).fetchone()
    def put(self,epoch,result):
        self.db.execute("insert or replace into hours values (?,?,?,?,?,?,?)",
                        (epoch,*result,iso(int(time.time()))))
        self.db.commit()
    def cached(self,epoch,*,decode_ticks=False):
        row=self.row(epoch)
        if not row or row[0]!="VERIFIED":
            return None
        p=self.path(epoch)
        if not p.is_file() or p.stat().st_size!=row[2] or row[2]>MAX_COMPRESSED: raise ValueError("Cached hour missing/size mismatch")
        data=p.read_bytes()
        if hashlib.sha256(data).hexdigest()!=row[1]: raise ValueError("Cached hour hash mismatch")
        parsed=decode(data,epoch,self.divisor,materialize=decode_ticks)
        if (len(parsed) if decode_ticks else parsed)!=row[3] or row[3]<=0:
            raise ValueError("Cached hour tick count mismatch")
        return parsed
    def download_one(self,epoch,retries=3):
        """Only bytes from the named HTTPS endpoint may enter this archive."""
        for attempt in range(retries):
            try:
                time.sleep(.2) # bounded, polite per-worker pacing
                req=urllib.request.Request(url_for(self.symbol,epoch),headers={"User-Agent":"Aureon-Research/3"})
                with urllib.request.urlopen(req,timeout=20) as r:
                    if getattr(r,"geturl",lambda:req.full_url)()!=req.full_url:
                        raise ValueError("Unexpected provider redirect")
                    data=r.read(MAX_COMPRESSED+1)
                if not data: return ("EMPTY",None,0,0,"Provider returned no bytes; not proof of closure")
                count=decode(data,epoch,self.divisor,materialize=False)
                if not count: return ("EMPTY",None,len(data),0,"Provider returned no ticks; review closure")
                p=self.path(epoch)
                p.parent.mkdir(parents=True,exist_ok=True)
                tmp=p.with_suffix(".part")
                tmp.write_bytes(data)
                os.replace(tmp,p)
                return ("VERIFIED",hashlib.sha256(data).hexdigest(),len(data),count,"Provider bytes validated")
            except urllib.error.HTTPError as e:
                if e.code==404: return ("NOT_FOUND",None,0,0,"HTTP 404; closure unverified")
                if e.code in (401,403): return ("FAILED",None,0,0,f"HTTP {e.code}")
                error=f"HTTP {e.code}"
            except (urllib.error.URLError,TimeoutError,OSError,ValueError,lzma.LZMAError) as e:
                error=type(e).__name__
            if attempt+1<retries: time.sleep(2**attempt)
        return ("FAILED",None,0,0,error)
    def download(self,start,end,workers=2,retry_missing=False):
        if not 1<=workers<=4: raise ValueError("Use 1–4 download workers")
        if end>int(time.time())-7200: raise ValueError("Requested range reaches incomplete/recent hours")
        span=hours(start,end)
        count=0
        consecutive_failures=0
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for i in range(0,len(span),24):
                if shutil.disk_usage(self.root).free<2*1024**3:
                    raise RuntimeError("Less than 2 GiB free disk; stopped safely. Move archive to a larger disk before resuming.")
                batch=[]
                for epoch in span[i:i+24]:
                    row=self.row(epoch)
                    if row and row[0]=="VERIFIED":
                        try:
                            self.cached(epoch)
                            continue
                        except (OSError,ValueError,lzma.LZMAError): pass
                    if row and row[0] in ("NOT_FOUND","EMPTY") and not retry_missing: continue
                    batch.append(epoch)
                for epoch,result in zip(batch,pool.map(self.download_one,batch)):
                    self.put(epoch,result)
                    count+=1
                    consecutive_failures=consecutive_failures+1 if result[0]=="FAILED" else 0
                if batch: print(f"{self.symbol}: checked {min(i+24,len(span))}/{len(span)} hours; fetched/attempted {count}",flush=True)
                if consecutive_failures>=12:
                    raise RuntimeError("Provider unavailable for consecutive hours; stopped. Resume when reachable.")
                if batch: time.sleep(.25)
        return count
    def audit(self,start,end,closures=None):
        """Coverage and reproducible ordered fingerprint. Review closures independently."""
        closures=closures or {}
        counts={k:0 for k in ("VERIFIED","REVIEWED_CLOSED","MISSING","EMPTY","NOT_FOUND","FAILED","CORRUPT")}
        hash_all=hashlib.sha256()
        total=0
        first=last=None
        missing=[]
        for epoch in hours(start,end):
            row=self.row(epoch)
            state=row[0] if row else "MISSING"
            checksum=""
            if state=="VERIFIED":
                try:
                    count=self.cached(epoch)
                    if epoch in closures: raise ValueError("Review closure contradicts provider ticks")
                    total+=count
                    checksum=row[1]
                    if first is None:first=epoch
                    last=epoch
                except (OSError,ValueError,lzma.LZMAError): state="CORRUPT"
            elif epoch in closures and state in ("EMPTY","NOT_FOUND","MISSING"):
                state="REVIEWED_CLOSED"
                checksum=str(closures[epoch])
            if state not in counts: state="CORRUPT"
            counts[state]+=1
            hash_all.update(f"{epoch}|{state}|{checksum}\n".encode())
            if state not in ("VERIFIED","REVIEWED_CLOSED") and len(missing)<100: missing.append(iso(epoch))
        return {"source":SOURCE,"symbol":self.symbol,"feed_symbol":FEEDS[self.symbol],"divisor":self.divisor,
                "start_utc":iso(start),"end_utc_exclusive":iso(end),"hours":len(hours(start,end)), "counts":counts,
                "ticks":total,"first_verified_hour":iso(first) if first is not None else None,
                "last_verified_hour":iso(last) if last is not None else None,"unresolved_examples":missing,
                "complete":total>0 and counts["VERIFIED"]+counts["REVIEWED_CLOSED"]==len(hours(start,end)),
                "archive_sha256":hash_all.hexdigest()}
