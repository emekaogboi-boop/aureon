export type GateState =
  | "ARMED"
  | "PAUSED"
  | "EMERGENCY_STOP"
  | "DAILY_LOSS_HALT"
  | "MAX_DD_HALT"
  | "STALE_FEED";

export interface BotStatusRow {
  id: string;
  symbol: string;
  account_login: number;
  execution_mode: "BACKTEST" | "DEMO" | "LIVE";
  algo_enabled: boolean;
  balance: number;
  equity: number;
  daily_pnl: number;
  daily_pnl_pct: number;
  drawdown_pct: number;
  spread_points: number;
  open_positions: number;
  active_strategy: string;
  last_heartbeat_utc: string;
  risk_profile?: "PERSONAL_LIVE" | "PROP_FIRM";
  daily_loss_limit_pct?: number;
  max_dd_limit_pct?: number;
  open_risk_pct?: number;
  gate_state?: GateState;
  emergency_stop?: boolean;
}

export interface StrategyControlRow {
  strategy_id: string;
  display_name: string;
  enabled: boolean;
  risk_per_trade_pct: number;
  max_trades_per_day: number;
  max_spread_points: number;
  updated_at_utc: string;
}

export interface TradeJournalRow {
  id: string;
  ticket: number | null;
  strategy_id: string;
  symbol: string;
  execution_mode: string;
  direction: "LONG" | "SHORT";
  lots: number;
  entry_price: number;
  stop_loss: number;
  take_profit: number;
  exit_price: number | null;
  pnl: number;
  pnl_r: number;
  breakeven_armed: boolean;
  status: "OPEN" | "CLOSED";
  opened_at_utc: string;
  closed_at_utc: string | null;
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const LOCAL_API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function supabaseHeaders(): Record<string, string> {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
}

export async function fetchBotTelemetry(profileId = "exness_demo_primary"): Promise<{
  status: BotStatusRow;
  controls: StrategyControlRow[];
  trades: TradeJournalRow[];
  source: "supabase" | "local";
}> {
  const rowId = `aureon_profile_${profileId}`;
  if (isSupabaseConfigured) {
    const [statusRes, controlsRes, tradesRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/bot_status?id=in.(${encodeURIComponent(rowId)},aureon_xauusd_primary)&select=*`, {
        headers: supabaseHeaders(),
        cache: "no-store",
      }),
      fetch(`${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=like.STRAT_*&select=*&order=strategy_id.asc`, {
        headers: supabaseHeaders(),
        cache: "no-store",
      }),
      fetch(`${SUPABASE_URL}/rest/v1/trades?select=*&order=opened_at_utc.desc&limit=25`, {
        headers: supabaseHeaders(),
        cache: "no-store",
      }),
    ]);

    if (!statusRes.ok || !controlsRes.ok || !tradesRes.ok) {
      throw new Error("Failed to load telemetry from Supabase REST API");
    }

    const statusRows: BotStatusRow[] = await statusRes.json();
    const exactRow = statusRows.find((r) => r.id === rowId);
    const chosenRow = exactRow ?? (profileId === "exness_demo_primary" ? statusRows[0] : undefined);
    const controls: StrategyControlRow[] = await controlsRes.json();
    const trades: TradeJournalRow[] = await tradesRes.json();

    return {
      status: chosenRow ?? {
        id: rowId,
        symbol: "XAUUSDm",
        account_login: 486499678,
        execution_mode: "DEMO",
        algo_enabled: false,
        balance: 1000,
        equity: 1000,
        daily_pnl: 0,
        daily_pnl_pct: 0,
        drawdown_pct: 0,
        spread_points: 0,
        open_positions: 0,
        active_strategy: "PORTFOLIO_ALL",
        last_heartbeat_utc: new Date().toISOString(),
        risk_profile: "PERSONAL_LIVE",
        daily_loss_limit_pct: 10.0,
        max_dd_limit_pct: 0,
        open_risk_pct: 0,
      },
      controls,
      trades,
      source: "supabase",
    };
  }

  const [cfgRes, trdRes] = await Promise.all([
    fetch(`${LOCAL_API_URL}/api/config`, { cache: "no-store" }),
    fetch(`${LOCAL_API_URL}/api/trades`, { cache: "no-store" }),
  ]);
  const cfg = cfgRes.ok ? await cfgRes.json() : {};
  const rawTrades = trdRes.ok ? await trdRes.json() : [];

  return {
    status: {
      id: "aureon_xauusd_primary",
      symbol: cfg.symbol ?? "XAUUSDm",
      account_login: 486499678,
      execution_mode: cfg.execution_mode ?? "DEMO",
      algo_enabled: false,
      balance: 1000,
      equity: 1000,
      daily_pnl: 0,
      daily_pnl_pct: 0,
      drawdown_pct: 0,
      spread_points: 320,
      open_positions: 0,
      active_strategy: "PORTFOLIO_ALL",
      last_heartbeat_utc: new Date().toISOString(),
      risk_profile: "PERSONAL_LIVE",
      daily_loss_limit_pct: 10.0,
      max_dd_limit_pct: 0,
      open_risk_pct: 0,
    },
    controls: [
      {
        strategy_id: "STRAT_01_LIQUIDITY_CHOCH_FVG",
        display_name: "STRAT 01 ? Liquidity CHoCH + FVG",
        enabled: true,
        risk_per_trade_pct: 1.0,
        max_trades_per_day: 5,
        max_spread_points: 500,
        updated_at_utc: new Date().toISOString(),
      },
      {
        strategy_id: "STRAT_02_BREAK_RETEST",
        display_name: "STRAT 02 ? Structure Break & Retest",
        enabled: true,
        risk_per_trade_pct: 1.0,
        max_trades_per_day: 3,
        max_spread_points: 350,
        updated_at_utc: new Date().toISOString(),
      },
      {
        strategy_id: "STRAT_03_BREAKER_BLOCK",
        display_name: "STRAT 03 ? Failed OB Breaker Block",
        enabled: true,
        risk_per_trade_pct: 1.0,
        max_trades_per_day: 3,
        max_spread_points: 350,
        updated_at_utc: new Date().toISOString(),
      },
    ],
    trades: (Array.isArray(rawTrades) ? rawTrades : []).map((t: Record<string, unknown>, idx: number) => ({
      id: String(t.trade_id ?? idx),
      ticket: null,
      strategy_id: String(t.strategy_id ?? "STRAT_01_LIQUIDITY_CHOCH_FVG"),
      symbol: "XAUUSDm",
      execution_mode: String(t.execution_mode ?? "DEMO"),
      direction: String(t.direction ?? "BUY").toUpperCase() === "SELL" ? "SHORT" : "LONG",
      lots: Number(t.position_size ?? 0.1),
      entry_price: Number(t.entry_price ?? 0),
      stop_loss: Number(t.stop_loss ?? 0),
      take_profit: Number(t.take_profit ?? 0),
      exit_price: t.exit_price != null ? Number(t.exit_price) : null,
      pnl: Number(t.pnl ?? 0),
      pnl_r: Number(t.pnl_r ?? 0),
      breakeven_armed: false,
      status: "CLOSED",
      opened_at_utc: String(t.entry_time_utc ?? new Date().toISOString()),
      closed_at_utc: t.exit_time_utc ? String(t.exit_time_utc) : null,
    })),
    source: "local",
  };
}

export async function updateStrategyEnabled(strategyId: string, enabled: boolean): Promise<void> {
  if (!isSupabaseConfigured) return;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=eq.${encodeURIComponent(strategyId)}`,
    {
      method: "PATCH",
      headers: supabaseHeaders(),
      body: JSON.stringify({ enabled, updated_at_utc: new Date().toISOString() }),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to update ${strategyId}`);
  }
}

export async function updateMasterAlgoEnabled(algoEnabled: boolean, profileId = "exness_demo_primary"): Promise<void> {
  if (!isSupabaseConfigured) return;
  const targetIds = profileId === "exness_demo_primary"
    ? `(${encodeURIComponent(`aureon_profile_${profileId}`)},aureon_xauusd_primary)`
    : `(${encodeURIComponent(`aureon_profile_${profileId}`)})`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/bot_status?id=in.${targetIds}`, {
    method: "PATCH",
    headers: supabaseHeaders(),
    body: JSON.stringify({ algo_enabled: algoEnabled, gate_state: algoEnabled ? "ARMED" : "PAUSED" }),
  });
  if (!res.ok) {
    throw new Error("Failed to update master algo state");
  }
}

export async function triggerEmergencyStop(profileId = "exness_demo_primary"): Promise<void> {
  if (!isSupabaseConfigured) return;
  const now = new Date().toISOString();
  const targetIds = profileId === "exness_demo_primary"
    ? `(${encodeURIComponent(`aureon_profile_${profileId}`)},aureon_xauusd_primary)`
    : `(${encodeURIComponent(`aureon_profile_${profileId}`)})`;
  const [statusRes, stratRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/bot_status?id=in.${targetIds}`, {
      method: "PATCH",
      headers: supabaseHeaders(),
      body: JSON.stringify({ algo_enabled: false }),
    }),
    fetch(`${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=neq.NONE`, {
      method: "PATCH",
      headers: supabaseHeaders(),
      body: JSON.stringify({ enabled: false, updated_at_utc: now }),
    }),
  ]);
  if (!statusRes.ok || !stratRes.ok) {
    throw new Error("Emergency stop sync failed");
  }
}

export async function applyRiskProfile(profile: "PERSONAL_LIVE" | "PROP_FIRM"): Promise<void> {
  if (!isSupabaseConfigured) return;
  const risk = profile === "PROP_FIRM" ? 0.5 : 1.0;
  const now = new Date().toISOString();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/strategy_controls?strategy_id=neq.NONE`, {
    method: "PATCH",
    headers: supabaseHeaders(),
    body: JSON.stringify({ risk_per_trade_pct: risk, updated_at_utc: now }),
  });
  if (!res.ok) {
    throw new Error(`Failed to apply ${profile} risk profile`);
  }
}

