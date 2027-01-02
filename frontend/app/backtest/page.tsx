"use client";

import { useEffect, useState, useRef, type FormEvent } from "react";
import { Play, FlaskConical, ChartNoAxesCombined, Upload, ShieldCheck } from "lucide-react";
import BacktestQueue from "@/src/components/BacktestQueue";
import InitialBalanceResearch from "@/src/components/InitialBalanceResearch";
import { runBacktest } from "@/src/lib/api";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import { Empty, ErrorBanner, Metric, PageHeader, Panel, Tag, number, signed, resultTone } from "@/src/components/ui";
import EquityCurve, { type CurvePoint } from "@/src/components/EquityCurve";
import {parseResearchFile, researchStrategyName, type ResearchImport, type Coverage} from "@/src/lib/research-report.mjs";

interface BacktestResult { metrics: { netPnl: number; winRate: number; profitFactor: number; totalTrades: number }; curve?: CurvePoint[] }
function LegacyBacktest() {
  const [strategyId, setStrategyId] = useState("STRAT_01_LIQUIDITY_CHOCH_FVG");
  const [symbol, setSymbol] = useState("XAUUSD");
  const [risk, setRisk] = useState("1");
  const [balance, setBalance] = useState("1000");
  const [startDate, setStartDate] = useState("2021-12-18");
  const [endDate, setEndDate] = useState("2026-12-18");
  const [local, setLocal] = useState(false);
  const [results, setResults] = useState<BacktestResult | null>(null);
  const [report, setReport] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => { setLocal(["localhost","127.0.0.1"].includes(window.location.hostname)); }, []);
  async function run(e: FormEvent) {
    e.preventDefault();
    if (!local || loading) return;
    setError(""); setResults(null);
    const riskPct = Number(risk), startBalance = Number(balance);
    if (!/^[A-Z0-9_.-]{1,24}$/.test(symbol) || !Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 100 || !Number.isFinite(startBalance) || startBalance <= 0 || !startDate || !endDate || startDate >= endDate) {
      setError("Enter a valid symbol, positive simulation balance and risk, and an end date after the start date."); return;
    }
    setLoading(true);
    try {
      const response = await runBacktest({ symbol, riskPct, startBalance, startDate, endDate, strategyId });
      if (!response.success) throw new Error("The backtest did not complete successfully.");
      setResults(response); setReport("Legacy simulation · " + symbol + " · " + startDate + " to " + endDate + " · risk " + riskPct + "%");
    } catch (e) { setError(e instanceof Error ? e.message : "Backtest failed"); }
    finally { setLoading(false); }
  }
  return <div className="au-page">
    {!local && <div className="au-notice">Historical simulations currently run on the local development backend. The hosted dashboard is read-only for backtesting until the data and compute pipeline is connected.</div>}
    <div className="au-notice">Legacy unverified simulation · may use old datasets of unknown provenance. These results cannot validate FVG v3 or the revised trading engine.</div>
    <ErrorBanner message={error} />
    <div className="au-grid-2">
      <Panel title="Simulation parameters" icon={<FlaskConical size={18} />}>
        <form onSubmit={run} className="au-stack">
          <label className="au-field">Strategy<select className="au-input" value={strategyId} onChange={e => setStrategyId(e.target.value)}>
            <option value="STRAT_01_LIQUIDITY_CHOCH_FVG">Liquidity sweep + CHoCH + FVG</option>
            <option value="STRAT_02_BREAK_RETEST">Structure break &amp; retest</option>
            <option value="STRAT_03_BREAKER_BLOCK">Breaker block</option>
            <option value="PORTFOLIO_ALL">All three strategies</option>
          </select></label>
          <div className="au-form-grid"><label className="au-field">Symbol<input className="au-input" required value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} /></label><label className="au-field">Risk per trade (%)<input className="au-input" type="number" min=".001" max="100" step="any" required value={risk} onChange={e => setRisk(e.target.value)} /></label></div>
          <label className="au-field">Starting simulation balance ($)<input className="au-input" type="number" required min=".01" step="any" value={balance} onChange={e => setBalance(e.target.value)} /></label>
          <div className="au-actions"><button type="button" className="au-btn" onClick={() => {setBalance("1000"); setRisk("1");}}>Personal $1k preset</button><button type="button" className="au-btn" onClick={() => {setBalance("100000"); setRisk("0.5");}}>Prop $100k simulation</button></div>
          <div className="au-form-grid"><label className="au-field">Start date (UTC)<input className="au-input" type="date" required value={startDate} onChange={e => setStartDate(e.target.value)} /></label><label className="au-field">End date (UTC)<input className="au-input" type="date" required value={endDate} onChange={e => setEndDate(e.target.value)} /></label></div>
          <button type="submit" className="au-btn au-btn-primary" disabled={loading || !local}><Play size={16} />{loading ? "Running simulation…" : "Run backtest"}</button>
        </form>
      </Panel>
      <Panel title="Simulation report" description={results ? report : "Actual results will appear after a successful historical run."} icon={<ChartNoAxesCombined size={18} />}>
        {!results ? <Empty title={loading ? "Backtest running" : "No completed simulation"} description={local ? "Choose parameters and run a backtest using available historical data." : "Local historical compute is required. No example performance is displayed."} /> :
          <div className="au-grid-2"><Metric label="Net P&L" value={signed(results.metrics.netPnl)} tone={resultTone(results.metrics.netPnl)} detail="Simulation dollars" /><Metric label="Win rate" value={number(results.metrics.winRate)+"%"} /><Metric label="Profit factor" value={number(results.metrics.profitFactor)+"×"} /><Metric label="Total trades" value={number(results.metrics.totalTrades,0)} /></div>}
      </Panel>
    </div>
    {results?.curve && <Panel title="Simulated equity curve" description={report}><EquityCurve points={results.curve} /></Panel>}
  </div>;
}

