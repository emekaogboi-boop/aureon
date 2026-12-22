# Aureon v2.62 — shadow forward observation

The validation lock remains enabled. No live or demo order release, account setting change,
strategy optimization or risk sizing change is included. The new input `InpEnableShadowLog`
defaults to true. Attach only one engine instance per symbol to the existing verified demo
account. Keep the terminal's Algo Trading disabled and `InpDemoOrdersEnabled=false` for
observation-only testing.

## What is recorded

When the locally enabled FVG scalper, Break & Retest or Breaker Block returns a qualified
signal but a pre-submission gate blocks it, store the symbol, strategy, direction, timestamp,
formation, first blocking reason, spread and proposed SL/TP/entry. A signal that merely waits
for a strategy criterion is not a candidate. BR/BB already apply their internal filters, so
signals rejected by those prefilters are not included. A broker send with uncertain or rejected
execution is never treated as a shadow candidate.

Candidate identity is stable across repeated ticks and restarts (account, profile, symbol,
strategy, formation, direction). Prices use the same level normalization as the engine;
invalid broker stop levels are labelled untrackable. The development lock is the first blocking
reason while it is active; remaining real execution gates may not have been evaluated. A shadow
candidate is not an assertion that the broker would accept or fill an order.

## Outcome model and limitations

- LONG checks subsequent observed bid; SHORT checks subsequent observed ask.
- Fixed SL/TP touch only; no real or simulated position sizing, fills, fees, slippage, break-even,
  news exits, or portfolio constraints. A touch is not an actual win or loss.
- An observed quote gap exceeding the configured max tick age, disconnect, or EA restart
  interrupts unresolved tracking. Open candidates interrupted by a restart are finalized at
  next successful initialization. Observe up to 24 hours; pending capacity is 128 per symbol.
- MT5 OnTick can coalesce events, so even uninterrupted observations are not exhaustive tick replay.
  Unresolved, interrupted, expired, invalid-level and capacity-limited records must not be counted
  as wins or losses. Shadow results do not prove profitability.
- Candidate and outcome files remain in the terminal's MQL5/Files directory. The existing bridge
  uploads account-validated evidence into the existing autopsy_events table, one UUID per candidate
  with an update when a final outcome arrives. It retries failed uploads. No secrets are added.
  Monitor file and database growth during extended research. Do not remove files while tracking.

## Viewing and deployment

Decision log → search **SHADOW** (or filter Blocked); the row includes strategy, direction,
block reason, observed status and levels. Expand Details → Raw recorded metadata for full
evidence; JSON export retains it. The existing decision page displays at most the latest 100
events; complete shadow records remain in the database and local files. Actual broker trades and
P&L remain in the Journal; neither is altered by shadow observation.

Deploy the v2.62 MQL5 source and Include folder to the isolated Expert Advisor folder on the VPS,
compile in MetaEditor and confirm zero errors before replacing v2.61. Restart only the telemetry
bridge from the updated repository using its existing bound demo environment variables.
Do not stop or overwrite the independent historical research downloader. Check the chart's Experts
log for "Shadow log ready", check the bridge heartbeat and wait for a genuinely qualified signal.
No fake setup or order should be created to test telemetry. The Python tests cover local file
validation, idempotent updates and retry; a native MT5 compile and observed integration run
are required before any demo execution release.
