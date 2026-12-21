"use client";

import { useCallback, useEffect, useState } from "react";
import { AccountProfile, BotStatusRow, GateState, StrategyControlRow, selectedProfileId as getSelectedProfileId, fetchBotTelemetry, triggerEmergencyStop, updateMasterAlgoEnabled } from "@/src/lib/supabase";
import LiveSetupRadarPanel from "@/src/components/LiveSetupRadarPanel";
import { AlertOctagon, Power, RefreshCw } from "lucide-react";

const GATE_META: Record<GateState, { label: string; desc: string; badge: string }> = {
  ARMED: { label: "ARMED - CONCURRENT", desc: "Bridge reports armed; actual execution requires the verified MT5 lease and local gate", badge: "bg-[#1D4ED8] text-white" },
  PAUSED: { label: "PAUSED", desc: "Master gate disarmed; new entries blocked", badge: "bg-[#64748B] text-white" },
  EMERGENCY_STOP: { label: "EMERGENCY STOP", desc: "Master halt requested for this account; broker position closure is not confirmed", badge: "bg-[#DC2626] text-white" },
  DAILY_LOSS_HALT: { label: "DAILY LOSS HALT", desc: "Daily loss circuit breaker reached", badge: "bg-[#DC2626] text-white" },
  MAX_DD_HALT: { label: "MAX DD HALT", desc: "Maximum drawdown circuit breaker reached", badge: "bg-[#DC2626] text-white" },
  STALE_FEED: { label: "STALE FEED", desc: "Heartbeat > 45s old; verify MT5 terminal & bridge", badge: "bg-[#DC2626] text-white" },
};

