"use client";

import { useState } from "react";
import { runBacktest } from "@/src/lib/api";
import { Play, BarChart3 } from "lucide-react";

interface BacktestResult {
  metrics: {
    netPnl: number;
    winRate: number;
    profitFactor: number;
    totalTrades: number;
  };
  curve?: Array<{
    timestamp: string;
    equity: number;
    drawdown: number;
  }>;
}

export default function BacktestLab() {
  const [strategyId, setStrategyId] = useState("STRAT_01_LIQUIDITY_CHOCH_FVG");
  const [symbol, setSymbol] = useState("XAUUSD");
  const [riskPct, setRiskPct] = useState(0.25);
  const [startBalance, setStartBalance] = useState(100000);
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
      const message = err instanceof Error ? err.message : "An error occurred during backtest";
      setError(message);
      setResults(null);
    } finally {
      setLoading(false);
    }
  };

  const fmt = (v: number) => `$${v.toFixed(2)}`;
  const pct = (v: number) => `${v.toFixed(2)}%`;

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-[#0B1F3A]">Backtest Lab</h1>
          <p className="text-sm text-slate-600 mt-2">M5/M1 FVG strategy historical analysis</p>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4">
            <h2 className="text-lg font-semibold text-red-900 mb-2 flex items-center gap-2">
              <span className="text-red-600 font-bold">⚠</span>
              Error
            </h2>
            <p className="text-sm text-red-800 font-mono break-words">{error}</p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-[#0B1F3A] mb-4">Test Parameters</h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-2">Strategy Profile</label>
                <select
                  value={strategyId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setStrategyId(id);
                    setRiskPct(id === "STRAT_02_BREAK_RETEST" || id === "STRAT_03_BREAKER_BLOCK" ? 0.20 : 0.25);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] font-medium focus:outline-none focus:border-[#1D4ED8]"
                >
                  <option value="STRAT_01_LIQUIDITY_CHOCH_FVG">STRAT 01 ? Liquidity CHoCH + FVG (0.25%)</option>
                  <option value="STRAT_02_BREAK_RETEST">STRAT 02 ? Structure Break &amp; Retest (0.20%)</option>
                  <option value="STRAT_03_BREAKER_BLOCK">STRAT 03 ? Failed OB Breaker Block (0.20%)</option>
                  <option value="PORTFOLIO_ALL">PORTFOLIO ALL ? Combined 3-Strategy Engine</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-2">Symbol</label>
                <input
                  type="text"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-2">Risk (%)</label>
                <input
                  type="number"
                  value={Number.isNaN(riskPct) ? "" : riskPct}
                  onChange={(e) => setRiskPct(parseFloat(e.target.value))}
                  step="0.01"
                  min="0.1"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase block mb-2">Start Balance</label>
                <input
                  type="number"
                  value={Number.isNaN(startBalance) ? "" : startBalance}
                  onChange={(e) => setStartBalance(parseFloat(e.target.value))}
                  step="1000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] focus:outline-none focus:border-[#1D4ED8]"
                />
               <div>
                 <label className="text-xs font-semibold text-slate-600 uppercase block mb-2">Start Date</label>
                 <input
                   type="date"
                   value={startDate}
                   onChange={(e) => setStartDate(e.target.value)}
                   className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] focus:outline-none focus:border-[#1D4ED8]"
                 />
               </div>
               <div>
                 <label className="text-xs font-semibold text-slate-600 uppercase block mb-2">End Date</label>
                 <input
                   type="date"
                   value={endDate}
                   onChange={(e) => setEndDate(e.target.value)}
                   className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-[#F8FAFC] text-[#0B1F3A] focus:outline-none focus:border-[#1D4ED8]"
                 />
               </div>

              </div>
              <button
                onClick={handleRun}
                disabled={loading}
                className="w-full mt-4 px-4 py-2 bg-[#1D4ED8] text-white rounded-lg font-semibold hover:bg-[#0B1F3A] disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <Play className="h-4 w-4" />
                {loading ? "Running..." : "Run"}
              </button>
            </div>
          </div>

          {results && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-lg font-semibold text-[#0B1F3A] mb-4 flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#1D4ED8]" />
                Results
              </h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>Net P&L:</span>
                  <span className="font-mono font-semibold text-[#16A34A]">{fmt(results.metrics.netPnl)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Win Rate:</span>
                  <span className="font-mono font-semibold text-[#1D4ED8]">{pct(results.metrics.winRate)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Profit Factor:</span>
                  <span className="font-mono font-semibold text-[#16A34A]">{results.metrics.profitFactor.toFixed(2)}x</span>
                </div>
                <div className="flex justify-between">
                  <span>Trades:</span>
                  <span className="font-mono font-semibold">{results.metrics.totalTrades}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {results && results.curve && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-[#0B1F3A] mb-4">Equity Curve</h2>
            <div className="space-y-1 text-xs overflow-x-auto">
              {results.curve?.map((p, i) => (
                <div key={i} className="flex justify-between items-center py-1 border-b border-slate-100">
                  <span className="text-slate-600">{p.timestamp}</span>
                  <span className="font-mono text-[#1D4ED8]">{fmt(p.equity)}</span>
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
