export type Phase12Strategy = "nq_noise_band" | "nq_volatility_breakout" | "gold_session_momentum" | "gold_daily_breakout" | "gold_asia_breakout" | "gold_h1_trend" | "gc_session_momentum" | "gc_daily_breakout" | "gc_asia_breakout" | "gc_h1_trend";
export type BacktestParameters = {
  strategy?: Phase12Strategy | "orb_fib" | "orb_fib_original" | "orb_breakout" | "orb_retest" | "choch_fvg"; risk_usd?: number; confirmation_minutes?: number; fib_percent?: number;
  breakout_buffer_points?: number; htf_minutes?: number; motivation_percent?: number; entry_percent?: number;
  atr_period?: number; threshold?: number; stop_multiple?: number; lookback?: number; range_minutes?: number; fast_period?: number; entry_start?: number;
  stop_buffer_points?: number; entry_cutoff?: number; session_exit?: number;
  start_date: string; end_date: string; orb_minutes: 5 | 15 | 30; method: "A" | "B";
  starting_balance: number; risk_percent: number; reward_risk: number; commission_percent: number;
  slippage_points: number; sizing: "fractional" | "whole" | "mnq_proxy" | "gold_ounces" | "gc_whole" | "mgc_proxy"; dataset: "strict" | "full";
};
export type BacktestStatus = "QUEUED" | "RUNNING" | "CANCEL_REQUESTED" | "COMPLETED" | "FAILED" | "CANCELLED" | "TIMED_OUT";
export type BacktestJob = {
  id: string; status: BacktestStatus; parameters: BacktestParameters; progress_completed: number;
  progress_total: number | null; timeout_seconds: number; error_code: string | null; error_message: string | null;
  created_at_utc: string; started_at_utc: string | null; cancel_requested_at_utc: string | null;
  finished_at_utc: string | null;
};
export type BacktestOverview = {
  limits: { max_active: number; max_submissions_per_hour: number; max_saved: number; timeout_seconds: number };
  usage: { active: number; submissions_last_hour: number; saved: number };
  worker: { online: boolean; coverage_start: string | null; coverage_end: string | null; engine?: string | null; gold_coverage_start?: string | null; gold_coverage_end?: string | null; gc_coverage_start?: string | null; gc_coverage_end?: string | null };
};
export type BacktestMetrics = Record<string, number | string | null | unknown[]>;
export type BacktestCurvePoint = { session: string; equity: number; drawdown_percent: number };
export type BacktestPeriod = {
  period: string; sessions: number; trades: number; wins: number; losses: number; net_pnl: number;
  period_return_percent: number | null; max_period_daily_close_drawdown_percent: number | null;
  win_rate_percent: number | null; profit_factor: number | null; ending_equity: number;
};
export type BacktestResult = {
  job_id: string; trade_count: number; created_at_utc: string;
  summary: {
    metrics: BacktestMetrics; parameters: BacktestParameters; assumptions?: string[];
    dataset_provenance?: Record<string, string>; baseline_verification?: { status: string };
  };
  equity_curve: BacktestCurvePoint[]; monthly: BacktestPeriod[]; yearly: BacktestPeriod[];
};
export type BacktestTrade = {
  seq: number; session: string; symbol: string; side: string; entry_time_utc: string; exit_time_utc: string;
  entry_price: number; exit_price: number; stop: number; target: number; quantity: number; net_pnl: number;
  exit_reason: string;
};
export const fibEngine: string;
export const originalFibEngine: string;
export const mnqProxyEngine: string;
export const structureEngine: string;
export const researchDefaults: Readonly<Record<"orb_breakout" | "orb_retest" | "choch_fvg", Readonly<Partial<BacktestParameters>>>>;
export const originalFibDefaults: Readonly<Partial<BacktestParameters>>;
export const fibDefaults: Readonly<Pick<BacktestParameters, "strategy" | "orb_minutes" | "method" | "reward_risk" | "confirmation_minutes" | "fib_percent" | "stop_buffer_points" | "entry_cutoff" | "session_exit">>;
export const backtestDefaults: Readonly<BacktestParameters>;
export const activeStatuses: readonly BacktestStatus[];
export const exportFiles: readonly string[];
export function validateBacktestParameters(input: unknown): { ok: true; value: BacktestParameters } | { ok: false; error: string };
export function toCsv(rows: Record<string, unknown>[]): string;
export function summaryRow(summary: unknown): Record<string, unknown>;

export const phase12Engine: string;
export const phase13Engine: string;
export function isGcStrategy(s: unknown): boolean;
export const phase12Labels: Readonly<Record<Phase12Strategy,string>>;
export const phase12Defaults: Readonly<Record<Phase12Strategy,Readonly<Partial<BacktestParameters>>>>;
export function isGoldStrategy(s: unknown): boolean;
