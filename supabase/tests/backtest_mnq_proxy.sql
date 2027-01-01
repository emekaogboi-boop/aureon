begin;
update public.aureon_backtest_config set enabled=true where singleton;
insert into auth.users (id,aud,role,email) values
 ('30000000-0000-4000-8000-00000000000a','authenticated','authenticated','original-fib-fixture-a@example.invalid'),
 ('30000000-0000-4000-8000-0000000000ff','authenticated','authenticated','original-fib-worker@example.invalid');
insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server) values
 ('fib-test-a','30000000-0000-4000-8000-00000000000a','Demo A','PERSONAL_DEMO',9101,'Fixture-Demo');
insert into public.aureon_backtest_workers(user_id,label) values
 ('30000000-0000-4000-8000-0000000000ff','fixture-worker');
create temp table fib_ctx(p jsonb);
grant select on fib_ctx to authenticated;
insert into fib_ctx values ('{"strategy":"orb_fib_original","risk_usd":1000,"start_date":"2024-01-02","end_date":"2024-03-28","orb_minutes":15,"method":"B","starting_balance":100000,"risk_percent":1,"reward_risk":2,"commission_percent":0.004,"slippage_points":1,"sizing":"mnq_proxy","dataset":"strict","confirmation_minutes":5,"fib_percent":50,"stop_buffer_points":0.25,"entry_cutoff":720,"session_exit":960}');
do $$ declare p jsonb := (select f.p from fib_ctx f); begin
  if public.aureon_backtest_invalid_reason(p) is not null then raise exception 'Valid fib config rejected'; end if;
  if public.aureon_backtest_invalid_reason(p || '{"fib_percent":100}') is null
    or public.aureon_backtest_invalid_reason(p || '{"stop_buffer_points":0.1}') is null
    or public.aureon_backtest_invalid_reason(p || '{"entry_cutoff":960}') is null
    or public.aureon_backtest_invalid_reason(p - 'risk_usd') is null
    or public.aureon_backtest_invalid_reason(p || '{"risk_usd":0}') is null
    or public.aureon_backtest_invalid_reason(p || '{"risk_percent":2}') is null
    or public.aureon_backtest_invalid_reason(p - 'fib_percent') is null then raise exception 'Invalid fib config accepted'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
select public.aureon_backtest_worker_claim('{"engine":"phase9-nq-original-fib"}');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000a',true);
do $$ declare p jsonb := (select fib_ctx.p from fib_ctx); begin
  if public.aureon_backtest_submit(p)->>'status' <> 'INVALID' then raise exception 'Old worker accepted MNQ'; end if;
  if public.aureon_backtest_submit(p - array['strategy','risk_usd','confirmation_minutes','fib_percent','stop_buffer_points','entry_cutoff','session_exit'])->>'status' <> 'INVALID' then raise exception 'Old worker accepted standard ORB MNQ'; end if;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
select public.aureon_backtest_worker_claim('{"engine":"phase10-nq-mnq-proxy"}');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000a',true);
do $$ declare p jsonb := (select fib_ctx.p from fib_ctx); begin
  if public.aureon_backtest_submit(p)->>'status' <> 'ACCEPTED' then raise exception 'MNQ submission rejected'; end if;
  if public.aureon_backtest_submit(p - array['strategy','risk_usd','confirmation_minutes','fib_percent','stop_buffer_points','entry_cutoff','session_exit'])->>'status' <> 'ACCEPTED' then raise exception 'Standard ORB MNQ rejected'; end if;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
do $$ declare r jsonb; begin
  r := public.aureon_backtest_worker_claim('{"engine":"phase9-nq-original-fib"}');
  if r->'job' is distinct from 'null'::jsonb then raise exception 'Old worker claimed MNQ'; end if;
  r := public.aureon_backtest_worker_claim('{"engine":"phase10-nq-mnq-proxy"}');
  if r->'job'->'parameters' is distinct from (select p from fib_ctx) then raise exception 'MNQ worker did not receive exact params'; end if;
end $$;
reset role;
rollback;
