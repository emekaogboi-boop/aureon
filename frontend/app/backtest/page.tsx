"use client";

import { useState } from "react";
import { runBacktest } from "@/src/lib/api";
import { Play, BarChart3 } from "lucide-react";

interface BacktestResult {
  metrics: { netPnl: number; winRate: number; profitFactor: number; totalTrades: number };
  curve?: Array<{ timestamp: string; equity: number; drawdown: number }>;
}

export default function BacktestLab() {
  const [strategyId, setStrategyId] = useState("STRAT_01_LIQUIDITY_CHOCH_FVG");
  const [symbol, setSymbol] = useState("XAUUSD");
  const [riskPct, setRiskPct] = useState(1.0);
  const [startBalance, setStartBalance] = useState(1000);
  const [startDate, setStartDate] = useState("2021-12-18");
  const [endDate, setEndDate] = useState("2026-12-18");
  const [results, setResults] = useState<BacktestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRun = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await runBacktest({ symbol, riskPct, startBalance, startDate, endDate, strategyId });
      setResults(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred during backtest");
      setResults(null);
    } finally {
      setLoading(false);
    }
  };

  const fmt = (v: number) => `${v >= 0 ? "" : "-"}$${Math.abs(v).toFixed(2)}`;
  const pct = (v: number) => `${v.toFixed(2)}%`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A]">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold text-[#0B1F3A]">Backtest Lab</h1>
            <p className="text-sm text-slate-600 mt-1">Deterministic BID/ASK multi-strategy historical verification</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { setStartBalance(1000); setRiskPct(1.0); }} className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#1D4ED8] text-white hover:bg-blue-700">$1k Cash Live (1.0%)</button>
            <button type="button" onClick={() => { setStartBalance(100000); setRiskPct(0.5); }} className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#0B1F3A] text-white hover:bg-slate-800">$100k Prop Firm (0.5%)</button>
          </div>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-[#DC2626]/40 bg-red-50 p-4">
            <div className="text-sm font-bold text-[#DC2626] mb-1">Backtest Error</div>
            <p className="text-xs text-red-800 font-mono break-words">{error}</p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0B1F3A]">Test Parameters</h2>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1.5">Strategy Profile</label>
              <select value={strategyId} onChange={(e) => setStrategyId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] text-sm font-medium">
                <option value="STRAT_01_LIQUIDITY_CHOCH_FVG">STRAT 01 &mdash; Liquidity CHoCH + FVG</option>
                <option value="STRAT_02_BREAK_RETEST">STRAT 02 &mdash; Structure Break &amp; Retest</option>
                <option value="STRAT_03_BREAKER_BLOCK">STRAT 03 &mdash; Failed OB Breaker Block</option>
                <option value="PORTFOLIO_ALL">PORTFOLIO ALL &mdash; Concurrent 3-Strategy Engine</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1.5">Symbol</label>
                <input type="text" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1.5">Risk (%)</label>
                <input type="number" value={Number.isNaN(riskPct) ? "" : riskPct} onChange={(e) => setRiskPct(parseFloat(e.target.value))} step="0.05" min="0.05" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono text-sm" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase block mb-1.5">Start Balance ($)</label>
              <input type="number" value={Number.isNaN(startBalance) ? "" : startBalance} onChange={(e) => setStartBalance(parseFloat(e.target.value))} step="100" className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1.5">Start Date (UTC)</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-1.5">End Date (UTC)</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] font-mono text-sm" />
              </div>
            </div>
            <button onClick={handleRun} disabled={loading} className="w-full px-4 py-2.5 bg-[#1D4ED8] text-white rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2">
              <Play className="h-4 w-4" />
              {loading ? "Running Simulation..." : "Run Backtest"}
            </button>
          </div>

          {results && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-bold text-[#0B1F3A] mb-4 flex items-center gap-2"><BarChart3 className="h-5 w-5 text-[#1D4ED8]" />Performance Summary</h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span>Net P&amp;L:</span><span className={`font-mono font-bold ${results.metrics.netPnl >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{fmt(results.metrics.netPnl)}</span></div>
                <div className="flex justify-between"><span>Win Rate:</span><span className="font-mono font-bold text-[#1D4ED8]">{pct(results.metrics.winRate)}</span></div>
                <div className="flex justify-between"><span>Profit Factor:</span><span className="font-mono font-bold text-[#16A34A]">{results.metrics.profitFactor.toFixed(2)}x</span></div>
                <div className="flex justify-between"><span>Total Trades:</span><span className="font-mono font-bold">{results.metrics.totalTrades}</span></div>
              </div>
            </div>
          )}
        </div>

        {results && results.curve && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-[#0B1F3A] mb-4">Equity Curve</h2>
            <div className="space-y-1 text-xs overflow-x-auto max-h-96">
              {results.curve.map((p, i) => (
                <div key={i} className="flex justify-between items-center py-1 border-b border-slate-100 font-mono">
                  <span className="text-slate-600">{p.timestamp}</span>
                  <span className="text-[#1D4ED8] font-semibold">{fmt(p.equity)}</span>
                  <span className="text-slate-500">DD: {p.drawdown.toFixed(2)}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
