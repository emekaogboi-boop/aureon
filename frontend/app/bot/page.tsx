"use client";

import { useCallback, useEffect, useState } from "react";
import { BotStatusRow, StrategyControlRow, TradeJournalRow, fetchBotTelemetry, updateMasterAlgoEnabled, updateStrategyEnabled } from "@/src/lib/supabase";
import { Activity, Power, RefreshCw, ShieldCheck } from "lucide-react";

export default function MobileBotTelemetryPage() {
  const [status, setStatus] = useState<BotStatusRow | null>(null);
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [source, setSource] = useState<"supabase" | "local">("local");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchBotTelemetry();
      setStatus(data.status);
      setControls(data.controls);
      setTrades(data.trades);
      setSource(data.source);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telemetry connection unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTelemetry();
    const timer = setInterval(loadTelemetry, 15000);
    return () => clearInterval(timer);
  }, [loadTelemetry]);

  const handleMasterToggle = async () => {
    if (!status) return;
    const next = !status.algo_enabled;
    setBusyId("MASTER");
    try {
      await updateMasterAlgoEnabled(next);
      setStatus({ ...status, algo_enabled: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Master toggle failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleStrategyToggle = async (row: StrategyControlRow) => {
    const next = !row.enabled;
    setBusyId(row.strategy_id);
    try {
      await updateStrategyEnabled(row.strategy_id, next);
      setControls((prev) => prev.map((c) => (c.strategy_id === row.strategy_id ? { ...c, enabled: next } : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Strategy toggle failed");
    } finally {
      setBusyId(null);
    }
  };

  const fmtUsd = (v: number) => `${v >= 0 ? "+" : "-"}$${Math.abs(v).toFixed(2)}`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A] pb-12">
      <div className="bg-[#0B1F3A] text-[#F8FAFC] px-4 py-5 shadow-sm">
        <div className="mx-auto max-w-2xl flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[#1D4ED8]" />
              <h1 className="text-xl font-bold tracking-tight">Aureon Bot Telemetry</h1>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              {status?.symbol ?? "XAUUSDm"} &bull; Acct {status?.account_login ?? 486499678} &bull; {source === "supabase" ? "Cloud Sync" : "Local Node"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-1 rounded text-xs font-mono font-bold ${status?.execution_mode === "LIVE" ? "bg-[#DC2626] text-white" : "bg-[#1D4ED8] text-white"}`}>
              {status?.execution_mode ?? "DEMO"}
            </span>
            <button onClick={loadTelemetry} aria-label="Refresh telemetry" className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F8FAFC]">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 pt-5 space-y-5">
        {error && <div className="rounded-xl border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-xs text-[#DC2626] font-mono">{error}</div>}

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">Master Execution Gate</div>
              <div className="text-sm font-semibold mt-0.5">{status?.algo_enabled ? "Algo Trading Armed (07:00-17:00 UTC)" : "Execution Halted"}</div>
            </div>
            <button onClick={handleMasterToggle} disabled={busyId === "MASTER" || !status} className={`px-4 py-2 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 ${status?.algo_enabled ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}>
              <Power className="h-3.5 w-3.5" />
              {status?.algo_enabled ? "ARMED" : "PAUSED"}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-100">
            <div><div className="text-[11px] uppercase text-slate-500">Equity</div><div className="font-mono font-bold text-base">${(status?.equity ?? 100000).toFixed(2)}</div></div>
            <div><div className="text-[11px] uppercase text-slate-500">Daily P&amp;L</div><div className={`font-mono font-bold text-base ${(status?.daily_pnl ?? 0) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{fmtUsd(status?.daily_pnl ?? 0)}</div></div>
            <div><div className="text-[11px] uppercase text-slate-500">Drawdown</div><div className="font-mono font-bold text-base">{(status?.drawdown_pct ?? 0).toFixed(2)}%</div></div>
            <div><div className="text-[11px] uppercase text-slate-500">Spread</div><div className="font-mono font-bold text-base text-[#1D4ED8]">{status?.spread_points ?? 0} pts</div></div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold uppercase tracking-wide flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />Strategy Controls</h2>
            <span className="text-[11px] text-slate-500">1-Position Lock</span>
          </div>
          <div className="space-y-2.5">
            {controls.map((c) => (
              <div key={c.strategy_id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
                <div className="pr-2">
                  <div className="text-xs font-bold">{c.display_name}</div>
                  <div className="text-[11px] text-slate-500 font-mono">Risk {Number(c.risk_per_trade_pct).toFixed(2)}% &bull; Max {c.max_trades_per_day}/day &bull; {c.max_spread_points} pts</div>
                </div>
                <button onClick={() => handleStrategyToggle(c)} disabled={busyId === c.strategy_id} className={`px-3 py-1.5 rounded-md text-xs font-semibold text-white min-w-[68px] ${c.enabled ? "bg-[#16A34A]" : "bg-slate-400"}`}>
                  {c.enabled ? "ACTIVE" : "OFF"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold uppercase tracking-wide mb-3">Recent Trade Journal ({trades.length})</h2>
          {trades.length === 0 ? <p className="text-xs text-slate-500">No executed trades recorded yet.</p> : (
            <div className="space-y-2">
              {trades.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs">
                  <div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] text-white ${t.direction === "LONG" ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}>{t.direction}</span>
                      <span className="font-mono">{t.strategy_id.replace("STRAT_", "S")}</span>
                      {t.breakeven_armed && <span className="px-1.5 py-0.5 rounded bg-[#1D4ED8]/10 text-[#1D4ED8] text-[10px] font-mono">BE</span>}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">Entry {Number(t.entry_price).toFixed(2)} &rarr; {t.exit_price != null ? Number(t.exit_price).toFixed(2) : `TP ${Number(t.take_profit).toFixed(2)}`}</div>
                  </div>
                  <div className="text-right font-mono">
                    <div className={`font-bold ${Number(t.pnl_r) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{Number(t.pnl_r) >= 0 ? "+" : ""}{Number(t.pnl_r).toFixed(2)}R</div>
                    <div className="text-[11px] text-slate-500">{fmtUsd(Number(t.pnl))}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
