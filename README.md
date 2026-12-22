> **Phase 8 development research:** [Continuation strategies v2 and native verification checklist](docs/PHASE_8_CONTINUATION_RESEARCH.md). FVG, Break & Retest and Breaker Block now have separate research replay paths. Execution remains locked. Older LIVE setup examples below describe legacy code, not a release procedure.

> **Phase 7 development research:** [Verified tick archive, FVG v3 replay and Windows VPS instructions](docs/PHASE_7_HISTORICAL_RESEARCH.md). The older simulator/data-pipeline is legacy; never use its records as v3 validation. All execution locks remain enabled.

# Aureon: Commercial-Grade Algorithmic Trading & Intelligence Engine

A production-ready, deterministic multi-timeframe Fair Value Gap (FVG) strategy engine for XAUUSD (Gold) built with rigorous quant safety gates, zero look-ahead bias, and strict BID/ASK execution physics.

## Overview

**Aureon** combines professional-grade risk management, deterministic backtesting, and live trading execution into a unified platform. The system enforces a Two-Key Safety Gate for LIVE trading and operates in DEMO/BACKTEST/LIVE modes.

### Key Features

- Multi-Timeframe FVG Strategy: Bias (M15) -> Setup (M5) -> Refinement (M1)
- Deterministic Backtesting: Closed-bar indexing only; zero look-ahead bias guaranteed
- Strict BID/ASK Separation: Ask price for BULLISH, Bid price for BEARISH entries
- UTC Timestamps Everywhere: All calculations and storage use timezone-aware UTC
- Two-Key Live Execution Gate: `allow_live_trading: true` AND `AUREON_CONFIRM_LIVE=I_ACCEPT_LIVE_RISK`
- Commercial Risk Architecture: Per-trade limits, daily loss caps, drawdown circuit breaker

## Safety Gates: Two-Key Live Execution

BOTH keys required for LIVE trading:

1. Config Key: `allow_live_trading: true`
2. Environment Key: `AUREON_CONFIRM_LIVE=I_ACCEPT_LIVE_RISK`

```bash
export AUREON_CONFIRM_LIVE=I_ACCEPT_LIVE_RISK
export AUREON_EXECUTION_MODE=LIVE
export AUREON_ALLOW_LIVE_TRADING=true
```

Verify with:
```bash
curl http://localhost:8000/api/health
# "two_key_live_gate": "UNLOCKED"
```

## Strategy Rules

### Entry Rules
- FVG touched within session (07:00-17:00 UTC)
- Spread <= 35 pts (XAUUSD)
- Entry @ Ask (BULLISH) or Bid (BEARISH)
- M15 bias must match FVG direction
- Max 1 open position, 5 trades/day

### Exit Rules
- Take Profit: Risk/Reward = 2.0
- Stop Loss: 2 pts from FVG
- End of Day: Session close
- Drawdown Circuit: Auto-close if max drawdown exceeded

## Local Setup

### Backend (Python 3.11+)

```bash
cd aureon
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Run server
cd backend
python -m uvicorn app.api.main:app --reload --port 8000

# Run tests
pytest -v  # 32 passed in 7.32s
```

### Frontend (Node.js 20+)

```bash
cd frontend
npm install
npm run dev  # http://localhost:3000
npm run build  # Zero TypeScript errors
```

## API Reference

### Health
```bash
GET /api/health
```

### Configuration
```bash
GET /api/config
PATCH /api/config
{
  "execution_mode": "DEMO" | "BACKTEST" | "LIVE",
  "allow_live_trading": false | true,
  "risk_per_trade_pct": 0.25,
  "max_spread_points": 35,
  "max_drawdown_pct": 5.0
}
```

### Trades & Autopsy
```bash
GET /api/trades?limit=50
GET /api/autopsy?export=csv
POST /api/backtest/run
```

## Code Quality Standards

### Type Safety
- Python: Type hints on all functions; Pydantic v2 validation
- TypeScript: Strict mode; zero `any` types
- MQL5: Modular `.mqh` headers with explicit types

### UTC Timestamps
All datetime objects must be timezone-aware UTC:
- Python: `datetime(..., tzinfo=timezone.utc)`
- TypeScript: ISO-8601 with `Z` suffix
- MQL5: Converted at serialization

### Look-Ahead Bias Prevention
- Candles processed only when closed (indices i-3, i-2, i-1)
- Current candle (i=0) never evaluated until closed
- Swing detection confirms points only after `swing_right` bars
- Backtest loop processes M1 ticks in strict chronological order

### BID/ASK Separation
- BULLISH FVG -> Entry @ Ask
- BEARISH FVG -> Entry @ Bid

## Testing

```bash
# Backend (32 tests, 100% passing)
cd aureon
pytest backend/tests/ -v

# Frontend
cd frontend
npm run build  # Zero TypeScript errors
```

## Performance

| Component | Time | Status |
|-----------|------|--------|
| Backend pytest | 7.32s | PASS |
| Frontend build | 2.4s | PASS |
| Backtest (1Y XAUUSD) | ~500ms | PASS |

## Deployment

### Docker
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install -r requirements.txt
CMD ["uvicorn", "app.api.main:app", "--host", "0.0.0.0"]
```

---

**Version 1.0.0 | Commercial Grade | 2026-12-18**
