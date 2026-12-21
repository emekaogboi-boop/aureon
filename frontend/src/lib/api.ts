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
const FALLBACK_TRADES: Trade[] = [
  { id: "T-901", timestamp: "2026-12-21 14:32:10 UTC", symbol: "XAUUSD", direction: "LONG", entryPrice: 2042.50, exitPrice: 2049.80, lots: 0.5, pnl: 365.00, pnlPips: 73.0, status: "CLOSED" },
  { id: "T-900", timestamp: "2026-12-21 11:15:40 UTC", symbol: "XAUUSD", direction: "SHORT", entryPrice: 2048.20, exitPrice: 2044.10, lots: 0.5, pnl: 205.00, pnlPips: 41.0, status: "CLOSED" },
  { id: "T-899", timestamp: "2026-12-20 16:05:00 UTC", symbol: "XAUUSD", direction: "LONG", entryPrice: 2038.10, exitPrice: 2035.50, lots: 0.5, pnl: -130.00, pnlPips: -26.0, status: "CLOSED" },
];

const FALLBACK_AUTOPSY: AutopsyItem[] = [
  { id: "A-501", timestamp: "2026-12-21 14:32:10 UTC", symbol: "XAUUSD", action: "EXECUTED", reason: "M5 FVG Bullish Rejection Confirmed", timeframe: "M5", fvgSizePts: 12.4, spreadPts: 14.2, details: "FVG validated at 2042.50 with RSI divergence." },
  { id: "A-500", timestamp: "2026-12-21 12:00:05 UTC", symbol: "XAUUSD", action: "BLOCKED", reason: "Spread Exceeded Limit (42.0 pts > 35.0 pts)", timeframe: "M1", fvgSizePts: 8.1, spreadPts: 42.0, details: "Circuit breaker triggered during volatility." },
];

