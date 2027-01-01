begin;
update public.aureon_backtest_config set enabled=true where singleton;
insert into auth.users (id,aud,role,email) values
 ('30000000-0000-4000-8000-00000000000a','authenticated','authenticated','original-fib-fixture-a@example.invalid'),
 ('30000000-0000-4000-8000-0000000000ff','authenticated','authenticated','original-fib-worker@example.invalid');
insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server) values
 ('fib-test-a','30000000-0000-4000-8000-00000000000a','Demo A','PERSONAL_DEMO',9101,'Fixture-Demo');
insert into public.aureon_backtest_workers(user_id,label) values
 ('30000000-0000-4000-8000-0000000000ff','fixture-worker');

create temp table research_ctx(p jsonb);
grant select on research_ctx to authenticated;
insert into research_ctx values
('{"strategy":"orb_breakout","risk_usd":1000,"start_date":"2024-01-02","end_date":"2024-03-28","orb_minutes":30,"method":"B","starting_balance":100000,"risk_percent":1,"reward_risk":2,"commission_percent":0.004,"slippage_points":1,"sizing":"mnq_proxy","dataset":"strict","confirmation_minutes":30,"stop_buffer_points":0.25,"entry_cutoff":945,"session_exit":950,"breakout_buffer_points":0}'),
('{"strategy":"orb_retest","risk_usd":1000,"start_date":"2024-01-02","end_date":"2024-03-28","orb_minutes":15,"method":"B","starting_balance":100000,"risk_percent":1,"reward_risk":2,"commission_percent":0.004,"slippage_points":1,"sizing":"whole","dataset":"strict","confirmation_minutes":5,"stop_buffer_points":0.25,"entry_cutoff":720,"session_exit":950}'),
('{"strategy":"choch_fvg","risk_usd":1000,"start_date":"2024-01-02","end_date":"2024-03-28","orb_minutes":15,"method":"B","starting_balance":100000,"risk_percent":1,"reward_risk":2,"commission_percent":0.004,"slippage_points":1,"sizing":"fractional","dataset":"strict","confirmation_minutes":5,"stop_buffer_points":0.25,"entry_cutoff":945,"session_exit":950,"htf_minutes":60,"motivation_percent":50,"entry_percent":50}');
do $$ declare r jsonb; begin
  for r in select p from research_ctx loop
    if public.aureon_backtest_invalid_reason(r) is not null then raise exception 'Valid research rejected: %', public.aureon_backtest_invalid_reason(r); end if;
    if public.aureon_backtest_invalid_reason(r - 'risk_usd') is null or public.aureon_backtest_invalid_reason(r || '{"risk_usd":0}') is null or public.aureon_backtest_invalid_reason(r || '{"stop_buffer_points":0.1}') is null then raise exception 'Invalid research accepted'; end if;
  end loop;
  r := (select p from research_ctx where p->>'strategy'='orb_breakout');
  if public.aureon_backtest_invalid_reason(r || '{"method":"A"}') is not null or public.aureon_backtest_invalid_reason(r || '{"entry_cutoff":630}') is null or public.aureon_backtest_invalid_reason(r - 'breakout_buffer_points') is null then raise exception 'Breakout validation error'; end if;
  r := (select p from research_ctx where p->>'strategy'='orb_retest');
  if public.aureon_backtest_invalid_reason(r || '{"method":"A"}') is null then raise exception 'Retest accepted immediate mode'; end if;
  r := (select p from research_ctx where p->>'strategy'='choch_fvg');
  if public.aureon_backtest_invalid_reason(r || '{"htf_minutes":10}') is null or public.aureon_backtest_invalid_reason(r || '{"entry_percent":100}') is null or public.aureon_backtest_invalid_reason(r - 'motivation_percent') is null then raise exception 'Invalid CHOCH accepted'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
select public.aureon_backtest_worker_claim('{"engine":"phase10-nq-mnq-proxy"}');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000a',true);
do $$ declare r jsonb; begin
  for r in select p from research_ctx loop
    if public.aureon_backtest_submit(r)->>'status' <> 'INVALID' then raise exception 'Old worker accepted new strategy'; end if;
  end loop;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
select public.aureon_backtest_worker_claim('{"engine":"phase11-structure-research"}');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000a',true);
do $$ declare r jsonb; begin
  r := (select p from research_ctx where p->>'strategy'='orb_breakout');
  if public.aureon_backtest_submit(r)->>'status' <> 'ACCEPTED' then raise exception 'New worker submission rejected'; end if;
  r := (select p from research_ctx where p->>'strategy'='choch_fvg');
  if public.aureon_backtest_submit(r)->>'status' <> 'ACCEPTED' then raise exception 'New worker CHOCH rejected'; end if;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
do $$ declare r jsonb; begin
  r := public.aureon_backtest_worker_claim('{"engine":"phase10-nq-mnq-proxy"}');
  if r->'job' is distinct from 'null'::jsonb then raise exception 'Old worker claimed research'; end if;
  r := public.aureon_backtest_worker_claim('{"engine":"phase11-structure-research"}');
  if r->'job'->'parameters' is distinct from (select p from research_ctx where p->>'strategy'='orb_breakout') then raise exception 'New worker did not get exact params'; end if;
end $$;
reset role;
rollback;
