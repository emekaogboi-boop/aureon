import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

const DEFAULT_PROFILES = [
  {
    id: "exness_demo_primary",
    label: "Exness Demo Primary",
    category: "PERSONAL_DEMO",
    mt5_login: 486499678,
    mt5_server: "Exness-MT5Trial10",
    risk_basis: "EQUITY",
    risk_pct: 1.0,
    daily_loss_pct: 10.0,
    max_dd_pct: 0.0,
    dd_mode: "STATIC",
  },
  {
    id: "prop_eval_100k",
    label: "Prop Evaluation 100K",
    category: "PROP_EVALUATION",
    mt5_login: 0,
    mt5_server: "",
    risk_basis: "INITIAL_BALANCE",
    risk_pct: 0.5,
    daily_loss_pct: 4.0,
    max_dd_pct: 8.0,
    dd_mode: "TRAILING_HWM",
  },
  {
    id: "prop_funded_100k",
    label: "Prop Funded 100K",
    category: "PROP_FUNDED",
    mt5_login: 0,
    mt5_server: "",
    risk_basis: "INITIAL_BALANCE",
    risk_pct: 0.5,
    daily_loss_pct: 4.0,
    max_dd_pct: 8.0,
    dd_mode: "EOD_TRAILING",
  },
];

function sbHeaders(prefer = "return=minimal") {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
    Prefer: prefer,
  };
}

export async function GET() {
  let state = { active_profile_id: "exness_demo_primary", profiles: DEFAULT_PROFILES };
  let verify = null;
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    try {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=in.(ACCOUNT_MANAGER_STATE,ACCOUNT_VERIFY_STATE)&select=strategy_id,display_name`,
        { headers: sbHeaders(), cache: "no-store" }
      );
      if (res.ok) {
        const rows = await res.json();
        for (const r of rows) {
          if (r.strategy_id === "ACCOUNT_MANAGER_STATE" && r.display_name) state = JSON.parse(r.display_name);
          if (r.strategy_id === "ACCOUNT_VERIFY_STATE" && r.display_name) verify = JSON.parse(r.display_name);
        }
      }
    } catch {
      // fall back to default state
    }
  }
  return NextResponse.json({ ...state, verify });
}

export async function POST(req: Request) {
  const body = await req.json();
  if (body?.new_profile?.category === "PERSONAL_LIVE" || body?.category === "PERSONAL_LIVE") {
    return NextResponse.json({ error: "PERSONAL_LIVE is locked while Two-Key Demo Gate is active." }, { status: 403 });
  }
  const nextState = {
    active_profile_id: String(body.active_profile_id ?? "exness_demo_primary"),
    profiles: Array.isArray(body.profiles) && body.profiles.length > 0 ? body.profiles : DEFAULT_PROFILES,
  };
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    const now = new Date().toISOString();
    await fetch(`${SUPABASE_URL}/rest/v1/bot_status?id=eq.aureon_xauusd_primary`, {
      method: "PATCH",
      headers: sbHeaders(),
      body: JSON.stringify({ algo_enabled: false }),
    });
    await fetch(`${SUPABASE_URL}/rest/v1/strategy_controls?on_conflict=strategy_id`, {
      method: "POST",
      headers: sbHeaders("resolution=merge-duplicates,return=minimal"),
      body: JSON.stringify([{
        strategy_id: "ACCOUNT_MANAGER_STATE",
        display_name: JSON.stringify(nextState),
        enabled: true,
        risk_per_trade_pct: 0.0,
        max_trades_per_day: 0,
        max_spread_points: 0,
        updated_at_utc: now,
      }]),
    });
  }
  return NextResponse.json({ ok: true, disarmed_on_switch: true, ...nextState });
}
