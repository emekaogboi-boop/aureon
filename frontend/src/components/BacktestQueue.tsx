"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Play, Download, FlaskConical } from "lucide-react";
import { activeStatuses, backtestDefaults, fibDefaults, fibEngine, originalFibDefaults, originalFibEngine, mnqProxyEngine, structureEngine, researchDefaults, phase12Engine, phase13Engine, isGcStrategy, phase12Labels, phase12Defaults, isGoldStrategy, type Phase12Strategy, validateBacktestParameters, exportFiles,
  type BacktestParameters, type BacktestJob, type BacktestOverview, type BacktestResult, type BacktestTrade, type BacktestPeriod } from "@/src/lib/backtesting.mjs";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import { Empty, ErrorBanner, Metric, PageHeader, Panel, Tag, number, signed, resultTone } from "@/src/components/ui";
import EquityCurve from "@/src/components/EquityCurve";

type History = { jobs: BacktestJob[]; overview: BacktestOverview };
type Detail = { job: BacktestJob; result: BacktestResult | null };
type TradePage = { page: number; page_size: number; total: number; trades: BacktestTrade[] };
const endpoint = "/api/backtests";
const money = (v: unknown) => v == null ? "—" : "$" + number(v);
const clock = (minute: number | undefined) => minute == null || !Number.isFinite(minute) ? "" : String(Math.floor(minute/60)).padStart(2,"0")+":"+String(minute%60).padStart(2,"0");
const minutes = (value:string) => value ? Number(value.slice(0,2))*60+Number(value.slice(3,5)) : NaN;
const sizingLabel = (s: BacktestParameters["sizing"]) => s==="gc_whole"?"Whole GC contracts":s==="mgc_proxy"?"Whole MGC · GC-price proxy":s==="gold_ounces"?"Whole troy ounces":s==="mnq_proxy"?"Whole MNQ · NQ-price proxy":s==="whole"?"Whole NQ":"Fractional NQ";
const runLabel = (p: BacktestParameters) => (p.strategy && Object.hasOwn(phase12Labels,p.strategy) ? phase12Labels[p.strategy as Phase12Strategy] : p.strategy === "orb_breakout" ? p.orb_minutes+"m · ORB BO "+(p.method==="A"?"touch":p.confirmation_minutes+"m close") : p.strategy === "orb_retest" ? p.orb_minutes+"m · ORB BR" : p.strategy === "choch_fvg" ? "HTF "+p.htf_minutes+"m · M5 CHOCH/FVG" : p.strategy === "orb_fib_original" ? p.orb_minutes+"m · BTH V"+(p.method==="B"?"1":"2") : p.strategy === "orb_fib" ? p.orb_minutes+"m · Fib "+p.method : p.orb_minutes+"m · ORB "+p.method)+(p.sizing==="mgc_proxy"?" · MGC proxy":p.sizing==="gc_whole"?" · GC":p.sizing==="mnq_proxy"?" · MNQ proxy":"");
const pct = (v: unknown) => v == null ? "—" : number(v) + "%";
const message = (e: unknown) => e instanceof Error ? e.message : "Research service unavailable";
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, cache: "no-store" });
  if (res.status === 401) window.dispatchEvent(new Event("aureon-session-expired"));
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.error === "string" ? body.error : "Research service unavailable");
  }
  return res.json() as Promise<T>;
}
function write(method: string, input?: unknown): RequestInit {
  return { method, headers: {"Content-Type": "application/json"}, ...(input !== undefined ? {body: JSON.stringify(input)} : {}) };
}
function PeriodTable({ rows }: {rows: BacktestPeriod[]}) {
  if (!rows.length) return <Empty title="No periods recorded"/>;
  return <div className="au-table-wrap" style={{maxHeight:350,overflow:"auto"}}><table className="au-table"><thead><tr><th>Period</th><th>Trades</th><th>Return</th><th>Net P&L</th><th>Closing equity</th><th>Drawdown</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.period}><td>{r.period}</td><td>{r.trades}</td><td className={r.period_return_percent == null ? "" : r.period_return_percent < 0 ? "au-negative" : "au-positive"}>{pct(r.period_return_percent)}</td><td>{signed(r.net_pnl)}</td><td>{money(r.ending_equity)}</td><td>{pct(r.max_period_daily_close_drawdown_percent)}</td></tr>)}</tbody></table></div>;
}
export default function BacktestQueue() {
  const [form,setForm] = useState<BacktestParameters>({...backtestDefaults});
  const [history,setHistory] = useState<History | null>(null);
  const [selected,setSelected] = useState("");
  const [detail,setDetail] = useState<Detail | null>(null);
  const [page,setPage] = useState(0);
  const [tradePage,setTradePage] = useState<TradePage | null>(null);
  const [historyError,setHistoryError] = useState("");
  const [detailError,setDetailError] = useState("");
  const [tradeError,setTradeError] = useState("");
  const [actionError,setActionError] = useState("");
  const [busy,setBusy] = useState(false);
  const [revision,setRevision] = useState(0);
  const action = useRef(false);
  const current = useRef("");
  const initialized = useRef(false);

  useEffect(()=>{
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next=await request<History>(endpoint,{signal:controller.signal});
        if(controller.signal.aborted)return;
        setHistory(next);setHistoryError("");
        if(!initialized.current && next.overview.worker.coverage_start && next.overview.worker.coverage_end) {
          initialized.current=true;
          setForm(old=>({...old,start_date:old.start_date||next.overview.worker.coverage_start!,end_date:old.end_date||next.overview.worker.coverage_end!}));
        }
      } catch(e){if(!controller.signal.aborted){setHistory(null);setHistoryError(message(e));}}
      finally {if(!controller.signal.aborted)timer=setTimeout(poll,5000);}
    }
    void poll();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[revision]);

  useEffect(()=>{
    if(!selected)return;
    const controller=new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll(){
      let again=true;
      try{
        const value=await request<Detail>(endpoint+"?id="+encodeURIComponent(selected),{signal:controller.signal});
        if(controller.signal.aborted||current.current!==selected)return;
        if(value.job.id!==selected || (value.result && value.result.job_id!==selected))throw new Error("Backtest response did not match the selected run");
        setDetail(value);setDetailError("");
        again=activeStatuses.includes(value.job.status);
      }catch(e){if(!controller.signal.aborted&&current.current===selected){setDetail(null);setDetailError(message(e));}}
      finally{if(again&&!controller.signal.aborted)timer=setTimeout(poll,3000);}
    }
    void poll();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[selected,revision]);

  const result=detail?.job.id===selected && detail.job.status==="COMPLETED" && detail.result?.job_id===selected ? detail.result : null;
  const job=detail?.job.id===selected ? detail.job : null;
  const resultID=result?.job_id;
  useEffect(()=>{
    if(!resultID)return;
    const controller=new AbortController();
    request<TradePage>(endpoint+"/trades?id="+encodeURIComponent(resultID)+"&page="+page,{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted&&current.current===resultID&&data.page===page){setTradePage(data);setTradeError("");}})
      .catch(e=>{if(!controller.signal.aborted&&current.current===resultID){setTradePage(null);setTradeError(message(e));}});
    return ()=>controller.abort();
  },[resultID,page]);

  function select(run: BacktestJob) {
    current.current=run.id;setSelected(run.id);setDetail(null);setTradePage(null);setPage(0);setDetailError("");setTradeError("");setActionError("");
    setForm({...run.parameters});initialized.current=true;setRevision(v=>v+1);
  }
  function change<K extends keyof BacktestParameters>(key:K,value:BacktestParameters[K]){
    initialized.current=true;setForm(old=>({...old,[key]:value}));
  }
  function chooseStrategy(value:string) {
    initialized.current=true;
    setForm(old => {
      const {strategy,confirmation_minutes,fib_percent,stop_buffer_points,entry_cutoff,session_exit,risk_usd,breakout_buffer_points,htf_minutes,motivation_percent,entry_percent,atr_period,threshold,stop_multiple,lookback,range_minutes,fast_period,entry_start,...common}=old;
      if(["gold_ounces","gc_whole","mgc_proxy"].includes(common.sizing)) {common.sizing="mnq_proxy";common.slippage_points=1;common.start_date=history?.overview.worker.coverage_start??common.start_date;common.end_date=history?.overview.worker.coverage_end??common.end_date;}
      if(Object.hasOwn(phase12Defaults,value)) {
        const gc=isGcStrategy(value),gold=isGoldStrategy(value),w=history?.overview.worker;
        return {...common,...phase12Defaults[value as Phase12Strategy],
          start_date:(gc?w?.gc_coverage_start:gold?w?.gold_coverage_start:w?.coverage_start)??common.start_date,
          end_date:(gc?w?.gc_coverage_end:gold?w?.gold_coverage_end:w?.coverage_end)??common.end_date};
      }
      return Object.hasOwn(researchDefaults,value) ? {...common,...researchDefaults[value as keyof typeof researchDefaults]} : value==="orb_fib_original" ? {...common,...originalFibDefaults} : value==="orb_fib" ? {...common,...fibDefaults} : {...common,orb_minutes:5,method:"A",reward_risk:1};
    });
  }
  async function submit(e:FormEvent){
    e.preventDefault();if(action.current)return;
    const checked=validateBacktestParameters(form);
    if(!checked.ok){setActionError(checked.error);return;}
    const worker=history?.overview.worker;
    if(!worker?.online || !worker.coverage_start || !worker.coverage_end){setActionError("Research worker unavailable");return;}
    if(form.sizing==="mnq_proxy" && ![mnqProxyEngine,structureEngine,phase12Engine,phase13Engine].includes(worker.engine??"")){setActionError("Install and start the MNQ proxy worker upgrade first");return;}
    if((form.strategy==="orb_fib" && ![fibEngine,originalFibEngine,mnqProxyEngine,structureEngine,phase12Engine,phase13Engine].includes(worker.engine??"")) || (form.strategy==="orb_fib_original" && ![originalFibEngine,mnqProxyEngine,structureEngine,phase12Engine,phase13Engine].includes(worker.engine??""))){setActionError("Install and start the Fibonacci worker upgrade first");return;}
    if(form.strategy && Object.hasOwn(researchDefaults,form.strategy) && ![structureEngine,phase12Engine,phase13Engine].includes(worker.engine??"")){setActionError("Install and start the structure research worker upgrade first");return;}
    const gc=isGcStrategy(form.strategy),gold=isGoldStrategy(form.strategy);
    if(form.strategy&&Object.hasOwn(phase12Labels,form.strategy)&&!(gc?worker.engine===phase13Engine:[phase12Engine,phase13Engine].includes(worker.engine??""))){setActionError("Install required research worker");return;}
    const first=gc?worker.gc_coverage_start:gold?worker.gold_coverage_start:worker.coverage_start,last=gc?worker.gc_coverage_end:gold?worker.gold_coverage_end:worker.coverage_end;
    if(!first||!last||form.start_date<first||form.end_date>last){setActionError("Select dates within the audited coverage");return;}
    action.current=true;setBusy(true);setActionError("");
    try {const value=await request<{job:BacktestJob}>(endpoint,write("POST",checked.value));select(value.job);}
    catch(e){setActionError(message(e));}
    finally{action.current=false;setBusy(false);}
  }
  async function mutate(run:BacktestJob,remove:boolean){
    if(action.current)return;
    if(remove&&!window.confirm("Delete this saved simulation and its results?"))return;
    action.current=true;setBusy(true);setActionError("");
    try{
      if(remove){await request(endpoint+"?id="+encodeURIComponent(run.id),write("DELETE"));
        if(current.current===run.id){current.current="";setSelected("");setDetail(null);setTradePage(null);}}
      else await request(endpoint+"/cancel",write("POST",{id:run.id}));
      setRevision(v=>v+1);
    }catch(e){setActionError(message(e));}
    finally{action.current=false;setBusy(false);}
  }
  async function download(file:string){
    const id=resultID;if(!id||action.current)return;
    action.current=true;setBusy(true);setActionError("");
    try{
      const res=await fetch(endpoint+"/export?id="+encodeURIComponent(id)+"&file="+encodeURIComponent(file),{cache:"no-store"});
      if(res.status===401)window.dispatchEvent(new Event("aureon-session-expired"));
      if(!res.ok)throw new Error("CSV export unavailable");
      const blob=await res.blob();const url=URL.createObjectURL(blob);
      const a=document.createElement("a");a.href=url;a.download="aureon-backtest-"+id.slice(0,8)+"-"+file+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setActionError(message(e));}
    finally{action.current=false;setBusy(false);}
  }
  const info=history?.overview;
  const allowed=!!info?.worker.online&&!!info.worker.coverage_start&&!!info.worker.coverage_end&&info.usage.active<info.limits.max_active&&info.usage.saved<info.limits.max_saved&&info.usage.submissions_last_hour<info.limits.max_submissions_per_hour;
  const isOriginal=form.strategy==="orb_fib_original";
  const isFib=isOriginal||form.strategy==="orb_fib";
  const fibReady=(isOriginal?[originalFibEngine,mnqProxyEngine,structureEngine,phase12Engine,phase13Engine]:[fibEngine,originalFibEngine,mnqProxyEngine,structureEngine,phase12Engine,phase13Engine]).includes(info?.worker.engine??"");
  const isResearch=!!form.strategy&&Object.hasOwn(researchDefaults,form.strategy);
  const isBreakout=form.strategy==="orb_breakout", isChoch=form.strategy==="choch_fvg";
  const isPhase12=!!form.strategy&&Object.hasOwn(phase12Labels,form.strategy), isGc=isGcStrategy(form.strategy), isSpot=isGoldStrategy(form.strategy), isGold=isGc||isSpot;
  const phase12Ready=[phase12Engine,phase13Engine].includes(info?.worker.engine??"");
  const marketReady=isGc?info?.worker.engine===phase13Engine:phase12Ready;
  const coverageStart=isGc?info?.worker.gc_coverage_start:isSpot?info?.worker.gold_coverage_start:info?.worker.coverage_start;
  const coverageEnd=isGc?info?.worker.gc_coverage_end:isSpot?info?.worker.gold_coverage_end:info?.worker.coverage_end;
  const fixedRisk=isOriginal||isResearch||isPhase12;
  const researchReady=phase12Ready||info?.worker.engine===structureEngine;
  const proxyReady=researchReady||info?.worker.engine===mnqProxyEngine;
  const metrics=result?.summary.metrics;
  const curve=result?.equity_curve.map(r=>({timestamp:r.session,equity:r.equity,drawdown:r.drawdown_percent}))??[];
  const ledger=tradePage?.page===page?tradePage:null;
  return <div className="au-page">
    <PageHeader title="Backtesting" description="NQ and GC futures · XAUUSD · Strategy research · separate from trading accounts" actions={<Tag tone="blue">Simulation only</Tag>}/>
    <div className="au-notice">Historical results are not forecasts. Fractional sizing is theoretical; liquidity and margin are not modeled. 2026 is retrospective, not unseen. Daily-close drawdown excludes intraday marks.</div>
    <ErrorBanner message={historyError}/><ErrorBanner message={actionError}/>
    <div className="au-grid-2">
      <Panel title="Run a custom backtest" icon={<FlaskConical size={18}/>} actions={<Tag tone={info?.worker.online?"good":"neutral"} dot>{info?.worker.online?"Worker online":"Worker offline"}</Tag>}>
        {coverageStart&&<p className="au-small au-muted">{isGc?"Audited GC":isSpot?"Prepared XAUUSD":"Audited NQ"} coverage: {coverageStart} – {coverageEnd}</p>}
        <form className="au-stack" onSubmit={submit}>
          <div className="au-form-grid">
            <label className="au-field">Strategy<select className="au-input" value={form.strategy??"orb"} onChange={e=>chooseStrategy(e.target.value)}><option value="orb">Standard ORB · audited baseline</option><option value="orb_breakout">ORB Breakout · fixed risk</option><option value="orb_retest">ORB Break &amp; Retest</option><option value="choch_fvg">M5 CHOCH + FVG · HTF/LTF</option><option value="orb_fib">ORB Fibonacci Pullback</option><option value="orb_fib_original">Backtest the Hype · Original rules (NQ)</option>{Object.entries(phase12Labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            <label className="au-field">Start date<input className="au-input" type="date" required value={form.start_date} min={coverageStart??undefined} max={coverageEnd??undefined} onChange={e=>change("start_date",e.target.value)}/></label>
            <label className="au-field">End date<input className="au-input" type="date" required value={form.end_date} min={form.start_date||undefined} max={coverageEnd??undefined} onChange={e=>change("end_date",e.target.value)}/></label>
            <label className="au-field">Dataset<select className="au-input" value={form.dataset} onChange={e=>change("dataset",e.target.value as BacktestParameters["dataset"])}><option value="strict">{isGc?"Strict · complete nominal session":"Strict · primary"}</option>{!isSpot&&<option value="full">{isGc?"Complete UTC trading window":"Full eligible"}</option>}</select></label>
            {!isChoch&&!isPhase12&&<label className="au-field">Opening range<select className="au-input" value={form.orb_minutes} onChange={e=>change("orb_minutes",Number(e.target.value) as BacktestParameters["orb_minutes"])}>{[5,15,30].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label>}
            {!isPhase12&&(!isResearch||isBreakout)&&<label className="au-field">{isFib?"Target version":"Entry method"}<select className="au-input" value={form.method} onChange={e=>change("method",e.target.value as BacktestParameters["method"])}><option value="A">{isOriginal?"V2 · range edge":isFib?"A · impulse swing":isBreakout?"A · immediate breakout":"A · stop entry"}</option><option value="B">{isOriginal?"V1 · reward / risk":isFib?"B · reward / risk":"B · candle-close confirmation"}</option></select></label>}
            <label className="au-field">Sizing<select className="au-input" value={form.sizing} onChange={e=>change("sizing",e.target.value as BacktestParameters["sizing"])}>{isGc?<><option value="gc_whole">Whole GC contracts</option><option value="mgc_proxy">Whole MGC · GC-price proxy</option></>:isSpot?<option value="gold_ounces">Whole troy ounces · XAUUSD</option>:<><option value="fractional">Fractional · theoretical</option><option value="whole">Whole NQ contracts</option><option value="mnq_proxy">Whole MNQ · NQ-price proxy</option></>}</select></label>
            {isPhase12&&<>
              <label className="au-field">Signal timeframe<select className="au-input" value={form.confirmation_minutes} onChange={e=>change("confirmation_minutes",Number(e.target.value))}>{((form.strategy==="gold_h1_trend"||form.strategy==="gc_h1_trend")?[60]:[1,5,15,30]).map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label>
              {([["atr_period","ATR period",2,60,1],["threshold",form.strategy==="nq_noise_band"?"Noise multiplier":"Threshold (ATR multiplier)",0,10,"any"],["stop_multiple","Stop (ATR multiplier)",0.1,10,"any"],["lookback",form.strategy==="nq_noise_band"?"Prior sessions":"Lookback candles",2,60,1],["fast_period","Fast MA period",2,59,1],["range_minutes","Asian range minutes",15,360,1]] as const).filter(([k])=>form[k]!==undefined).map(([key,label,min,max,step])=><label className="au-field" key={key}>{label}<input className="au-input" type="number" required min={min} max={max} step={step} value={Number.isFinite(form[key])?form[key]:""} onChange={e=>change(key,e.target.value===""?NaN:Number(e.target.value))}/></label>)}
              {([["entry_start","Entry start"],["entry_cutoff","Entry cutoff"],["session_exit","Session exit"]] as const).map(([key,label])=><label className="au-field" key={key}>{label} ({isGold?"UTC":"NY"})<input className="au-input" type="time" required max={isGold?"20:00":"15:50"} value={clock(form[key])} onChange={e=>change(key,minutes(e.target.value))}/></label>)}
            </>}
            {(isFib||isResearch)&&<>
              {(!isBreakout||form.method==="B")&&<label className="au-field">Confirmation timeframe<select className="au-input" value={form.confirmation_minutes} onChange={e=>change("confirmation_minutes",Number(e.target.value))}>{(isChoch?[5]:isBreakout?[1,5,15,30]:[1,5,15]).map(n=><option key={n} value={n} disabled={form.orb_minutes%n!==0}>{n} minutes</option>)}</select></label>}
              {isFib&&<label className="au-field">Fibonacci retracement (%)<input className="au-input" type="number" required min={0.01} max={99.99} step="any" value={Number.isFinite(form.fib_percent)?form.fib_percent:""} onChange={e=>change("fib_percent",e.target.value===""?NaN:Number(e.target.value))}/></label>}
              {isBreakout&&<label className="au-field">Breakout buffer (points)<input className="au-input" type="number" required min={0} max={1000} step={0.25} value={Number.isFinite(form.breakout_buffer_points)?form.breakout_buffer_points:""} onChange={e=>change("breakout_buffer_points",e.target.value===""?NaN:Number(e.target.value))}/></label>}
              {isChoch&&<>
                <label className="au-field">HTF market structure<select className="au-input" value={form.htf_minutes} onChange={e=>change("htf_minutes",Number(e.target.value))}>{[15,30,60,120,240].map(n=><option key={n} value={n}>{n<60?"M"+n:"H"+n/60}</option>)}</select></label>
                {([["motivation_percent","HTF FVG mitigation (%)"],["entry_percent","M5 FVG entry (%)"]] as const).map(([key,label])=><label className="au-field" key={key}>{label}<input className="au-input" type="number" required min={0.01} max={99.99} step="any" value={Number.isFinite(form[key])?form[key]:""} onChange={e=>change(key,e.target.value===""?NaN:Number(e.target.value))}/></label>)}
              </>}
              <label className="au-field">Stop buffer (points)<input className="au-input" type="number" required min={0.25} max={1000} step={0.25} value={Number.isFinite(form.stop_buffer_points)?form.stop_buffer_points:""} onChange={e=>change("stop_buffer_points",e.target.value===""?NaN:Number(e.target.value))}/></label>
              <label className="au-field">Entry cutoff (NY)<input className="au-input" type="time" required value={clock(form.entry_cutoff)} onChange={e=>change("entry_cutoff",minutes(e.target.value))}/></label>
              <label className="au-field">Session exit (NY)<input className="au-input" type="time" required max={isOriginal?"16:00":"15:50"} value={clock(form.session_exit)} onChange={e=>change("session_exit",minutes(e.target.value))}/></label>
            </>}
            {([
              ["starting_balance","Starting balance ($)",0.01,1e12,"any"],["risk_percent","Risk (%)",0.001,100,"any"],["risk_usd","Fixed risk ($)",0.01,1e12,"any"],["reward_risk","Reward / risk",0.001,100,"any"],["commission_percent","Commission (%) per side",0,100,"any"],["slippage_points",isGc?"Slippage price points / side (0.10 = 1 tick)":"Slippage points per side",0,1000,0.25]
            ] as const).filter(([key])=>!(isFib&&form.method==="A"&&key==="reward_risk")&&!(fixedRisk&&key==="risk_percent")&&!(!fixedRisk&&key==="risk_usd")).map(([key,label,min,max,step])=><label className="au-field" key={key}>{label}<input className="au-input" type="number" required min={min} max={max} step={key==="slippage_points"&&isGc?0.1:key==="slippage_points"&&isSpot?0.001:step} value={Number.isFinite(form[key])?form[key]:""} onChange={e=>change(key,e.target.value===""?NaN:Number(e.target.value))}/></label>)}
          </div>
          {isBreakout&&<p className="au-small au-muted">NY range starts at 09:30. Immediate mode uses paired stop entries; candle-close mode enters on the next minute open. Stop beyond the opposite range edge. One trade per session.</p>}
          {form.strategy==="orb_retest"&&<p className="au-small au-muted">Closed breakout, return to the broken boundary, then a closed rejection outside the range. One first-breakout attempt per session; stop beyond the retest candle.</p>}
          {isChoch&&<p className="au-small au-muted">One selected closed-candle HTF structure and FVG; after mitigation, require M5 CHOCH and fresh M5 FVG. Entry on its retracement. One trade per NY session.</p>}
          {isOriginal&&<p className="au-small au-muted">Original EA rules, simulated on NQ rather than NAS100 CFD. Stop buffer uses NQ points; fixed risk includes modeled costs.</p>}
          {form.sizing==="mnq_proxy"&&<p className="au-small au-muted">MNQ proxy uses NQ price bars with whole micro contracts ($2 per index point). Not actual MNQ fills or broker fees; margin is not modeled.</p>}
          {isPhase12&&<p className="au-small au-muted">Closed candle, next-minute execution; ATR stop; fixed risk; one attempt per session. {isGc?"GC observed trade bars, UTC times. GC = 100 oz; MGC proxy = 10 oz using GC prices, not MGC market data. No synthesized bars.":isSpot?"Dukascopy bid/ask replay, not Exness quotes. Incomplete sessions excluded. UTC times.":"Audited NQ minute bars, NY times."}</p>}
          {isPhase12&&!marketReady&&<p className="au-small au-muted">Install the required research worker (Phase 13C for GC).</p>}
          {isGold&&(!coverageStart||!coverageEnd)&&<p className="au-small au-muted">{isGc?"GC audit output must be verified by the Phase 13C worker.":"Finish the Gold collector and prepare the verified XAUUSD index, then restart the worker."}</p>}
          <button type="submit" className="au-btn au-btn-primary" disabled={!allowed||busy||(isPhase12&&!marketReady)||(isGold&&(!coverageStart||!coverageEnd))||(isFib&&!fibReady)||(isResearch&&!researchReady)||(form.sizing==="mnq_proxy"&&!proxyReady)}><Play size={16}/>Run backtest</button>
          {form.sizing==="mnq_proxy"&&!proxyReady&&<p className="au-small au-muted">MNQ proxy worker upgrade required.</p>}
          {isResearch&&!researchReady&&<p className="au-small au-muted">Phase 11 worker upgrade required.</p>}
          {isFib&&!fibReady&&<p className="au-small au-muted">Fibonacci worker upgrade required before running this strategy.</p>}
          {info&&<p className="au-small au-muted">{info.usage.active}/{info.limits.max_active} active · {info.usage.submissions_last_hour}/{info.limits.max_submissions_per_hour} hourly · {info.usage.saved}/{info.limits.max_saved} saved</p>}
        </form>
      </Panel>
      <CollapsiblePanel title="Saved simulations" actions={<Tag tone="blue">{history?history.jobs.length+" runs":"Awaiting queue"}</Tag>} description="Your runs only. Select one to restore its settings and results.">
        {history?.jobs.length?<div className="au-table-wrap" style={{maxHeight:500,overflow:"auto"}}><table className="au-table"><thead><tr><th>Run</th><th>Status</th><th></th></tr></thead><tbody>{history.jobs.map(run=><tr key={run.id}><td><strong>{runLabel(run.parameters)}</strong><br/><small>{run.parameters.start_date} – {run.parameters.end_date}</small></td><td><Tag tone={run.status==="COMPLETED"?"good":"neutral"}>{run.status.replaceAll("_"," ")}</Tag></td><td><button disabled={busy} className="au-btn" aria-pressed={selected===run.id} onClick={()=>select(run)}>View</button></td></tr>)}</tbody></table></div>:<Empty title={history?"No saved backtests":"Research queue unavailable"}/>}
      </CollapsiblePanel>
    </div>
    <ErrorBanner message={detailError}/>
    {selected&&<Panel title="Selected run" description={selected.slice(0,8)} actions={job&&<div className="au-actions">{activeStatuses.includes(job.status)?<button disabled={busy||job.status==="CANCEL_REQUESTED"} className="au-btn" onClick={()=>mutate(job,false)}>Cancel</button>:<button disabled={busy} className="au-btn" onClick={()=>mutate(job,true)}>Delete run</button>}</div>}>
      {!job?<Empty title="Loading selected simulation"/>:<><Tag tone={job.status==="COMPLETED"?"good":"neutral"}>{job.status.replaceAll("_"," ")}</Tag><p className="au-small au-muted">{job.parameters.start_date} to {job.parameters.end_date} · {runLabel(job.parameters)} · {sizingLabel(job.parameters.sizing)}</p>
      {activeStatuses.includes(job.status)&&<div className="au-stack"><progress aria-label="Completed sessions" style={{width:"100%"}} max={job.progress_total||1} value={job.progress_total==null?undefined:job.progress_completed}/><p>{job.progress_total==null?"Waiting for audited data and worker":job.progress_completed+" / "+job.progress_total+" sessions"}</p></div>}
      <ErrorBanner message={job.error_message}/>{job.status==="COMPLETED"&&!result&&<Empty title="Completed result unavailable"/>}</>}
    </Panel>}
    {result&&metrics&&<>
      <Panel title="Performance" description="Actual recorded simulation results · USD" actions={<Tag tone="blue">{result.summary.baseline_verification?.status??"Not applicable"}</Tag>}><div className="au-grid-4">
        <Metric label="Net return" value={pct(metrics.return_percent)} tone={resultTone(metrics.return_percent)}/><Metric label="Ending equity" value={money(metrics.ending_equity)}/>
        <Metric label="Net P&L" value={signed(metrics.net_pnl)} tone={resultTone(metrics.net_pnl)}/><Metric label="Max daily-close drawdown" value={pct(metrics.max_daily_close_drawdown_percent)} tone="bad"/>
        <Metric label="Win rate" value={pct(metrics.win_rate_percent)}/><Metric label="Profit factor" value={number(metrics.profit_factor)}/>
        <Metric label="Expectancy per trade" value={money(metrics.expectancy_dollars)}/><Metric label="Trades" value={number(result.trade_count,0)}/>
      </div></Panel>
      <div className="au-grid-2"><Panel title="Equity curve"><EquityCurve points={curve}/></Panel><Panel title="Daily-close drawdown"><EquityCurve points={curve} mode="drawdown"/></Panel></div>
      <div className="au-grid-2"><CollapsiblePanel title="Monthly performance"><PeriodTable rows={result.monthly}/></CollapsiblePanel><CollapsiblePanel title="Yearly performance"><PeriodTable rows={result.yearly}/></CollapsiblePanel></div>
      <CollapsiblePanel title="Trade journal" key={selected??undefined} description="Simulated fills; not live orders">
        <div className="au-actions">{exportFiles.map(file=><button key={file} className="au-btn" disabled={busy} onClick={()=>download(file)}><Download size={14}/>{file.replaceAll("_"," ")}</button>)}</div>
        <ErrorBanner message={tradeError}/>{ledger?.trades.length?<div className="au-table-wrap au-record-list" role="region" tabIndex={0} aria-label="Simulated trade records"><table className="au-table"><thead><tr><th>Session</th><th>{result.summary.parameters.sizing==="mnq_proxy"?"NQ price contract":"Contract"}</th><th>Side</th><th>Entry</th><th>Exit</th><th>{result.summary.parameters.sizing==="mnq_proxy"?"MNQ quantity":result.summary.parameters.sizing==="gold_ounces"?"Troy oz":"Quantity"}</th><th>Net P&L</th><th>Reason</th></tr></thead><tbody>{ledger.trades.map(t=><tr key={t.seq}><td>{t.session}</td><td>{t.symbol}</td><td>{t.side}</td><td>{number(t.entry_price,result.summary.parameters.sizing==="gold_ounces"?3:2)}</td><td>{number(t.exit_price,result.summary.parameters.sizing==="gold_ounces"?3:2)}</td><td>{number(t.quantity,3)}</td><td className={t.net_pnl<0?"au-negative":"au-positive"}>{signed(t.net_pnl)}</td><td>{t.exit_reason}</td></tr>)}</tbody></table></div>:<Empty title={ledger?"No trades on this page":"Loading trade history"}/>}
        <div className="au-actions"><button className="au-btn" disabled={!ledger||page===0} onClick={()=>{setTradePage(null);setPage(page-1);}}>Previous</button><span>Page {page+1}</span><button className="au-btn" disabled={!ledger||(page+1)*ledger.page_size>=ledger.total} onClick={()=>{setTradePage(null);setPage(page+1);}}>Next</button></div>
      </CollapsiblePanel>
      <CollapsiblePanel title="Data provenance and limitations"><p>Recorded parameters: {runLabel(result.summary.parameters)} · {result.summary.parameters.dataset} · {sizingLabel(result.summary.parameters.sizing)} · {result.summary.parameters.risk_usd!=null?money(result.summary.parameters.risk_usd)+" fixed risk":result.summary.parameters.risk_percent+"% risk"}</p>{result.summary.assumptions?.map(a=><p className="au-muted au-small" key={a}>{a}</p>)}{Object.entries(result.summary.dataset_provenance??{}).map(([k,v])=><p className="au-small au-wrap" key={k}>{k.replaceAll("_"," ")}: {v}</p>)}</CollapsiblePanel>
    </>}
  </div>;
}
