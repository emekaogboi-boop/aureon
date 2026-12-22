"""Windows/VPS research runner. No MT5 order APIs, database writes or paid dependencies."""
import argparse
from pathlib import Path
import hashlib
import json
import os
import sys
from .tick_archive import Archive, ROOT, FEEDS, hours, iso, parse_date
from .research_inputs import SimulationConfig, closures_from, calendar_from, read_json, instant
from .tick_replay import Replay
from backend.app.strategy.continuation_v2 import FVG,BREAK_RETEST,BREAKER_BLOCK
STRATEGIES={"fvg":FVG,"break-retest":BREAK_RETEST,"breaker-block":BREAKER_BLOCK}

DEFAULT_START="2021-12-18"
DEFAULT_END="2026-12-18"

def write_json(path,value):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(path.suffix+".part")
    tmp.write_text(json.dumps(value,indent=2,allow_nan=False),encoding="utf-8")
    os.replace(tmp,path)

def run_period(archive,cfg,start,end,read_start,closures,calendar,diag,label,output,strategy=FVG):
    coverage=archive.audit(read_start,end,closures)
    if not coverage["ticks"]: raise RuntimeError("No genuine provider ticks in the requested archive")
    issues=[]
    if not coverage["complete"]: issues.append("Unresolved data hours")
    if calendar is None: issues.append("Historical news coverage unavailable; price-only diagnostic")
    if not cfg.source_reviewed: issues.append("Broker/cost assumptions not marked reviewed")
    if issues and not diag: raise RuntimeError("Research prerequisites missing: "+"; ".join(issues)+"; use --diagnostic only for exploratory work")
    if diag: issues.append("Operator requested exploratory diagnostic mode")
    simulator=Replay(cfg,start,end,calendar,strategy=strategy)
    for index,epoch in enumerate(hours(read_start,end)):
        row=archive.row(epoch)
        if row and row[0]=="VERIFIED":
            try:
                ticks=archive.cached(epoch,decode_ticks=True)
            except Exception:
                # If bytes changed after audit, fail even in diagnostic mode.
                raise RuntimeError("Archive changed during replay: "+iso(epoch))
            if epoch in closures:raise RuntimeError("Reviewed closure contradicts recorded provider ticks: "+iso(epoch))
            for tick in ticks: simulator.on_tick(tick)
        elif epoch not in closures or (row and row[0] not in ("EMPTY","NOT_FOUND","MISSING")):
            if not diag:raise RuntimeError("Unresolved archive hour: "+iso(epoch))
            simulator.gap()
        if (index+1)%720==0: print(f"{label}: processed {index+1}/{len(hours(read_start,end))} hours",flush=True)
    if not simulator.observed_ticks: raise RuntimeError("No ticks inside evaluation window")
    result=simulator.result()
    # No simulated trade is written into the broker journal or Supabase.
    trades=result.pop("trades")
    tradepath=Path(output).with_name(Path(output).stem+"."+strategy.lower()+"."+label+".trades.jsonl")
    tradepath.parent.mkdir(parents=True,exist_ok=True)
    tmp=tradepath.with_suffix(".jsonl.part")
    sha=hashlib.sha256()
    with tmp.open("wb") as f:
        for trade in trades:
            line=(json.dumps(trade,separators=(",",":"),allow_nan=False)+"\n").encode()
            sha.update(line);f.write(line)
    os.replace(tmp,tradepath)
    result.update(strategy_revision=strategy,label=label, start_utc=iso(start),end_utc_exclusive=iso(end),warmup_from_utc=iso(read_start),
                  data=coverage,limitations=issues,status="DIAGNOSTIC" if issues else "HISTORICAL_RESEARCH",
                  trade_file=tradepath.name,trade_file_sha256=sha.hexdigest(),recent_trades=trades[-30:])
    return result

def args_parser():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest="command",required=True)
    for name in ("download","audit","replay","validate","probe"):
        q=sub.add_parser(name)
        q.add_argument("--symbol",choices=FEEDS,default="XAUUSD")
        q.add_argument("--root",type=Path,default=ROOT)
        q.add_argument("--divisor",type=int,help="Required for BTCUSD/NASDAQ100 after independent verification")
        if name=="probe":
            q.add_argument("--hour",required=True,help="UTC timestamp ending in Z, whole hour")
            continue
        q.add_argument("--start",default=DEFAULT_START)
        q.add_argument("--end",default=DEFAULT_END,help="Exclusive UTC date")
        if name=="download":
            q.add_argument("--workers",type=int,default=2);q.add_argument("--retry-missing",action="store_true")
        else:
            q.add_argument("--closures",type=Path)
            q.add_argument("--output",type=Path,required=True)
        if name in ("replay","validate"):
            q.add_argument("--strategy",choices=STRATEGIES,default="fvg")
            q.add_argument("--config",type=Path,required=True)
            q.add_argument("--news",type=Path)
            q.add_argument("--diagnostic",action="store_true",help="Explicitly permits diagnostic results, not release validation")
        if name=="validate":
            q.add_argument("--validation-start",default="2024-12-18")
            q.add_argument("--holdout-start",default="2025-12-18")
    return p

