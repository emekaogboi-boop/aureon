-- Run manually ONLY on the verified, flat personal-demo account with MT5,
-- old bridge and dashboard entries paused. Never run to authorize orders.
begin;
do $$
declare
  a public.aureon_accounts%rowtype;
  command_on boolean;
  prior jsonb;
  revision integer;
begin
  select * into strict a from public.aureon_accounts
    where id='local-validation-261' and category='PERSONAL_DEMO'
      and risk_basis='EQUITY' and dd_mode='STATIC' for update;
  select algo_enabled into strict command_on from public.aureon_account_commands
    where profile_id=a.id for update;
  if command_on is distinct from false then
    raise exception 'Pause the master command before preparing the demo';
  end if;
  perform 1 from public.aureon_strategy_controls where profile_id=a.id for update;
  if (select count(*) from public.aureon_strategy_controls where profile_id=a.id)<>3 then
    raise exception 'Exactly three scoped strategy controls required';
  end if;
  select jsonb_build_object('risk_pct',a.risk_pct,'daily_loss_pct',a.daily_loss_pct,
    'max_dd_pct',a.max_dd_pct,'entry_release_enabled',a.entry_release_enabled,
    'revision',a.risk_config_revision,'strategies',jsonb_agg(to_jsonb(s) order by s.strategy_id))
    into prior from public.aureon_strategy_controls s where s.profile_id=a.id;
  revision := a.risk_config_revision+1;
  update public.aureon_accounts set risk_pct=1,daily_loss_pct=10,max_dd_pct=10,
    entry_release_enabled=false,risk_config_revision=revision where id=a.id;
  update public.aureon_strategy_controls set risk_per_trade_pct=1,daily_loss_pct=10,
    enabled=true,risk_config_revision=revision,updated_at_utc=now() where profile_id=a.id;
  -- Record the affected account owner; actor is explicitly administrator SQL.
  insert into public.aureon_risk_audit(profile_id,user_id,old_settings,new_settings)
    select a.id,a.owner_id,prior,jsonb_build_object('actor_type','administrator SQL',
      'risk_pct',1,'daily_loss_pct',10,'max_dd_pct',10,'entry_release_enabled',false,
      'revision',revision,'strategies',jsonb_agg(to_jsonb(s) order by s.strategy_id))
    from public.aureon_strategy_controls s where s.profile_id=a.id;
end $$;
commit;
select id,category,risk_pct,daily_loss_pct,max_dd_pct,entry_release_enabled,risk_config_revision
from public.aureon_accounts where id='local-validation-261';
