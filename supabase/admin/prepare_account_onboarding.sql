-- Review against the current AUREON project before applying.
-- Additive account registration only. No existing profile, command, position,
-- credential, or runtime setting is changed. New accounts start disarmed.
begin;
alter table public.aureon_accounts add column if not exists planned_account_size numeric(15,2)
  check (planned_account_size > 0 and planned_account_size <= 1000000000000);

-- Keep the necessary privileged insert outside the exposed Data API schemas.
create schema if not exists aureon_onboarding_private;
revoke all on schema aureon_onboarding_private from public, anon, authenticated;
grant usage on schema aureon_onboarding_private to authenticated;
create or replace function aureon_onboarding_private.register_account(
  p_label text, p_category text, p_mt5_login bigint, p_mt5_server text,
  p_planned_account_size numeric
) returns text language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); new_id text;
begin
  if uid is null or not exists(select 1 from public.aureon_accounts where owner_id=uid)
     or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'Authorized workspace required' using errcode='42501';
  end if;
  if p_label is null or length(btrim(p_label)) not between 1 and 100 or p_label ~ '[[:cntrl:]]'
     or p_category is null or p_category not in ('PERSONAL_DEMO','PERSONAL_LIVE','PROP_EVALUATION','PROP_FUNDED')
     or p_mt5_login is null or p_mt5_login not between 1 and 9007199254740991
     or p_mt5_server is null or p_mt5_server !~ '^[A-Za-z0-9_. -]{1,100}$'
     or p_mt5_server <> btrim(p_mt5_server) or btrim(p_mt5_server)=''
     or p_planned_account_size is null or p_planned_account_size not between .01 and 1000000000000
     or p_planned_account_size<>round(p_planned_account_size,2) then
    raise exception 'Invalid account details' using errcode='22023';
  end if;
  -- Serialize equivalent broker identities, including case variants.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_mt5_login::text||':'||lower(p_mt5_server),0));
  if exists(select 1 from public.aureon_accounts where mt5_login=p_mt5_login and lower(mt5_server)=lower(p_mt5_server)) then
    raise exception 'Account already registered' using errcode='23505';
  end if;
  new_id := 'acct_'||replace(pg_catalog.gen_random_uuid()::text,'-','');
  insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server,planned_account_size,entry_release_enabled)
    values(new_id,uid,btrim(p_label),p_category,p_mt5_login,p_mt5_server,p_planned_account_size,false);
  -- Existing seed_profile trigger creates the command and disabled legacy strategy rows.
  -- Abort the entire registration if those safety invariants are not present.
  if not exists(select 1 from public.aureon_account_commands where profile_id=new_id and not algo_enabled)
     or exists(select 1 from public.aureon_strategy_controls where profile_id=new_id and enabled) then
    raise exception 'Account seed is not safely paused';
  end if;
  insert into public.aureon_v3_runtime(profile_id) values(new_id) on conflict do nothing;
  if not exists(select 1 from public.aureon_v3_runtime where profile_id=new_id and not armed) then
    raise exception 'Account runtime is not safely paused';
  end if;
  return new_id;
end $$;
revoke all on function aureon_onboarding_private.register_account(text,text,bigint,text,numeric) from public,anon,authenticated;
grant execute on function aureon_onboarding_private.register_account(text,text,bigint,text,numeric) to authenticated;

create or replace function public.aureon_register_account(
  p_label text,p_category text,p_mt5_login bigint,p_mt5_server text,p_planned_account_size numeric
) returns text language sql security invoker set search_path='' as $$
  select aureon_onboarding_private.register_account(p_label,p_category,p_mt5_login,p_mt5_server,p_planned_account_size)
$$;
revoke all on function public.aureon_register_account(text,text,bigint,text,numeric) from public,anon,authenticated;
grant execute on function public.aureon_register_account(text,text,bigint,text,numeric) to authenticated;
commit;
