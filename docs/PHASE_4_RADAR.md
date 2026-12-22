# Phase 4 — Account-bound live setup radar (development / demo only)

## What changed

- MT5 emits a schema-version 2 observational snapshot every five seconds from its existing timer, including while entries are paused, when bound and connected to the expected personal demo account. The timer does not call the stateful strategy evaluators or submit orders.
- Existing closed-M5 strategy evaluations now record their real decision branches and the final submission/fill outcome, independently of the current common safety conditions. The HUD and dashboard show the same evidence, not an inferred percentage or predicted trade.
- FVG: the current engine checks the legacy BID-side gap, M15 alignment, its 07:00–17:00 UTC session, spread and internal counters, and stop distance. The zone location is informational only. Liquidity sweep, CHOCH, displacement, M5 midpoint retracement and M1 confirmation are explicitly marked NOT_IMPLEMENTED as entry requirements.
- Break/retest: H1 direction, M15 displacement break, M5 retest, M5 confirmation, strategy spread/cooldown/daily count and stop distance. Breaker: H4 direction, H1 conversion, M15 reaction, M5 directional close beyond midpoint, its strategy constraints and stop distance.
- Common gates report local demo permission, lease validity, bridge/master/news, quote freshness, history, session, daily-loss baseline, open risk and index correlation. Existing per-strategy exposure and effective bridge configuration affect the availability line. These are observations, not a new execution gate. If a criterion was not reached, no PASS is manufactured.
- The bridge relays only fresh, matching account/symbol snapshots, including empty snapshots to clear stale symbols. Server and browser independently enforce a 35-second source timestamp limit and v2 shape. Older valid v1 snapshots are identified as legacy, never promoted to a full decision checklist.
- Uses existing profile-scoped RADAR JSON state; no new tables, subscriptions or paid feed.

## Demo-only test checklist (must run on Windows)

1. Use the isolated development branch's prior account/RLS migration and separate demo Supabase project. Do not change the production database or Vercel production environment.
2. Copy the updated MQL5 headers (including RadarTrace.mqh) and EA to the correct terminal Experts/Include locations according to the existing deployment instructions. Build in MetaEditor and resolve errors before attaching.
3. Bind the EA to the expected demo login, server and profile ID. Keep InpDemoOrdersEnabled=false and database entry_release_enabled=false. Keep master disabled. No order submissions are needed to test the radar. Configure the bridge AUREON_SYMBOLS to exact broker symbols on the four demo charts.
4. Start bridge using the matching development credentials, inspect HUD, JSON and preview app. Confirm disabled/paused status, current gates, missing M1 and midpoint requirements, account switching without cross-account data, and explicit legacy status on an older EA.
5. Disconnect the demo terminal / stop the bridge. Dashboard must stop displaying stale data within 35 seconds of the last source observation; HUD should indicate unavailable when the terminal loses its verified binding. Resume and verify fresh data returns.
6. Before any demo order release, correct strategy logic and run deterministic historical and forward tests. Confirm native calendar behavior and timer latency on the actual VPS. Any demo trading remains a separate explicit approval; no live/prop orders.

## Known strategy defects not changed in this observational phase

- The current FVG execution loop only consumes the BID candidate list (bullish detection). The ASK candidate is calculated but not submitted. The detector's array-series indexing and fixed 0.30 price threshold need verification against recent bars and each instrument's point size.
- FVG's stop buffer is fixed at 2.0 price units; verify per-instrument requirements. Manager internal open-position and trade counters and the BR/BB signal counters are updated before broker fill; the journal must not interpret these counters as verified fills. Risk and counter lifecycle require a separate correction.
- Break/retest and breaker history reads allow fewer bars than some fixed pivot-search indexes access. Ensure sufficient history in the demo and fix these guards in the strategy correction phase.
- This phase changes telemetry, not strategy rules or sizing. MetaEditor compilation, actual chart placement, calendar latency, and full EA-to-Supabase-to-web validation must still be performed on the Windows demo VPS. No claim of profitability or readiness for funded trading.
