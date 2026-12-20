"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { fetchOverview, OverviewData } from "@/src/lib/api";
import { BotStatusRow, TradeJournalRow, fetchBotTelemetry } from "@/src/lib/supabase";
import NewsAndInstrumentsPanel from "@/src/components/NewsAndInstrumentsPanel";
import LiveSetupRadarPanel from "@/src/components/LiveSetupRadarPanel";
import { Radio, ShieldCheck, ArrowUpRight } from "lucide-react";

export default function CommandCenter() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [cloudStatus, setCloudStatus] = useState<BotStatusRow | null>(null);
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      const [ovRes, cloudRes] = await Promise.allSettled([fetchOverview(), fetchBotTelemetry()]);
      if (!active) return;
      if (ovRes.status === "fulfilled") setData(ovRes.value);
      if (cloudRes.status === "fulfilled") {
        setCloudStatus(cloudRes.value.status);
        setTrades(cloudRes.value.trades);
      }
      setLoading(false);
    }
    load();
    const timer = setInterval(load, 15000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#1D4ED8] mx-auto mb-3"></div>
          <p className="text-xs font-mono text-[#64748B]">SYNCING AUREON COMMAND CENTER...</p>
        </div>
      </div>
    );
  }

  const closed = trades.filter((t) => t.status === "CLOSED");
  const wins = closed.filter((t) => Number(t.pnl) > 0).length;
  const winRate = data ? data.metrics.winRate : (closed.length > 0 ? (wins / closed.length) * 100 : 0);
  const netPnl = data ? data.metrics.netPnl : (cloudStatus?.daily_pnl ?? 0);
  const equity = cloudStatus?.equity ?? 1000;
  const maxDd = data ? data.metrics.maxDrawdown : (cloudStatus?.drawdown_pct ?? 0);
  const openPos = cloudStatus?.open_positions ?? trades.filter((t) => t.status === "OPEN").length;

  const fmt = (v: number) => (v >= 0 ? "+$" : "-$") + Math.abs(v).toFixed(2);
  const pct = (v: number) => `${v.toFixed(2)}%`;

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
              <h1 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A]">Aureon Command Center</h1>
            </div>
            <p className="text-xs text-[#64748B] mt-1 font-mono">
              {data ? "Hybrid Research + Cloud Telemetry" : "Cloud Live Telemetry Sync"} &bull; {cloudStatus?.symbol ?? "XAUUSDm"} &bull; Equity ${equity.toFixed(2)}
            </p>
          </div>
          <Link href="/bot" className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors">
            <Radio className="w-3.5 h-3.5" />
            <span>Execution Gate &amp; Controls</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
            <span className="text-[11px] font-bold text-[#64748B] uppercase">{data ? "Net Research P&L" : "Daily Session P&L"}</span>
            <p className={`text-xl sm:text-2xl font-mono font-bold mt-1.5 ${netPnl >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{fmt(netPnl)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
            <span className="text-[11px] font-bold text-[#64748B] uppercase">Win Rate ({closed.length} Closed)</span>
            <p className="text-xl sm:text-2xl font-mono font-bold text-[#1D4ED8] mt-1.5">{pct(winRate)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
            <span className="text-[11px] font-bold text-[#64748B] uppercase">{data ? "Profit Factor" : "Open Positions"}</span>
            <p className="text-xl sm:text-2xl font-mono font-bold text-[#16A34A] mt-1.5">{data ? `${data.metrics.profitFactor.toFixed(2)}x` : openPos}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
            <span className="text-[11px] font-bold text-[#64748B] uppercase">Drawdown</span>
            <p className="text-xl sm:text-2xl font-mono font-bold text-[#0B1F3A] mt-1.5">{pct(maxDd)}</p>
          </div>
        </div>

        <LiveSetupRadarPanel />
        <NewsAndInstrumentsPanel trades={trades} />
      </div>
    </div>
  );
}