function CoveragePanel({data}:{data:Coverage}) {
  const accounted=data.counts.VERIFIED+data.counts.REVIEWED_CLOSED;
  const pct=data.hours?accounted/data.hours*100:0;
  return <Panel title="Historical data coverage" icon={<ShieldCheck size={17}/>} description={data.symbol+" · "+data.start_utc.slice(0,10)+" to "+data.end_utc_exclusive.slice(0,10)+" UTC (exclusive)"} actions={<Tag tone={data.complete?"blue":"bad"}>{data.complete?"Declared complete":"Unresolved history"}</Tag>}>
    <div className="au-grid-4">
      <Metric label="Provider ticks" value={number(data.ticks,0)}/>
      <Metric label="Verified hours" value={number(data.counts.VERIFIED,0)}/>
      <Metric label="Reviewed closed" value={number(data.counts.REVIEWED_CLOSED,0)}/>
      <Metric label="Unresolved hours" value={number(data.hours-accounted,0)} tone={data.hours>accounted?"bad":"neutral"}/>
    </div>
    <div className="au-research-progress" role="progressbar" aria-label="Declared coverage" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{width:pct+"%"}}/></div>
    <p className="au-small au-muted">{number(pct,1)}% accounted for · {number(data.hours,0)} requested hours. Reviewed closures are operator declarations, not received ticks.</p>
    {data.unresolved_examples.length>0&&<details style={{marginTop:14}}><summary>First unresolved hours</summary><div className="au-table-wrap" style={{maxHeight:180}}>{data.unresolved_examples.map(v=><p className="au-small au-mono" key={v}>{v}</p>)}</div></details>}
    <p className="au-small au-muted au-wrap" style={{marginTop:12}}>Archive SHA-256: <span className="au-mono">{data.archive_sha256}</span></p>
  </Panel>;
}
function ResearchImports() {
  const [loaded,setLoaded]=useState<ResearchImport|null>(null);
  const [selected,setSelected]=useState(0);
  const [filename,setFilename]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const seq=useRef(0);
  async function importFile(file?:File) {
    const request=++seq.current;
    setLoaded(null);setError("");setFilename("");setSelected(0);
    if(!file)return;
    setLoading(true);
    try {
      if(file.size>8*1024*1024)throw new Error("Report exceeds 8 MiB.");
      const parsed=parseResearchFile(await file.text());
      if(request===seq.current){setLoaded(parsed);setFilename(file.name);}
    }catch(e){if(request===seq.current)setError(e instanceof Error?e.message:"Could not read report.");}
    finally{if(request===seq.current)setLoading(false);}
  }
  const report=loaded?.kind==="report"?loaded.data:null;
  const period=report?.periods[selected]??null;
  const coverage=loaded?.kind==="coverage"?loaded.data:period?.data;
  const m=period?.metrics;
  return <div className="au-page">
    <PageHeader title="Backtest lab" description="Independent historical research · no connection to account execution or live journal." actions={<Tag tone="blue">Simulation only</Tag>}/>
    <div className="au-research-hero">
      <div><h2>Three strategies · Tick-level research</h2><p>Five-year XAUUSD target: 18 Dec 2021 – 18 Dec 2026 (exclusive UTC). Import your VPS research report or coverage audit to review results.</p><div className="au-actions"><Tag tone="blue">Bid / ask replay</Tag><Tag>Fixed-rule chronological splits</Tag><Tag tone="bad">Execution locked</Tag></div></div>
      <div className="au-research-upload"><label className="au-field"><Upload size={18}/>Import local JSON<input type="file" accept=".json,application/json" onChange={e=>{const f=e.currentTarget.files?.[0];importFile(f);e.currentTarget.value="";}} /></label><p className="au-small">Read locally in this browser — not uploaded to a server.</p>{filename&&<strong className="au-wrap">{filename}</strong>}</div>
    </div>
    <ErrorBanner message={error}/>
    {!loaded&&<Panel title="Research status" icon={<FlaskConical size={18}/>}><Empty title={loading?"Reading report":"No historical report imported"} description="No prices, returns or win rates are invented. Download and audit the archive on your VPS, then import the generated JSON."/></Panel>}
    {report&&period&&m&&<>
      <Panel title={report.symbol+" · "+researchStrategyName(report.strategy_revision)+" research"} description={period.start_utc.slice(0,10)+" to "+period.end_utc_exclusive.slice(0,10)+" UTC (exclusive) · Imported local file, not independently verified"} actions={<Tag tone={period.status==="DIAGNOSTIC"?"bad":"blue"}>{period.status==="DIAGNOSTIC"?"Diagnostic only":"Historical research"}</Tag>}>
        <div className="au-toolbar" style={{marginBottom:16}}>{report.periods.map((p,i)=><button key={p.label} className={"au-btn"+(selected===i?" au-journal-active":"")} aria-pressed={selected===i} onClick={()=>setSelected(i)}>{p.label[0].toUpperCase()+p.label.slice(1)}</button>)}</div>
        <div className="au-grid-4"><Metric label="Closed positions" value={number(m.totalTrades,0)} detail={m.wins+" wins · "+m.losses+" losses"}/><Metric label="Net realized P&L" value={signed(m.netPnl)+" USD"} tone={resultTone(m.netPnl)}/><Metric label="Win rate" value={m.winRate===null?"—":number(m.winRate)+"%"}/><Metric label="Profit factor" value={m.profitFactor===null?"—":number(m.profitFactor)+"×"} detail="Undefined if no losing trades"/><Metric label="Max marked drawdown" value={number(m.maxDrawdown)+"%"} tone={m.maxDrawdown>0?"bad":"neutral"}/><Metric label="Expectancy" value={m.expectancy===null?"—":signed(m.expectancy)+"R"} tone={resultTone(m.expectancy)}/><Metric label="Ending marked equity" value={number(m.endingMarkedEquity)+" USD"} detail={m.openAtEnd?"Open position at boundary; not a closed outcome":"No open position at boundary"}/><Metric label="Final realized balance" value={number(m.finalBalance)+" USD"} detail={"Risk assumption "+report.config.risk_pct+"% · start "+report.config.starting_balance+" USD"}/></div>
        {period.limitations.map((line,i)=><p className="au-small au-negative" key={i} style={{marginTop:8}}>{line}</p>)}
      </Panel>
      <Panel title="Simulated marked equity" description="Daily observations · independent period, no compounded combination"><EquityCurve points={period.curve}/></Panel>
      <CollapsiblePanel title="Recent simulated outcomes" description="Latest 30 closes in this imported period, separate from broker journal">
        {!period.recent_trades.length?<Empty title="No closed positions in this period"/>:<div className="au-table-wrap"><table className="au-table"><thead><tr><th>Closed UTC</th><th>Side</th><th>Reason</th><th>Net P&L USD</th><th>Net R</th></tr></thead><tbody>{period.recent_trades.map((t,i)=><tr key={i}><td>{new Date(t.exit_ms).toISOString().slice(0,19).replace("T"," ")}</td><td>{t.direction}</td><td>{t.exit_reason.replaceAll("_"," ")}</td><td className={Number(t.net_pnl)>0?"au-positive":Number(t.net_pnl)<0?"au-negative":""}>{signed(t.net_pnl)}</td><td>{signed(t.net_r)}R</td></tr>)}</tbody></table></div>}
      </CollapsiblePanel>
      <Panel title="Research assumptions and limitations"><p className="au-small">Broker assumptions: {report.config.specification_source}</p><p className="au-small">Historical calendar: {report.news_source??"Not supplied — price-only diagnostic"}</p><ul className="au-research-list">{report.limitations.map((l,i)=><li key={i}>{l}</li>)}</ul><p className="au-small au-muted au-wrap">Config SHA-256: {report.config_sha256}</p><p className="au-small au-muted au-wrap">Trade ledger SHA-256: {period.trade_file_sha256}</p></Panel>
    </>}
    {coverage&&<CoveragePanel data={coverage}/>}
    <Panel title="Strategy validation coverage" description="Independent runs; not a combined portfolio">
      <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Strategy</th><th>Research status</th></tr></thead><tbody><tr><td>Liquidity sweep + CHOCH + FVG v3</td><td><Tag tone="blue">Tick replay implemented</Tag></td></tr><tr><td>Break &amp; retest</td><td><Tag tone="blue">Tick replay implemented · MT5 parity pending</Tag></td></tr><tr><td>Breaker block</td><td><Tag tone="blue">Tick replay implemented · MT5 parity pending</Tag></td></tr><tr><td>Multi-strategy portfolio</td><td><Tag>Not validated</Tag></td></tr></tbody></table></div>
      <p className="au-small au-muted" style={{marginTop:12}}>MetaEditor parity, historical data provenance and forward-demo acceptance remain required before any order-enabled demo build.</p>
    </Panel>
    <details className="au-info-box"><summary style={{cursor:"pointer",fontWeight:650}}>Legacy local simulator (unverified)</summary><div style={{marginTop:16}}><LegacyBacktest/></div></details>
  </div>;
}

export default function BacktestLab() {
  return <div className="au-page"><BacktestQueue/><InitialBalanceResearch/><details className="au-info-box">
    <summary style={{cursor:"pointer",fontWeight:650}}>Imported research reports and legacy tools</summary>
    <ResearchImports/>
  </details></div>;
}
