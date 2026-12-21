-- Phase 2 security boundary. TEST ON AN ISOLATED PROJECT BEFORE APPLYING.
-- Stop old bridge/EA first. Existing unassigned history is retained but hidden.
begin;

create table public.aureon_accounts (
    id text primary key check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
    owner_id uuid not null references auth.users(id) on delete restrict,
    label text not null check (length(label) between 1 and 100),
    category text not null check (category in ('PERSONAL_DEMO','PERSONAL_LIVE','PROP_EVALUATION','PROP_FUNDED')),
    mt5_login bigint not null check (mt5_login between 1 and 9007199254740991),
    mt5_server text not null check (mt5_server ~ '^[A-Za-z0-9_. -]{1,100}$' and mt5_server = btrim(mt5_server)),
    risk_basis text not null default 'EQUITY' check (risk_basis in ('EQUITY','INITIAL_BALANCE','FIXED_USD')),
    risk_pct numeric(6,3) not null default 0.25 check (risk_pct > 0 and risk_pct <= 100),
    daily_loss_pct numeric(6,3) not null default 1 check (daily_loss_pct > 0 and daily_loss_pct <= 100),
    max_dd_pct numeric(6,3) not null default 5 check (max_dd_pct >= 0 and max_dd_pct <= 100),
    dd_mode text not null default 'STATIC' check (dd_mode in ('STATIC','TRAILING_HWM','EOD_TRAILING')),
    entry_release_enabled boolean not null default false,
    unique (mt5_login, mt5_server),
    check (not entry_release_enabled or category = 'PERSONAL_DEMO')
);
create index aureon_accounts_owner_idx on public.aureon_accounts(owner_id);

create table public.aureon_account_commands (
    profile_id text primary key references public.aureon_accounts(id) on delete restrict,
    algo_enabled boolean not null default false
);

create table public.aureon_strategy_controls (
    profile_id text not null references public.aureon_accounts(id) on delete restrict,
    strategy_id text not null check (strategy_id in ('STRAT_01_LIQUIDITY_CHOCH_FVG','STRAT_02_BREAK_RETEST','STRAT_03_BREAKER_BLOCK')),
    display_name text not null,
    enabled boolean not null default false,
    risk_per_trade_pct numeric(6,3) not null default 0.25 check (risk_per_trade_pct > 0 and risk_per_trade_pct <= 100),
    max_trades_per_day integer not null default 5 check (max_trades_per_day > 0),
    max_spread_points integer not null default 500 check (max_spread_points > 0),
    updated_at_utc timestamptz not null default now(),
    primary key (profile_id, strategy_id)
);

create table public.aureon_profile_state (
    profile_id text not null references public.aureon_accounts(id) on delete restrict,
    kind text not null check (kind in ('RADAR','NEWS','VERIFICATION')),
    payload jsonb not null check (jsonb_typeof(payload) = 'object'),
    updated_at_utc timestamptz not null default now(),
    primary key (profile_id, kind)
);

create table public.aureon_command_audit (
    id bigint generated always as identity primary key,
    profile_id text not null references public.aureon_accounts(id) on delete restrict,
    user_id uuid,
    command text not null,
    old_enabled boolean not null,
    new_enabled boolean not null,
    created_at_utc timestamptz not null default now()
);
create index aureon_command_audit_profile_idx on public.aureon_command_audit(profile_id, created_at_utc desc);

alter table public.bot_status add column profile_id text references public.aureon_accounts(id) on delete restrict;
alter table public.bot_status add constraint bot_status_profile_key unique(profile_id);
alter table public.bot_status add constraint bot_status_profile_id_check check (profile_id is null or id = 'aureon_secure_profile_' || profile_id);
alter table public.bot_status alter column algo_enabled set default false;
alter table public.bot_status alter column account_login drop default;
alter table public.bot_status alter column balance drop default;
alter table public.bot_status alter column equity drop default;
-- The bridge reports effective gate state; commands now live in a different table.
update public.bot_status set algo_enabled=false, gate_state='PAUSED';

alter table public.trades add column profile_id text references public.aureon_accounts(id) on delete restrict;
alter table public.trades drop constraint if exists trades_ticket_key;
alter table public.trades add constraint trades_profile_ticket_key unique(profile_id, ticket);
create index trades_profile_opened_idx on public.trades(profile_id, opened_at_utc desc);

alter table public.autopsy_events add column profile_id text references public.aureon_accounts(id) on delete restrict;
create index autopsy_profile_created_idx on public.autopsy_events(profile_id, created_at_utc desc);

-- Remove both legacy permissive policies and inherited PUBLIC grants.
do $$
declare t text; p record;
begin
  foreach t in array array['bot_status','strategy_controls','trades','autopsy_events',
    'aureon_accounts','aureon_account_commands','aureon_strategy_controls','aureon_profile_state','aureon_command_audit']
  loop
    execute format('alter table public.%I enable row level security',t);
    for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
      execute format('drop policy %I on public.%I',p.policyname,t);
    end loop;
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on public.%I to service_role',t);
  end loop;
end $$;

grant usage on schema public to authenticated, service_role;

