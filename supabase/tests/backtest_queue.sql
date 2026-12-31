-- Run as postgres in a disposable Supabase project AFTER applying all migrations, with ON_ERROR_STOP.
-- The transaction always rolls back. now() is fixed inside a transaction, so elapsed time is simulated
-- by moving stored timestamps into the past.
begin;
update public.aureon_backtest_config set enabled = true where singleton;
insert into auth.users (id,aud,role,email) values
  ('20000000-0000-4000-8000-00000000000a','authenticated','authenticated','backtest-fixture-a@example.invalid'),
  ('20000000-0000-4000-8000-00000000000b','authenticated','authenticated','backtest-fixture-b@example.invalid'),
  ('20000000-0000-4000-8000-00000000000c','authenticated','authenticated','backtest-fixture-c@example.invalid'),
  ('20000000-0000-4000-8000-00000000000d','authenticated','authenticated','backtest-fixture-d@example.invalid'),
  ('20000000-0000-4000-8000-0000000000ff','authenticated','authenticated','backtest-fixture-worker@example.invalid');
insert into public.aureon_accounts(id,owner_id,label,category,mt5_login,mt5_server) values
  ('backtest-test-a','20000000-0000-4000-8000-00000000000a','Demo A','PERSONAL_DEMO',9101,'Fixture-Demo'),
  ('backtest-test-b','20000000-0000-4000-8000-00000000000b','Demo B','PERSONAL_DEMO',9102,'Fixture-Demo'),
  ('backtest-test-d','20000000-0000-4000-8000-00000000000d','Demo D','PERSONAL_DEMO',9104,'Fixture-Demo');
insert into public.aureon_backtest_workers(user_id,label) values
  ('20000000-0000-4000-8000-0000000000ff','fixture-worker');

create temp table bt_ctx (k text primary key, v text) on commit drop;
grant all on bt_ctx to authenticated;
insert into bt_ctx values ('params', '{"start_date":"2024-01-02","end_date":"2024-03-28","orb_minutes":5,"method":"A",
  "starting_balance":100000,"risk_percent":1,"reward_risk":1,"commission_percent":0.004,"slippage_points":1,
  "sizing":"fractional","dataset":"strict"}');
create temp table bt_trading_before on commit drop as
  select (select count(*) from public.aureon_account_commands where algo_enabled) as armed,
         (select count(*) from public.aureon_strategy_controls where enabled) as enabled_strategies,
         (select md5(string_agg(id || risk_pct::text || entry_release_enabled::text, ',' order by id))
            from public.aureon_accounts) as accounts_digest;

-- 1. Anonymous callers reach nothing.
set local role anon;
do $$ begin
  if has_table_privilege('public.aureon_backtest_jobs','SELECT')
     or has_table_privilege('public.aureon_backtest_results','SELECT')
     or has_table_privilege('public.aureon_backtest_trades','SELECT')
     or has_table_privilege('public.aureon_backtest_workers','SELECT')
     or has_table_privilege('public.aureon_backtest_audit','SELECT')
     or has_function_privilege('public.aureon_backtest_submit(jsonb)','EXECUTE')
     or has_function_privilege('public.aureon_backtest_overview()','EXECUTE')
     or has_function_privilege('public.aureon_backtest_worker_claim(jsonb)','EXECUTE')
     or has_function_privilege('public.aureon_backtest_reap()','EXECUTE')
  then raise exception 'Anonymous backtest privileges remain'; end if;
end $$;
reset role;

-- 2. A signed-in user with no assigned account is refused.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000c',true);
do $$ begin
  begin
    perform public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
    raise exception 'Unassigned user queued a backtest';
  exception when insufficient_privilege then null; end;
  begin
    perform public.aureon_backtest_overview();
    raise exception 'Unassigned user read the queue overview';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 3. Owner A: validation, direct writes denied, per-user concurrency limit.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare
  p jsonb := (select v::jsonb from bt_ctx where k='params');
  r jsonb;
  bad jsonb;
