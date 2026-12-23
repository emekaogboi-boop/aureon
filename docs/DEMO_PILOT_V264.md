# Aureon 2.64 — supervised, one-attempt personal demo candidate

**This release starts paused. It does not authorize an order by itself.**
Do not enable it before the native acceptance checks below. The first broker
submission must be supervised. It may never happen during an observation
window if no qualifying setup appears.

## Scope and limits

- One verified personal demo profile (`local-validation-261`), its immutable
  broker login/server identity, one Windows MT5 terminal, XAUUSDm only. All
  other instruments may continue observation using v2.63 or v2.64. Live,
  prop, contest, other demo profiles, and Strategy Tester cannot execute.
- All three existing signal paths retain their rule checks. No forced market
  order. One already-valid strategy can submit **once** during an explicitly
  time-limited supervised window (maximum 30 minutes). Both a persistent
  terminal variable and a terminal-local attempt file are recorded before
  sending. Any submission attempt, including rejection, partial or uncertain
  result, consumes the pilot. No automatic retry, reset or new daily permit.
- One broker position account-wide, initially flat, no pending or manual
  exposure. Keep the same terminal/data directory and one bridge process.
- Existing configurable 1% planned trade risk, shared 10% day ceiling and
  independent 5% static drawdown are preserved. The first pilot refuses
  looser account limits or a non-static drawdown policy. The strictest account,
  strategy, local, broker and residual risk constraints win. These are
  sizing and new-entry restrictions, not a guaranteed realized loss ceiling.
- Verify the full deal, correct volume, attached SL/TP and broker-priced
  actual stop risk no larger than the pre-send adverse-fill risk estimate.
  If any check fails, leave entries locked, reconcile broker history and
  manually supervise the affected position. No marker may be removed to
  bypass review. Do not stop the EA or Algo Trading while an open position
  needs automated news management; pausing the dashboard blocks new entries,
  not existing broker-side protection or authorized position management.
- External news now requires both successful weekly feeds, rejects malformed
  relevant high-impact events and partial refreshes, and permits a previously
  complete cache only on total retrieval outage for at most 30 minutes.
  Native MT5 calendar is independently required for entries. Timer also
  attempts scheduled news flattening during quiet quote streams; unavailable
  prices or broker refusals can prevent actual closure. External provider
  data completeness and live blackout timing still require verification.

## Install and verify — keep orders off

1. Download the pinned release ZIP and extract to a new directory. Retain
   v2.63 and its data files, saved settings, historical downloader and baseline.
   No new Supabase migration is required if v2.63 risk settings are installed.
2. With Algo Trading and dashboard entry release still disabled, copy
   `trading-engine/MQL5/AureonEngine.mq5` into
   `MQL5/Experts/Aureon-v264/Engine` and the repository `Include` directory
   into `MQL5/Experts/Aureon-v264/Include`. Compile from the destination.
   Copy Scripts and Include likewise into
   `MQL5/Scripts/Aureon-v264/{Scripts,Include}`. Compile and run the order-free
   VerifyPilotLease (18 parser checks), VerifyRiskBudget, VerifyPhase5Setup
   and VerifyPhase8Continuation. Require zero warnings/errors and every
   fixture check passed. None of these scripts creates broker orders.
3. Install v2.64 on gold only with the previous account binding settings,
   `InpDemoOrdersEnabled=false` and `InpEnableSupervisedPilot=false`.
   Keep the other three charts v2.63 observation-only. Confirm radar and
   baseline at the same equity reference and check that no positions/orders
   exist. Leave native calendar visible and check the news state.
4. Confirm the dashboard deploys the matching branch with v2.64 server
   code. Switch the bridge to the new repository with
   `AUREON_DEMO_ENTRY_ENABLED=false`, `AUREON_DEMO_PILOT_V264=false`,
   `AUREON_DEMO_PILOT_UNTIL_EPOCH=0`, `AUREON_INIT_DEMO_BASELINE=false`.
   Stop old bridge and restart promptly (gap >120s causes baseline review).
   The v2.63 risk file and baseline are reused; never recreate them.
5. Run `backend.scripts.demo_pilot_preflight` from the new root with the
   expected account and Files directory. Review full output, verified identity,
   flatness, fresh quote, broker profit/margin calculations, news, radar, and
   genuine shadow records. Verify new pilot lease is paused and bound correctly,
   terminal restart/recovery behavior, and native parser checks. If any fail,
   leave order gates disabled. Broker readiness is not historical profitability.

## Only after native acceptance and explicit supervised release

A separate operator decision is required. Keep cloud master off while
configuring. Administrator releases only the exact bound personal demo
profile in the database (never another profile, never live/prop); the
dashboard must report matching fresh verification and allow an explicit
master request. Set the bridge's pilot opt-in and an absolute UTC epoch
deadline no more than 30 minutes ahead, with the entry env explicitly true;
the bridge stops issuing entry leases early enough not to outlive that
deadline. Only the new gate file can authorize v2.64 entries; legacy
`aureon_demo_gate_v1.txt` always writes master false. Verify local binding,
gold only, local pilot input, demo orders permission and Algo Trading
before requesting master arm. Keep the operator at the terminal. If no setup
appears, the time window expires without a trade. Stop further entries
immediately if anything unexpected appears. After any attempt, manually
pause master and review broker deal, attached protection, risk and ledger.
Do not remove the attempt file or terminal latch. Expansion to multi-trade,
unattended testing or additional pairs requires a separate reviewed release.

The code can be regression-tested with `python -m unittest discover -s tests`,
`npm --prefix frontend test` and `npm --prefix frontend run build`. These
tests run against mocked broker/DB or pure fixtures and must not be reported
as actual MT5 compilation or a broker fill. Native verification, news
availability, operational recovery, journal evidence and supervised first fill
are still pending until the VPS supplies evidence.
