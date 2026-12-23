# Aureon v2.66 — concurrent personal-demo test candidate

## Changes

The execution gate checklist starts collapsed. Expand it when needed.
All four existing M5 instruments (XAUUSDm, BTCUSDm, EURUSDm, USTECm) and
all three strategies may trade distinct qualified setups concurrently.
There is no independent position-slot or index-slot limit. One terminal
with a verified personal-demo **hedging** account is required. The account
entry lock serializes risk decisions, not the lifetime of trades. A unique
formation tag, existing session rules, signal checks, cooldowns, entry
counts, loss-streak rules, 5-minute high-impact news protection, spread
checks, broker margin and minimum lot requirements still apply. Manual,
unknown, pending or unprotected exposure blocks entries.

- Up to 1% of current equity planned loss for each trade.
- 10% of UTC day-start equity overall daily loss boundary, shared across
  every symbol and strategy. Strategy daily budgets default to the same
  10% and cannot multiply the account's budget.
- 10% static drawdown from the existing durable initial demo reference.
  This is separate; a static breach remains latched for operator review.
- Additional losses from current marks to all existing stops reserve
  account capacity before a new entry is sized. Existing strategy
  gross losing-position cash and reserved risk also constrain sizing.
  A trade is smaller or skipped if remaining capacity or broker lots
  do not permit 1%.
- At observed daily or overall breach, halt entries and attempt to close
  managed positions on all four attached charts. Daily halt releases
  after the next UTC day and flat reconciliation; static halt is sticky.
  Broker closure requires an armed, connected terminal and tradable market.
  SL/TP remain attached; gaps, slippage, commissions and delayed observations
  can exceed modeled loss limits. This is not a guarantee against losses.
- Persistent uncertain-submission marker and baseline are retained from
  older versions. Never delete them to bypass validation. Bridge opt-in
  and the entry lease are new, so an old arm cannot release this version.

## Upgrade while paused

1. Verify flat demo, no pending orders, master OFF, Algo Trading OFF.
   Back up existing settings, EA and Files directory. Keep the durable
   baseline and the same terminal/profile. Do not run a second terminal
   or bridge on this account.
2. Download this specific release. Install v2.66 into a fresh
   `MQL5/Experts/Aureon-v266/Engine` directory with matching sibling
   Include directory. Copy matching Scripts/Include under
   `MQL5/Scripts/Aureon-v266`. Compile engine and compile/run
   VerifyPilotLease, VerifyRiskBudget, VerifyPhase5Setup,
   VerifyPhase8Continuation; require zero errors/warnings and all PASS.
   Synthetic scripts do not send orders.
3. With MT5 and dashboard paused, inspect and run
   `supabase/admin/prepare_demo_v266.sql` in the existing demo project.
   It changes only the exact personal demo account and its three strategy
   settings to 1%/10%/10%, keeps master paused and sets release false.
   The database cannot verify broker flatness: check it in MT5 first.
   Existing risk/journal migrations must already be installed.
4. Deploy the matching dashboard through the existing Vercel project.
   Attach v2.66 to all four charts, replacing older engines. Use exact
   existing account binding, DEMO mode, live false, all strategies true,
   `InpRiskPersonalPct=1`, `InpDailyLossPersonal=10`,
   `InpEnableDemoPortfolioTest=false`, `InpDemoOrdersEnabled=false`.
5. Switch bridge to the new source promptly (do not exceed the 120s
   durable observation-gap limit). Environment:
   `AUREON_DEMO_FORWARD_V266=false`, `AUREON_DEMO_ENTRY_ENABLED=false`,
   `AUREON_INIT_DEMO_BASELINE=false`,
   `AUREON_SYMBOLS=XAUUSDm,BTCUSDm,EURUSDm,USTECm`.
   Verify fresh account binding and all four schema-6 radars, news,
   correct 10% drawdown/daily reference and Bridge received status.
   Legacy gate files are blanked.
6. Only after native acceptance, verified flat account and user consent:
   release the exact personal-demo profile while master remains off;
   enable the v266 bridge opt-in and demo entry env, keeping baseline
   init false. Set both v266 local arm inputs true on all charts.
   Enable Algo Trading on this verified demo terminal only and request
   dashboard master arm. Review the first confirmed fill and attached
   stops, then a concurrent qualifying fill and aggregate risk before
   unattended operation. Do not force trade signals. If any verification
   fails, keep new entries paused and investigate.

Compare all twelve strategy/instrument cohorts in Journal over several
weeks: count, win rate, net after linked costs, mean R where available,
drawdown and sample size. Shared risk can still affect sampling. No
synthetic test, short run or fixed duration establishes profitability.
Real and prop execution remain locked.