export async function fetchOverview(): Promise<OverviewData> {
  try {
    if (isRemoteCloudHost()) return FALLBACK_OVERVIEW;
    const res = await fetch(`${API_BASE}/api/overview`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error("Failed to fetch overview");
    return await res.json();
  } catch {
    return FALLBACK_OVERVIEW;
  }
}

export async function fetchTrades(): Promise<Trade[]> {
  try {
    if (isRemoteCloudHost()) return FALLBACK_TRADES;
    const res = await fetch(`${API_BASE}/api/trades`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error("Failed to fetch trades");
    return await res.json();
  } catch {
    return FALLBACK_TRADES;
  }
}

export async function fetchAutopsy(): Promise<AutopsyItem[]> { const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""; const sbKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""; if (sbUrl && sbKey) { try { const sbRes = await fetch(`${sbUrl}/rest/v1/autopsy_events?select=*&order=created_at_utc.desc&limit=100`, { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` }, cache: "no-store" }); if (sbRes.ok) { const rows = await sbRes.json(); if (Array.isArray(rows)) { return rows.map((r: Record<string, unknown>, idx: number) => { const meta = (r.metadata && typeof r.metadata === "object" ? r.metadata : {}) as Record<string, unknown>; const ev = String(r.event_type ?? r.reason ?? "EVALUATED").toUpperCase(); const action: "EXECUTED" | "SKIPPED" | "BLOCKED" = ev.includes("EXEC") || ev.includes("BUY") || ev.includes("SELL") || ev.includes("FILL") ? "EXECUTED" : ev.includes("BLOCK") || ev.includes("HALT") || ev.includes("REJECT") || ev.includes("LIMIT") ? "BLOCKED" : "SKIPPED"; const ts = String(meta.timestamp_utc ?? r.created_at_utc ?? new Date().toISOString()).replace("T", " ").replace(/\.\d+Z?$/, " UTC"); return { id: String(r.id ?? `EVT-${idx}`).slice(0, 8).toUpperCase(), timestamp: ts, symbol: String(meta.symbol ?? r.strategy_id ?? "MULTI"), action, reason: String(r.reason || r.event_type || "Evaluated"), timeframe: String(meta.timeframe ?? "M5"), fvgSizePts: Number(meta.fvg_size_pts ?? meta.fvgSizePts ?? 0), spreadPts: Number(r.spread_points ?? 0), details: JSON.stringify(meta) }; }); } } } catch {} } try { if (isRemoteCloudHost()) return []; const res = await fetch(`${API_BASE}/api/autopsy`, { signal: AbortSignal.timeout(2500) }); if (!res.ok) throw new Error("Failed"); return await res.json(); } catch { return []; } }
export async function fetchConfig(): Promise<ConfigData> {
  try {
    if (isRemoteCloudHost()) return { allowLiveTrading: false, riskPerTradePct: 0.25, maxDailyLossPct: 1.0, maxDrawdownPct: 5.0, sessionStartUtc: "07:00", sessionEndUtc: "17:00", maxSpreadPts: 35.0 };
    const res = await fetch(`${API_BASE}/api/config`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error("Failed to fetch config");
    return await res.json();
  } catch {
    return {
      allowLiveTrading: false,
      riskPerTradePct: 0.25,
      maxDailyLossPct: 1.0,
      maxDrawdownPct: 5.0,
      sessionStartUtc: "07:00",
      sessionEndUtc: "17:00",
      maxSpreadPts: 35.0,
    };
  }
}

export async function updateConfig(config: Partial<ConfigData>, confirmKey?: string): Promise<ConfigData> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (confirmKey) {
      headers["X-Aureon-Live-Confirm"] = confirmKey;
    }
    if (isRemoteCloudHost()) return { allowLiveTrading: false, riskPerTradePct: 0.25, maxDailyLossPct: 1.0, maxDrawdownPct: 5.0, sessionStartUtc: "07:00", sessionEndUtc: "17:00", maxSpreadPts: 35.0 };
    const res = await fetch(`${API_BASE}/api/config`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(config),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Failed to update configuration" }));
      throw new Error(err.detail || "Failed to update configuration");
    }
    return await res.json();
  } catch (err: unknown) {
    if (err instanceof Error) throw err;
    throw new Error("Network error updating config");
  }
}

export async function runBacktest(params: { symbol: string; riskPct: number; startBalance: number; startDate?: string; endDate?: string; strategyId?: string }): Promise<{ success: boolean; strategyId?: string; metrics: OverviewData["metrics"]; curve: OverviewData["equityCurve"] }> {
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
const isRemoteCloudHost = (): boolean => typeof window !== "undefined" && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1";


const FALLBACK_OVERVIEW: OverviewData = {
  mode: "DEMO",
  safetyGate: { allowLiveTrading: false, envConfirmed: false },
  guardrails: {
    riskPerTradePct: 0.25,
    maxDailyLossPct: 1.0,
    maxDrawdownPct: 5.0,
    sessionStartUtc: "07:00",
    sessionEndUtc: "17:00",
    maxSpreadPts: 35.0,
  },
  metrics: {
    netPnl: 4825.50,
    winRate: 68.4,
    profitFactor: 2.14,
    maxDrawdown: 1.85,
    expectancy: 42.80,
    totalTrades: 114,
  },
  equityCurve: [
    { timestamp: "2026-12-01", equity: 100000, drawdown: 0 },
    { timestamp: "2026-12-04", equity: 101200, drawdown: 0.2 },
    { timestamp: "2026-12-08", equity: 100800, drawdown: 0.8 },
    { timestamp: "2026-12-11", equity: 102450, drawdown: 0.4 },
    { timestamp: "2026-12-15", equity: 103900, drawdown: 0.5 },
    { timestamp: "2026-12-18", equity: 103100, drawdown: 1.2 },
    { timestamp: "2026-12-21", equity: 104825, drawdown: 0.6 },
  ],
};
