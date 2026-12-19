"use client";

import { useEffect, useState } from "react";
import { TradeJournalRow } from "@/src/lib/supabase";
import { CalendarClock, Layers, ShieldAlert, ShieldCheck } from "lucide-react";

interface NewsEventItem {
  event_id: string;
  title: string;
  currency: string;
  impact: string;
  scheduled_utc: string;
  window_start_utc: string;
  window_end_utc: string;
}

interface NewsStatePayload {
  feed_status: string;
  entry_blocked: boolean;
  reason: string;
  next_event: NewsEventItem | null;
}

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.floor((Date.parse(targetIso) - nowMs) / 1000);
  if (diffSec <= 0) return "ACTIVE NOW";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return hrs > 24 ? `${Math.floor(hrs / 24)}d ${hrs % 24}h ${mins}m` : `${hrs}h ${mins}m ${secs}s`;
}

export default function NewsAndInstrumentsPanel({ trades = [] }: { trades?: TradeJournalRow[] }) {
  const [news, setNews] = useState<NewsStatePayload | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let active = true;
    const loadNews = async () => {
      try {
        const res = await fetch("/api/news-state", { cache: "no-store" });
        if (res.ok && active) setNews(await res.json());
      } catch {}
    };
    loadNews();
    const poll = setInterval(loadNews, 30000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => { active = false; clearInterval(poll); clearInterval(tick); };
  }, []);

  const openBySym = (sym: string) =>
    trades.filter((t) => t.status === "OPEN" && t.symbol.toUpperCase().startsWith(sym)).length;

  const entryBlocked = Boolean(news?.entry_blocked);
  const instruments = [
    { canonical: "XAUUSD", broker: "XAUUSDm", cls: "METALS", sched: "Mon-Fri 07:00-17:00 UTC", cap: "500 pts", open: openBySym("XAUUSD") },
    { canonical: "BTCUSD", broker: "BTCUSDm", cls: "CRYPTO", sched: "24/7 (Incl. Weekends)", cap: "4,500 pts", open: openBySym("BTCUSD") },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 my-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center space-x-2">
            <CalendarClock className="w-4 h-4 text-[#1D4ED8]" />
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#0B1F3A]">News & Events (?5m USD Guard)</h2>
          </div>
          <span className={`px-2 py-0.5 rounded text-[11px] font-bold text-white ${entryBlocked ? "bg-[#DC2626]" : "bg-[#16A34A]"}`}>
            {entryBlocked ? "BLACKOUT / LOCKED" : "ENTRIES CLEAR"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs mb-3">
          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-2.5">
            <span className="text-[11px] text-[#64748B] block">Calendar Feed</span>
            <span className="font-bold text-[#0B1F3A]">{news?.feed_status ?? "SYNCING..."}</span>
          </div>
          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-2.5">
            <span className="text-[11px] text-[#64748B] block">Guard Status</span>
            <span className={`font-bold block truncate text-[11px] ${entryBlocked ? "text-[#DC2626]" : "text-[#16A34A]"}`}>{news?.reason ?? "CHECKING"}</span>
          </div>
        </div>
        {news?.next_event ? (
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0B1F3A]">{news.next_event.title} (USD)</span>
              <span className="font-mono font-bold text-[#1D4ED8]">{formatCountdown(news.next_event.window_start_utc, nowMs)}</span>
            </div>
            <p className="text-[11px] text-[#64748B]">Event UTC: {news.next_event.scheduled_utc.replace("T", " ").slice(0, 19)}Z</p>
            <p className="text-[11px] text-[#64748B]">Blackout: {news.next_event.window_start_utc.slice(11, 16)}Z - {news.next_event.window_end_utc.slice(11, 16)}Z</p>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
            No active or imminent high-impact USD events in current feed window.
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center space-x-2">
            <Layers className="w-4 h-4 text-[#1D4ED8]" />
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#0B1F3A]">Active Instruments (Demo Mode)</h2>
          </div>
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-[#0B1F3A] text-white">DEMO ONLY</span>
        </div>
        <div className="space-y-2.5">
          {instruments.map((inst) => (
            <div key={inst.canonical} className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 flex items-center justify-between text-xs">
              <div>
                <div className="flex items-center space-x-2">
                  <span className="font-bold text-[#0B1F3A]">{inst.canonical}</span>
                  <span className="text-[11px] font-mono text-[#64748B]">({inst.broker})</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[#1D4ED8] text-[10px] font-bold">{inst.cls}</span>
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5">{inst.sched} &bull; Spread Cap {inst.cap} &bull; Open: {inst.open}</p>
              </div>
              <span className={`inline-flex items-center space-x-1 font-bold text-[11px] ${entryBlocked ? "text-[#DC2626]" : "text-[#16A34A]"}`}>
                {entryBlocked ? <ShieldAlert className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{entryBlocked ? "LOCKED" : "CLEAR"}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
