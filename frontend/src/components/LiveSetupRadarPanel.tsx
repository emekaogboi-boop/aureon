"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Radio } from "lucide-react";

interface SymbolRadarData {
  symbol: string;
  timestamp_utc: string;
  m15_bias: string;
  h1_bias: string;
  h4_bias: string;
  gates: { session_ok: boolean; spread_ok: boolean; news_ok: boolean };
  strat_01: { enabled: boolean; fvg_present: boolean; direction: string; zone_low: number; zone_high: number };
  strat_02: { enabled: boolean; active: boolean; direction: number; breakout_level: number; retest_touched: boolean };
  strat_03: { enabled: boolean; active: boolean; direction: number; zone_low: number; zone_high: number; zone_mid: number; m15_reacted: boolean };
}

function CriterionRow({ label, met, detail }: { label: string; met: boolean; detail: string }) {
  const upper = detail.toUpperCase();
  const isBull = upper === "BULLISH";
  const isBear = upper === "BEARISH";
  const textTone = isBull ? "text-[#16A34A]" : isBear ? "text-[#DC2626]" : met ? "text-[#16A34A]" : "text-[#64748B]";
  const iconTone = isBear ? "text-[#DC2626]" : met ? "text-[#16A34A]" : "text-[#64748B]";
  return (
    <div className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 last:border-b-0">
      <div className="flex items-center gap-1.5 min-w-0">
        {met ? <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${iconTone}`} /> : <Clock className="w-3.5 h-3.5 shrink-0 text-[#64748B]" />}
        <span className="font-medium text-[#0B1F3A] truncate">{label}</span>
      </div>
      <span className={`font-mono font-bold shrink-0 ${textTone}`}>{detail}</span>
    </div>
  );
}

export default function LiveSetupRadarPanel({ profileId = "exness_demo_primary" }: { profileId?: string }) {
  const [symbolsMap, setSymbolsMap] = useState<Record<string, SymbolRadarData>>({});
  const [selectedSym, setSelectedSym] = useState<string>("XAUUSDm");
  const [status, setStatus] = useState<string>("SYNCING");

  useEffect(() => {
    let active = true; setSymbolsMap({});
    async function loadRadar() {
      try {
        const res = await fetch(`/api/setup-radar?profile_id=${encodeURIComponent(profileId)}`, { cache: "no-store" });
        if (res.ok && active) {
          const data = await res.json();
          setStatus(data.status ?? "LIVE_SYNCED");
          if (data.symbols && typeof data.symbols === "object") {
            setSymbolsMap(data.symbols);
          }
        }
      } catch {
        // retain last state
      }
    }
    loadRadar();
    const timer = setInterval(loadRadar, 10000);
    return () => { active = false; clearInterval(timer); };
  }, [profileId]);

  const keys = Object.keys(symbolsMap).length > 0 ? Object.keys(symbolsMap) : (profileId === "prop_eval_100k" ? ["XAUUSD", "BTCUSD", "EURUSD", "US100"] : ["XAUUSDm", "BTCUSDm", "EURUSDm", "USTECm"]);
  const activeKey = keys.includes(selectedSym) ? selectedSym : keys[0];
  const r = symbolsMap[activeKey];
  const s1BiasOk = r ? (r.m15_bias === "BULLISH" || r.m15_bias === "BEARISH") : false;
  const s2BiasOk = r ? (r.h1_bias === "BULLISH" || r.h1_bias === "BEARISH") : false;
  const s3BiasOk = r ? (r.h4_bias === "BULLISH" || r.h4_bias === "BEARISH") : false;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-[#1D4ED8]" />
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#0B1F3A]">Live Setup Radar</h2>
          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${r ? "bg-[#16A34A]/15 text-[#16A34A]" : "bg-slate-100 text-[#64748B]"}`}>
            {r ? "LIVE M5" : status.replace(/_/g, " ")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {keys.map((sym) => (
            <button key={sym} type="button" onClick={() => setSelectedSym(sym)} className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold ${activeKey === sym ? "bg-[#1D4ED8] text-white" : "bg-slate-100 text-[#64748B]"}`}>
              {sym}
            </button>
          ))}
        </div>
      </div>

      {!r ? (
        <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
          Waiting for next closed M5 bar radar snapshot from MT5 ({activeKey})...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
              <span className="text-[#64748B]">Session</span>
              <span className={`font-bold ${r.gates.session_ok ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{r.gates.session_ok ? "OPEN" : "CLOSED"}</span>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
              <span className="text-[#64748B]">Spread</span>
              <span className={`font-bold ${r.gates.spread_ok ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{r.gates.spread_ok ? "OK" : "WIDE"}</span>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-2.5 py-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
              <span className="text-[#64748B]">News</span>
              <span className={`font-bold ${r.gates.news_ok ? "text-[#16A34A]" : "text-[#DC2626]"}`}>{r.gates.news_ok ? "CLEAR" : "LOCKED"}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-[#0B1F3A]">STRAT_01 &bull; FVG</span>
                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${r.strat_01.enabled ? "bg-[#1D4ED8]/10 text-[#1D4ED8]" : "bg-slate-200 text-[#64748B]"}`}>{r.strat_01.enabled ? "ARMED" : "OFF"}</span>
              </div>
              <CriterionRow label="1. M15 Bias" met={s1BiasOk} detail={r.m15_bias} />
              <CriterionRow label="2. M5 Displacement FVG" met={r.strat_01.fvg_present} detail={r.strat_01.fvg_present ? r.strat_01.direction : "SCANNING"} />
              <CriterionRow label="3. Zone Bounds" met={r.strat_01.fvg_present} detail={r.strat_01.fvg_present ? `${r.strat_01.zone_low.toFixed(2)}-${r.strat_01.zone_high.toFixed(2)}` : "NONE"} />
            </div>

            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-[#0B1F3A]">STRAT_02 &bull; Break/Retest</span>
                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${r.strat_02.enabled ? "bg-[#1D4ED8]/10 text-[#1D4ED8]" : "bg-slate-200 text-[#64748B]"}`}>{r.strat_02.enabled ? "ARMED" : "OFF"}</span>
              </div>
              <CriterionRow label="1. H1 Trend Bias" met={s2BiasOk} detail={r.h1_bias} />
              <CriterionRow label="2. M15 Structure Break" met={r.strat_02.active} detail={r.strat_02.active ? r.strat_02.breakout_level.toFixed(2) : "WAITING"} />
              <CriterionRow label="3. M5 Retest Touch" met={r.strat_02.retest_touched} detail={r.strat_02.retest_touched ? "TOUCHED" : "PENDING"} />
            </div>

            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-[#0B1F3A]">STRAT_03 &bull; Breaker</span>
                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${r.strat_03.enabled ? "bg-[#1D4ED8]/10 text-[#1D4ED8]" : "bg-slate-200 text-[#64748B]"}`}>{r.strat_03.enabled ? "ARMED" : "OFF"}</span>
              </div>
              <CriterionRow label="1. H4 Directional Bias" met={s3BiasOk} detail={r.h4_bias} />
              <CriterionRow label="2. Failed H1 OB Flip" met={r.strat_03.active} detail={r.strat_03.active ? r.strat_03.zone_mid.toFixed(2) : "WAITING"} />
              <CriterionRow label="3. M15 Reaction" met={r.strat_03.m15_reacted} detail={r.strat_03.m15_reacted ? "CONFIRMED" : "PENDING"} />
            </div>
          </div>
          <div className="text-[10px] font-mono text-[#64748B] text-right">Last M5 Snapshot: {r.timestamp_utc} UTC</div>
        </>
      )}
    </div>
  );
}