begin
  if has_function_privilege('public.aureon_backtest_reap()','EXECUTE')
     or has_function_privilege('public.aureon_backtest_limits()','EXECUTE')
     or has_function_privilege('public.aureon_backtest_require_worker()','EXECUTE')
     or has_table_privilege('public.aureon_backtest_jobs','INSERT')
     or has_table_privilege('public.aureon_backtest_jobs','UPDATE')
     or has_table_privilege('public.aureon_backtest_jobs','DELETE')
     or has_column_privilege('public.aureon_backtest_jobs','worker_id','SELECT')
     or has_table_privilege('public.aureon_backtest_results','INSERT')
     or has_table_privilege('public.aureon_backtest_trades','INSERT')
     or has_table_privilege('public.aureon_backtest_audit','SELECT')
     or has_table_privilege('public.aureon_backtest_workers','SELECT')
  then raise exception 'Authenticated role holds a privilege it should not'; end if;

  foreach bad in array array[
    p - 'dataset', p || '{"timeout_seconds":99999}', p || '{"orb_minutes":7}', p || '{"orb_minutes":"5"}',
    p || '{"start_date":"2024-02-31"}', p || '{"end_date":"2023-01-01"}', p || '{"risk_percent":0}',
    p || '{"risk_percent":101}', p || '{"slippage_points":0.1}', p || '{"starting_balance":"100000"}',
    p || '{"method":"C"}', p || '{"sizing":"lots"}', p || '{"commission_percent":-1}', '[]'::jsonb]
  loop
    r := public.aureon_backtest_submit(bad);
    if r->>'status' <> 'INVALID' then raise exception 'Invalid parameters accepted: %', bad; end if;
  end loop;
  if exists (select 1 from public.aureon_backtest_jobs) then raise exception 'Rejected request left a job'; end if;

  r := public.aureon_backtest_submit(p);
  if r->>'status' <> 'ACCEPTED' or r->'job'->>'status' <> 'QUEUED' or (r->'job'->>'timeout_seconds')::int <> 300
     or r->'job' ? 'owner_id' or r->'job' ? 'worker_id' then
    raise exception 'First submission not accepted cleanly: %', r;
  end if;
  insert into bt_ctx values ('job1', r->'job'->>'id');
  r := public.aureon_backtest_submit(p || '{"method":"B"}');
  if r->>'status' <> 'ACCEPTED' then raise exception 'Second submission refused'; end if;
  insert into bt_ctx values ('job2', r->'job'->>'id');
  r := public.aureon_backtest_submit(p);
  if r->>'status' <> 'TOO_MANY_ACTIVE' then raise exception 'Concurrency limit not enforced: %', r; end if;
  if (select count(*) from public.aureon_backtest_jobs) <> 2 then raise exception 'Owner cannot read own jobs'; end if;
end $$;
reset role;

-- 4. Owner B cannot see, cancel or delete A's runs, and is not a worker.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000b',true);
do $$
declare job1 uuid := (select v::uuid from bt_ctx where k='job1');
begin
  if exists (select 1 from public.aureon_backtest_jobs) then raise exception 'Cross-owner job read'; end if;
  if public.aureon_backtest_cancel(job1)->>'status' <> 'NOT_FOUND' then raise exception 'Cross-owner cancel'; end if;
  if public.aureon_backtest_delete(job1)->>'status' <> 'NOT_FOUND' then raise exception 'Cross-owner delete'; end if;
  begin
    perform public.aureon_backtest_worker_claim(null);
    raise exception 'Ordinary user claimed a job';
  exception when insufficient_privilege then null; end;
  begin
    perform public.aureon_backtest_worker_finish(job1, 'COMPLETED', null, null, '{}'::jsonb);
    raise exception 'Ordinary user finished a job';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select status from public.aureon_backtest_jobs where id = (select v::uuid from bt_ctx where k='job1')) <> 'QUEUED'
  then raise exception 'Cross-owner call changed a job'; end if;
