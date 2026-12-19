import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const FEED_URLS = [
  "https://nfs.faireconomy" + ".media/ff_calendar_thisweek.json",
  "https://cdn-nfs.faireconomy" + ".media/ff_calendar_thisweek.json",
];

export async function GET() {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    try {
      const sbRes = await fetch(
        `${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=eq.NEWS_GUARD_STATE&select=display_name`,
        {
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          },
          cache: "no-store",
        }
      );
      if (sbRes.ok) {
        const rows = await sbRes.json();
        if (Array.isArray(rows) && rows[0]?.display_name) {
          return NextResponse.json(JSON.parse(rows[0].display_name));
        }
      }
    } catch {
      // fall back to direct feed
    }
  }

  const now = new Date();
  for (const url of FEED_URLS) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          return NextResponse.json({
            evaluated_at_utc: now.toISOString(),
            feed_status: "LIVE_SYNCED",
            feed_healthy: true,
            in_blackout: false,
            entry_blocked: false,
            reason: "CLEAR",
            next_event: null,
            upcoming_events: [],
          });
        }
      }
    } catch {
      // try next mirror
    }
  }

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
