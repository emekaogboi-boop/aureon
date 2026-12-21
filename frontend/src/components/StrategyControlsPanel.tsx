"use client";

import { useState } from "react";
import { StrategyControlRow, TradeJournalRow } from "@/src/lib/supabase";
import { ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";

interface Props {
  controls: StrategyControlRow[];
  trades: TradeJournalRow[];
  busyId: string | null;
  onToggleStrategy: (row: StrategyControlRow) => void;
}

export default function StrategyControlsPanel({ controls, trades, busyId, onToggleStrategy }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#0B1F3A] flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />
          Strategy Controls
        </h2>
        <span className="text-xs text-slate-500">Selected account only</span>
      </div>
      <div className="space-y-2.5">
        {controls.map((c) => {
          const isOpen = expandedId === c.strategy_id;
          const stratTrades = trades.filter((t) => t.strategy_id.split("@")[0] === c.strategy_id);
          return (
            <div key={c.strategy_id} className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setExpandedId(isOpen ? null : c.strategy_id)} className="text-left pr-2 flex items-center gap-1.5">
                  {isOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                  <div>
                    <div className="text-xs font-bold text-[#0B1F3A]">{c.display_name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">Risk {Number(c.risk_per_trade_pct).toFixed(2)}% &bull; Max {c.max_trades_per_day}/day &bull; {c.max_spread_points} pts</div>
                  </div>
                </button>
                <button onClick={() => onToggleStrategy(c)} disabled={busyId === c.strategy_id} className={"px-3 py-1.5 rounded-md text-xs font-semibold text-white min-w-[68px] " + (c.enabled ? "bg-[#1D4ED8]" : "bg-[#64748B]")}>{c.enabled ? "ENABLED" : "OFF"}</button>
              </div>
              {isOpen && (
                <div className="mt-2.5 pt-2 border-t border-slate-200/70 grid grid-cols-3 gap-2 text-[11px] font-mono text-slate-600">
                  <div><span className="text-slate-400 block">Window</span>See radar</div>
                  <div><span className="text-slate-400 block">Spread Cap</span>{c.max_spread_points} pts</div>
                  <div><span className="text-slate-400 block">Journal Count</span>{stratTrades.length} trades</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
