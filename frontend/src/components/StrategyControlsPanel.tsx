"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import type { StrategyControlRow, TradeJournalRow } from "@/src/lib/supabase";
import { Empty, Panel, Tag, number, strategyName } from "@/src/components/ui";

export default function StrategyControlsPanel({ controls, trades, busyId, onToggleStrategy }: {
  controls: StrategyControlRow[]; trades: TradeJournalRow[]; busyId: string | null; onToggleStrategy: (row: StrategyControlRow) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  return <Panel title="Strategy commands" description="Per-account enable requests; the execution gate and MT5 decide whether orders are allowed." icon={<ShieldCheck size={18} />}>
    {!controls.length ? <Empty title="No strategy controls loaded" description="The selected account must be provisioned and authenticated." /> :
      <div className="au-grid-3">{controls.map(c => {
        const expanded = expandedId === c.strategy_id;
        const related = trades.filter(t => t.strategy_id.split("@")[0] === c.strategy_id);
        return <section className="au-strategy" key={c.strategy_id}>
          <div className="au-strategy-title"><h3>{strategyName(c.strategy_id)}</h3><Tag tone={c.enabled ? "blue" : "neutral"} dot>{c.enabled ? "Enabled" : "Off"}</Tag></div>
          <p className="au-muted au-small au-wrap">{c.display_name}</p>
          <dl className="au-detail-list"><div className="au-detail-row"><dt>Risk / trade · stored</dt><dd>{number(c.risk_per_trade_pct, 3)}%</dd></div>
            <div className="au-detail-row"><dt>Daily strategy loss · stored</dt><dd>{typeof c.daily_loss_pct==="number"?number(c.daily_loss_pct,3)+"%":"—"}</dd></div>
            <div className="au-detail-row"><dt>Trade cap / day · stored</dt><dd>{number(c.max_trades_per_day, 0)}</dd></div>
            <div className="au-detail-row"><dt>Spread cap · stored</dt><dd>{number(c.max_spread_points, 0)} pts</dd></div></dl>
          <div className="au-actions">
            <button className={"au-btn " + (c.enabled ? "" : "au-btn-primary")} disabled={busyId !== null} aria-pressed={c.enabled} onClick={() => onToggleStrategy(c)}>{busyId === c.strategy_id ? "Saving…" : c.enabled ? "Disable" : "Enable"}</button>
            <button className="au-btn" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : c.strategy_id)}>{expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}Details</button>
          </div>
          {expanded && <div className="au-info-box"><dl className="au-detail-list"><div className="au-detail-row"><dt>Recent records</dt><dd>{related.length}</dd></div><div className="au-detail-row"><dt>Setup state</dt><dd>See radar</dd></div></dl><p className="au-muted au-small">Edit risk limits under Accounts & risk while paused. Engine release remains locked.</p></div>}
        </section>;
      })}</div>}
  </Panel>;
}
