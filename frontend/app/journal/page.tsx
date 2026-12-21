"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Activity, BookOpen, TrendingUp, Layers, Target, ChevronDown } from "lucide-react";
import { type TradeJournalRow, fetchBotTelemetry, selectedProfileId } from "@/src/lib/supabase";
import { Empty, ErrorBanner, Metric, PageHeader, Panel, RefreshButton, Tag, number, signed, resultClass, resultTone, strategyName, formatUtc } from "@/src/components/ui";

export default function JournalPage() {
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [symbol, setSymbol] = useState("ALL");
  const [outcome, setOutcome] = useState("ALL");
  const [strategy, setStrategy] = useState("ALL");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const profile = selectedProfileId();
  const refresh = useCallback(async () => {
    const run = ++sequence.current; setLoading(true);
    try {
      const data = await fetchBotTelemetry(profile);
      if (run === sequence.current) { setTrades(data.trades); setError(""); }
    } catch (e) {
      if (run === sequence.current) { setTrades([]); setError(e instanceof Error ? e.message : "Journal unavailable"); }
    } finally { if (run === sequence.current) setLoading(false); }
  }, [profile]);
  useEffect(() => { refresh(); const timer = setInterval(refresh, 20000); return () => { ++sequence.current; clearInterval(timer); }; }, [refresh]);
  const symbols = [...new Set(trades.map(t => t.symbol))].sort();
  const strategies = [...new Set(trades.map(t => t.strategy_id.split("@")[0]))].sort();
  const filtered = trades.filter(t => (symbol === "ALL" || t.symbol === symbol) &&
    (strategy === "ALL" || t.strategy_id.split("@")[0] === strategy) &&
    (outcome === "ALL" || (outcome === "OPEN" ? t.status === "OPEN" : t.status === "CLOSED" && (outcome === "CLOSED" || (outcome === "WIN" ? Number(t.pnl) > 0 : outcome === "LOSS" ? Number(t.pnl) < 0 : Number(t.pnl) === 0)))));
  const closed = filtered.filter(t => t.status === "CLOSED");
  const net = closed.reduce((sum, t) => sum + Number(t.pnl), 0);
  const wins = closed.filter(t => Number(t.pnl) > 0).length;
  const winRate = closed.length ? wins / closed.length * 100 : null;
  const netR = closed.length && closed.every(t => t.pnl_r != null && Number.isFinite(Number(t.pnl_r))) ? closed.reduce((sum, t) => sum + Number(t.pnl_r), 0) : null;
  const detail = filtered.find(t => t.id === detailId);

  return <div className="au-page">
    <PageHeader title="Trade journal" description="Latest 25 trade records for the selected account · closed-trade metrics use the visible filter" actions={<>
      <Link className="au-btn" href="/autopsy"><Activity size={16} />Decision log</Link>
      <RefreshButton action={refresh} loading={loading} />
    </>} />
    <ErrorBanner message={error} />
    <div className="au-grid-4">
      <Metric label="Visible trades" value={error || loading && !trades.length ? "—" : number(filtered.length, 0)} icon={<Layers size={17} />} detail={closed.length + " closed"} />
      <Metric label="Closed win rate" value={winRate == null ? "—" : number(winRate, 1) + "%"} icon={<Target size={17} />} detail={closed.length ? wins + " wins of " + closed.length : "No closed trades"} />
      <Metric label="Closed P&L" value={closed.length ? signed(net) : "—"} tone={closed.length ? resultTone(net) : "neutral"} icon={<TrendingUp size={17} />} detail="Account currency · recent records" />
      <Metric label="Estimated net R" value={netR != null ? signed(netR) + "R" : "—"} tone={resultTone(netR)} detail="Unreconciled R estimates" />
    </div>
    <Panel title="Trade history" icon={<BookOpen size={17} />} actions={<Tag tone="blue">{filtered.length} visible</Tag>}>
      <div className="au-toolbar" style={{ marginBottom: 16, display: "flex" }}>
        <label className="au-field">Instrument<select className="au-input" value={symbol} onChange={e => { setSymbol(e.target.value); setDetailId(null); }}><option value="ALL">All instruments</option>{symbols.map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="au-field">Strategy<select className="au-input" value={strategy} onChange={e => { setStrategy(e.target.value); setDetailId(null); }}><option value="ALL">All strategies</option>{strategies.map(s => <option key={s} value={s}>{strategyName(s)}</option>)}</select></label>
        <label className="au-field">Outcome<select className="au-input" value={outcome} onChange={e => { setOutcome(e.target.value); setDetailId(null); }}><option value="ALL">All outcomes</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option><option value="WIN">Wins</option><option value="LOSS">Losses</option><option value="FLAT">Breakeven</option></select></label>
        <button type="button" className="au-btn" style={{ alignSelf: "end" }} onClick={() => { setSymbol("ALL"); setStrategy("ALL"); setOutcome("ALL"); setDetailId(null); }}>Reset filters</button>
      </div>
      {filtered.length === 0 ? <Empty title={loading ? "Loading journal" : "No matching trade records"} description={error ? "The journal could not be loaded." : "Trade records appear here after the verified demo bridge reports them."} /> :
      <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Opened UTC</th><th>Instrument</th><th>Strategy</th><th>Position</th><th className="au-numeric">P&L</th><th className="au-numeric">Est. R</th><th>Details</th></tr></thead><tbody>
        {filtered.map(t => <tr key={t.id}><td className="au-small au-mono" style={{whiteSpace:"nowrap"}}>{formatUtc(t.opened_at_utc)}</td><td><strong>{t.symbol}</strong><div className="au-muted au-small">{t.direction}</div></td><td>{strategyName(t.strategy_id)}</td><td><Tag tone={t.status === "OPEN" ? "blue" : "neutral"}>{t.status}</Tag></td>
          <td className={"au-numeric " + resultClass(t.pnl)}>{signed(t.pnl)}</td><td className={"au-numeric " + resultClass(t.pnl_r)}>{t.pnl_r == null ? "—" : signed(t.pnl_r) + "R"}</td><td><button className="au-btn au-icon-btn" aria-label={"View trade " + (t.ticket ?? t.id)} aria-expanded={detailId === t.id} onClick={() => setDetailId(detailId === t.id ? null : t.id)}><ChevronDown size={16} /></button></td></tr>)}
      </tbody></table></div>}
      {detail && <section className="au-info-box au-stack" style={{ marginTop: 15 }}><div className="au-row" style={{ justifyContent: "space-between" }}><h3 style={{fontWeight:650}}>{detail.symbol} · {strategyName(detail.strategy_id)}</h3><button className="au-btn" onClick={() => setDetailId(null)}>Close details</button></div>
        <dl className="au-grid-3"><div><dt>Ticket</dt><dd>{detail.ticket ?? "—"}</dd></div><div><dt>Entry</dt><dd>{number(detail.entry_price, 5)}</dd></div><div><dt>Exit</dt><dd>{number(detail.exit_price, 5)}</dd></div><div><dt>Stop loss</dt><dd>{number(detail.stop_loss, 5)}</dd></div><div><dt>Take profit</dt><dd>{number(detail.take_profit, 5)}</dd></div><div><dt>Lots</dt><dd>{number(detail.lots)}</dd></div></dl>
        <p className="au-small au-muted">Setup evidence and win/loss attribution are not yet reconciled. No unsupported explanation is inferred from the result.</p>
      </section>}
    </Panel>
  </div>;
}
