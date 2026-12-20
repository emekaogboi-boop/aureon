import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export async function GET() {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    try {
      const sbRes = await fetch(
        `${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=eq.SETUP_RADAR_STATE&select=display_name,updated_at_utc`,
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
          const parsed = JSON.parse(rows[0].display_name);
          return NextResponse.json({
            status: "LIVE_SYNCED",
            updated_utc: parsed.updated_utc ?? rows[0].updated_at_utc,
            symbols: parsed.symbols ?? {},
          });
        }
      }
    } catch {
      // fall through to standby state
    }
  }

  return NextResponse.json({
    status: "AWAITING_MT5_RADAR",
    updated_utc: new Date().toISOString(),
    symbols: {},
  });
}