end $$;

-- 5. The worker claims the oldest run, learns no owner identity, and stages a ledger nobody can read yet.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$
declare
  job1 uuid := (select v::uuid from bt_ctx where k='job1');
  r jsonb;
begin
  r := public.aureon_backtest_worker_claim('{"coverage_start":"2021-12-31","coverage_end":"2026-12-29","engine":"fixture"}');
  if (r->'job'->>'id')::uuid <> job1 or r->'job' ? 'owner_id' or r::text like '%00000000000a%' then
    raise exception 'Claim returned the wrong job or leaked the owner: %', r;
  end if;
  if exists (select 1 from public.aureon_backtest_jobs) then raise exception 'Worker can read the jobs table'; end if;
  begin
    perform public.aureon_backtest_worker_claim('{"hostname":"vps"}');
    raise exception 'Unexpected capability key accepted';
  exception when invalid_parameter_value then null; end;
  if (public.aureon_backtest_worker_heartbeat(job1, 10, 61)->>'continue')::boolean is not true then
    raise exception 'Heartbeat refused';
  end if;
  begin
    perform public.aureon_backtest_worker_heartbeat(job1, 62, 61);
    raise exception 'Impossible progress accepted';
  exception when invalid_parameter_value then null; end;
  r := public.aureon_backtest_worker_store_trades(job1, 0, '[{"session":"2024-01-02","net_pnl":857.14},{"session":"2024-01-03","net_pnl":-590.2}]');
  if (r->>'stored')::int <> 2 then raise exception 'Trades not staged'; end if;
  begin
    perform public.aureon_backtest_worker_store_trades(job1, 2, '[1]');
    raise exception 'Non-object trade accepted';
  exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$ begin
  if exists (select 1 from public.aureon_backtest_trades) or exists (select 1 from public.aureon_backtest_results) then
    raise exception 'Half-uploaded results are visible to the owner';
  end if;
  if (select progress_completed from public.aureon_backtest_jobs where status = 'RUNNING') <> 10 then
    raise exception 'Owner cannot see progress';
  end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$
declare
  job1 uuid := (select v::uuid from bt_ctx where k='job1');
  result jsonb := jsonb_build_object('summary',jsonb_build_object('parameters',(select v::jsonb from bt_ctx where k='params'),'metrics','{"trade_count":2,"sessions":2}'::jsonb),'equity_curve','[{},{}]'::jsonb,'monthly','[]'::jsonb,'yearly','[]'::jsonb,'trade_count',2);
begin
  begin
    perform public.aureon_backtest_worker_finish(job1, 'COMPLETED', null, null, result || '{"trade_count":3}');
    raise exception 'Incomplete ledger accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.aureon_backtest_worker_finish(job1, 'CANCELLED', null, null, null);
    raise exception 'Worker cancelled a run nobody asked to cancel';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.aureon_backtest_worker_finish(job1, 'COMPLETED', null, null, jsonb_set(result,'{summary,parameters,method}','"B"'));
    raise exception 'Mismatched result accepted';
  exception when invalid_parameter_value then null; end;
  if public.aureon_backtest_worker_finish(job1, 'COMPLETED', null, null, result)->>'status' <> 'COMPLETED' then
    raise exception 'Completion refused';
  end if;
  if public.aureon_backtest_worker_finish(job1, 'FAILED', 'ENGINE_ERROR', 'late', null)->>'status' <> 'COMPLETED' then
    raise exception 'A finished run was overwritten';
  end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$ begin
  if (select count(*) from public.aureon_backtest_trades) <> 2 or (select trade_count from public.aureon_backtest_results) <> 2 then
    raise exception 'Owner cannot read completed results';
  end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000b',true);
do $$ begin
  if exists (select 1 from public.aureon_backtest_trades) or exists (select 1 from public.aureon_backtest_results) then
    raise exception 'Cross-owner result read';
  end if;
