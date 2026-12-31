# ORB Fibonacci Pullback (Phase 8)
Independent reconstruction of Trade with Pat's strategy from user-supplied transcript (https://youtu.be/PqJiSdf5DUg). No verified external trade ledger or source code available. Simulation only.

- NQ futures; audited strict/full one-minute sessions, 09:30–15:50 America/New_York.
- Default range 15 minutes, first completed 5-minute close strictly outside sets direction for the day.
- Long uses range low to highest completed post-breakout candle high; short uses range high to lowest completed post-breakout candle low. Retracement is measured from the impulse extreme; default 50%.
- Resting limit is calculated only after a completed confirmation candle and active next minute. Adjust only after subsequent completed candles establish a new extreme. Once filled, lock all levels. Buy rounds down; sell rounds up to a tick.
- Version A takes profit at the known impulse extreme at entry; B uses configurable planned price reward/risk, default 2R. Version C is not specified and is not implemented.
- Stop beyond opposite range, default one tick (0.25 point). One trade/day. Default entry cutoff 15:45 exclusive, forced session exit 15:50 NY. These session choices and anchor mechanics are explicit implementation assumptions, not claimed video details.
- Existing cost and sizing model, including commission/slippage. Conservative adverse stop sequencing; do not credit favorable target touch on an intrabar limit-entry minute. Minute OHLC does not contain tick order, spread, liquidity, margin or exact executions. Daily-close drawdown is not intraday drawdown.
- Normal ORB payloads, saved results, audit baseline and production trading controls remain unchanged. New jobs carry strategy=orb_fib and additional configuration. Migration gates new strategy against an online Phase 8 worker. Older workers cannot claim new jobs; no new tables or grants to anon.
