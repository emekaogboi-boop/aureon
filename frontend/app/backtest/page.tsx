"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Play, FlaskConical, ChartNoAxesCombined } from "lucide-react";
import { runBacktest } from "@/src/lib/api";
import { Empty, ErrorBanner, Metric, PageHeader, Panel, Tag, number, signed, resultTone } from "@/src/components/ui";
import EquityCurve, { type CurvePoint } from "@/src/components/EquityCurve";

interface BacktestResult { metrics: { netPnl: number; winRate: number; profitFactor: number; totalTrades: number }; curve?: CurvePoint[] }
export default function BacktestLab() {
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
    <PageHeader title="Backtest lab" description="Historical simulations are separate from the connected MT5 account." actions={<Tag tone="blue">Simulation only</Tag>} />
    {!local && <div className="au-notice">Historical simulations currently run on the local development backend. The hosted dashboard is read-only for backtesting until the data and compute pipeline is connected.</div>}
    <div className="au-notice">Legacy simulation engine · Phase 5 strategy parity is pending. Older simulation results cannot validate the revised trading engine.</div>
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
