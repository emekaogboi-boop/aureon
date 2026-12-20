import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const profileId = (searchParams.get("profile_id") ?? "exness_demo_primary").trim() || "exness_demo_primary";
  const targetId = `SETUP_RADAR_STATE_${profileId}`;

  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    try {
      const sbRes = await fetch(
        `${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=in.(${encodeURIComponent(targetId)},SETUP_RADAR_STATE)&select=strategy_id,display_name,updated_at_utc`,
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
        if (Array.isArray(rows) && rows.length > 0) {
          const exact = rows.find((r) => r.strategy_id === targetId);
          const chosen = exact ?? (profileId === "exness_demo_primary" ? rows[0] : null);
          if (chosen?.display_name) {
            const parsed = JSON.parse(chosen.display_name);
            return NextResponse.json({
              status: "LIVE_SYNCED",
              profile_id: profileId,
              updated_utc: parsed.updated_utc ?? chosen.updated_at_utc,
              symbols: Object.fromEntries(Object.entries(parsed.symbols ?? {}).filter(([k]) => k !== "USTEC_x100m")),
            });
          }
        }
      }
    } catch {
      // fall through to standby state
    }
  }

  return NextResponse.json({
    status: "AWAITING_MT5_RADAR",
    profile_id: profileId,
    updated_utc: new Date().toISOString(),
    symbols: {},
  });
}
