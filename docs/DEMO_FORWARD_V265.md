# Aureon v2.65 — continuous personal-demo forward-test candidate

## Scope

This candidate starts locked. It replaces the v2.64 gold-only, one-attempt,
30-minute pilot with a continuous explicitly enabled personal-demo test.
The four approved Exness chart symbols (XAUUSDm, BTCUSDm, EURUSDm, USTECm)
and the three existing strategies (Liquidity + FVG, Break & retest, Breaker
block) may all qualify. No trade is forced. The existing session, signal,
spread, daily entry count, loss-streak and cooldown rules still apply.
Live, prop, contest, other demo profiles and Strategy Tester remain locked.

One account-wide broker position at a time during this initial test; no
pending or manual orders. This serializes risk decisions across charts,
but it can bias the distribution of actually executed setups. Shadow
observation continues for blocked candidates. Do not attach a second
trading terminal or another EA to the same demo account.

- Up to 1% planned equity risk per entry, 10% shared UTC daily equity loss
  ceiling, and the existing independent 5% static drawdown ceiling.
- The strictest account/strategy/local/broker/residual risk constraint wins.
  Daily and static drawdown halts prevent further entries; a breached static
  drawdown remains latched for review. At a continuously observed UTC
  rollover, a flat account or the known single protected bot position can
  roll to a conservative reference. Unknown exposure or observation
  interruption of more than 120 seconds retains a review lock.
- An unresolved broker submission records a persistent terminal global and
  file before sending; only the confirmed full fill, exact attached SL/TP
  and bounded broker-priced adverse-fill stop risk permit automatic clearing.
  A rejected/partial/uncertain fill or crash may require manual reconciliation.
  Do not delete the marker, global or durable baseline to bypass a blocker.
- Entry pause does not close a position; broker-side SL/TP and permitted
  position management remain, including attempted high-impact news flattening.
  Gaps, fees, execution slippage and missed observations can exceed modeled
  loss limits. The limit is not a guarantee of actual realized loss.
- Bridge entry leases are short-lived (30 seconds), refreshed only when
  verified scope, risk, account flatness, permitted terminal and healthy
  news agree. The bridge allows any approved symbol with a fresh quote;
  the EA checks its own symbol. No fixed 30-minute pilot deadline.
  Legacy v2.63 and v2.64 gate files cannot authorize entries with this bridge.

## Safe upgrade — keep entries off

1. Download and extract the pinned v2.65 repository ZIP to a fresh folder.
   Keep the existing bridge running while installing the new EA.
   Preserve the v2.63 baseline, Files directory, journal and configuration.
   No new database migration is required when risk and journal migrations
   from v2.63 are already installed.
2. Pause the dashboard master and keep Algo Trading OFF on the verified
   flat personal-demo account. Compile the new source from
   `MQL5/Experts/Aureon-v265/Engine/AureonEngine.mq5` with its matching
   Include directory at `MQL5/Experts/Aureon-v265/Include`. Copy Scripts
   and Include to `MQL5/Scripts/Aureon-v265/{Scripts,Include}`. Compile and
   run VerifyPilotLease, VerifyRiskBudget, VerifyPhase5Setup and
   VerifyPhase8Continuation; require all tests pass and no compiler warnings
   or errors. These scripts do not send broker orders.
3. Attach v2.65 to the four M5 charts (remove old EAs), using the same exact
   expected login, server and profile. Initially both
   `InpEnableDemoForwardTest=false` and `InpDemoOrdersEnabled=false`;
   execution mode DEMO, live false, all three strategy inputs true.
   Preserve the existing 1% local risk and enabled 5-minute news guards.
4. Deploy this branch's matching dashboard from the existing Vercel project.
   Switch the bridge promptly, not more than 120 seconds between baseline
   observations. New bridge env:
   `AUREON_DEMO_FORWARD_V265=false`,
   `AUREON_DEMO_ENTRY_ENABLED=false`,
   `AUREON_INIT_DEMO_BASELINE=false`,
   `AUREON_SYMBOLS=XAUUSDm,BTCUSDm,EURUSDm,USTECm`.
   Keep the same secure bound profile/owner, terminal and Files directory.
   Stop the old bridge; run only the replacement in the new repository.
5. Re-run demo_pilot_preflight and confirm fresh quotes where market open,
   verified identity, flat account, live news, four new radar snapshots,
   preserved current reference, and the paused v265 lease. Confirm journal
   reconciliation/migration and actual dashboard strategy flags.

## Explicit demo-only release after native acceptance

Keep the dashboard master off while configuring. Enable the account release
only on the exact verified PERSONAL_DEMO profile; check all three strategy
controls enabled and 1% / 10% saved values (5% static DD unchanged).
Set the v265 forward opt-in and demo entry env true; baseline initialization
must remain false. On each v265 chart, explicitly enable the forward-test
and demo-order inputs and confirm the exact account binding, then enable MT5
Algo Trading only on that terminal. Check fresh matching verification on
the dashboard, then request master arm. If any check fails keep entries
paused. Review the first broker fill and attached stop/target at the
terminal before leaving the bot unattended; this verifies the broker path,
not strategy profitability. Do not deliberately force a market order.

Use Journal → Compare all strategies and pairs for all twelve cohorts, with
closed counts, win rate, realized net after linked costs, and mean R when
original risk is captured. Results at small samples are descriptive; zero
trades are not losses. Review at least weekly; do not infer profitability
from time elapsed or from synthetic tests. Use shorter date filters if
the 500-position display limit is reached.

Stopping new entries: pause master in dashboard; a missing/expired lease
also fails closed. If unexpected execution occurs, supervise broker
positions and reconcile before continuing. Do not stop terminal/EA or
disable Algo Trading with a position needing automated management without
arranging other management. Do not enable live or prop accounts as part of
this forward test.
