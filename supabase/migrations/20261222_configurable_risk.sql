-- Editable owner-scoped risk configuration. Review and test in isolation first.
-- Existing account limits and release flags are intentionally preserved.
begin;
alter table public.aureon_accounts add column risk_config_revision integer not null default 0 check (risk_config_revision >= 0);
alter table public.aureon_strategy_controls
  add column daily_loss_pct numeric(6,3) not null default 1 check (daily_loss_pct > 0 and daily_loss_pct <= 100),
  add column risk_config_revision integer not null default 0 check (risk_config_revision >= 0);
update public.aureon_strategy_controls s set daily_loss_pct=a.daily_loss_pct
from public.aureon_accounts a where a.id=s.profile_id;

create table public.aureon_risk_audit (
  id bigint generated always as identity primary key,
  profile_id text not null references public.aureon_accounts(id) on delete restrict,
  user_id uuid not null,
  old_settings jsonb not null,
  new_settings jsonb not null,
  created_at_utc timestamptz not null default now()
);
alter table public.aureon_risk_audit enable row level security;
revoke all on public.aureon_risk_audit from public, anon, authenticated;
grant select on public.aureon_risk_audit to authenticated, service_role;
create policy risk_audit_read_own on public.aureon_risk_audit for select to authenticated
using (exists(select 1 from public.aureon_accounts a where a.id=profile_id and a.owner_id=(select auth.uid())));

-- Only the three risk fields are editable, atomically and while master is paused.
-- No grant of direct UPDATE privileges or change to release, identity or drawdown.
create function public.aureon_save_risk_config(
  p_profile_id text, p_expected_revision integer, p_risk_pct numeric,
  p_daily_loss_pct numeric, p_strategies jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.aureon_accounts%rowtype;
  item jsonb;
  command_on boolean;
  ids text[] := array[]::text[];
  sid text;
  risk numeric;
  daily numeric;
  previous jsonb;
  revision integer;
begin
  select * into a from public.aureon_accounts
    where id=p_profile_id and owner_id=auth.uid() for update;
  if not found or auth.uid() is null then
    raise exception 'Account not found' using errcode='42501';
  end if;
  select algo_enabled into command_on from public.aureon_account_commands
    where profile_id=a.id for update;
  if not found or command_on is distinct from false then
    raise exception 'Pause account before editing risk' using errcode='42501';
  end if;
  if p_expected_revision is distinct from a.risk_config_revision then
    raise exception 'Risk settings changed; reload' using errcode='40001';
  end if;
  if p_risk_pct is null or p_daily_loss_pct is null
    or not (p_risk_pct between .001 and 100 and p_daily_loss_pct between .001 and 100)
    or trunc(p_risk_pct,3)<>p_risk_pct or trunc(p_daily_loss_pct,3)<>p_daily_loss_pct
    or p_risk_pct>p_daily_loss_pct
    or jsonb_typeof(p_strategies) is distinct from 'array' then
    raise exception 'Invalid account limits' using errcode='22023';
  end if;
  if jsonb_array_length(p_strategies)<>3 then
    raise exception 'Exactly three strategies required' using errcode='22023';
  end if;
  if (select count(*) from public.aureon_strategy_controls where profile_id=a.id)<>3 then
    raise exception 'Missing strategy controls' using errcode='22023';
  end if;
  for item in select value from jsonb_array_elements(p_strategies) loop
    if jsonb_typeof(item) is distinct from 'object'
      or not (item ?& array['strategy_id','risk_per_trade_pct','daily_loss_pct'])
      or (item - 'strategy_id' - 'risk_per_trade_pct' - 'daily_loss_pct') <> '{}'::jsonb
      or jsonb_typeof(item->'strategy_id') is distinct from 'string'
      or jsonb_typeof(item->'risk_per_trade_pct') is distinct from 'number'
      or jsonb_typeof(item->'daily_loss_pct') is distinct from 'number' then
      raise exception 'Invalid strategy settings' using errcode='22023';
    end if;
    sid := item->>'strategy_id';
    risk := (item->>'risk_per_trade_pct')::numeric;
    daily := (item->>'daily_loss_pct')::numeric;
    if sid not in ('STRAT_01_LIQUIDITY_CHOCH_FVG','STRAT_02_BREAK_RETEST','STRAT_03_BREAKER_BLOCK')
      or sid=any(ids) or not (risk between .001 and p_risk_pct and daily between .001 and p_daily_loss_pct and risk<=daily)
      or trunc(risk,3)<>risk or trunc(daily,3)<>daily then
      raise exception 'Invalid or duplicate strategy limits' using errcode='22023';
    end if;
    ids := array_append(ids,sid);
  end loop;
  select jsonb_build_object('risk_pct',a.risk_pct,'daily_loss_pct',a.daily_loss_pct,
    'revision',a.risk_config_revision,'strategies',jsonb_agg(jsonb_build_object('strategy_id',strategy_id,
    'risk_per_trade_pct',risk_per_trade_pct,'daily_loss_pct',daily_loss_pct) order by strategy_id))
    into previous from public.aureon_strategy_controls where profile_id=a.id;
  revision := a.risk_config_revision+1;
  update public.aureon_accounts set risk_pct=p_risk_pct,daily_loss_pct=p_daily_loss_pct,
      risk_config_revision=revision where id=a.id;
  for item in select value from jsonb_array_elements(p_strategies) loop
    update public.aureon_strategy_controls set risk_per_trade_pct=(item->>'risk_per_trade_pct')::numeric,
      daily_loss_pct=(item->>'daily_loss_pct')::numeric,risk_config_revision=revision,updated_at_utc=now()
      where profile_id=a.id and strategy_id=item->>'strategy_id';
    if not found then raise exception 'Missing strategy controls' using errcode='22023'; end if;
  end loop;
  insert into public.aureon_risk_audit(profile_id,user_id,old_settings,new_settings) values
    (a.id,auth.uid(),previous,jsonb_build_object('risk_pct',p_risk_pct,'daily_loss_pct',p_daily_loss_pct,
      'revision',revision,'strategies',p_strategies));
  return jsonb_build_object('profile_id',a.id,'revision',revision);
end $$;
revoke all on function public.aureon_save_risk_config(text,integer,numeric,numeric,jsonb) from public, anon, authenticated;
grant execute on function public.aureon_save_risk_config(text,integer,numeric,numeric,jsonb) to authenticated;
commit;
