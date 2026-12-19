import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const FEED_URLS = [
  "https://nfs.faireconomy" + ".media/ff_calendar_thisweek.json",
  "https://cdn-nfs.faireconomy" + ".media/ff_calendar_thisweek.json",
  "https://nfs.faireconomy" + ".media/ff_calendar_nextweek.json",
];

export async function GET() {
  const now = new Date();
  const rawItems: Record<string, unknown>[] = [];
  let fetchOk = false;

  for (const url of FEED_URLS) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" }, signal: AbortSignal.timeout(5000), cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) { rawItems.push(...data); fetchOk = true; }
      }
    } catch {}
  }

  if (!fetchOk) {
    return NextResponse.json({
      evaluated_at_utc: now.toISOString(),
      feed_status: "UNAVAILABLE_FEED_LOCK",
      feed_healthy: false,
      in_blackout: false,
      entry_blocked: true,
      reason: "BLOCKED_BY_HIGH_IMPACT_NEWS_FEED_UNAVAILABLE",
      next_event: null,
      upcoming_events: [],
    });
  }

  const seen = new Set<string>();
  const events = rawItems
    .filter((i) => String(i.impact ?? "").trim().toUpperCase() === "HIGH" && String(i.country ?? "").trim().toUpperCase() === "USD" && Boolean(i.date))
    .map((i) => {
      const sched = new Date(String(i.date));
      const wStart = new Date(sched.getTime() - 5 * 60 * 1000);
      const wEnd = new Date(sched.getTime() + 5 * 60 * 1000);
      const title = String(i.title ?? "High-Impact USD Event").trim();
      return {
        event_id: "USD_" + sched.toISOString() + "_" + title.slice(0, 24),
        title,
        currency: "USD",
        impact: "HIGH",
        scheduled_utc: sched.toISOString(),
        window_start_utc: wStart.toISOString(),
        window_end_utc: wEnd.toISOString(),
        affected_instruments: ["XAUUSD", "BTCUSD"],
      };
    })
    .filter((ev) => !Number.isNaN(Date.parse(ev.scheduled_utc)) && !seen.has(ev.event_id) && Boolean(seen.add(ev.event_id)))
    .sort((a, b) => Date.parse(a.scheduled_utc) - Date.parse(b.scheduled_utc));

  const activeEvent = events.find((ev) => now.getTime() >= Date.parse(ev.window_start_utc) && now.getTime() <= Date.parse(ev.window_end_utc)) ?? null;
  const upcoming = events.filter((ev) => Date.parse(ev.window_end_utc) >= now.getTime());
  const inBlackout = activeEvent !== null;

  return NextResponse.json({
    evaluated_at_utc: now.toISOString(),
    feed_status: "LIVE_SYNCED",
    feed_healthy: true,
    in_blackout: inBlackout,
    entry_blocked: inBlackout,
    reason: inBlackout ? "BLOCKED_BY_HIGH_IMPACT_NEWS" : "CLEAR",
    active_event: activeEvent,
    next_event: upcoming[0] ?? null,
    upcoming_events: upcoming.slice(0, 5),
  });
}
