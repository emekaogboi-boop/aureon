"use client";

import {useState} from "react";
import {FlaskConical} from "lucide-react";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import {Metric, Tag, number, signed, resultTone, resultClass} from "@/src/components/ui";
import type {IbbReport} from "@/src/lib/ibb-research.mjs";

const allCosts=[0,.5,1,1.5,2,3];
const labels:Record<string,string>={
  extension_01_equal:"0.1 extension · 1:1 stop",
  extension_01_rr07:"0.1 extension · 0.7R reward/risk",
  extension_01_rr05:"0.1 extension · 0.5R reward/risk",
  extension_01_signal_candle:"0.1 extension · signal candle stop",
  extension_01_confirmed_swing:"0.1 extension · confirmed swing stop",
  extension_01_midpoint:"0.1 extension · midpoint stop",
  extension_02_swing:"0.2 extension · confirmed swing stop",
  extension_03_swing:"0.3 extension · confirmed swing stop",
  adaptive_01_02_swing:"0.1 / 0.2 partial targets · swing stop",
  adaptive_01_03_swing:"0.1 / 0.3 partial targets · swing stop",
  adaptive_01_02_rr07:"0.1 / 0.2 partial targets · 0.7 reward/risk",
  extension_01_two_closes:"0.1 extension · two confirmations",
  extension_01_rr07_room25:"0.1 extension · 25% room",
  extension_01_rr07_one_attempt:"0.1 extension · one attempt",
  benchmark_midpoint_half_extension:"0.5 extension · midpoint stop",
  benchmark_midpoint_full_extension_two_closes:"1.0 extension · midpoint, two confirmations",
};
const pct=(v:number|null)=>v===null?"—":signed(v)+"%";
const cash=(v:number|null)=>v===null?"—":"$"+number(v);
const rate=(v:number|null)=>v===null?"—":number(v)+"%";

