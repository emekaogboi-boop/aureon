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
  affected_instruments: string[];
}

interface NewsStatePayload {
  evaluated_at_utc: string;
  feed_status: string;
  feed_healthy: boolean;
  in_blackout: boolean;
  entry_blocked: boolean;
  reason: string;
  active_event?: NewsEventItem | null;
  next_event: NewsEventItem | null;
  upcoming_events: NewsEventItem[];
}

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.floor((Date.parse(targetIso) - nowMs) / 1000);
  if (diffSec <= 0) return "ACTIVE NOW";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 24) {
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h ${mins}m`;
  }
  return `${hrs}h ${mins}m ${secs}s`;
}

function humanizeStatus(raw?: string): string {
  if (!raw) return "CHECKING";
  if (raw === "LIVE_SYNCED") return "LIVE SYNCED";
  if (raw === "CACHED_FRESH") return "CACHED FRESH";
  if (raw === "UNAVAILABLE_FEED_LOCK") return "FEED UNAVAILABLE";
  if (raw === "STALE_FEED_LOCK") return "FEED STALE";
  if (raw === "BLOCKED_BY_HIGH_IMPACT_NEWS_FEED_UNAVAILABLE") return "LOCKED (FEED)";
  if (raw === "BLOCKED_BY_HIGH_IMPACT_NEWS") return "NEWS BLACKOUT";
  return raw.replace(/_/g, " ");
}

export default function NewsAndInstrumentsPanel({ trades = [] }: { trades?: TradeJournalRow[] }) {
  const [news, setNews] = useState<NewsStatePayload | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let active = true;
    async function loadNews() {
      try {
        const res = await fetch("/api/news-state", { cache: "no-store" });
        if (res.ok && active) {
          setNews(await res.json());
        }
      } catch {
        // retain last known state
      }
    }
    loadNews();
    const poll = setInterval(loadNews, 30000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  const openBySymbol = (sym: string) =>
    trades.filter((t) => t.status === "OPEN" && t.symbol.toUpperCase().startsWith(sym)).length;

  const entryBlocked = news ? news.entry_blocked : false;
  const lockBadge = entryBlocked
    ? "bg-[#DC2626] text-white"
    : "bg-[#16A34A] text-white";

  const instruments = [
    {
      canonical: "XAUUSD",
      broker: "XAUUSDm",
      cls: "METALS",
      sched: "Mon-Fri 07:00-17:00 UTC",
      cap: "500 pts",
      open: openBySymbol("XAUUSD"),
    },
    {
      canonical: "BTCUSD",
      broker: "BTCUSDm",
      cls: "CRYPTO",
      sched: "24/7 (Incl. Weekends)",
      cap: "4,500 pts",
      open: openBySymbol("BTCUSD"),
    },
    {
      canonical: "EURUSD",
      broker: "EURUSDm",
      cls: "FOREX",
      sched: "Mon-Fri 07:00-17:00 UTC",
      cap: "25 pts",
      open: openBySymbol("EURUSD"),
    },
    {
      canonical: "NASDAQ100",
      broker: "USTEC_x100m",
      cls: "INDEX",
      sched: "Mon-Fri 13:30-20:00 UTC",
      cap: "300 pts",
      open: openBySymbol("USTEC"),
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 my-4 w-full min-w-0">
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center space-x-2 min-w-0">
            <CalendarClock className="w-4 h-4 shrink-0 text-[#1D4ED8]" />
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#0B1F3A] break-words">
              News &amp; Events (+/-5m USD Guard)
            </h2>
          </div>
          <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${lockBadge}`}>
            {entryBlocked ? "LOCKED" : "CLEAR"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs mb-3">
          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-2.5 min-w-0">
            <span className="text-[11px] text-[#64748B] block">Calendar Feed</span>
            <span className="font-bold text-[#0B1F3A] block break-words">
              {humanizeStatus(news?.feed_status)}
            </span>
          </div>
          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-2.5 min-w-0">
            <span className="text-[11px] text-[#64748B] block">Guard Status</span>
            <span className={`font-bold block break-words ${entryBlocked ? "text-[#DC2626]" : "text-[#16A34A]"}`}>
              {humanizeStatus(news?.reason)}
            </span>
          </div>
        </div>

        {news?.next_event ? (
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs space-y-1 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-bold text-[#0B1F3A] break-words">{news.next_event.title} (USD)</span>
              <span className="font-mono font-bold text-[#1D4ED8] shrink-0">
                {formatCountdown(news.next_event.window_start_utc, nowMs)}
              </span>
            </div>
            <p className="text-[11px] text-[#64748B] break-words">
              Event UTC: {news.next_event.scheduled_utc.replace("T", " ").slice(0, 19)}Z
            </p>
            <p className="text-[11px] text-[#64748B] break-words">
              Blackout: {news.next_event.window_start_utc.slice(11, 16)}Z - {news.next_event.window_end_utc.slice(11, 16)}Z
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-[#64748B] break-words">
            No active or imminent high-impact USD events in current feed window.
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center space-x-2 min-w-0">
            <Layers className="w-4 h-4 shrink-0 text-[#1D4ED8]" />
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#0B1F3A] break-words">
              Active Instruments (Demo Mode)
            </h2>
          </div>
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#0B1F3A] text-white shrink-0">
            DEMO ONLY
          </span>
        </div>

        <div className="space-y-2.5">
          {instruments.map((inst) => (
            <div
              key={inst.canonical}
              className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-[#0B1F3A]">{inst.canonical}</span>
                  <span className="text-[11px] font-mono text-[#64748B]">({inst.broker})</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[#1D4ED8] text-[10px] font-bold">
                    {inst.cls}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5 break-words">
                  {inst.sched} &bull; Spread Cap {inst.cap} &bull; Open: {inst.open}
                </p>
              </div>
              <span className={`inline-flex items-center space-x-1 font-bold text-[11px] shrink-0 ${entryBlocked ? "text-[#DC2626]" : "text-[#16A34A]"}`}>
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
