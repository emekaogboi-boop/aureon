"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Layers, ShieldAlert } from "lucide-react";
import { profileQuery, secureFetch, selectedProfileId, type TradeJournalRow } from "@/src/lib/supabase";
import { Empty, Panel, Tag, formatUtc } from "@/src/components/ui";

interface NewsEventItem { title: string; currency: string; scheduled_utc: string; window_start_utc: string; window_end_utc: string; affected_instruments: string[] }
interface NewsStatePayload {
  evaluated_at_utc: string | null; feed_status: string; feed_healthy: boolean; in_blackout: boolean; entry_blocked: boolean; reason: string; next_event: NewsEventItem | null;
}
function countdown(value: string, now: number) {
  const seconds = Math.ceil((Date.parse(value) - now) / 1000);
  if (!Number.isFinite(seconds)) return "—";
  if (seconds <= 0) return "Window started";
  const hours = Math.floor(seconds / 3600);
  return hours > 24 ? Math.floor(hours / 24) + "d " + hours % 24 + "h" : hours + "h " + Math.floor(seconds % 3600 / 60) + "m";
}

export function NewsGuardPanel({ profileId = selectedProfileId() }: { profileId?: string }) {
  const [news, setNews] = useState<NewsStatePayload | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true; let sequence = 0;
    const refresh = async () => {
      const run = ++sequence;
      try {
        const data = await secureFetch("/api/news-state" + profileQuery(profileId));
        if (active && run === sequence) setNews(data);
      } catch { if (active && run === sequence) setNews(null); }
    };
    refresh();
    const poll = setInterval(refresh, 15000), timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; clearInterval(poll); clearInterval(timer); };
  }, [profileId]);
  const age = news?.evaluated_at_utc ? (now - Date.parse(news.evaluated_at_utc)) / 1000 : NaN;
  const healthy = news?.feed_healthy === true && Number.isFinite(age) && age >= -2 && age <= 45;
  const blocked = !healthy || news?.entry_blocked !== false;
  const next = healthy ? news?.next_event : null;
  return <Panel title="High-impact news" icon={<CalendarClock size={18} />} description="Configured guard: five minutes before and after" actions={<Tag tone={blocked ? "bad" : "good"} dot>{blocked ? "Entries locked" : "News clear"}</Tag>}>
    <div className="au-stack">
      <div className="au-info-box"><span className="au-stat-label">Calendar state</span><div className="au-row" style={{ marginTop: 4 }}><ShieldAlert size={17} className={blocked ? "au-negative" : "au-positive"} /><strong>{!healthy ? "Feed unavailable or stale" : news?.in_blackout ? "Active blackout" : blocked ? "Feed blocks entry" : "No active blackout reported"}</strong></div></div>
      {next ? <div>
        <div className="au-row" style={{ justifyContent: "space-between" }}><strong className="au-wrap">{next.title}</strong><Tag tone="blue">{next.currency}</Tag></div>
        <p className="au-small au-muted">{formatUtc(next.scheduled_utc)}</p>
        <dl className="au-detail-list">
          <div className="au-detail-row"><dt>Blackout begins</dt><dd>{countdown(next.window_start_utc, now)}</dd></div>
          <div className="au-detail-row"><dt>Blackout ends</dt><dd>{formatUtc(next.window_end_utc)}</dd></div>
          <div className="au-detail-row"><dt>Affected instruments</dt><dd>{next.affected_instruments?.join(", ") || "Not reported"}</dd></div>
        </dl>
      </div> : <p className="au-small au-muted">{healthy ? "No upcoming event reported in the current feed." : "Waiting for a current calendar report. Do not assume trading is clear."}</p>}
    </div>
  </Panel>;
}
const supported = [{ name: "Gold", symbol: "XAUUSD", matches: ["XAUUSD"] }, { name: "Bitcoin", symbol: "BTCUSD", matches: ["BTCUSD"] }, { name: "Euro / US dollar", symbol: "EURUSD", matches: ["EURUSD"] }, { name: "NASDAQ 100", symbol: "NASDAQ100", matches: ["NASDAQ", "USTEC", "NAS100", "US100"] }];
export function InstrumentsPanel({ trades }: { trades: TradeJournalRow[] }) {
  return <Panel title="Instrument universe" description="Supported symbols; actual broker availability is reported by the radar." icon={<Layers size={17} />}>
    <div className="au-detail-list">{supported.map(item => {
      const observed = trades.filter(t => item.matches.some(prefix => t.symbol.toUpperCase().startsWith(prefix)));
      return <div key={item.symbol} className="au-detail-row"><div><strong>{item.symbol}</strong><p className="au-small au-muted">{item.name}</p></div><div style={{textAlign:"right"}}><Tag tone={observed.length ? "blue" : "neutral"}>{observed.length ? observed.length + " recent records" : "No recent records"}</Tag></div></div>;
    })}</div>
  </Panel>;
}
export default function NewsAndInstrumentsPanel({ trades = [] }: { trades?: TradeJournalRow[] }) {
  return <div className="au-grid-2"><NewsGuardPanel /><InstrumentsPanel trades={trades} /></div>;
}
