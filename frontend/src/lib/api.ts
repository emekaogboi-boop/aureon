import { profileQuery, secureFetch } from "@/src/lib/supabase";
export interface OverviewData {
  mode: "BACKTEST" | "DEMO" | "LIVE";
  safetyGate: {
    allowLiveTrading: boolean;
    envConfirmed: boolean;
  };
  guardrails: {
    riskPerTradePct: number;
    maxDailyLossPct: number;
    maxDrawdownPct: number;
    sessionStartUtc: string;
    sessionEndUtc: string;
    maxSpreadPts: number;
  };
  metrics: {
    netPnl: number;
    winRate: number;
    profitFactor: number;
    maxDrawdown: number;
    expectancy: number;
    totalTrades: number;
  };
  equityCurve: { timestamp: string; equity: number; drawdown: number }[];
}

export interface Trade {
  id: string;
  timestamp: string;
  symbol: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  exitPrice: number;
  lots: number;
  pnl: number;
  pnlPips: number;
  status: "CLOSED" | "OPEN";
}
export async function fetchAutopsy(): Promise<AutopsyItem[]> {
  const rows = await secureFetch("/api/autopsy" + profileQuery());
  return rows.map((r: Record<string, unknown>) => {
    const meta = (r.metadata && typeof r.metadata === "object" ? r.metadata : {}) as Record<string, unknown>;
    const event = String(r.event_type ?? "").toLowerCase();
    const action: AutopsyItem["action"] = event === "entry_filled" ? "EXECUTED" :
      /block|halt|reject|limit|not_confirmed/.test(event) ? "BLOCKED" : "SKIPPED";
    return {
      id: String(r.id).slice(0, 8).toUpperCase(), timestamp: String(r.created_at_utc ?? ""),
      symbol: String(meta.symbol ?? "MULTI"), action, reason: String(r.reason || r.event_type || "Evaluated"),
      timeframe: String(meta.timeframe ?? "—"), fvgSizePts: Number(meta.fvg_size_pts ?? 0),
      spreadPts: Number(r.spread_points ?? 0), details: JSON.stringify(meta),
    };
  });
}

export async function runBacktest(params: { symbol: string; riskPct: number; startBalance: number; startDate?: string; endDate?: string; strategyId?: string }): Promise<{ success: boolean; strategyId?: string; metrics: OverviewData["metrics"]; curve: OverviewData["equityCurve"] }> {
  if (typeof window === "undefined" || !["localhost", "127.0.0.1"].includes(window.location.hostname)) throw new Error("Backtests currently require the local development backend.");
  const res = await fetch(`${API_BASE}/api/backtest/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(60000),
  });
  
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Backtest execution failed" }));
    throw new Error(error.detail || `HTTP ${res.status}: Backtest failed`);
  }
  
  return await res.json();
}

export interface AutopsyItem {
  id: string;
  timestamp: string;
  symbol: string;
  action: "EXECUTED" | "SKIPPED" | "BLOCKED";
  reason: string;
  timeframe: string;
  fvgSizePts: number;
  spreadPts: number;
  details: string;
}

export interface ConfigData {
  allowLiveTrading: boolean;
  riskPerTradePct: number;
  maxDailyLossPct: number;
  maxDrawdownPct: number;
  sessionStartUtc: string;
  sessionEndUtc: string;
  maxSpreadPts: number;
}

const API_BASE = "http://localhost:8000";
