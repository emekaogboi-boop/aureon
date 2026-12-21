# AUREON upgrade — Phase 3: premium dashboard design

Development branch only. Production Vercel deployment, database, VPS, MT5 and broker configuration remain unchanged. Do not enable order execution.

## Design

A responsive workspace with persistent desktop navigation, compact tablet sidebar and mobile navigation. The current account selector distinguishes personal demo, personal live, prop evaluation and prop funded accounts; it updates the account-scoped view rather than switching the terminal. Account changes remount account data views. Session-based account isolation remains in place.

Light and dark themes share semantic CSS tokens, with initial system preference and a persisted manual theme override. The American flag accents are navy #002868 and red #BF0A30 with white. Green is retained for positive results and verified states; red for losses and blocking states. Numeric financial values use account currency without inventing a dollar denomination; simulation balance remains explicitly dollar-denominated.

### Views
- Overview: reported equity, balance, day P&L and open positions, heartbeat freshness, requested versus reported execution gate, selected-account pause/halt, risk snapshot, live radar, recent account trades, and account-scoped news state.
- Strategies: strategy-specific enable commands, stored parameters labeled read-only, news protection, and instrument universe. No master command is implied by strategy enablement.
- Radar: uses only existing reported M5 snapshot flags. Shows waiting labels based on available criteria, but never invents a price-retrace, M1 confirmation, or trade readiness state. Missing/invalid snapshots remain unavailable. Full strategy-engine readiness instrumentation is next.
- Journal: instrument, strategy and outcome filters; metrics over closed trades within the visible latest 25 records; details and recorded P&L. R is labeled an estimate. No invented win/loss attribution.
- Decision log: searchable account-scoped events, outcome/heartbeat filters, row details, raw metadata, CSV and JSON export. CSV fields are quoted and formula prefixes neutralized.
- Backtest lab: local-only simulation forms and actual returned equity curve; no simulated metrics are fabricated for the hosted site. Readiness of the data pipeline is still a later phase.
- Accounts & risk: immutable binding and verification, read-only risk values, clear demo-only limits.
- Sign-in: retains authenticated secure session handling from Phase 2 and adds light/dark UI. No alternate sign-in or fixture bypass is exposed.

No new application library or paid service is required. The API contract, migration and execution engine are unchanged in this phase. Changes are presentation and client-state only; account security is still enforced by the authenticated API and database policies.

## Tests
Run:
    cd frontend
    npm test
    npm run build

The Node suite tests the existing API boundary, visual-state logic (stale heartbeat, release type, incomplete radar), and palette contrast for semantic text pairs. Python phase 1 and 2 tests remain relevant. A static synthetic HTML layout fixture and optional Playwright smoke test are provided under frontend/tests; they are not part of the deployed application and do not authenticate or talk to a broker. To run them locally, install Playwright and Chromium or set AUREON_CHROMIUM_PATH to a compatible executable:
    python frontend/tests/check_theme_fixture.py

The local execution environment did not have a working Chromium binary or installed Next dependencies. Vercel branch build status can verify compilation, but cannot verify signed-in layouts, actual runtime data, remote commands, or the full visual experience. Test the authenticated workspace at desktop/tablet/mobile widths, using the isolated Phase 2 Supabase staging setup, before merging. Check keyboard navigation, account change remount, theme persistence, stale/error state, empty and populated journal, and demo-only lock.