export default function HomeLiveRadarPage() {
  const [status, setStatus] = useState<BotStatusRow | null>(null);
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emergencyArmed, setEmergencyArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [requested, setRequested] = useState(false);
  const selectedProfileId = getSelectedProfileId();

  const loadTelemetry = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchBotTelemetry(selectedProfileId);
      setStatus(data.status);
      setAccount(data.account);
      setRequested(data.master_requested);
      setControls(data.controls);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Telemetry connection unavailable");
      setStatus(null); setControls([]);
    } finally {
      setLoading(false);
    }
  }, [selectedProfileId]);

  useEffect(() => {
    loadTelemetry();
    const timer = setInterval(loadTelemetry, 15000);
    return () => clearInterval(timer);
  }, [loadTelemetry]);

  const handleMasterToggle = async () => {
    if (!account) return;
    const next = !requested;
    setBusyId("MASTER");
    try {
      await updateMasterAlgoEnabled(next, selectedProfileId);
      setRequested(next);
      await loadTelemetry();
      if (next) setEmergencyArmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Master toggle failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleEmergencyStop = async () => {
    if (!emergencyArmed) { setEmergencyArmed(true); return; }
    setBusyId("ESTOP");
    try {
      await triggerEmergencyStop(selectedProfileId);
      setRequested(false);
      await loadTelemetry();
      setEmergencyArmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Emergency stop failed");
    } finally {
      setBusyId(null);
    }
  };

  const fmtUsd = (v: number) => (v >= 0 ? "+$" : "-$") + Math.abs(v).toFixed(2);
  const heartbeatAgeSec = status?.last_heartbeat_utc ? Math.max(0, Math.floor((Date.now() - new Date(status.last_heartbeat_utc).getTime()) / 1000)) : 0;

  const deriveGate = (): GateState => {
    if (!status) return "PAUSED";
    if (heartbeatAgeSec > 45) return "STALE_FEED";
    if (!requested) return "PAUSED";
    return status.gate_state ?? "PAUSED";
  };

  const gate = deriveGate();
  const gateInfo = GATE_META[gate];
  const equity = Number(status?.equity ?? 0);
  const dailyLimitPct = account?.daily_loss_pct;
  const spreadPts = status?.spread_points ?? 0;
  const enabledCaps = controls.filter((c) => c.enabled).map((c) => c.max_spread_points);
  const activeMaxSpread = enabledCaps.length > 0 ? Math.min(...enabledCaps) : 500;
  const spreadOk = Boolean(status && spreadPts <= activeMaxSpread);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A] pb-12">
      <div className="bg-white border-b border-slate-200 px-4 py-3.5">
        <div className="mx-auto max-w-4xl flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={"w-2 h-2 rounded-full shrink-0 " + (status && heartbeatAgeSec <= 45 ? "bg-[#16A34A]" : "bg-[#DC2626]")} />
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#0B1F3A] truncate">Execution &amp; Radar Telemetry</h1>
            </div>
            <p className="text-[11px] text-[#64748B] mt-0.5 font-mono truncate">
              MT5 #{account?.mt5_login ?? "—"} &bull; {status ? "Synced " + heartbeatAgeSec + "s ago" : "Awaiting verified telemetry"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={loadTelemetry} aria-label="Refresh telemetry" className="p-2 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-[#0B1F3A]">
              <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 pt-5 space-y-5">
        {account && <p className="text-xs font-semibold text-slate-600">{account.label} · {account.category.replaceAll("_", " ")}</p>}
        {error && <div className="rounded-xl border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-xs text-[#DC2626] font-mono">{error}</div>}

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2"><span className="text-xs font-semibold uppercase text-slate-500">Master Execution Gate</span><span className={"px-2 py-0.5 rounded text-[11px] font-mono font-bold " + gateInfo.badge}>{gateInfo.label}</span></div>
              <div className="text-xs text-slate-600 mt-1">{gateInfo.desc}</div>
            </div>
            <div className="w-full sm:w-auto grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-1.5">
              <button
                onClick={handleMasterToggle}
                disabled={busyId !== null || !account || (!requested && (!status || !account.entry_release_enabled || account.category !== "PERSONAL_DEMO"))}
                className={"w-full justify-center px-3.5 py-2 rounded-lg text-xs font-bold tracking-wide transition-all shadow-sm flex items-center gap-2 " + (requested ? "bg-[#0B1F3A] text-white hover:bg-slate-800 border border-slate-700" : "bg-[#1D4ED8] text-white hover:bg-blue-700")}
              >
                <span className={"w-2 h-2 rounded-full shrink-0 " + (requested ? "bg-[#16A34A] animate-pulse" : "bg-slate-400")} />
                <Power className="h-3.5 w-3.5 shrink-0" />
                <span>{requested ? "DISARM GATE" : "ARM GATE"}</span>
              </button>
              <button
                onClick={handleEmergencyStop}
                disabled={busyId !== null || !account}
                onBlur={() => setEmergencyArmed(false)}
                className={"w-full justify-center px-3.5 py-2 rounded-lg text-xs font-mono font-bold tracking-wider transition-all flex items-center gap-1.5 border " + (emergencyArmed ? "bg-[#DC2626] text-white border-[#DC2626] shadow-md animate-pulse" : "bg-red-50 text-[#DC2626] border-[#DC2626]/30 hover:bg-[#DC2626] hover:text-white")}
              >
                <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
                <span>{emergencyArmed ? "CONFIRM HALT" : "E-STOP"}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-slate-100">
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Equity</div><div className="font-mono font-bold text-sm sm:text-base mt-0.5">{status ? "$" + equity.toFixed(2) : "—"}</div></div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Daily P&amp;L</div><div className={"font-mono font-bold text-sm sm:text-base mt-0.5 " + ((status?.daily_pnl ?? 0) >= 0 ? "text-[#16A34A]" : "text-[#DC2626]")}>{status ? fmtUsd(status.daily_pnl) : "—"}</div></div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Stored Daily Limit</div><div className="font-mono font-bold text-sm sm:text-base mt-0.5">{dailyLimitPct == null ? "—" : Number(dailyLimitPct).toFixed(2) + "%"}</div></div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2.5 py-2 text-center"><div className="text-[10px] uppercase tracking-wider text-slate-500">Open Risk / DD</div><div className="font-mono font-bold text-sm sm:text-base mt-0.5">{status ? (status.open_risk_pct ?? 0).toFixed(2) + "% / " + status.drawdown_pct.toFixed(2) + "%" : "—"}</div></div>
          </div>

          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200/80 px-3 py-2 flex items-center justify-between text-xs font-mono">
            <div><span className="text-slate-500">Spread:</span> <span className="font-bold text-[#0B1F3A]">{status ? spreadPts + " pts" : "—"}</span></div>
            <div className="flex items-center gap-2"><span className="text-slate-500">Max {activeMaxSpread} pts</span><span className={"px-2 py-0.5 rounded text-[10px] font-bold " + (spreadOk ? "bg-[#16A34A]/15 text-[#16A34A]" : "bg-[#DC2626]/15 text-[#DC2626]")}>{spreadOk ? "SPREAD OK" : "SPREAD BLOCKED"}</span></div>
          </div>
        </div>

        <LiveSetupRadarPanel profileId={selectedProfileId} />
      </div>
    </div>
  );
}


