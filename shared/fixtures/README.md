# Aureon Python ↔ MQL5 Parity Test Contract

This document outlines the validation and parity testing contract between Python (`shared/schemas/`, `backend/`) and MQL5 (`trading-engine/MQL5/Include/`).

## 1. Golden Fixtures Structure
Golden test fixtures are standardized JSON files representing:
- **Ticks**: Bid, Ask, Spread (points), Timestamp (UTC ISO8601).
- **Candles**: Open, High, Low, Close, Tick Volume, Side (BID/ASK), Timestamp (UTC ISO8601).
- **Fair Value Gaps (FVG)**: Direction, Top, Bottom, Midpoint, Created At (UTC), State, Timeframe.
- **Autopsy Events**: Event ID, Timestamp (UTC), Event Type, FVG ID, Spread Points, M15 Bias, Reason, Metadata.

## 2. Parity Rules
1. **Datetime Precision**: All timestamps across MQL5 (datetime / MqlDateTime converted to UTC string) and Python (`datetime` with `tzinfo=timezone.utc`) must align to ISO8601 UTC.
2. **Spread Gate Verification**: Maximum spread enforcement (`max_spread_points`) must be evaluated identically in Python strategy backtests and MQL5 Expert Advisor checks.
3. **FVG Boundary & Midpoint Math**:
   - Bullish FVG: `top > bottom`, `midpoint = (top + bottom) / 2.0`.
   - Bearish FVG: `top > bottom`, `midpoint = (top + bottom) / 2.0`.
4. **Serialization & Deserialization**: JSON messages exchanged between MQL5 (via ZeroMQ/HTTP) and Python backend must validate cleanly against Pydantic schemas in `shared/schemas/events.py`.
