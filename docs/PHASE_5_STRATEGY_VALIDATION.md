# Phase 5 — Strategy corrections and validation build

**Development branch only. Observation and synthetic validation only. No orders.**

Phase 5 updates the actual MT5 strategy and radar source, not just the UI.
The EA, Python bridge and dashboard API all contain independent source-level
validation locks. A stored release flag, MT5 input, terminal algo setting or
remote master request cannot release this build. The EA will not submit,
modify, close or cancel orders. Do not attach it to a terminal with positions
that depend on this EA for management. Use only a flat, isolated personal
demo monitor. Previous production branch/database/deployment are unchanged.

## FVG v3 rules (proposed deterministic definitions, not optimized)

The FVG evaluator uses **closed chart candles**, in series order (most recent
at index 0), for both directions. No synthetic historical ask bars. The
actual executable ask (buy) or bid (sell) must be within the entry tolerance.
The M15 bias uses chronological closed bars and is strictly directional;
neutral is not a trade signal. The bias is as observed at the decision, not a
retroactively changed historical bias.

1. A closed M5 candle pierces and closes back through the latest previously
   confirmed swing low (bullish) / swing high (bearish). Swing confirmation
   bars must all close before the sweep candle opens. Default 2 left/2 right.
2. Within the following 1–6 M5 bars, the impulse candle must close across
   the prior opposite swing (CHOCH), with its preceding close on the other
   side. A directional body of at least 1.5 times the ATR of the preceding
   14 bars is required on that same impulse. The sweep and impulse are
   distinct bars. These are explicit engineering interpretations of CHOCH
   and displacement; validate with the owner's chart examples before tuning.
3. That impulse is the middle candle of a three-bar FVG; the third candle
   must close. Bullish zone = first high to third low; bearish = third high
   to first low. Minimum gap = greater of two broker tick sizes and 0.05
   times the pre-impulse M5 ATR. Select the newest qualifying formed gap
   within the expiration window. Do not fall back to older zones if the
   selected one has been invalidated.
4. Replay contiguous **closed M1** candles opening at/after the third M5
   candle's close. A candle must touch or cross the M5 midpoint without
   breaching the far edge. A later, distinct M1 candle must close in the
   intended direction beyond both the midpoint and the preceding M1
   candle's high/low, with a body of at least 0.5 prior M1 ATR.
5. **Do not chase.** After M1 confirmation, wait for the executable bid/ask
   to be inside the M5 zone within the greater of two tick sizes and 0.05
   pre-impulse M5 ATR of the midpoint, capped at half the gap width.
   This is a market execution within a bounded tolerance, not an exact
   guaranteed limit fill. Stop outside the far edge by the greater of two
   tick sizes and 0.10 pre-impulse M5 ATR. Retain the configured RR.
6. Any later M1 wick crossing the far edge invalidates the zone. Live
   bid/ask crossing the far edge also invalidates and is latched for recent
   formations within this EA instance. Missing M1 intervals inhibit the
   signal. Expire a gap after 60 minutes or a confirmation after 5 minutes.
   Formation IDs are recorded in confirmed entry comments for broker-history
   deduplication. All defaults are unoptimized and must be evaluated per
   XAUUSD, BTCUSD, EURUSD and NASDAQ broker specification.

FVG scans closed bars on a new M1 and checks the executable quote on fresh
ticks, including while order permissions are paused. No stateful strategy
evaluators run from the JSON/HUD publishing timer. The FVG session remains
07:00–17:00 UTC intersected with the instrument session. Other strategy
observations continue at the closed-M5 cadence.

## Break & retest, breaker block

- Bound pivot searches to sufficient history, require current closed
  H1/H4/M15/M5 bars, exclude the signal candle from prior ATR, and use
  broker symbol digits rather than chart-global price precision.
- Use a real elapsed-time expiry rather than number of Evaluate calls.
  Retest candle must overlap its band; a close beyond its invalidation band
  invalidates the break. A closed reaction still must satisfy directional
  candle and ATR conditions. A retest rejection candle may itself confirm.
- Breaker order blocks require a new pivot cross; converted zones expire
  by H1 elapsed time and a close beyond the far edge invalidates the setup.
  M15 reaction must be after conversion; a subsequent M5 confirmation bar
  must open after the reaction candle closes (no simultaneous confirmation).