end $$;

-- 6. Cancellation: queued runs end immediately, running runs stop cooperatively and never complete.
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare
  job1 uuid := (select v::uuid from bt_ctx where k='job1');
  job2 uuid := (select v::uuid from bt_ctx where k='job2');
  r jsonb;
begin
  if public.aureon_backtest_cancel(job1)->>'status' <> 'NOT_CANCELLABLE' then raise exception 'Completed run cancelled'; end if;
  r := public.aureon_backtest_cancel(job2);
  if r->>'status' <> 'OK' or r->'job'->>'status' <> 'CANCELLED' then raise exception 'Queued run not cancelled: %', r; end if;
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  if r->>'status' <> 'ACCEPTED' then raise exception 'Slot not freed by cancellation: %', r; end if;
  insert into bt_ctx values ('job3', r->'job'->>'id');
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$
declare job3 uuid := (select v::uuid from bt_ctx where k='job3');
begin
  if (public.aureon_backtest_worker_claim(null)->'job'->>'id')::uuid <> job3 then raise exception 'Cancelled run was claimed'; end if;
  perform public.aureon_backtest_worker_store_trades(job3, 0, '[{"session":"2024-01-02"}]');
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare r jsonb;
begin
  r := public.aureon_backtest_cancel((select v::uuid from bt_ctx where k='job3'));
  if r->'job'->>'status' <> 'CANCEL_REQUESTED' then raise exception 'Running run not asked to cancel: %', r; end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$
declare
  job3 uuid := (select v::uuid from bt_ctx where k='job3');
  r jsonb;
begin
  r := public.aureon_backtest_worker_heartbeat(job3, 5, 61);
  if (r->>'continue')::boolean or r->>'reason' <> 'CANCEL_REQUESTED' then raise exception 'Worker not told to stop: %', r; end if;
  if (public.aureon_backtest_worker_store_trades(job3, 1, '[{"session":"2024-01-03"}]')->>'continue')::boolean then
    raise exception 'Cancelled run kept accepting trades';
  end if;
  r := public.aureon_backtest_worker_finish(job3, 'COMPLETED', null, null,
    '{"summary":{},"equity_curve":[],"monthly":[],"yearly":[],"trade_count":1}');
  if r->>'status' <> 'CANCELLED' then raise exception 'Accepted cancellation lost a race with completion: %', r; end if;
end $$;
reset role;
do $$
declare job3 uuid := (select v::uuid from bt_ctx where k='job3');
begin
  if exists (select 1 from public.aureon_backtest_trades where job_id = job3)
     or exists (select 1 from public.aureon_backtest_results where job_id = job3) then
    raise exception 'Cancelled run kept results';
  end if;
end $$;

-- 7. Execution timeout and lost worker, enforced by the database even if the worker never reports.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare r jsonb;
begin
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  insert into bt_ctx values ('job4', r->'job'->>'id');
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  insert into bt_ctx values ('job5', r->'job'->>'id');
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$ begin
  if (public.aureon_backtest_worker_claim(null)->'job'->>'id')::uuid <> (select v::uuid from bt_ctx where k='job4') then
    raise exception 'Queue order is not first in, first out';
  end if;
  perform public.aureon_backtest_worker_store_trades((select v::uuid from bt_ctx where k='job4'), 0, '[{"session":"2024-01-02"}]');
end $$;
reset role;
do $$ begin
  if (select deadline_at_utc - started_at_utc from public.aureon_backtest_jobs
      where id = (select v::uuid from bt_ctx where k='job4')) <> interval '330 seconds' then
    raise exception 'Deadline is not timeout plus grace';
  end if;
end $$;
update public.aureon_backtest_jobs set deadline_at_utc = now() - interval '1 second'
  where id = (select v::uuid from bt_ctx where k='job4');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare
  job4 uuid := (select v::uuid from bt_ctx where k='job4');
  status text;
  code text;
