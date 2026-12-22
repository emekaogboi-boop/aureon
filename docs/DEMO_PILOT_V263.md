# Aureon 2.63 — demo forward-test release candidate (orders locked)

This is preparation for a broker-demo forward test, **not order authorization**.
The EA, bridge and web API retain their source-level release locks. Personal
live and prop accounts remain forbidden. Version 2.62 can continue observation
without interfering with the historical downloader.

## Owner's requested personal-demo settings (updated)

- All three strategies: 1% of equity per trade as a maximum planned stop-loss
  risk, not a fixed lot size or a guaranteed loss amount.
- One account-wide daily loss ceiling of 10% (not 10% per strategy or symbol).
  The EA's existing safety buffer means the local daily limiter can halt sooner.
  The stricter account maximum drawdown, residual risk, strategy cap and
  broker constraints still apply. The account-wide and strategy budgets are dashboard-configurable; live and prop trading remain locked.
- Local hard ceilings remain 1% and 20%. **Existing saved .set files and the
  database profile are not changed by this commit.** Apply the migration, deploy
  the dashboard, select the isolated personal demo under Accounts & risk, pause,
  click Use 1% / 10% preset, then Save risk settings. This sets each strategy's
  daily ceiling to 10% initially (editable individually), its trade risk to 1%,
  and the account trade/day ceilings to 1%/10%. Do not change
  the maximum drawdown or other account settings without a separate decision.
- The pilot allows one open account position at a time across all symbols and
  strategies, rejects pending/manual exposure, and does not support multiple
  trading terminals on one account. This is a conservative release restriction,
  not a change to the signal rules.

## Dashboard configuration and accounting

- Run `supabase/migrations/20261222_configurable_risk.sql` before enabling the
  editor. The migration preserves existing risk settings, release flags,
  identities and drawdown limits. Existing strategy daily ceilings are initialized
  to the profile daily ceiling. No account is automatically armed.
- Changes are allowed while paused via one authenticated owner-scoped database
  RPC with exact field validation, revision checks and audit records. A mismatch
  between profile/strategy revisions prevents a risk lease. Direct writes are
  still forbidden. Dashboard status "Bridge received" is not proof of EA enforcement.
- Daily account loss is net account equity decline from the durable UTC-day reference.
  At $1,000 day-start equity, 10% corresponds to $100. Each 1% planned trade
  risks at most 1% of the then-current equity, further constrained by the
  residual shared and strategy budgets, broker sizing, local inputs and drawdown.
  Account daily halt is observed and persisted for the day; no new entries after
  an observed threshold breach, including when equity recovers. Existing protective
  orders are not removed; there is no guarantee against gaps, slippage, unlinked
  fees or intervening unobserved equity movements.
- Each strategy daily budget uses gross losing-position P/L for all broker deals
  dated today across all symbols, including linked commission, fee and swap.
  Winning positions do not refill this budget. Entries are attributed using the
  opening deal and magic, not the closing comment. With one account position at
  a time, history is read at flat account before sizing and again before send.
  Missing/unclassifiable history, unknown cash adjustments, reversals and
  ambiguous exposure fail closed. A fresh native history query is required;
  this is not proof of broker history completeness. UTC day resets are conservative.
- For the initial pilot the existing independent 5% maximum drawdown setting
  (if unchanged) may halt the account earlier than 10% daily. Never increase
  drawdown automatically or copy demo risk to live/prop.

## Candidate safeguards

- The verified bridge writes a separate short-lived, identity-bound risk
  lease containing stored profile and strategy risk, loss, entry and spread
  caps. A future enabled EA would take the stricter local/remote values and
  remaining account loss budget under its per-terminal entry lock.
- The account-specific baseline file persists the first explicitly initialized
  flat demo observation, daily reference, and observed peak across process
  restart. It does not claim midnight equity before pilot startup. It does
  not auto-initialize if the profile is released, the command is active,
  exposure is unknown, or the operator has not explicitly opted in.
  Set AUREON_INIT_DEMO_BASELINE=true only during the reviewed paused bootstrap;
  remove it after initialization. Missing/malformed files and unsupported
  risk bases fail closed. A gap greater than 120 seconds, backward clock,
  missed midnight or exposure at UTC midnight latches baseline review.
  Never delete a baseline merely to clear a loss or reset a pilot.
  This single-writer design assumes one bridge; OS-level multi-process
  ownership, deposit/withdrawal handling and interrupted state recovery
  still require verification.
- Before an order, the EA would persist an uncertainty latch. It clears only
  after a confirmed full deal and visible position-level protection and
  broker-priced risk check. A refusal, partial fill, protection mismatch or
  uncertainty is sticky across charts and terminal restarts. The latch is a
  terminal global variable; MetaTrader retention and operator tampering are
  outside this guarantee. Broker history reconciliation and manual recovery
  procedures must be tested before release.
- The observation-only logger remains unchanged. No fake shadow or journal
  events are generated. Real broker costs, adverse fills and gaps can make a
  future realized loss exceed the planned budget.

## VPS acceptance steps before release

1. Leave v2.62 running, check actual shadow records reach Decision log.
2. From the candidate repository root use the existing VPS bridge Python:
   python -m backend.scripts.demo_pilot_preflight --terminal PATH --login LOGIN --server SERVER --profile PROFILE --files MQL5_FILES_DIRECTORY
   This reads identity, flatness, broker specs, quote age, theoretical minimum
   volume profit/loss and margin, local radar and news state, and validated
   local shadow records. It sends no orders and does not modify the terminal.
3. Verify actual stored profile limits as described above; no live or prop
   profile release. Keep the source locks, cloud entry-release flag, local EA
   arm and Algo Trading off. Install this candidate in its own Experts folder,
   compile with zero warnings/errors, and run VerifyPhase5Setup and
   VerifyPhase8Continuation and VerifyRiskBudget (order-free script fixtures).
4. Verify durable baseline round trips, expired/corrupt leases, terminal
   restarts, risk cap enforcement, uncertain order recovery, news calendar
   completeness/blackout, trade history and native broker stop/fill behavior.
   The current external calendar has reported stale/unavailable; do not bypass
   it. Its partial-feed handling and native end-to-end news timing require
   testing. Gold/NASDAQ may have stale quotes outside their sessions.
5. After native evidence and review, a separate approved demo-only release
   can enable the actual execution path (not performed here). Start with a
   single active instrument, one terminal and one broker-demo position, then
   expand after journal and protection validation. The historical download
   remains independent. No profitability claim or historical performance
   estimate is supported by these tests.

Run `python -m unittest discover -s tests` and `npm --prefix frontend test`.
Python tests mock MT5 and validate contracts/leases; they are not native
MetaEditor compilation, instrument execution, broker fill or profitability proof.
