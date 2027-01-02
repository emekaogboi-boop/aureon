# Account onboarding and trade calendar

The settings page separates profile identity, account-wide risk and news controls, and strategies by market. Existing saved rules remain editable in disclosures. The website's Nasdaq portfolio retains its monitor-only boundary.

## Adding a profile
The form accepts a user-entered account name, evaluation/funded/practice/live category, exact MT5 account login and broker server, and arbitrary positive planned account size. It does not accept a broker password, owner ID, execution authorization, account replacement, or runtime settings. A successful creation selects the new profile. The planning size is metadata, not the broker equity or protected drawdown reference.

The authenticated registration API requires the additive database candidate at `supabase/admin/prepare_account_onboarding.sql` to be reviewed against the current AUREON schema, applied, and tested on that project. Existing account ownership, foreign-key seed trigger, command controls and runtime table are prerequisites. The API fails closed if the new column is not available. Account identities remain immutable; all new accounts have entry release off and a paused command/runtime. The website never uses a service key.

## MT5 connection lifecycle
A website profile is not a broker connection. The existing VPS launcher/binding file is currently account-specific. A subsequent, one-time connector integration should enumerate running MT5 terminal installations, attach read-only to an explicitly selected terminal, match the exact broker account login/server and a pinned workspace owner against the authenticated registry, display verified identity and supported broker symbols, and maintain a single owner-scoped worker per binding. It must never automatically change the running broker login, pull passwords into the website, start order execution, replace an existing account binding or restart an active worker. The currently deployed Windows bridge and local configuration must be verified before changing that architecture. The UI and calendar change do not require any VPS file transfer.

## Calendar interpretation
The calendar uses UTC final closing dates from the selected account's broker-reconciled journal, and sums closed-position net P&L with linked costs. It does not count open or incomplete positions or unallocated cash movements. A position held across days is attributed to its final close day, not the date of each partial realization. Incomplete/stale/truncated coverage is displayed as recorded-only; missing dates are not invented. Existing list and journal views remain accessible.

## Verification
Frontend unit tests include strict account registration payload validation, access boundaries, monitor-only authorization guards, UTC month boundaries, weekly/day aggregation, and mixed currency handling. Production database access and Windows broker attachment are separate integration checks and have not been performed by this website change.