begin
  perform public.aureon_backtest_overview();
  select j.status, j.error_code into status, code from public.aureon_backtest_jobs j where id = job4;
  if status <> 'TIMED_OUT' or code <> 'EXECUTION_TIMEOUT' then raise exception 'Deadline not enforced: % %', status, code; end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$
declare
  job4 uuid := (select v::uuid from bt_ctx where k='job4');
  job5 uuid := (select v::uuid from bt_ctx where k='job5');
  r jsonb;
begin
  r := public.aureon_backtest_worker_heartbeat(job4, 1, 61);
  if (r->>'continue')::boolean or r->>'reason' <> 'TIMED_OUT' then raise exception 'Timed-out worker not stopped: %', r; end if;
  r := public.aureon_backtest_worker_finish(job4, 'COMPLETED', null, null,
    '{"summary":{},"equity_curve":[],"monthly":[],"yearly":[],"trade_count":1}');
  if r->>'status' <> 'TIMED_OUT' then raise exception 'Timed-out run was resurrected: %', r; end if;
  if (public.aureon_backtest_worker_claim(null)->'job'->>'id')::uuid <> job5 then raise exception 'Next run not claimed'; end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.aureon_backtest_trades where job_id = (select v::uuid from bt_ctx where k='job4')) then
    raise exception 'Timed-out run kept staged trades';
  end if;
end $$;
update public.aureon_backtest_jobs set heartbeat_at_utc = now() - interval '121 seconds'
  where id = (select v::uuid from bt_ctx where k='job5');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare
  status text;
  code text;
  r jsonb;
begin
  r := public.aureon_backtest_overview();
  select j.status, j.error_code into status, code from public.aureon_backtest_jobs j
    where id = (select v::uuid from bt_ctx where k='job5');
  if status <> 'FAILED' or code <> 'WORKER_LOST' then raise exception 'Lost worker not detected: % %', status, code; end if;
  if (r->'usage'->>'active')::int <> 0 or (r->'usage'->>'submissions_last_hour')::int <> 5
     or (r->'worker'->>'online')::boolean is not true or r->'worker'->>'coverage_end' <> '2026-12-29'
     or (r->'limits'->>'max_active')::int <> 2 then
    raise exception 'Overview is wrong: %', r;
  end if;
end $$;
reset role;

-- 8. A duplicate claim cannot interrupt another active process; stale lease is reaped.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000b',true);
do $$
declare r jsonb;
begin
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  insert into bt_ctx values ('job6', r->'job'->>'id');
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  insert into bt_ctx values ('job7', r->'job'->>'id');
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$ begin
  perform public.aureon_backtest_worker_claim(null);
  if public.aureon_backtest_worker_claim(null)->'job' <> 'null'::jsonb then
    raise exception 'Duplicate claim interrupted a live lease';
  end if;
end $$;
reset role;
update public.aureon_backtest_jobs set heartbeat_at_utc = now() - interval '121 seconds'
 where id = (select v::uuid from bt_ctx where k='job6');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$ begin
  if (public.aureon_backtest_worker_claim(null)->'job'->>'id')::uuid <> (select v::uuid from bt_ctx where k='job7') then
    raise exception 'Expired lease did not release worker';
  end if;
end $$;
reset role;
do $$ begin
  if (select error_code from public.aureon_backtest_jobs where id = (select v::uuid from bt_ctx where k='job6')) <> 'WORKER_LOST' then
    raise exception 'Expired lease not failed';
  end if;
end $$;
update public.aureon_backtest_jobs set status = 'QUEUED', worker_id = null, created_at_utc = now() - interval '7201 seconds'
  where id = (select v::uuid from bt_ctx where k='job7');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$ begin
  if public.aureon_backtest_worker_claim(null)->'job' <> 'null'::jsonb then raise exception 'Expired queued run was claimed'; end if;
end $$;
reset role;
do $$ begin
  if (select error_code from public.aureon_backtest_jobs where id = (select v::uuid from bt_ctx where k='job7')) <> 'QUEUE_TIMEOUT' then
    raise exception 'Queued run did not time out';
  end if;
