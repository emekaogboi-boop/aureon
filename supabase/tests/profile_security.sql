-- Run as postgres in a disposable Supabase project AFTER applying all migrations.
-- The transaction always rolls back (with ON_ERROR_STOP enabled in psql).
begin;
insert into auth.users (id,aud,role,email)
values ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','aureon-fixture-a@example.invalid'),
       ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','aureon-fixture-b@example.invalid');
insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server)
values ('security-test-a','10000000-0000-4000-8000-000000000001','Demo A','PERSONAL_DEMO',101,'Fixture-Demo'),
       ('security-test-b','10000000-0000-4000-8000-000000000002','Demo B','PERSONAL_DEMO',102,'Fixture-Demo'),
       ('security-test-prop','10000000-0000-4000-8000-000000000001','Prop A','PROP_EVALUATION',103,'Fixture-Prop');

-- Reused broker ticket permitted across different profiles, never within one profile.
insert into public.trades(profile_id,ticket,direction)
values ('security-test-a',123,'LONG'), ('security-test-b',123,'LONG'), (null,123,'LONG');
insert into public.autopsy_events(profile_id,event_type)
values ('security-test-a','fixture'), ('security-test-b','fixture'), (null,'legacy');
insert into public.aureon_profile_state(profile_id,kind,payload)
values ('security-test-a','NEWS','{}'),('security-test-b','NEWS','{}');

set local role anon;
do $$ begin
  if has_table_privilege('public.trades','SELECT') or has_table_privilege('public.bot_status','SELECT')
     or has_table_privilege('public.strategy_controls','SELECT')
     or has_table_privilege('public.aureon_accounts','SELECT')
     or has_column_privilege('public.aureon_account_commands','algo_enabled','UPDATE')
  then raise exception 'Anonymous privileges remain'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$
declare n int;
begin
  select count(*) into n from public.aureon_accounts where id like 'security-test-%';
  if n<>2 then raise exception 'Owner account visibility incorrect'; end if;
  select count(*) into n from public.trades where ticket=123;
  if n<>1 then raise exception 'Trade isolation or legacy quarantine failed'; end if;
  select count(*) into n from public.autopsy_events where event_type in ('fixture','legacy');
  if n<>1 then raise exception 'Autopsy isolation failed'; end if;
  select count(*) into n from public.aureon_profile_state where kind='NEWS';
  if n<>1 then raise exception 'State isolation failed'; end if;

  update public.aureon_strategy_controls set enabled=true where profile_id='security-test-a' and strategy_id='STRAT_01_LIQUIDITY_CHOCH_FVG';
  get diagnostics n = row_count;
  if n<>1 then raise exception 'Own strategy update did not persist'; end if;

  update public.aureon_strategy_controls set enabled=true where profile_id='security-test-b';
  get diagnostics n = row_count;
  if n<>0 then raise exception 'Cross-account strategy write allowed'; end if;
  update public.aureon_account_commands set algo_enabled=false where profile_id='security-test-b';
  get diagnostics n = row_count;
  if n<>0 then raise exception 'Cross-account command write allowed'; end if;

  begin
    update public.aureon_account_commands set algo_enabled=true where profile_id='security-test-a';
    raise exception 'Locked demo was armed';
  exception when insufficient_privilege then null; end;
  begin
    update public.aureon_accounts set entry_release_enabled=true where id='security-test-a';
    raise exception 'Owner can change release';
  exception when insufficient_privilege then null; end;
  begin
    update public.trades set pnl=999 where profile_id='security-test-a';
    raise exception 'Owner can forge telemetry';
  exception when insufficient_privilege then null; end;
  begin
    update public.aureon_strategy_controls set risk_per_trade_pct=99 where profile_id='security-test-a';
    raise exception 'Owner can change unvalidated risk';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Isolated test of release lifecycle. Never set this true on a connected account yet.
update public.aureon_accounts set entry_release_enabled=true where id='security-test-a';
set local role authenticated;
update public.aureon_account_commands set algo_enabled=true where profile_id='security-test-a';
do $$ begin
  if not exists(select 1 from public.aureon_account_commands where profile_id='security-test-a' and algo_enabled) then
    raise exception 'Released demo command missing';
  end if;
  if not exists(select 1 from public.aureon_command_audit where profile_id='security-test-a' and command='MASTER' and user_id='10000000-0000-4000-8000-000000000001' and new_enabled) then
    raise exception 'Command audit missing';
  end if;
end $$;
reset role;
update public.aureon_accounts set entry_release_enabled=false where id='security-test-a';
do $$ begin
  if exists(select 1 from public.aureon_account_commands where profile_id='security-test-a' and algo_enabled) then
    raise exception 'Relock did not clear master command';
  end if;
  begin
    update public.aureon_accounts set mt5_login=555 where id='security-test-a';
    raise exception 'Identity mutation should fail' using errcode='XX000';
  exception when raise_exception then null; end;
  begin
    update public.aureon_accounts set entry_release_enabled=true where id='security-test-prop';
    raise exception 'Prop release should fail';
  exception when check_violation then null; end;
end $$;
rollback;
