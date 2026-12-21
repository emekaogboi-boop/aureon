# AUREON upgrade — phase 1: personal demo safety

> Phase 2 supersedes the database configuration and provisioning below. See [DEMO_SECURITY_PHASE_2.md](DEMO_SECURITY_PHASE_2.md) before any integration testing.

Development branch only. Do not merge or deploy this build yet. The existing deployed dashboard,
database, EA and VPS are not changed by this branch. No broker orders were sent by the development tests.

## Behavioral changes

- Both the EA and Python bridge start disarmed. The EA only accepts the exact locally configured
  personal-demo login, server and profile, with MT5 reporting the DEMO account type. LIVE, PROP,
  contest, tester, unknown or blank identity are not permitted to send orders. The historical
  profile enum name is retained to avoid changing its numeric values.
- The bridge selects the locally configured profile, not the dashboard's viewed profile.
  Missing/duplicate/mismatched remote account data or controls cannot arm the bridge.
- The bridge requires an explicit terminal executable and either its unambiguous data folder
  or an administrator-specified MQL5 Files directory. There is no arbitrary terminal fallback.
- The EA reads a separate versioned, atomic, 30-second account-bound lease, rechecks it before
  each entry, and rejects missing, invalid, stale, future or wrong-account leases. Cloud
  master and strategy control must be true explicitly. A failed sync attempts to revoke the lease.
- The old JSON entry gate remains disarmed. The new EA does not use legacy JSON to authorize
  orders or flatten positions. A fresh verified lease or native calendar can request news flattening;
  an unavailable calendar blocks entries, not forced exits. News defaults remain five minutes
  before and after high-impact events. A disabled news guard blocks new entries.
- Existing owned demo position management requires the local account/action gate but does not
  depend on a remote master toggle. Broker fills and close/cancel results require confirmation;
  an unconfirmed entry stops the current evaluation rather than repeatedly submitting FVG orders.
- The dashboard command field is no longer overwritten by the bridge's effective pause state;
  the per-profile gate state is separate. Existing frontend behavior must be checked in phase 2.
  The bridge intentionally updates only the bound profile's status, not the global legacy status row.

## Configuration for isolated local testing only

Do not enable order sending on the existing hosted database or attach this EA to a live or
prop account. The current database access-control design has not yet been remediated. Use
an isolated test database and an empty personal-demo terminal for later integration testing.

Required environment settings (examples are placeholders, not credentials):

| Setting | Purpose |
| --- | --- |
| MT5_TERMINAL_PATH | Exact demo terminal executable path |
| MT5_MQL5_FILES_DIR | Exact demo terminal's MQL5/Files directory, if autodetection is ambiguous |
| AUREON_PROFILE_ID | Existing personal-demo profile ID in the isolated database |
| AUREON_EXPECTED_LOGIN | Exact positive demo login |
| AUREON_EXPECTED_SERVER | Exact broker demo server |
| SUPABASE_URL | Isolated test project URL |
| SUPABASE_SERVICE_ROLE_KEY | Server-only key; never put in browser variables or Git |
| AUREON_DEMO_ENTRY_ENABLED | Leave unset or false; explicit true reserved for supervised isolated testing |

EA inputs: DEMO mode, legacy PERSONAL_LIVE enum (personal demo only in this build),
matching expected login/server/profile, InpAllowLiveTrading=false, and
InpDemoOrdersEnabled=false. Both local enable switches must be deliberately enabled
only after authorization remediation and MetaEditor integration tests.
Create the matching bot_status profile row with its master disabled and the three exact
strategy control rows in the test database before testing. Do not reuse production credentials.

## Verification and remaining work

Run from repository root:

    python -m unittest discover -s tests -p 'test_demo_gate.py' -v
    python -m compileall -q backend/scripts

The tests use synthetic identity, file and control fixtures; MQL checks are source-level only.
Before any trial, compile in MetaEditor and test on a clean Windows demo terminal: account switch,
disconnect, missing/expired/truncated lease, clock skew, live/contest/prop rejection,
calendar outage and exact blackout boundaries, rejection/partial fill, reconnection and restart.
Confirm correct chart/dashboard status and that no real account can be reached.

This patch does not complete database authorization/RLS, concurrent account-wide risk reservations,
broker-specific execution reconciliation, per-instrument news mapping, strategy correctness,
journal accuracy, backtesting or cosmetic redesign. Native calendar calls and the bridge feed
must be verified on the intended broker. The 30-second lease can pause frequently when upstream
calls take too long; this is intentionally fail-closed. Broker-side stops are not removed by a
pause; a disconnected terminal cannot guarantee news exits. The strategy tester is intentionally
locked out of this execution path pending a separate backtest adapter.
