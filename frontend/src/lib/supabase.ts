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
  spread_points: number | null;
  open_positions: number;
  active_strategy: string;
  last_heartbeat_utc: string;
  risk_profile?: "PERSONAL_DEMO" | "PERSONAL_LIVE" | "PROP_FIRM";
  profile_id?: string;
  daily_loss_limit_pct?: number;
  max_dd_limit_pct?: number;
  open_risk_pct?: number | null;
  gate_state?: GateState;
  emergency_stop?: boolean;
}

export interface StrategyControlRow {
  profile_id: string;
  strategy_id: string;
  display_name: string;
  enabled: boolean;
  risk_per_trade_pct: number;
  daily_loss_pct?: number;
  risk_config_revision?: number;
  max_trades_per_day: number;
  max_spread_points: number;
  updated_at_utc: string;
}

export interface TradeJournalRow {
  profile_id: string;
  id: string;
  ticket: number | string | null;
  strategy_id: string;
  symbol: string;
  execution_mode: string;
  direction: "LONG" | "SHORT";
  lots: number;
  entry_price: number;
  stop_loss: number | null;
  take_profit: number | null;
  exit_price: number | null;
  pnl: number;
  pnl_r: number | null;
  breakeven_armed: boolean;
  status: "OPEN" | "CLOSED";
  opened_at_utc: string;
  closed_at_utc: string | null;
}

export interface AccountProfile {
  id: string;
  label: string;
  category: "PERSONAL_DEMO" | "PERSONAL_LIVE" | "PROP_EVALUATION" | "PROP_FUNDED";
  mt5_login: number;
  mt5_server: string;
  risk_basis: string;
  risk_pct: number;
  daily_loss_pct: number;
  max_dd_pct: number;
  dd_mode: string;
  entry_release_enabled: boolean;
  v3_runtime?:boolean;
  planned_account_size?: number | null;
  risk_config_revision?: number;
}

export function selectedProfileId(): string {
  return typeof window === "undefined" ? "" : window.sessionStorage.getItem("aureon_selected_profile_id") ?? "";
}

export async function secureFetch(path: string, options: RequestInit = {}) {
  const response = await fetch(path, { ...options, cache: "no-store", credentials: "same-origin" });
  if (response.status === 401 && typeof window !== "undefined") {
    window.dispatchEvent(new Event("aureon-session-expired"));
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error ?? "Secure request failed");
  }
  return response.json();
}

export function profileQuery(profileId = selectedProfileId()): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(profileId)) throw new Error("Select an account first");
  return "?profile_id=" + encodeURIComponent(profileId);
}

export async function fetchBotTelemetry(profileId = selectedProfileId()): Promise<{
  status: BotStatusRow | null;
  controls: StrategyControlRow[];
  trades: TradeJournalRow[];
  account: AccountProfile;
  source: "supabase";
  trades_source: "broker_journal" | "legacy_archive";
  master_requested: boolean;
  validation_lock?: boolean;
  runtime_revision?:number;
  configured_rules_count?:number|null;
}> {
  return secureFetch("/api/telemetry" + profileQuery(profileId));
}

async function command(action: string, enabled: boolean, profileId: string, strategyId?: string) {
  await secureFetch("/api/commands", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, enabled, profile_id: profileId, strategy_id: strategyId }),
  });
}
export async function updateStrategyEnabled(strategyId: string, enabled: boolean, profileId = selectedProfileId()) {
  await command("strategy", enabled, profileId, strategyId);
}
export async function updateMasterAlgoEnabled(enabled: boolean, profileId = selectedProfileId()) {
  await command("master", enabled, profileId);
}
export async function triggerEmergencyStop(profileId = selectedProfileId()) {
  // One atomic per-account master halt; does not mutate other accounts or claim a broker close.
  await command("master", false, profileId);
}