- Counter/cooldown decisions read broker deal history. No entry counters
  increment during evaluation. Setup state is consumed on confirmed full
  fill only. Missing/ambiguous broker history blocks the order path.

## Sizing and submission

- Broker account-currency P&L via OrderCalcProfit, no guessed contract or
  tick values; actual broker volume min/max/step, floor to step, validate
  stop/target tick alignment and stop level, include configured adverse
  deviation allowance, verify margin with OrderCalcMargin. A nonpositive
  or unpriceable size is rejected. Remaining managed open-risk budget
  includes current open Aureon positions, and unknown pending risk blocks.
  Sizing is an estimate, not a guaranteed loss cap (gaps, slippage, fees).
- For netting accounts, reject any existing exposure on the entry symbol
  (even manual). Account-scoped terminal mutex serializes entries from
  charts in ONE terminal. Multiple terminals on one account are not
  supported. Confirm broker retcode/deal before a successful fill. An
  uncertain outcome latches that instance against further entries.
- UTC daily trade counts deduplicate broker entry-order IDs; cooldown uses
  real fill time, FVG day loss streak uses fully closed position IDs with
  all linked deal profit/commission/swap/fee. Open/partial positions are
  not counted as completed losses. Mixed ownership/reversal is fail-closed
  where detected. This needs broker-history testing including reconnects,
  partial fills, DST, broker-comment changes, and restarts.
- Set spread threshold per chart in broker points; legacy strategy-specific
  price-unit settings are no longer used. NASDAQ US100 recognized. Broker
  spread and stop-risk reporting are corrected in the Python bridge;
  unavailable values are displayed as unknown, not guessed.
- Final gate retains prior account identity, demo-only mode, local arm,
  remote lease, fresh tick and native news restrictions. In this validation
  build these cannot unlock orders. User's 5-minute-before/after news policy
  is unchanged; actual broker calendar timing and flatten must be validated
  before a separate order-enabled demo release.

## Radar and backtest

Schema v3 continues to use the existing scoped RADAR state (no migration,
new DB table or paid subscription). It shows real ordered FVG rules and a
separate blocked validation gate. Both v1/v2 and v3 are recognized without
confusing older observations with new readiness. The bridge and UI retain
35-second source freshness checks. The dashboard API denies master-arm
requests even if the database profile previously permitted release.

Python `backend/app/strategy/fvg_v3.py` is a dependency-free pure reference
of the FVG scan/replay and executable quote checks. The existing Python
historical simulator is **legacy** and is labeled as such in its API and UI.
It is not the v3 strategy benchmark, and historical performance from it
cannot justify enabling the revised EA. Phase 7 must integrate v3 with
as-of bars, actual bid/ask data, realistic fills/costs and the BR/BB strategy
updates. No historical P&L is claimed here.

## Validation still required before any order-enabled demo

- Run `npm --prefix frontend test`, `python -m unittest discover -s tests`
  and the rollout checks. These include pure reference scenarios,
  source contracts, mocked bridge/account/risk checks and radar structure,
  not real broker execution.
- On the Windows VPS, compile all modified headers and EA in MetaEditor.
  Run **VerifyPhase5Setup.mq5** on synthetic candles; require 15/15 results.
  This script is an order-free MQL equivalent of the reference fixture,
  not proof of all MQL/Python parity. Compare more historical samples
  and test full MT5 -> bridge -> Supabase -> preview app telemetry.
- Verify actual broker tick sizes, volume steps, spread caps, contract
  currency, sessions, order fill modes, news feed failure, and broker
  chronology for all instruments. Verify no actions even if all arm
  switches and the DB release flag are true. Keep the demo flat.
- Reconcile risk configuration: local EA inputs currently control sizing;
  stored per-account UI risk values are not yet applied as hard limits.
  Durable account-level day-opening equity/peak equity across restart and
  confirmed broker P&L reconciliation are prerequisites, as are journal
  partial-fill/position tracking and multi-chart autopsy file isolation.
  Current signal/closure ledger is not a complete broker reconciliation.
- Validate order uncertainty recovery, simultaneous charts, netting vs
  hedging, manual positions, commissions/gaps/slippage. Restart-safe
  uncertainty latching and broker-confirmed partial-fill handling need
  explicit acceptance tests. No funded/live or prop orders are supported.
- Keep all three source locks until the strategy parity, risk and demo
  release review passes. A separate authorized change is needed to remove
  them; never use production or a funded account to test.