def main(argv=None):
    a=args_parser().parse_args(argv)
    try:
        with Archive(a.root,a.symbol,a.divisor) as archive:
            if a.command=="probe":
                epoch=instant(a.hour)
                list(hours(epoch,epoch+3600))
                if epoch+3600>__import__("time").time()-7200: raise ValueError("Probe must target finished historical hour")
                result=archive.download_one(epoch,retries=1)
                archive.put(epoch,result)
                print(json.dumps({"hour":iso(epoch),"status":result[0],"ticks":result[3],"detail":result[4]}))
                return 0 if result[0]=="VERIFIED" else 2
            start,end=parse_date(a.start),parse_date(a.end)
            hours(start,end)
            if a.command=="download":
                archive.download(start,end,a.workers,a.retry_missing)
                return 0
            closures,closure_digest=closures_from(a.closures,a.symbol,start,end)
            if a.command=="audit":
                result=archive.audit(start,end,closures)
                write_json(a.output,result);print(json.dumps(result,indent=2))
                return 0 if result["complete"] else 2
            raw,cfg_digest=read_json(a.config);cfg=SimulationConfig.load(raw)
            strategy=STRATEGIES[a.strategy]
            if strategy!=FVG and "freeze_points" not in raw: raise ValueError("Continuation research requires an explicit broker freeze_points input")
            if cfg.symbol!=a.symbol: raise ValueError("Config and archive symbols differ")
            calendar=calendar_from(a.news,a.symbol,start,end)
            # A fixed-rule chronological split; not optimization or a combined portfolio.
            if a.command=="validate":
                v,h=parse_date(a.validation_start),parse_date(a.holdout_start)
                if not start<v<h<end:raise ValueError("Require start < validation start < holdout start < end")
                periods=[("development",start,v),("validation",v,h),("holdout",h,end)]
            else:periods=[("full",start,end)]
            reports=[]
            for label,left,right in periods:
                warm=max(start,left-7*86400)
                reports.append(run_period(archive,cfg,left,right,warm,closures,calendar,a.diagnostic,label,a.output,strategy))
            report={"schema_version":2,"kind":"AUREON_TICK_RESEARCH","strategy_revision":strategy,
                "symbol":a.symbol,"currency":"USD","validation":"MQL_PARITY_AND_DEMO_TEST_PENDING","account_scope":"SIMULATION",
                "config":cfg.report(),"config_sha256":cfg_digest,"closure_sha256":closure_digest,
                "news_sha256":calendar.digest if calendar else None,"news_source":calendar.source if calendar else None,
                "status":"DIAGNOSTIC" if any(r["status"]=="DIAGNOSTIC" for r in reports) else "HISTORICAL_RESEARCH",
                "periods":reports,
                "limitations":["Independent data-provider quotes are not the broker's executable fills.",
                    "Linear USD contract, notional/leverage margin, fixed adverse slippage, fees and UTC-day financing are explicit simulation approximations, not broker parity.",
                    "Independent periods reset account capital/exposure; no aggregate compounded return. End positions remain marked, not classified as closed wins/losses.",
                    "Calendar and closure review declarations and local archive provenance are operator attestations, not independent certification.",
                    "One independently simulated symbol and strategy; portfolio and cross-symbol risk/correlation are not validated.",
                    "Continuation sessions, two entries per UTC day, 30-minute cooldown and +1R breakeven follow the revised native source, but actual broker freeze/stop and UTC versus server-aligned H1/H4 bars need verification.",
                    "Historical performance does not establish future returns or readiness for funded execution."]}
            write_json(a.output,report)
            print("Research report:",a.output)
            return 0
    except (ValueError,RuntimeError,OSError,KeyError,TypeError) as exc:
        print("Research stopped: "+str(exc),file=sys.stderr)
        return 2

if __name__=="__main__": raise SystemExit(main())
