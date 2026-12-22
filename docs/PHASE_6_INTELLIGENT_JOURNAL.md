# Phase 6 — Intelligent journal (development only)

## Boundaries
The Phase 5 source-level validation lock remains on in EA, bridge and web API. No broker orders, funding, production migrations, live or prop execution are authorized. This phase uses the existing Supabase, Windows VPS and Vercel, not an LLM API or additional paid service.

## Implementation
- `20261221_phase6_intelligent_journal.sql` is additive, after Phase 2. Three new tables use profile/account/login/server composite foreign keys, owner-only authenticated SELECT, and service-role-only writes. Old `trades` and `autopsy_events` remain intact. Legacy trade rows are available as an explicitly unverified archive; never used for new analytics.
- Bridge reads the verified personal-demo terminal only. It discovers the previous 90 days plus open and previously recorded relevant positions, then retrieves complete position-specific deal history by immutable identifier. One position, one record; all unique fills and linked costs included. Manual exits are included when the original entries match Aureon's magic. Mixed-ownership/netting reversals, missing history, conflicting duplicates or volume mismatch are INCOMPLETE. Open positions' realized partial P&L and floating profit are separate. Unallocated account-level costs are excluded. No reconstructed original risk from present equity.
- EA writes a unique per-deal file only on a confirmed full entry path, with exact position/deal/order IDs, original requested protective levels, execution trace, FVG geometry and broker-calculated account-currency stop-risk estimate at the actual fill (excluding commissions and gap slippage). File is removed only after idempotent immutable upload; the bridge validates exact fill identity, side, size, price, strategy revision and currency. If any entry fill lacks verified evidence, R remains null. Partial/unconfirmed entry outcomes have no fabricated evidence.
- The journal sync operates in chunks of 20 positions; five-minute bounded discovery, up to 1,000 candidates and 500 deals per position. Up to 100 fills and 20 matched traces are displayed per position. The API caps the display at 500; ranking is blocked on overflow, sync failure, stale scan or incomplete history. This is **not** a five-year backfill. The scan timestamp represents bounded broker discovery, not a guarantee of broker history retention.
- Dashboard includes 7/30/90-day periods, instrument and strategy filters, outcome table filter, verified closed metrics, fill review, entry checklist, exit reasons, separate factual findings and review hypotheses. Preserves existing dark/light theme and green positive/red negative results. Legacy decision log remains separate.
- Local deterministic analytics answers supported questions only. FVG comparisons group symbol/direction/revision, optionally UTC session or recorded gap/ATR. Only FVG_V3 cohorts with at least 20 verified closed trades and complete original-risk data are eligible; at least two eligible cohorts required. Rank by mean net R, not win rate. This threshold is a conservative UI guard, not statistical significance or investment advice. No ranking on selective win/loss outcome filters; no predictions. Unknown revisions remain descriptive only.

## Isolated staging acceptance checklist (not performed on production)
1. Provision only a test project and personal demo profile using the Phase 2 instructions; stop older bridge/EA before replacement. Confirm source validation locks, no live credentials, no production database keys.
2. Apply journal migration on that isolated database after profile security. Verify RLS with two owners, anonymous and authenticated mutation rejection; ensure legacy tables unchanged.
3. Compile EA in MetaEditor, confirm no errors or warnings. Install locked executable on demo charts; attach the bridge to explicit terminal/files folder and matching credentials. Do not release the entry lock.
4. Verify history reconciliation against broker statement: partial and multi-fill exits, manual exits, linked fees, unknown historical evidence, exact ID for simulated/fixture fill evidence. Validate no new orders while locked. Test forced bridge account mismatch and restart/resync; test offline Supabase and stale sync.
5. Sign in to authorized preview and verify both themes, account isolation, responsive journal, query and review, archive, absence of synthetic results. Verify actual demo/MT5 integration prior to any entry-release change.
6. Historical backtest pipeline and weeks of forward demo validation remain separate; no claim of profitability.

## Regression commands
```sh
python -m unittest discover -s tests -p 'test_*.py'
cd frontend && npm test
```
Vercel preview is the web build verification path; this sandbox lacks installed Next.js dependencies, a running Postgres/Supabase and MetaEditor.
