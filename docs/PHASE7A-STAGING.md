# Phase 7A — separate research queue and VPS worker

## Boundaries
The website authenticates its existing user, verifies they own an assigned account, and passes that user's token to Supabase. The database independently checks the identity, feature switch, ownership, worker identity and lifecycle. Jobs are owned by the *user*, not tied to the trading account currently selected. A dedicated research Auth identity must never have a trading profile. The worker has only its public key, own credentials, and market data access; no broker or service-role credentials. It runs one child at a time, checks cancellation and progress, kills the child on local execution timeout, and uploads a bounded derived ledger before atomic visibility of completion. Uncertain writes are not automatically retried. The worker must be deployed only once per designated identity. The private schema `aureon_research` must not be exposed through PostgREST; public invoker wrappers are the RPC entry points.

## Isolated environment setup (administrator, after review)
1. Confirm an isolated Supabase project with **no trading bridge, real account credentials or production data**, and a separate Vercel preview configuration. If the existing staging project is connected to active practice/live execution, do not use it for this test. Do not purchase a project to bypass limits.
2. Check existing migrations and project reference. Apply, in order, the required existing website migrations to the isolated database; do not reapply ones already recorded. Apply `20261230_phase7a_backtest_queue.sql` only to a confirmed fresh research schema. It defaults off. If Copilot's earlier version was already applied, stop and plan a forward migration; this amended initial migration is not an upgrade for an already applied schema. Run the rolled-back SQL regression scripts as administrator only in an isolated project.
3. Create separate synthetic researcher users and dedicated email/password research worker user in Supabase Auth. Assign only synthetic researchers to synthetic account fixture profiles, leaving all execution off. The worker must not have an account assignment. Never reuse the user's trading login for the worker. After verifying the worker UUID and project, register it as disabled first:
   ```sql
   insert into public.aureon_backtest_workers(user_id,label,enabled)
   values ('REPLACE_WITH_VERIFIED_WORKER_UUID', 'staging-research-worker', false);
   ```
4. Vercel preview server-only environment variables (not NEXT_PUBLIC):
   - `AUREON_SECURE_SUPABASE_URL` = isolated project URL
   - `AUREON_SECURE_SUPABASE_ANON_KEY` = isolated project publishable/anon key
   - `AUREON_BACKTESTING_ENABLED=false` until ready
   Route handlers use user tokens, never service-role keys. Ensure no production environment variable changes. Secure cookies require HTTPS for remote tests.
5. On a separate VPS Windows user/service context, keep the existing audited `aureon-backtest` files and both pinned audit ZIPs/results, processed NQ database and quality report in their original layouts. Confirm checksums and disk/RAM capacity; preserve the Windows dependency lock. Set secret values privately using a secure service environment, not in shell history, screenshots, committed files, or a shared .env:
   - `AUREON_RESEARCH_SUPABASE_URL` = https://VERIFIED_PROJECT_REF.supabase.co
   - `AUREON_RESEARCH_PROJECT_REF` = same 20-character confirmed ref
   - `AUREON_RESEARCH_PUBLIC_KEY` = public/publishable key, never secret/service-role
   - `AUREON_RESEARCH_EMAIL` / `AUREON_RESEARCH_PASSWORD` = dedicated worker account
   - `AUREON_BACKTEST_ALLOW_DERIVED_RESULTS=true` **only after confirming applicable data licence permits the published derived outputs** (including simulated trade prices and times).
6. Only when all checks are satisfied: in the isolated database set the verified worker's enabled flag and `public.aureon_backtest_config.enabled` true; enable the website feature in **preview only**. Start the worker from the engine project with `.\.venv\Scripts\python.exe -m aureon_backtest.remote_worker`. No network listener is needed. Its startup requires real audited local data and matching known hashes, and refuses to run if they are missing or inconsistent.
7. Verify the preview: sign in as synthetic researcher A, submit a small research date range, see progress, ledger and actual CSV; cancel one run, test refresh/history and deletion; researcher B cannot see A's job/CSV; unauthenticated and worker identities cannot use owner routes; confirm timeouts, lost leases, and both feature switches. Repeat pinned baseline scenarios in the real-data authorised environment and compare ending equities/ledgers. Ensure no changes to trading commands or controls. Monitor DB storage, egress, CPU and memory. Keep one worker; no new market-data acquisition or paid services assumed.

## Limits
2 active jobs per user, 10 submissions per hour, 30 saved runs per user, 40 saved globally, 20 in-progress/queued globally, 300-second local run limit plus 30-second database grace, 120-second stale lease, 2-hour queue expiry. 1500 sessions and trades, 1 MB result envelope, 2000 bytes maximum per trade, 30-day audit-event retention. Limits can reject legitimate larger research runs. Storage/egress must be monitored; the limits do not guarantee that the existing hosting quotas will suffice. The worker's outbound calls have finite timeouts; a network failure can delay final status until a subsequent queue reaper call.

## Shutoff and deployment
If anything fails, turn the preview flag off, disable the research database singleton and worker, stop the worker process. No trading service should be stopped/started by this procedure. Preserve staging diagnostics; never run database destruction scripts. Production remains unchanged. A separate review and approval are required for promoting the integrated staged release to the existing production domain and retiring obsolete deployment aliases. Retain rollback source history.