export default function InitialBalanceResearch(){
  const [report,setReport]=useState<IbbReport|null>(null);
  const [open,setOpen]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  async function load(){
    if(loading||report)return;
    setLoading(true);setError("");
    try{
      const res=await fetch("/api/ibb-research",{cache:"no-store"});
      if(!res.ok)throw new Error("Private research report is unavailable. Sign in and try again.");
      const data=await res.json();
      if(!data.report)throw new Error("No verified historical report was returned.");
      setReport(data.report);
    }catch(e){setError(e instanceof Error?e.message:"Research report unavailable.");}
    finally{setLoading(false);}
  }
  return <CollapsiblePanel title="Nasdaq · Initial Balance Breakout" description="Five-year study · cost sensitivity · research only" icon={<FlaskConical size={18}/>} actions={<Tag tone="neutral">Historical only</Tag>} open={open} onOpenChange={value=>{setOpen(value);if(value)void load();}}>
    {!report?<div className="au-stack"><p role="status">{loading?"Loading private research report…":error||"Historical research report · no live monitoring or order execution."}</p>{!loading&&<button type="button" className="au-btn" onClick={()=>void load()}>Load report</button>}</div>:<ReportView report={report}/>}
  </CollapsiblePanel>;
}
function ReportView({report}:{report:IbbReport}){
  const [capital,setCapital]=useState(10000);
  const [mode,setMode]=useState("fractional_proxy");
  const [cost,setCost]=useState(2);
  const [compareCost,setCompareCost]=useState(2);
  const scenarios=report.stress.filter(s=>s.mode===mode&&s.starting_equity===capital);
  const active=scenarios.find(s=>s.slippage_per_side===cost)!;
  const baseline=report.baseline.filter(s=>s.starting_equity===capital&&s.slippage_per_side===compareCost).sort((a,b)=>(b.return_percent??-Infinity)-(a.return_percent??-Infinity));
  const levels=report.extensions.filter(e=>e.break_type==="close");
  return <div className="au-stack">
      <div className="au-notice"><strong>No live monitoring or order execution.</strong> This report uses NQ historical data, not a live MT5 candle feed. It does not change account settings or affect the journal.</div>
      <p className="au-small">{number(report.sessions,0)} audited sessions · {report.date_range[0]} to {report.date_range[1]} · 1% simulated risk per trade.</p>
      <div className="au-form-grid">
        <label className="au-field">Starting balance<select className="au-input" value={capital} onChange={e=>setCapital(Number(e.target.value))}><option value={10000}>$10,000</option><option value={100000}>$100,000</option></select></label>
        <label className="au-field">Position sizing<select className="au-input" value={mode} onChange={e=>setMode(e.target.value)}><option value="fractional_proxy">Fractional proxy (hypothetical)</option><option value="whole_mnq">Whole MNQ contracts</option></select></label>
        <label className="au-field">Slippage per side<select className="au-input" value={cost} onChange={e=>setCost(Number(e.target.value))}>{allCosts.map(v=><option key={v} value={v}>{v} index {v===1?"point":"points"}</option>)}</select></label>
      </div>
      <p className="au-small au-muted">Benchmark: two completed M5 closes outside the 09:30–10:30 New York range; stop at midpoint, target one full-range extension. At most one entry per day.</p>
      <div className="au-grid-4">
        <Metric label="Net return" value={pct(active.return_percent)} tone={resultTone(active.return_percent)}/>
        <Metric label="Final balance" value={cash(active.ending_equity)}/>
        <Metric label="Win rate" value={rate(active.win_rate_percent)} detail={number(active.trades,0)+" trades"}/>
        <Metric label="Max daily-close drawdown" value={pct(active.max_daily_close_drawdown_percent)} tone={resultTone(active.max_daily_close_drawdown_percent)}/>
      </div>
      <div className="au-table-wrap"><table className="au-table"><caption>Execution cost sensitivity</caption><thead><tr><th>Slippage per side</th><th>Trades</th><th>Return</th><th>Profit factor</th><th>Drawdown</th></tr></thead><tbody>{scenarios.map(s=><tr key={s.slippage_per_side}><td>{s.slippage_per_side} {s.slippage_per_side===1?"pt":"pts"}{s.slippage_per_side===cost?" · selected":""}</td><td>{number(s.trades,0)}</td><td className={resultClass(s.return_percent)}>{pct(s.return_percent)}</td><td>{number(s.profit_factor)}</td><td className={resultClass(s.max_daily_close_drawdown_percent)}>{pct(s.max_daily_close_drawdown_percent)}</td></tr>)}</tbody></table></div>
      <CollapsiblePanel nested title="Yearly performance" description="Selected cost and sizing assumptions">
        <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Year</th><th>Trades</th><th>Win rate</th><th>Return</th><th>Ending balance</th></tr></thead><tbody>{active.yearly.map(y=><tr key={y.year}><td>{y.year}{y.year==="2021"?" (1 session)":""}</td><td>{number(y.trades,0)}</td><td>{rate(y.win_rate_percent)}</td><td className={resultClass(y.return_percent)}>{pct(y.return_percent)}</td><td>{cash(y.ending_equity)}</td></tr>)}</tbody></table></div>
      </CollapsiblePanel>
      <CollapsiblePanel nested title="Compare all 16 initial balance setups" description="Original whole-MNQ research; positive results are not forward validation">
        <label className="au-field">Slippage per side<select className="au-input" value={compareCost} onChange={e=>setCompareCost(Number(e.target.value))}><option value={1}>1 point</option><option value={2}>2 points</option></select></label>
        <div className="au-table-wrap" style={{marginTop:12}}><table className="au-table"><thead><tr><th>Setup</th><th>Trades</th><th>Win rate</th><th>Return</th><th>Profit factor</th></tr></thead><tbody>{baseline.map(s=><tr key={s.case}><td>{labels[s.case]??s.case}</td><td>{number(s.trades,0)}</td><td>{rate(s.win_rate_percent)}</td><td className={resultClass(s.return_percent)}>{pct(s.return_percent)}</td><td>{number(s.profit_factor)}</td></tr>)}</tbody></table></div>
      </CollapsiblePanel>
      <CollapsiblePanel nested title="Extension probabilities" description="Conditional price-level touches, not executed trade wins">
        <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Direction</th><th>Extension</th><th>Hits / side-sessions</th><th>Hit rate</th></tr></thead><tbody>{levels.map(x=><tr key={x.side+x.extension}><td>{x.side==="long"?"Buy":"Sell"}</td><td>{x.extension}</td><td>{x.hit_sessions} / {x.break_sessions}</td><td>{number(x.hit_rate_percent)}%</td></tr>)}</tbody></table></div>
      </CollapsiblePanel>
      <CollapsiblePanel nested title="Assumptions and limitations">
        <ul className="au-research-list">{report.assumptions.map(a=><li key={a}>{a}</li>)}</ul>
        <p className="au-small au-muted">The full period is retrospective; live issue rates, prop limits and broker-specific sizing remain unverified.</p>
      </CollapsiblePanel>
    </div>;
}
