"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Search, Activity, ChevronDown } from "lucide-react";
import { fetchAutopsy, type AutopsyItem } from "@/src/lib/api";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import { Empty, ErrorBanner, PageHeader, RefreshButton, Tag, number } from "@/src/components/ui";

// Quote all fields and neutralize spreadsheet formula prefixes on export.
function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a"); link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function AutopsyPage() {
  const [items, setItems] = useState<AutopsyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [showHeartbeats, setShowHeartbeats] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const run = ++sequence.current; setLoading(true);
    try { const data = await fetchAutopsy(); if (run === sequence.current) { setItems(data); setError(""); } }
    catch (e) { if (run === sequence.current) { setItems([]); setError(e instanceof Error ? e.message : "Decision log unavailable"); } }
    finally { if (run === sequence.current) setLoading(false); }
  }, []);
  useEffect(() => { refresh(); return () => { ++sequence.current; }; }, [refresh]);
  const filtered = items.filter(item => {
    if (!showHeartbeats && /tick_evaluated|heartbeat/i.test(item.reason)) return false;
    return (filter === "ALL" || item.action === filter) && (item.id + " " + item.symbol + " " + item.reason).toLowerCase().includes(search.toLowerCase());
  });
  const detail = filtered.find(i => i.id === selected);
  function exportCsv() {
    const rows = [["Event ID", "UTC timestamp", "Symbol", "Outcome", "Timeframe", "Reason", "FVG size", "Spread"],
      ...filtered.map(i => [i.id, i.timestamp, i.symbol, i.action, i.timeframe, i.reason, i.fvgSizePts, i.spreadPts])];
    download("aureon_autopsy.csv", rows.map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }
  const badge = (action: string) => <Tag tone={action === "EXECUTED" ? "good" : action === "BLOCKED" ? "bad" : "neutral"}>{action}</Tag>;
  return <div className="au-page">
    <PageHeader title="Decision log" description="Latest account-scoped MT5 diagnostic events · up to 100 events" actions={<>
      <button className="au-btn" onClick={exportCsv} disabled={!filtered.length}><Download size={15} />CSV</button>
      <button className="au-btn" onClick={() => download("aureon_autopsy.json", JSON.stringify(filtered, null, 2), "application/json")} disabled={!filtered.length}><Download size={15} />JSON</button>
      <RefreshButton action={refresh} loading={loading} />
    </>} />
    <ErrorBanner message={error} />
    <CollapsiblePanel title="Engine events" icon={<Activity size={17} />} actions={<Tag tone="blue">{filtered.length} events</Tag>}>
      <div className="au-stack" style={{ marginBottom: 16 }}>
        <div className="au-actions">
          <label className="au-field" style={{flex:"1 1 260px"}}><span className="au-row"><Search size={14} />Search events</span><input className="au-input" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Symbol, event ID or reason" /></label>
          <label className="au-field">Outcome<select className="au-input" value={filter} onChange={e => setFilter(e.target.value)}><option value="ALL">All outcomes</option><option value="EXECUTED">Executed</option><option value="BLOCKED">Blocked</option><option value="SKIPPED">Skipped</option></select></label>
          <label className="au-row au-small" style={{alignSelf:"end", minHeight:42}}><input type="checkbox" checked={showHeartbeats} onChange={e => setShowHeartbeats(e.target.checked)} />Include heartbeats</label>
        </div>
      </div>
      {!filtered.length ? <Empty title={loading ? "Loading decisions" : "No matching events"} description={error ? "Diagnostic data could not be loaded." : "The selected account will show its reported engine events here."} /> :
      <div className="au-table-wrap au-record-list" role="region" tabIndex={0} aria-label="Decision records"><table className="au-table"><thead><tr><th>UTC timestamp</th><th>Instrument</th><th>Outcome</th><th>Reason</th><th className="au-numeric">Spread pts</th><th>Details</th></tr></thead><tbody>
        {filtered.map(i => <tr key={i.id}><td className="au-small au-mono" style={{whiteSpace:"nowrap"}}>{i.timestamp}</td><td><strong>{i.symbol}</strong><div className="au-small au-muted">{i.timeframe}</div></td><td>{badge(i.action)}</td><td className="au-wrap">{i.reason}</td><td className="au-numeric">{number(i.spreadPts, 0)}</td><td><button aria-label={"View event " + i.id} aria-expanded={selected === i.id} className="au-btn au-icon-btn" onClick={() => setSelected(selected === i.id ? null : i.id)}><ChevronDown size={15} /></button></td></tr>)}
      </tbody></table></div>}
      {detail && <section className="au-info-box au-stack" style={{marginTop:14}}>
        <div className="au-row" style={{justifyContent:"space-between"}}><div><strong>{detail.symbol} · {detail.id.slice(0,8)}</strong> {badge(detail.action)}</div><button className="au-btn" onClick={() => setSelected(null)}>Close details</button></div>
        <p className="au-wrap">{detail.reason}</p>
        <dl className="au-grid-3"><div><dt>Timeframe</dt><dd>{detail.timeframe}</dd></div><div><dt>FVG size</dt><dd>{number(detail.fvgSizePts)} pts</dd></div><div><dt>Spread</dt><dd>{number(detail.spreadPts)} pts</dd></div></dl>
        <details><summary className="au-small" style={{cursor:"pointer", fontWeight:650}}>Raw recorded metadata</summary><pre className="au-mono au-small au-wrap" style={{whiteSpace:"pre-wrap", maxHeight:300, overflow:"auto", marginTop:10}}>{detail.details}</pre></details>
      </section>}
    </CollapsiblePanel>
  </div>;
}

