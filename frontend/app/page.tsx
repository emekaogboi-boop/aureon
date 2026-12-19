"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { fetchOverview, OverviewData } from "@/src/lib/api";
import { isSupabaseConfigured } from "@/src/lib/supabase";
import { Radio, TrendingUp, AlertTriangle } from "lucide-react";

export default function CommandCenter() {
  const router = useRouter();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const isRemoteHost =
      typeof window !== "undefined" &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1";
    if (isSupabaseConfigured && isRemoteHost) {
      router.replace("/bot");
      return;
    }
    async function load() {
      try {
        const overview = await fetchOverview();
        setData(overview);
      } catch (err) {
        console.error("Failed to fetch overview:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#1D4ED8] mx-auto mb-4"></div>
          <p className="text-sm text-slate-600">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <AlertTriangle className="h-10 w-10 text-[#DC2626] mx-auto mb-3" />
          <h2 className="text-lg font-bold text-[#0B1F3A]">Local Research API Offline</h2>
          <p className="text-xs text-slate-600 mt-1 mb-5">
            FastAPI (127.0.0.1:8000) is offline. Open Cloud Bot Telemetry for live MT5 status, P&L, and strategy toggles.
          </p>
          <Link
            href="/bot"
            className="inline-flex items-center justify-center space-x-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
          >
            <Radio className="w-4 h-4" />
            <span>Open Live Bot Telemetry</span>
          </Link>
        </div>
      </div>
    );
  }

  const fmt = (v: number) => `$${v.toFixed(2)}`;
  const pct = (v: number) => `${v.toFixed(2)}%`;

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-[#0B1F3A]">Command Center</h1>
          <p className="text-sm text-slate-600 mt-2">M5/M1 FVG trading engine telemetry</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <span className="text-xs font-semibold text-slate-500 uppercase">Net P&L</span>
            <p className={`text-2xl font-bold mt-2 ${data.metrics.netPnl >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
              {fmt(data.metrics.netPnl)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <span className="text-xs font-semibold text-slate-500 uppercase">Win Rate</span>
            <p className="text-2xl font-bold text-[#1D4ED8] mt-2">{pct(data.metrics.winRate)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <span className="text-xs font-semibold text-slate-500 uppercase">Profit Factor</span>
            <p className="text-2xl font-bold text-[#16A34A] mt-2">{data.metrics.profitFactor.toFixed(2)}x</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <span className="text-xs font-semibold text-slate-500 uppercase">Max Drawdown</span>
            <p className="text-2xl font-bold text-slate-700 mt-2">{pct(data.metrics.maxDrawdown)}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-600 mb-4">Expectancy</h3>
            <p className="text-3xl font-bold text-[#1D4ED8]">{fmt(data.metrics.expectancy)}</p>
            <p className="text-xs text-slate-500 mt-2">Mean outcome per trade</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-600 mb-4">Guard Rails</h3>
            <div className="space-y-1 text-xs font-mono">
              <div className="flex justify-between"><span>Risk:</span><span className="text-[#1D4ED8]">{pct(data.guardrails.riskPerTradePct)}</span></div>
              <div className="flex justify-between"><span>Daily Loss:</span><span className="text-[#DC2626]">{pct(data.guardrails.maxDailyLossPct)}</span></div>
              <div className="flex justify-between"><span>Max Spread:</span><span className="text-[#16A34A]">{data.guardrails.maxSpreadPts.toFixed(1)} pts</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