end $$;

-- 9. Hourly rate limit survives deletion; saved-run and global queue caps hold.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare
  p jsonb := (select v::jsonb from bt_ctx where k='params');
  r jsonb;
  i int;
begin
  if public.aureon_backtest_delete((select v::uuid from bt_ctx where k='job1'))->>'status' <> 'OK' then
    raise exception 'Owner could not delete a finished run';
  end if;
  if exists (select 1 from public.aureon_backtest_results) or exists (select 1 from public.aureon_backtest_trades) then
    raise exception 'Deleting a run left its results behind';
  end if;
  for i in 6..10 loop
    r := public.aureon_backtest_submit(p);
    if r->>'status' <> 'ACCEPTED' then raise exception 'Submission % refused early: %', i, r; end if;
    if public.aureon_backtest_delete((r->'job'->>'id')::uuid)->>'status' <> 'STILL_ACTIVE' then
      raise exception 'Active run deleted';
    end if;
    perform public.aureon_backtest_cancel((r->'job'->>'id')::uuid);
    perform public.aureon_backtest_delete((r->'job'->>'id')::uuid);
  end loop;
  r := public.aureon_backtest_submit(p);
  if r->>'status' <> 'RATE_LIMITED' or not ((r->>'retry_after_seconds')::int between 1 and 3600) then
    raise exception 'Hourly rate limit not enforced: %', r;
  end if;
end $$;
reset role;
update public.aureon_backtest_audit set created_at_utc = now() - interval '61 minutes'
  where owner_id = '20000000-0000-4000-8000-00000000000a';
insert into public.aureon_backtest_jobs(owner_id, status, parameters, timeout_seconds)
  select '20000000-0000-4000-8000-00000000000a', 'FAILED', '{}'::jsonb, 300
  from generate_series(1, 30 - (select count(*)::int from public.aureon_backtest_jobs
    where owner_id = '20000000-0000-4000-8000-00000000000a'));
insert into public.aureon_backtest_jobs(owner_id, status, parameters, timeout_seconds)
  select '20000000-0000-4000-8000-00000000000b', 'QUEUED', '{}'::jsonb, 300 from generate_series(1, 20);
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$
declare r jsonb;
begin
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  if r->>'status' <> 'STORAGE_FULL' then raise exception 'Saved-run cap not enforced: %', r; end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000d',true);
do $$
declare r jsonb;
begin
  r := public.aureon_backtest_submit((select v::jsonb from bt_ctx where k='params'));
  if r->>'status' <> 'QUEUE_FULL' then raise exception 'Global queue cap not enforced: %', r; end if;
end $$;
reset role;

-- Database kill switch must prevent all direct owner reads and queue mutations.
update public.aureon_backtest_config set enabled = false where singleton;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-00000000000a',true);
do $$ begin
  if exists (select 1 from public.aureon_backtest_jobs) then raise exception 'Disabled queue exposed jobs'; end if;
  begin
    perform public.aureon_backtest_overview();
    raise exception 'Disabled queue accepted owner RPC';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.aureon_backtest_config set enabled = true where singleton;
-- 10. A disabled worker is locked out, and nothing above touched trading state.
update public.aureon_backtest_workers set enabled = false;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-0000000000ff',true);
do $$ begin
  begin
    perform public.aureon_backtest_worker_claim(null);
    raise exception 'Disabled worker claimed a job';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select row(armed, enabled_strategies, accounts_digest) from bt_trading_before) is distinct from
     (select row((select count(*) from public.aureon_account_commands where algo_enabled),
                 (select count(*) from public.aureon_strategy_controls where enabled),
                 (select md5(string_agg(id || risk_pct::text || entry_release_enabled::text, ',' order by id))
                    from public.aureon_accounts)))
  then raise exception 'Backtest queue changed trading state'; end if;
end $$;
rollback;
