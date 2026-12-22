-- Phase 6: isolated personal-demo journal. Apply only after Phase 2 on staging.
begin;
alter table public.aureon_accounts add constraint aureon_accounts_journal_identity unique(id,mt5_login,mt5_server);

create table public.aureon_journal_positions (
  profile_id text not null,
  account_login bigint not null,
  account_server text not null,
  position_id text not null check (position_id ~ '^[1-9][0-9]{0,19}$'),
  symbol text not null,
  strategy_id text not null,
  revision text not null default 'UNKNOWN',
  direction text check (direction in ('LONG','SHORT')),
  status text not null check (status in ('OPEN','CLOSED','INCOMPLETE')),
  currency text not null,
  opened_at_utc timestamptz,
  closed_at_utc timestamptz,
  lots numeric,
  remaining_lots numeric,
  entry_price numeric,
  exit_price numeric,
  pnl numeric,
  pnl_r numeric,
  initial_risk numeric,
  facts jsonb not null check (jsonb_typeof(facts)='object'),
  updated_at_utc timestamptz not null,
  primary key(profile_id,position_id),
  foreign key(profile_id,account_login,account_server) references public.aureon_accounts(id,mt5_login,mt5_server) on delete restrict,
  check (status <> 'CLOSED' or (closed_at_utc is not null and opened_at_utc is not null and remaining_lots=0 and pnl is not null)),
  check (pnl_r is null or (status='CLOSED' and initial_risk>0))
);
create index aureon_journal_closed_idx on public.aureon_journal_positions(profile_id,closed_at_utc desc);

create table public.aureon_journal_evidence (
  profile_id text not null,
  account_login bigint not null,
  account_server text not null,
  deal_id text not null check (deal_id ~ '^[1-9][0-9]{0,19}$'),
  position_id text not null check (position_id ~ '^[1-9][0-9]{0,19}$'),
  evidence jsonb not null check (jsonb_typeof(evidence)='object'),
  primary key(profile_id,deal_id),
  foreign key(profile_id,account_login,account_server) references public.aureon_accounts(id,mt5_login,mt5_server) on delete restrict
);
create index aureon_journal_evidence_position_idx on public.aureon_journal_evidence(profile_id,position_id);

create table public.aureon_journal_sync (
  profile_id text primary key,
  account_login bigint not null,
  account_server text not null,
  status text not null check (status in ('SYNCED','PARTIAL','ERROR')),
  history_from_utc timestamptz not null,
  history_through_utc timestamptz,
  updated_at_utc timestamptz not null,
  currency text not null,
  pending integer not null check(pending>=0),
  incomplete integer not null check(incomplete>=0),
  message text not null,
  foreign key(profile_id,account_login,account_server) references public.aureon_accounts(id,mt5_login,mt5_server) on delete restrict
);
do $$
declare t text;
begin
  foreach t in array array['aureon_journal_positions','aureon_journal_evidence','aureon_journal_sync']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant select, insert, update on public.%I to service_role',t);
    execute format('create policy journal_owner_read on public.%I for select to authenticated using (exists (select 1 from public.aureon_accounts a where a.id=%I.profile_id and a.owner_id=(select auth.uid())))',t,t);
  end loop;
end $$;
commit;
