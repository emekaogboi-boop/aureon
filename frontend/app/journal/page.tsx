"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { TradeJournalRow, fetchBotTelemetry } from "@/src/lib/supabase";
import { Activity, BookOpen, RefreshCw } from "lucide-react";

function explainTrade(t: TradeJournalRow) { const [s, a] = t.strategy_id.split("@"); const acct = a === "80667386" ? "Prop #80667386" : a === "486499678" ? "Exness #486499678" : a ? `#${a}` : "Primary"; const d = t.direction === "LONG" ? "bullish buy" : "bearish sell"; const name = s.includes("01") ? "STRAT_01 FVG" : s.includes("02") ? "STRAT_02 Break/Retest" : s.includes("03") ? "STRAT_03 Breaker" : s; const setup = s.includes("01") ? `M15 bias aligned with M5 Fair Value Gap; ${d} entry at ${Number(t.entry_price).toFixed(2)}.` : s.includes("02") ? `H1 trend confirmed M15 breakout + M5 retest; ${d} entry at ${Number(t.entry_price).toFixed(2)}.` : `H4 bias confirmed H1 breaker flip + M15 reaction; ${d} entry at ${Number(t.entry_price).toFixed(2)}.`; const p = Number(t.pnl || 0); const out = t.status === "OPEN" ? "Position active under break-even and risk guardrails." : p > 0 ? `Closed in profit at ${Number(t.exit_price ?? t.entry_price).toFixed(2)} (+$${p.toFixed(2)} / +${Number(t.pnl_r).toFixed(2)}R).` : `Stopped out at ${Number(t.exit_price ?? t.entry_price).toFixed(2)} (-$${Math.abs(p).toFixed(2)} / ${Number(t.pnl_r).toFixed(2)}R) within risk cap.`; return { acct, name, text: `${setup} ${out}` }; }

export default function JournalPage() {
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [filterSym, setFilterSym] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  const loadJournal = useCallback(async () => {
    try {
      const data = await fetchBotTelemetry();
      setTrades(data.trades);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJournal();
    const timer = setInterval(loadJournal, 20000);
    return () => clearInterval(timer);
  }, [loadJournal]);

  const filtered = filterSym === "ALL" ? trades : trades.filter((t) => t.symbol.toUpperCase().startsWith(filterSym));
  const netPnl = filtered.reduce((acc, t) => acc + Number(t.pnl || 0), 0);
  const netR = filtered.reduce((acc, t) => acc + Number(t.pnl_r || 0), 0);
  const closed = filtered.filter((t) => t.status === "CLOSED");
  const winRate = closed.length > 0 ? (closed.filter((t) => Number(t.pnl) > 0).length / closed.length) * 100 : 0;
  const fmtUsd = (v: number) => (v >= 0 ? "+$" : "-$") + Math.abs(v).toFixed(2);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A] pb-24 md:pb-12">
      <div className="bg-[#0B1F3A] text-[#F8FAFC] px-4 py-5 shadow-sm">
        <div className="mx-auto max-w-5xl flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-[#1D4ED8]" />
              <h1 className="text-xl font-bold tracking-tight">Trade Journal</h1>
            </div>
            <p className="text-xs text-slate-300 mt-1 font-mono">Verified Execution History &amp; R-Multiple Ledger</p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/autopsy" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white">
              <Activity className="w-3.5 h-3.5" />
              <span>Autopsy Log</span>
            </Link>
            <button onClick={loadJournal} aria-label="Refresh journal" className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F8FAFC]">
              <RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")} />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 pt-5 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="text-[11px] uppercase text-slate-500">Logged Trades</span>
            <p className="font-mono font-bold text-lg mt-1">{filtered.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="text-[11px] uppercase text-slate-500">Win Rate</span>
            <p className="font-mono font-bold text-lg text-[#1D4ED8] mt-1">{winRate.toFixed(1)}%</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="text-[11px] uppercase text-slate-500">Net P&amp;L</span>
            <p className={`font-mono font-bold text-lg mt-1 ${netPnl >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{fmtUsd(netPnl)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <span className="text-[11px] uppercase text-slate-500">Net R</span>
            <p className={`font-mono font-bold text-lg mt-1 ${netR >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{netR >= 0 ? "+" : ""}{netR.toFixed(2)}R</p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wide">Executed Positions ({filtered.length})</h2>
            <div className="flex flex-wrap gap-1.5">
              {["ALL", "XAUUSD", "BTCUSD", "EURUSD", "USTEC"].map((sym) => (
                <button key={sym} type="button" onClick={() => setFilterSym(sym)} className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold ${filterSym === sym ? "bg-[#1D4ED8] text-white" : "bg-slate-100 text-[#64748B]"}`}>
                  {sym}
                </button>
              ); })}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No executed trades recorded for {filterSym} yet.</p>
          ) : (
            <div className="space-y-2">
              {filtered.map((t) => { const info = explainTrade(t); return (
                <div key={t.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5 text-xs">
                  <div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] text-white ${t.direction === "LONG" ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}>{t.direction}</span>
                      <span className="font-mono text-[#0B1F3A]">{t.symbol}</span>
                      <span className="font-mono text-[#64748B]">{info.acct} &bull; {info.name}</span>
                      {t.breakeven_armed && <span className="px-1.5 py-0.5 rounded bg-[#1D4ED8]/10 text-[#1D4ED8] text-[10px] font-mono">BE</span>}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Entry {Number(t.entry_price).toFixed(2)} &rarr; {t.exit_price != null ? Number(t.exit_price).toFixed(2) : "TP " + Number(t.take_profit).toFixed(2)}</div><div className="text-[11px] text-slate-600 mt-1">{info.text}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className={`font-bold ${Number(t.pnl_r) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{Number(t.pnl_r) >= 0 ? "+" : ""}{Number(t.pnl_r).toFixed(2)}R</div>
                    <div className="text-[11px] text-slate-500">{fmtUsd(Number(t.pnl))}</div>
                  </div>
                </div>
              ); })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