-- Account identity, ownership and release flag are administrator-managed.
grant select on public.aureon_accounts to authenticated;
create policy account_read_own on public.aureon_accounts for select to authenticated
using (owner_id = (select auth.uid()));

-- All other rows are visible only to the verified profile owner; NULL legacy rows remain private.
do $$
declare t text;
begin
  foreach t in array array['bot_status','trades','autopsy_events','aureon_account_commands',
    'aureon_strategy_controls','aureon_profile_state','aureon_command_audit']
  loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy profile_read_own on public.%I for select to authenticated using (exists (select 1 from public.aureon_accounts a where a.id = %I.profile_id and a.owner_id = (select auth.uid())))', t, t);
  end loop;
end $$;

-- Clients may change only commands. Telemetry, ownership, binding and risk parameters are read-only.
grant update (algo_enabled) on public.aureon_account_commands to authenticated;
create policy command_update_own on public.aureon_account_commands for update to authenticated
using (exists (select 1 from public.aureon_accounts a where a.id=profile_id and a.owner_id=(select auth.uid())))
with check (exists (select 1 from public.aureon_accounts a where a.id=profile_id and a.owner_id=(select auth.uid())
  and (not algo_enabled or (a.category='PERSONAL_DEMO' and a.entry_release_enabled))));

grant update (enabled) on public.aureon_strategy_controls to authenticated;
create policy strategy_update_own on public.aureon_strategy_controls for update to authenticated
using (exists (select 1 from public.aureon_accounts a where a.id=profile_id and a.owner_id=(select auth.uid())))
with check (exists (select 1 from public.aureon_accounts a where a.id=profile_id and a.owner_id=(select auth.uid())));

-- Enforce release eligibility for privileged bridge/maintenance updates too.
create function public.aureon_enforce_command() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.algo_enabled and not exists (
    select 1 from public.aureon_accounts a where a.id=new.profile_id
      and a.category='PERSONAL_DEMO' and a.entry_release_enabled
  ) then
    raise exception 'Execution release is locked' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.aureon_enforce_command() from public, anon, authenticated;
create trigger enforce_demo_command before insert or update on public.aureon_account_commands
for each row execute function public.aureon_enforce_command();

-- Deny reassignment of a profile's historical identity. Create a new account row instead.
create function public.aureon_preserve_identity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (old.id,old.owner_id,old.mt5_login,old.mt5_server,old.category)
      is distinct from (new.id,new.owner_id,new.mt5_login,new.mt5_server,new.category) then
    raise exception 'Account identity is immutable; create a new profile';
  end if;
  return new;
end $$;
revoke all on function public.aureon_preserve_identity() from public, anon, authenticated;
create trigger preserve_account_identity before update on public.aureon_accounts
for each row execute function public.aureon_preserve_identity();

-- Relocking an account immediately clears its command.
create function public.aureon_relock_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.entry_release_enabled then
    update public.aureon_account_commands set algo_enabled=false where profile_id=new.id and algo_enabled;
  end if;
  return new;
end $$;
revoke all on function public.aureon_relock_account() from public, anon, authenticated;
create trigger relock_account after update of entry_release_enabled on public.aureon_accounts
for each row execute function public.aureon_relock_account();

create function public.aureon_audit_command() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if TG_TABLE_NAME='aureon_account_commands' then
    if old.algo_enabled is distinct from new.algo_enabled then
      insert into public.aureon_command_audit(profile_id,user_id,command,old_enabled,new_enabled)
      values(new.profile_id,auth.uid(),'MASTER',old.algo_enabled,new.algo_enabled);
    end if;
  else
    if old.enabled is distinct from new.enabled then
      insert into public.aureon_command_audit(profile_id,user_id,command,old_enabled,new_enabled)
      values(new.profile_id,auth.uid(),new.strategy_id,old.enabled,new.enabled);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.aureon_audit_command() from public, anon, authenticated;
create trigger audit_master_command after update on public.aureon_account_commands
for each row execute function public.aureon_audit_command();
create trigger audit_strategy_command after update on public.aureon_strategy_controls
for each row execute function public.aureon_audit_command();

-- Provision accounts transactionally with all commands off. No broker logins or owners are seeded.
create function public.aureon_seed_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.aureon_account_commands(profile_id) values(new.id);
  insert into public.aureon_strategy_controls(profile_id,strategy_id,display_name)
  values (new.id,'STRAT_01_LIQUIDITY_CHOCH_FVG','Liquidity CHoCH + FVG'),
         (new.id,'STRAT_02_BREAK_RETEST','Structure Break & Retest'),
         (new.id,'STRAT_03_BREAKER_BLOCK','Failed OB Breaker Block');
  return new;
end $$;
revoke all on function public.aureon_seed_profile() from public, anon, authenticated;
create trigger seed_profile after insert on public.aureon_accounts
for each row execute function public.aureon_seed_profile();

-- Do not expose command audit identity sequence directly.
revoke all on sequence public.aureon_command_audit_id_seq from public, anon, authenticated;
grant usage, select on sequence public.aureon_command_audit_id_seq to service_role;
commit;
