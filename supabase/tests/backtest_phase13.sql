begin;
update public.aureon_backtest_config set enabled=true where singleton;
insert into auth.users (id,aud,role,email) values
 ('30000000-0000-4000-8000-00000000000a','authenticated','authenticated','original-fib-fixture-a@example.invalid'),
 ('30000000-0000-4000-8000-0000000000ff','authenticated','authenticated','original-fib-worker@example.invalid');
insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server) values
 ('fib-test-a','30000000-0000-4000-8000-00000000000a','Demo A','PERSONAL_DEMO',9101,'Fixture-Demo');
insert into public.aureon_backtest_workers(user_id,label) values
 ('30000000-0000-4000-8000-0000000000ff','fixture-worker');

create temp table phase12_ctx(p jsonb);
grant select on phase12_ctx to authenticated;
insert into phase12_ctx values
('{"orb_minutes":15,"method":"B","risk_percent":1,"risk_usd":1000,"reward_risk":2,"commission_percent":0.004,"slippage_points":1,"sizing":"mnq_proxy","dataset":"strict","confirmation_minutes":5,"atr_period":10,"threshold":1,"stop_multiple":2,"entry_start":600,"entry_cutoff":945,"session_exit":950,"strategy":"nq_noise_band","lookback":10,"starting_balance":100000,"start_date":"2024-01-02","end_date":"2024-03-28"}'),
('{"orb_minutes":15,"method":"B","risk_percent":1,"risk_usd":1000,"reward_risk":2,"commission_percent":0.004,"slippage_points":1,"sizing":"mnq_proxy","dataset":"strict","confirmation_minutes":5,"atr_period":10,"threshold":0.1,"stop_multiple":2,"entry_start":600,"entry_cutoff":945,"session_exit":950,"strategy":"nq_volatility_breakout","lookback":12,"starting_balance":100000,"start_date":"2024-01-02","end_date":"2024-03-28"}'),
('{"orb_minutes":15,"method":"B","risk_percent":1,"risk_usd":1000,"reward_risk":2,"commission_percent":0.004,"slippage_points":0.05,"sizing":"gold_ounces","dataset":"strict","confirmation_minutes":5,"atr_period":10,"threshold":1,"stop_multiple":2,"entry_start":420,"entry_cutoff":1140,"session_exit":1200,"strategy":"gold_session_momentum","lookback":6,"starting_balance":100000,"start_date":"2024-01-02","end_date":"2024-03-28"}'),
('{"orb_minutes":15,"method":"B","risk_percent":1,"risk_usd":1000,"reward_risk":2,"commission_percent":0.004,"slippage_points":0.05,"sizing":"gold_ounces","dataset":"strict","confirmation_minutes":5,"atr_period":10,"threshold":0.1,"stop_multiple":2,"entry_start":420,"entry_cutoff":1140,"session_exit":1200,"strategy":"gold_daily_breakout","starting_balance":100000,"start_date":"2024-01-02","end_date":"2024-03-28"}'),
('{"orb_minutes":15,"method":"B","risk_percent":1,"risk_usd":1000,"reward_risk":2,"commission_percent":0.004,"slippage_points":0.05,"sizing":"gold_ounces","dataset":"strict","confirmation_minutes":5,"atr_period":10,"threshold":0.1,"stop_multiple":2,"entry_start":180,"entry_cutoff":720,"session_exit":900,"strategy":"gold_asia_breakout","range_minutes":180,"starting_balance":100000,"start_date":"2024-01-02","end_date":"2024-03-28"}'),
('{"orb_minutes":15,"method":"B","risk_percent":1,"risk_usd":1000,"reward_risk":2,"commission_percent":0.004,"slippage_points":0.05,"sizing":"gold_ounces","dataset":"strict","confirmation_minutes":60,"atr_period":5,"threshold":0.1,"stop_multiple":2,"entry_start":540,"entry_cutoff":1140,"session_exit":1200,"strategy":"gold_h1_trend","lookback":8,"fast_period":3,"starting_balance":100000,"start_date":"2024-01-02","end_date":"2024-03-28"}');
insert into phase12_ctx
select p || jsonb_build_object('strategy','gc_'||substr(p->>'strategy',6),'sizing','gc_whole','slippage_points',0.1)
from phase12_ctx where p->>'strategy' like 'gold_%';
do $$ declare r jsonb; begin
  for r in select p from phase12_ctx where p->>'strategy' like 'gc_%' loop
    if public.aureon_backtest_invalid_reason(r) is not null then raise exception 'GC rejected: %',public.aureon_backtest_invalid_reason(r); end if;
    if public.aureon_backtest_invalid_reason(r||'{"sizing":"mgc_proxy","dataset":"full","slippage_points":0.2}') is not null then raise exception 'GC proxy rejected'; end if;
    if public.aureon_backtest_invalid_reason(r-'sizing') is null or public.aureon_backtest_invalid_reason(r||'{"slippage_points":0.05}') is null
      or public.aureon_backtest_invalid_reason(r||'{"start_date":"2021-12-30"}') is null
      or public.aureon_backtest_invalid_reason(r||'{"sizing":"gold_ounces"}') is null then raise exception 'Invalid GC accepted'; end if;
  end loop;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
select public.aureon_backtest_worker_claim('{"engine":"phase12-multi-market-research","gold_coverage_start":"2024-01-01","gold_coverage_end":"2024-12-31"}');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000a',true);
do $$ declare r jsonb; begin
  r := (select p from phase12_ctx where p->>'strategy'='gc_asia_breakout');
  if public.aureon_backtest_submit(r)->>'status'<>'INVALID' then raise exception 'Legacy accepted GC'; end if;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
select public.aureon_backtest_worker_claim('{"engine":"phase13-gold-futures-research","gc_coverage_start":"2024-01-01","gc_coverage_end":"2024-12-31","gold_coverage_start":"2024-01-01","gold_coverage_end":"2024-12-31"}');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000a',true);
do $$ declare r jsonb; begin
  r := (select p from phase12_ctx where p->>'strategy'='gc_asia_breakout');
  if public.aureon_backtest_overview()->'worker'->>'gc_coverage_start'<>'2024-01-01' then raise exception 'Missing GC overview'; end if;
  if public.aureon_backtest_submit(r||'{"end_date":"2025-01-01"}')->>'status'<>'INVALID' then raise exception 'Wrong GC coverage accepted'; end if;
  if public.aureon_backtest_submit(r)->>'status'<>'ACCEPTED' then raise exception 'GC submission rejected'; end if;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-0000000000ff',true);
do $$ declare r jsonb; begin
  r:=public.aureon_backtest_worker_claim('{"engine":"phase12-multi-market-research"}');
  if r->'job' is distinct from 'null'::jsonb then raise exception 'Old worker claimed GC'; end if;
  r:=public.aureon_backtest_worker_claim('{"engine":"phase13-gold-futures-research","gc_coverage_start":"2024-01-01","gc_coverage_end":"2024-12-31"}');
  if r->'job'->'parameters'->>'strategy' is distinct from 'gc_asia_breakout' then raise exception 'New worker did not claim GC'; end if;
end $$;
reset role;
rollback;
