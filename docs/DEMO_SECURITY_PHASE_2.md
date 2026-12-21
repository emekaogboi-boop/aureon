# AUREON upgrade — phase 2: authenticated, isolated account data

**Development branch only. Do not apply this migration to the connected production Supabase project or deploy this version to the VPS yet.** Phase 1's account and lease locks remain in place. No trading or production data changes are part of this development step.

## Security model

- Supabase Auth identifies users; PostgreSQL RLS verifies profile ownership on every supported table. The dashboard uses a server-side user access token with a public key, never a service-role key. Password sign-in uses a short-lived (up to one hour) Secure, HttpOnly, SameSite=Strict cookie. There is no public sign-up, token refresh or MFA workflow in this phase; reauthenticate after expiry. Disable public sign-up in Supabase Auth and provision only authorized owners.
- The secure preview uses explicitly named environment variables. Legacy Vercel public Supabase settings are intentionally ignored. Until secure staging configuration is provided, access fails closed.
- An account profile has administrator-assigned immutable owner, broker login, broker server and category. Personal live and prop profiles may be represented but cannot be released for execution. Account selection changes dashboard context only. It does not switch the connected terminal or modify its binding.
- Commands, strategy controls, setup radar, news and verification are separate per profile; account status, trades and autopsies carry profile_id. A matching authenticated owner can read them and update only the allowed command columns. Anonymous users and other owners have no access. Service-role telemetry writes stay server-side on the VPS. The service role is highly privileged; keep its key private, and plan narrower ingestion credentials before a real deployment.
- Account and strategy commands are seeded OFF. The administrator-managed entry_release_enabled flag starts false and can only be true for personal demo profiles. An administrator relock clears the master command. Master and strategy changes are recorded in a database command audit table. The dashboard halt changes only that account's master command; it is not evidence of a broker close.
- The new bridge requires explicit owner UUID, profile, terminal, broker login and server. A profile mismatch or real/contest account blocks telemetry and lease issuance. MT5 radar and autopsy files must carry the matching account identity; old untagged files are ignored. Trade uniqueness uses (profile_id, ticket) rather than a globally unique ticket.
- Existing status/trades/autopsies remain intact except legacy status is disarmed by the migration. Legacy rows have no profile_id and are not visible to browser users. Existing strategy_controls is retained as a private legacy table. Do not rerun the baseline schema on an already migrated project.
- No fabricated account, balance, trade or journal explanation is displayed as verified telemetry. The risk settings are read-only at this stage: they are not yet reliably enforced by MT5. Local backtest requests are limited to the loopback development frontend and the local API cannot switch to LIVE. This does not turn the local FastAPI process into an authenticated internet API; keep it off the public network.

## Staging setup (not performed)

Use a disposable test project or local Supabase environment; no new paid service is required. First stop old bridge processes and disarm the old EA in that isolated environment. Back up anything that matters. Apply in order:

1. supabase/schema.sql (fresh installation only)
2. supabase/migrations/20261220_aureon_v1_account_and_radar.sql
3. supabase/migrations/20261221_aureon_profile_security.sql

The new migration is transactional and intended to be applied once. Do not apply it to an active deployment without a coordinated cutover: old anonymous APIs will stop working after migration, by design.

Create an authorized Auth user in the isolated project and obtain their Auth user UUID. Provision a synthetic or isolated personal-demo account as administrator (replace placeholders locally; never commit actual logins, user IDs or credentials):

    insert into public.aureon_accounts
      (id, owner_id, label, category, mt5_login, mt5_server)
    values
      ('personal-demo', '<AUTH_OWNER_UUID>', 'Personal demo', 'PERSONAL_DEMO', <DEMO_LOGIN>, '<DEMO_SERVER>');

The provisioning trigger creates disabled master and strategy commands. Leave entry_release_enabled false. To correct an incorrect identity, provision a new profile; do not silently reassign existing trades. Migrate historical rows only after reviewing evidence of the originating account and resolving any broker-ticket conflicts. Never infer ownership from a dashboard selection.

Server-side Vercel staging environment (no NEXT_PUBLIC prefix and no service-role key):
- AUREON_SECURE_SUPABASE_URL
- AUREON_SECURE_SUPABASE_ANON_KEY (anon JWT or publishable key)

Isolated VPS bridge environment:
- AUREON_SECURE_SUPABASE_URL
- AUREON_SECURE_SUPABASE_SERVICE_ROLE_KEY (VPS-only)
- AUREON_OWNER_ID
- AUREON_PROFILE_ID
- AUREON_EXPECTED_LOGIN
- AUREON_EXPECTED_SERVER
- MT5_TERMINAL_PATH and MT5_MQL5_FILES_DIR
- AUREON_SYMBOLS for the actual broker suffixes
- AUREON_DEMO_ENTRY_ENABLED=false

The launcher and EA remain disarmed. Recompile the updated EA in MetaEditor; use an empty personal-demo terminal. No real or prop trading is included in this phase.

## Verification

Local dependency-free checks:

    node --test frontend/tests/secure-api.test.mjs
    python -m unittest discover -s tests -p 'test_demo_gate.py' -v
    python -m unittest discover -s tests -p 'test_profile_security.py' -v
    python -m compileall -q backend/scripts backend/app/api

The Node tests mock Supabase network responses, and the Python cycle test uses a synthetic MT5 account. These do not prove deployed RLS behavior or MQL5 execution. The SQL integration test is prepared at supabase/tests/profile_security.sql; run it as administrator in a disposable Supabase project with psql ON_ERROR_STOP enabled. It creates two synthetic users and profiles, tests anonymous denial, isolation, command-only updates, audit and release locks, then rolls back. A full database migration and RLS test, production-parity Next.js build, Windows MetaEditor compile, and two-demo-account browser/bridge test remain mandatory.

Further work: robust per-bridge least-privilege ingestion credentials; session renewal/MFA; risk enforcement/atomic portfolio reservations; accurate trade reconciliation, account migration and journal attribution; UI redesign and backtesting. Never enable execution before these safety gates are verified.
