-- Disposable DB only, after all migrations; all data rolls back.
begin;
insert into auth.users(id,aud,role,email) values
('20000000-0000-4000-8000-000000000001','authenticated','authenticated','risk-owner@example.invalid'),
('20000000-0000-4000-8000-000000000002','authenticated','authenticated','risk-other@example.invalid');
insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server)
values ('risk-a','20000000-0000-4000-8000-000000000001','Demo A','PERSONAL_DEMO',301,'Fixture-Demo'),
       ('risk-b','20000000-0000-4000-8000-000000000002','Demo B','PERSONAL_DEMO',302,'Fixture-Demo');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$
declare settings jsonb := '[{"strategy_id":"STRAT_01_LIQUIDITY_CHOCH_FVG","risk_per_trade_pct":1,"daily_loss_pct":10},
{"strategy_id":"STRAT_02_BREAK_RETEST","risk_per_trade_pct":1,"daily_loss_pct":4},
{"strategy_id":"STRAT_03_BREAKER_BLOCK","risk_per_trade_pct":1,"daily_loss_pct":2}]';
result jsonb;
begin
  result := public.aureon_save_risk_config('risk-a',0,1,10,settings);
  if result->>'revision'<>'1' then raise exception 'Wrong revision'; end if;
  if not exists(select 1 from public.aureon_accounts where id='risk-a' and risk_pct=1 and daily_loss_pct=10 and max_dd_pct=5 and not entry_release_enabled and risk_config_revision=1) then
    raise exception 'Risk save failed or changed other settings';
  end if;
  if (select count(*) from public.aureon_strategy_controls where profile_id='risk-a' and risk_config_revision=1 and risk_per_trade_pct=1 and not enabled)<>3 then
    raise exception 'Strategy risk save was not atomic';
  end if;
  if (select count(*) from public.aureon_risk_audit where profile_id='risk-a')<>1 then raise exception 'Audit missing'; end if;
  begin perform public.aureon_save_risk_config('risk-b',0,1,10,settings);
    raise exception 'Foreign edit allowed'; exception when insufficient_privilege then null; end;
  begin perform public.aureon_save_risk_config('risk-a',0,1,10,settings);
    raise exception 'Stale edit allowed'; exception when serialization_failure then null; end;
  begin perform public.aureon_save_risk_config('risk-a',1,1,3,settings);
    raise exception 'Strategy exceeded account cap'; exception when invalid_parameter_value then null; end;
  begin perform public.aureon_save_risk_config('risk-a',1,1,10,settings||settings);
    raise exception 'Duplicate strategy accepted'; exception when invalid_parameter_value then null; end;
  begin update public.aureon_accounts set daily_loss_pct=99 where id='risk-a';
    raise exception 'Direct update allowed'; exception when insufficient_privilege then null; end;
  begin update public.aureon_strategy_controls set daily_loss_pct=99 where profile_id='risk-a';
    raise exception 'Direct strategy update allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.aureon_accounts set entry_release_enabled=true where id='risk-a';
update public.aureon_account_commands set algo_enabled=true where profile_id='risk-a';
set local role authenticated;
do $$ begin
  begin perform public.aureon_save_risk_config('risk-a',1,1,10,'[]');
    raise exception 'Armed risk edits allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  if has_function_privilege('public.aureon_save_risk_config(text,integer,numeric,numeric,jsonb)','EXECUTE') then raise exception 'Anonymous risk mutation allowed'; end if;
end $$;
reset role;
rollback;
