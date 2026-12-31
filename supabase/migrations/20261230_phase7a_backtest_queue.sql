-- Phase 7A: owner-scoped backtest job queue. STAGING ONLY.
-- Apply to an isolated project after the Phase 2 profile-security migration.
-- Adds new objects only; no trading, account, journal or runtime object is altered.
begin;

-- Research workers are administrator-provisioned Auth users. They hold no service-role key and can
-- reach nothing except the four worker functions below.
create schema aureon_research;
revoke all on schema aureon_research from public, anon, authenticated;
grant usage on schema aureon_research to authenticated;

create table public.aureon_backtest_config (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into public.aureon_backtest_config(singleton, enabled) values (true, false);
alter table public.aureon_backtest_config enable row level security;
revoke all on public.aureon_backtest_config from public, anon, authenticated;
grant select, update on public.aureon_backtest_config to service_role;

create table public.aureon_backtest_workers (
  user_id uuid primary key references auth.users(id) on delete restrict,
  label text not null check (label ~ '^[A-Za-z0-9 _.-]{1,60}$'),
  enabled boolean not null default true,
  capabilities jsonb not null default '{}'::jsonb check (jsonb_typeof(capabilities) = 'object'),
  last_seen_at_utc timestamptz,
  created_at_utc timestamptz not null default now()
);

create table public.aureon_backtest_jobs (
  id uuid primary key default gen_random_uuid(),
  queue_seq bigint generated always as identity,
  owner_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'QUEUED'
    check (status in ('QUEUED','RUNNING','CANCEL_REQUESTED','COMPLETED','FAILED','CANCELLED','TIMED_OUT')),
  parameters jsonb not null check (jsonb_typeof(parameters) = 'object'),
  progress_completed integer not null default 0 check (progress_completed >= 0),
  progress_total integer check (progress_total is null or progress_total between 0 and 1500),
  timeout_seconds integer not null check (timeout_seconds between 10 and 3600),
  worker_id uuid references public.aureon_backtest_workers(user_id) on delete set null,
  error_code text check (error_code is null or error_code ~ '^[A-Z_]{1,40}$'),
  error_message text check (error_message is null or length(error_message) <= 300),
  created_at_utc timestamptz not null default now(),
  started_at_utc timestamptz,
  heartbeat_at_utc timestamptz,
  deadline_at_utc timestamptz,
  cancel_requested_at_utc timestamptz,
  finished_at_utc timestamptz
);
create index aureon_backtest_jobs_owner_idx on public.aureon_backtest_jobs(owner_id, created_at_utc desc);
create index aureon_backtest_jobs_active_idx on public.aureon_backtest_jobs(queue_seq)
  where status in ('QUEUED','RUNNING','CANCEL_REQUESTED');

create table public.aureon_backtest_results (
  job_id uuid primary key references public.aureon_backtest_jobs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete restrict,
  summary jsonb not null check (jsonb_typeof(summary) = 'object'),
  equity_curve jsonb not null check (jsonb_typeof(equity_curve) = 'array'),
  monthly jsonb not null check (jsonb_typeof(monthly) = 'array'),
  yearly jsonb not null check (jsonb_typeof(yearly) = 'array'),
  trade_count integer not null check (trade_count between 0 and 1500),
  created_at_utc timestamptz not null default now()
);

create table public.aureon_backtest_trades (
  job_id uuid not null references public.aureon_backtest_jobs(id) on delete cascade,
  seq integer not null check (seq between 0 and 1499),
  owner_id uuid not null references auth.users(id) on delete restrict,
  trade jsonb not null check (jsonb_typeof(trade) = 'object'),
  primary key (job_id, seq)
);

-- Append-only. Rate limits count SUBMIT rows, so deleting a saved run cannot reset a limit.
create table public.aureon_backtest_audit (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  job_id uuid,
  action text not null check (action in ('SUBMIT','CANCEL','DELETE')),
  created_at_utc timestamptz not null default now()
);
create index aureon_backtest_audit_owner_idx on public.aureon_backtest_audit(owner_id, action, created_at_utc desc);

do $$
declare t text;
begin
  foreach t in array array['aureon_backtest_workers','aureon_backtest_jobs','aureon_backtest_results',
    'aureon_backtest_trades','aureon_backtest_audit']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
revoke all on sequence public.aureon_backtest_audit_id_seq, public.aureon_backtest_jobs_queue_seq_seq
  from public, anon, authenticated;
grant usage, select on sequence public.aureon_backtest_audit_id_seq, public.aureon_backtest_jobs_queue_seq_seq
  to service_role;

create function aureon_research.owner_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.aureon_backtest_config where singleton and enabled)
    and exists (select 1 from auth.users u where u.id = auth.uid() and not u.is_anonymous)
    and exists (select 1 from public.aureon_accounts a where a.owner_id = auth.uid())
    and not exists (select 1 from public.aureon_backtest_workers w where w.user_id = auth.uid())
$$;
revoke all on function aureon_research.owner_allowed() from public, anon, authenticated;
grant execute on function aureon_research.owner_allowed() to authenticated;

-- Owners read their own runs. Every write goes through the functions below. worker_id stays private.
grant select (id, owner_id, status, parameters, progress_completed, progress_total, timeout_seconds,
  error_code, error_message, created_at_utc, started_at_utc, heartbeat_at_utc, cancel_requested_at_utc,
  finished_at_utc) on public.aureon_backtest_jobs to authenticated;
create policy backtest_job_read_own on public.aureon_backtest_jobs for select to authenticated
using ((select aureon_research.owner_allowed()) and owner_id = (select auth.uid()));

-- Results and trades are visible only once the run is complete, never while a ledger is half uploaded.
grant select on public.aureon_backtest_results, public.aureon_backtest_trades to authenticated;
create policy backtest_result_read_own on public.aureon_backtest_results for select to authenticated
using ((select aureon_research.owner_allowed()) and owner_id = (select auth.uid()) and exists (select 1 from public.aureon_backtest_jobs j
  where j.id = job_id and j.owner_id = (select auth.uid()) and j.status = 'COMPLETED'));
create policy backtest_trade_read_own on public.aureon_backtest_trades for select to authenticated
using ((select aureon_research.owner_allowed()) and owner_id = (select auth.uid()) and exists (select 1 from public.aureon_backtest_jobs j
  where j.id = job_id and j.owner_id = (select auth.uid()) and j.status = 'COMPLETED'));

-- One place to tune limits. Timeouts are assigned by the server, never chosen by the browser.
create function public.aureon_backtest_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'max_active_per_user', 2,
    'max_submissions_per_hour', 10,
    'max_saved_per_user', 30,
    'max_saved_global', 40,
    'max_active_global', 20,
    'timeout_seconds', 300,
    'deadline_grace_seconds', 30,
    'heartbeat_stale_seconds', 120,
    'queue_timeout_seconds', 7200,
    'worker_online_seconds', 90)
$$;

-- Mirrors the engine's own validation. The engine validates again before it runs anything.
create function public.aureon_backtest_invalid_reason(p jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v numeric;
  d1 date;
  d2 date;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Parameters must be an object'; end if;
  if (select array_agg(key order by key) from jsonb_object_keys(p) as key) is distinct from
     array['commission_percent','dataset','end_date','method','orb_minutes','reward_risk','risk_percent',
           'sizing','slippage_points','start_date','starting_balance'] then
    return 'Unexpected or missing parameters';
  end if;
  foreach k in array array['start_date','end_date'] loop
    if jsonb_typeof(p->k) <> 'string' or (p->>k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return 'Dates must use YYYY-MM-DD';
    end if;
  end loop;
  begin
    d1 := (p->>'start_date')::date;
    d2 := (p->>'end_date')::date;
  exception when others then
    return 'Dates must be valid calendar dates';
  end;
  if d1 < date '2000-01-01' or d2 > date '2100-01-01' then return 'Dates are out of range'; end if;
  if d2 < d1 then return 'End date must be on or after start date'; end if;
  if jsonb_typeof(p->'orb_minutes') <> 'number' or (p->>'orb_minutes') not in ('5','15','30') then
    return 'Opening range must be 5, 15 or 30 minutes';
  end if;
  if jsonb_typeof(p->'method') <> 'string' or (p->>'method') not in ('A','B') then return 'Entry method must be A or B'; end if;
  if jsonb_typeof(p->'dataset') <> 'string' or (p->>'dataset') not in ('strict','full') then return 'Dataset must be strict or full'; end if;
  if jsonb_typeof(p->'sizing') <> 'string' or (p->>'sizing') not in ('fractional','whole') then return 'Sizing must be fractional or whole'; end if;
  foreach k in array array['starting_balance','risk_percent','reward_risk','commission_percent','slippage_points'] loop
    if jsonb_typeof(p->k) <> 'number' then return 'Numeric parameters must be numbers'; end if;
  end loop;
  v := (p->>'starting_balance')::numeric;
  if not (v > 0 and v <= 1000000000000) then return 'Starting balance is out of range'; end if;
  v := (p->>'risk_percent')::numeric;
  if not (v > 0 and v <= 100) then return 'Risk percentage must be above 0 and at most 100'; end if;
  v := (p->>'reward_risk')::numeric;
  if not (v > 0 and v <= 100) then return 'Reward to risk must be above 0 and at most 100'; end if;
  v := (p->>'commission_percent')::numeric;
  if not (v >= 0 and v <= 100) then return 'Commission percentage must be between 0 and 100'; end if;
  v := (p->>'slippage_points')::numeric;
  if not (v >= 0 and v <= 1000) or v * 4 <> trunc(v * 4) then
    return 'Slippage must be 0 to 1000 points in 0.25 steps';
  end if;
  return null;
end $$;

create function public.aureon_backtest_job_json(j public.aureon_backtest_jobs) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', j.id, 'status', j.status, 'parameters', j.parameters,
    'progress_completed', j.progress_completed, 'progress_total', j.progress_total,
    'timeout_seconds', j.timeout_seconds, 'error_code', j.error_code, 'error_message', j.error_message,
    'created_at_utc', j.created_at_utc, 'started_at_utc', j.started_at_utc,
    'cancel_requested_at_utc', j.cancel_requested_at_utc, 'finished_at_utc', j.finished_at_utc)
$$;

-- Ends runs that outlived their deadline, lost their worker, or were never picked up.
-- An accepted cancellation always ends as CANCELLED.
create function public.aureon_backtest_reap() returns void
language plpgsql security definer set search_path = '' as $$
declare
  lim jsonb := public.aureon_backtest_limits();
begin
  with ended as (
    update public.aureon_backtest_jobs j set
      status = case when j.status = 'CANCEL_REQUESTED' then 'CANCELLED'
                    when j.deadline_at_utc < now() then 'TIMED_OUT' else 'FAILED' end,
      error_code = case when j.status = 'CANCEL_REQUESTED' then null
                        when j.deadline_at_utc < now() then 'EXECUTION_TIMEOUT' else 'WORKER_LOST' end,
      error_message = case when j.status = 'CANCEL_REQUESTED' then null
                           when j.deadline_at_utc < now() then 'The backtest exceeded its execution time limit.'
                           else 'The research worker stopped responding before the backtest finished.' end,
      finished_at_utc = now()
    where j.status in ('RUNNING','CANCEL_REQUESTED')
      and (j.deadline_at_utc < now()
        or j.heartbeat_at_utc < now() - make_interval(secs => (lim->>'heartbeat_stale_seconds')::int))
    returning j.id)
  delete from public.aureon_backtest_trades t where t.job_id in (select id from ended);

  update public.aureon_backtest_jobs j set status = 'TIMED_OUT', error_code = 'QUEUE_TIMEOUT',
    error_message = 'No research worker picked this backtest up in time.', finished_at_utc = now()
  where j.status = 'QUEUED'
    and j.created_at_utc < now() - make_interval(secs => (lim->>'queue_timeout_seconds')::int);
end $$;

create function public.aureon_backtest_require_owner() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not aureon_research.owner_allowed() then
    raise exception 'Backtesting is limited to users with an assigned account' using errcode = '42501';
  end if;
  return uid;
end $$;

create function public.aureon_backtest_submit(p_parameters jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.aureon_backtest_require_owner();
  lim jsonb := public.aureon_backtest_limits();
  reason text := public.aureon_backtest_invalid_reason(p_parameters);
  n integer;
  oldest timestamptz;
  job public.aureon_backtest_jobs%rowtype;
begin
  if reason is not null then return jsonb_build_object('status', 'INVALID', 'reason', reason); end if;
  -- Submissions are rare; one lock keeps concurrent requests from slipping past a limit.
  perform pg_advisory_xact_lock(7311001);
  perform public.aureon_backtest_reap();

  select count(*), min(created_at_utc) into n, oldest from public.aureon_backtest_audit
    where owner_id = uid and action = 'SUBMIT' and created_at_utc > now() - interval '1 hour';
  if n >= (lim->>'max_submissions_per_hour')::int then
    return jsonb_build_object('status', 'RATE_LIMITED', 'retry_after_seconds',
      greatest(1, ceil(extract(epoch from (oldest + interval '1 hour' - now())))::int));
  end if;
  select count(*) into n from public.aureon_backtest_jobs
    where owner_id = uid and status in ('QUEUED','RUNNING','CANCEL_REQUESTED');
  if n >= (lim->>'max_active_per_user')::int then return jsonb_build_object('status', 'TOO_MANY_ACTIVE'); end if;
  select count(*) into n from public.aureon_backtest_jobs where owner_id = uid;
  if n >= (lim->>'max_saved_per_user')::int then return jsonb_build_object('status', 'STORAGE_FULL'); end if;
  select count(*) into n from public.aureon_backtest_jobs where status in ('QUEUED','RUNNING','CANCEL_REQUESTED');
  if n >= (lim->>'max_active_global')::int then return jsonb_build_object('status', 'QUEUE_FULL'); end if;

  select count(*) into n from public.aureon_backtest_jobs;
  if n >= (lim->>'max_saved_global')::int then return jsonb_build_object('status', 'STORAGE_FULL'); end if;
  -- Keep audit growth bounded without resetting hourly rate accounting.
  delete from public.aureon_backtest_audit where created_at_utc < now() - interval '30 days';

  insert into public.aureon_backtest_jobs(owner_id, parameters, timeout_seconds)
    values (uid, p_parameters, (lim->>'timeout_seconds')::int) returning * into job;
  insert into public.aureon_backtest_audit(owner_id, job_id, action) values (uid, job.id, 'SUBMIT');
  return jsonb_build_object('status', 'ACCEPTED', 'job', public.aureon_backtest_job_json(job));
end $$;

create function public.aureon_backtest_cancel(p_job_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.aureon_backtest_require_owner();
  job public.aureon_backtest_jobs%rowtype;
begin
  select * into job from public.aureon_backtest_jobs where id = p_job_id and owner_id = uid for update;
  if not found then return jsonb_build_object('status', 'NOT_FOUND'); end if;
  if job.status = 'QUEUED' then
    update public.aureon_backtest_jobs set status = 'CANCELLED', cancel_requested_at_utc = now(),
      finished_at_utc = now() where id = job.id returning * into job;
  elsif job.status = 'RUNNING' then
    update public.aureon_backtest_jobs set status = 'CANCEL_REQUESTED', cancel_requested_at_utc = now()
      where id = job.id returning * into job;
  elsif job.status = 'CANCEL_REQUESTED' then
    return jsonb_build_object('status', 'OK', 'job', public.aureon_backtest_job_json(job));
  else
    return jsonb_build_object('status', 'NOT_CANCELLABLE', 'job', public.aureon_backtest_job_json(job));
  end if;
  insert into public.aureon_backtest_audit(owner_id, job_id, action) values (uid, job.id, 'CANCEL');
  return jsonb_build_object('status', 'OK', 'job', public.aureon_backtest_job_json(job));
end $$;

create function public.aureon_backtest_delete(p_job_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.aureon_backtest_require_owner();
  job public.aureon_backtest_jobs%rowtype;
begin
  select * into job from public.aureon_backtest_jobs where id = p_job_id and owner_id = uid for update;
  if not found then return jsonb_build_object('status', 'NOT_FOUND'); end if;
  if job.status in ('QUEUED','RUNNING','CANCEL_REQUESTED') then return jsonb_build_object('status', 'STILL_ACTIVE'); end if;
  delete from public.aureon_backtest_jobs where id = job.id;
  insert into public.aureon_backtest_audit(owner_id, job_id, action) values (uid, job.id, 'DELETE');
  return jsonb_build_object('status', 'OK');
end $$;

create function public.aureon_backtest_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.aureon_backtest_require_owner();
  lim jsonb := public.aureon_backtest_limits();
  worker public.aureon_backtest_workers%rowtype;
begin
  perform public.aureon_backtest_reap();
  select * into worker from public.aureon_backtest_workers where enabled and last_seen_at_utc is not null
    order by last_seen_at_utc desc limit 1;
  return jsonb_build_object(
    'limits', jsonb_build_object('max_active', lim->'max_active_per_user',
      'max_submissions_per_hour', lim->'max_submissions_per_hour', 'max_saved', lim->'max_saved_per_user',
      'timeout_seconds', lim->'timeout_seconds'),
    'usage', jsonb_build_object(
      'active', (select count(*) from public.aureon_backtest_jobs
        where owner_id = uid and status in ('QUEUED','RUNNING','CANCEL_REQUESTED')),
      'submissions_last_hour', (select count(*) from public.aureon_backtest_audit
        where owner_id = uid and action = 'SUBMIT' and created_at_utc > now() - interval '1 hour'),
      'saved', (select count(*) from public.aureon_backtest_jobs where owner_id = uid)),
    'worker', jsonb_build_object(
      'online', coalesce(worker.last_seen_at_utc > now() - make_interval(secs => (lim->>'worker_online_seconds')::int), false),
      'coverage_start', worker.capabilities->'coverage_start',
      'coverage_end', worker.capabilities->'coverage_end'));
end $$;

create function public.aureon_backtest_require_worker() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if not exists (select 1 from public.aureon_backtest_config where singleton and enabled)
    or not exists (select 1 from auth.users u where u.id = uid and not u.is_anonymous)
    or exists (select 1 from public.aureon_accounts a where a.owner_id = uid) then
    raise exception 'Not an authorized research worker' using errcode = '42501';
  end if;
  update public.aureon_backtest_workers set last_seen_at_utc = now() where user_id = uid and enabled;
  if uid is null or not found then
    raise exception 'Not an authorized research worker' using errcode = '42501';
  end if;
  return uid;
end $$;

-- The worker learns a run's id, parameters and time limit. It is never told who owns it.
create function public.aureon_backtest_worker_claim(p_capabilities jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wid uuid := public.aureon_backtest_require_worker();
  lim jsonb := public.aureon_backtest_limits();
  job public.aureon_backtest_jobs%rowtype;
begin
  if p_capabilities is not null then
    if jsonb_typeof(p_capabilities) <> 'object'
      or (p_capabilities - 'coverage_start' - 'coverage_end' - 'engine') <> '{}'::jsonb
      or coalesce(p_capabilities->>'coverage_start', '2000-01-01') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_capabilities->>'coverage_end', '2000-01-01') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_capabilities->>'engine', '') !~ '^[A-Za-z0-9_.-]{0,40}$' then
      raise exception 'Invalid worker capabilities' using errcode = '22023';
    end if;
    update public.aureon_backtest_workers set capabilities = p_capabilities where user_id = wid;
  end if;

  -- A duplicate claim (including retry after a lost response) must not interrupt a valid lease.
  -- Reaping handles expired jobs; the worker row lock serializes claims for this identity.
  perform public.aureon_backtest_reap();
  if exists (select 1 from public.aureon_backtest_jobs
      where worker_id = wid and status in ('RUNNING','CANCEL_REQUESTED')) then
    return jsonb_build_object('job', null, 'busy', true);
  end if;

  select * into job from public.aureon_backtest_jobs where status = 'QUEUED'
    order by queue_seq for update skip locked limit 1;
  if not found then return jsonb_build_object('job', null); end if;
  update public.aureon_backtest_jobs set status = 'RUNNING', worker_id = wid, started_at_utc = now(),
    heartbeat_at_utc = now(), progress_completed = 0, progress_total = null,
    deadline_at_utc = now() + make_interval(secs => job.timeout_seconds + (lim->>'deadline_grace_seconds')::int)
    where id = job.id;
  return jsonb_build_object('job', jsonb_build_object('id', job.id, 'parameters', job.parameters,
    'timeout_seconds', job.timeout_seconds));
end $$;

create function public.aureon_backtest_worker_heartbeat(p_job_id uuid, p_completed integer, p_total integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wid uuid := public.aureon_backtest_require_worker();
  job public.aureon_backtest_jobs%rowtype;
begin
  perform public.aureon_backtest_reap();
  select * into job from public.aureon_backtest_jobs where id = p_job_id and worker_id = wid for update;
  if not found then return jsonb_build_object('continue', false, 'reason', 'UNKNOWN_JOB'); end if;
  if job.status not in ('RUNNING','CANCEL_REQUESTED') then
    return jsonb_build_object('continue', false, 'reason', job.status);
  end if;
  if p_completed is not null or p_total is not null then
    if p_completed is null or p_total is null or p_completed < 0 or p_total > 1500 or p_completed > p_total or p_completed < job.progress_completed
      or (job.progress_total is not null and p_total <> job.progress_total) then
      raise exception 'Invalid progress' using errcode = '22023';
    end if;
  end if;
  update public.aureon_backtest_jobs set heartbeat_at_utc = now(),
    progress_completed = coalesce(p_completed, progress_completed),
    progress_total = coalesce(p_total, progress_total) where id = job.id;
  if job.status = 'CANCEL_REQUESTED' then
    return jsonb_build_object('continue', false, 'reason', 'CANCEL_REQUESTED');
  end if;
  return jsonb_build_object('continue', true);
end $$;

-- Trades are staged in chunks and stay invisible to the owner until the run is marked complete.
create function public.aureon_backtest_worker_store_trades(p_job_id uuid, p_first_seq integer, p_trades jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wid uuid := public.aureon_backtest_require_worker();
  job public.aureon_backtest_jobs%rowtype;
  n integer;
begin
  perform public.aureon_backtest_reap();
  select * into job from public.aureon_backtest_jobs where id = p_job_id and worker_id = wid for update;
  if not found or job.status <> 'RUNNING' then
    return jsonb_build_object('stored', 0, 'continue', false);
  end if;
  if jsonb_typeof(p_trades) is distinct from 'array' or p_first_seq is null or p_first_seq < 0 then
    raise exception 'Invalid trade chunk' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_trades);
  if n < 1 or n > 500 or p_first_seq + n > 1500 or exists (select 1 from jsonb_array_elements(p_trades) e
      where jsonb_typeof(e) <> 'object' or octet_length(e::text) > 2000) then
    raise exception 'Invalid trade chunk' using errcode = '22023';
  end if;
  insert into public.aureon_backtest_trades(job_id, seq, owner_id, trade)
    select job.id, p_first_seq + (ord - 1)::int, job.owner_id, e
    from jsonb_array_elements(p_trades) with ordinality as t(e, ord)
  on conflict (job_id, seq) do update set trade = excluded.trade;
  update public.aureon_backtest_jobs set heartbeat_at_utc = now() where id = job.id;
  return jsonb_build_object('stored', n, 'continue', true);
end $$;

create function public.aureon_backtest_worker_finish(
  p_job_id uuid, p_outcome text, p_error_code text, p_error_message text, p_result jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wid uuid := public.aureon_backtest_require_worker();
  job public.aureon_backtest_jobs%rowtype;
  final text;
  staged integer;
  last_seq integer;
begin
  perform public.aureon_backtest_reap();
  select * into job from public.aureon_backtest_jobs where id = p_job_id and worker_id = wid for update;
  if not found then return jsonb_build_object('status', 'UNKNOWN_JOB'); end if;
  if job.status not in ('RUNNING','CANCEL_REQUESTED') then
    return jsonb_build_object('status', job.status);
  end if;
  if p_outcome is null or p_outcome not in ('COMPLETED','FAILED','CANCELLED','TIMED_OUT')
    or (p_outcome = 'CANCELLED' and job.status <> 'CANCEL_REQUESTED') then
    raise exception 'Invalid outcome' using errcode = '22023';
  end if;
  final := case when job.status = 'CANCEL_REQUESTED' then 'CANCELLED' else p_outcome end;

  if final = 'COMPLETED' then
    if jsonb_typeof(p_result) is distinct from 'object'
      or (p_result - 'summary' - 'equity_curve' - 'monthly' - 'yearly' - 'trade_count') <> '{}'::jsonb
      or jsonb_typeof(p_result->'summary') is distinct from 'object'
      or jsonb_typeof(p_result->'equity_curve') is distinct from 'array'
      or jsonb_typeof(p_result->'monthly') is distinct from 'array'
      or jsonb_typeof(p_result->'yearly') is distinct from 'array'
      or jsonb_typeof(p_result->'trade_count') is distinct from 'number'
      or (p_result->>'trade_count') !~ '^[0-9]{1,4}$'
      or jsonb_array_length(p_result->'equity_curve') > 1500
      or jsonb_array_length(p_result->'monthly') > 600
      or jsonb_array_length(p_result->'yearly') > 100
      or octet_length(p_result::text) > 1000000 then
      raise exception 'Invalid result' using errcode = '22023';
    end if;
    if p_result->'summary'->'parameters' is distinct from job.parameters
      or p_result->'summary'->'metrics'->'trade_count' is distinct from p_result->'trade_count'
      or p_result->'summary'->'metrics'->'sessions' is distinct from to_jsonb(jsonb_array_length(p_result->'equity_curve')) then
      raise exception 'Result does not match run parameters or metrics' using errcode = '22023';
    end if;
    select count(*), max(seq) into staged, last_seq from public.aureon_backtest_trades where job_id = job.id;
    if staged <> (p_result->>'trade_count')::int or coalesce(last_seq, -1) <> staged - 1 then
      raise exception 'Trade ledger is incomplete' using errcode = '22023';
    end if;
    insert into public.aureon_backtest_results(job_id, owner_id, summary, equity_curve, monthly, yearly, trade_count)
      values (job.id, job.owner_id, p_result->'summary', p_result->'equity_curve', p_result->'monthly',
              p_result->'yearly', staged);
    update public.aureon_backtest_jobs set status = 'COMPLETED', finished_at_utc = now(), heartbeat_at_utc = now(),
      progress_completed = coalesce(progress_total, progress_completed), error_code = null, error_message = null
      where id = job.id;
  else
    delete from public.aureon_backtest_trades where job_id = job.id;
    update public.aureon_backtest_jobs set status = final, finished_at_utc = now(),
      error_code = case when final = 'CANCELLED' then null
                        when p_error_code ~ '^[A-Z_]{1,40}$' then p_error_code else 'ENGINE_ERROR' end,
      error_message = case when final = 'CANCELLED' then null else left(coalesce(p_error_message, ''), 300) end
      where id = job.id;
  end if;
  return jsonb_build_object('status', final);
end $$;

-- Nothing is callable by default. Owners get four functions, workers get four, helpers stay internal.
revoke all on function
  public.aureon_backtest_limits(), public.aureon_backtest_invalid_reason(jsonb),
  public.aureon_backtest_job_json(public.aureon_backtest_jobs), public.aureon_backtest_reap(),
  public.aureon_backtest_require_owner(), public.aureon_backtest_require_worker(),
  public.aureon_backtest_submit(jsonb), public.aureon_backtest_cancel(uuid), public.aureon_backtest_delete(uuid),
  public.aureon_backtest_overview(), public.aureon_backtest_worker_claim(jsonb),
  public.aureon_backtest_worker_heartbeat(uuid, integer, integer),
  public.aureon_backtest_worker_store_trades(uuid, integer, jsonb),
  public.aureon_backtest_worker_finish(uuid, text, text, text, jsonb)
from public, anon, authenticated;
grant execute on function
  public.aureon_backtest_submit(jsonb), public.aureon_backtest_cancel(uuid), public.aureon_backtest_delete(uuid),
  public.aureon_backtest_overview(), public.aureon_backtest_worker_claim(jsonb),
  public.aureon_backtest_worker_heartbeat(uuid, integer, integer),
  public.aureon_backtest_worker_store_trades(uuid, integer, jsonb),
  public.aureon_backtest_worker_finish(uuid, text, text, text, jsonb)
to authenticated;


alter function public.aureon_backtest_submit(jsonb) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_submit(jsonb) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_submit(jsonb) to authenticated;
create function public.aureon_backtest_submit(p_parameters jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_submit(p_parameters)
$$;
revoke all on function public.aureon_backtest_submit(jsonb) from public, anon, authenticated;
grant execute on function public.aureon_backtest_submit(jsonb) to authenticated;


alter function public.aureon_backtest_cancel(uuid) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_cancel(uuid) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_cancel(uuid) to authenticated;
create function public.aureon_backtest_cancel(p_job_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_cancel(p_job_id)
$$;
revoke all on function public.aureon_backtest_cancel(uuid) from public, anon, authenticated;
grant execute on function public.aureon_backtest_cancel(uuid) to authenticated;


alter function public.aureon_backtest_delete(uuid) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_delete(uuid) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_delete(uuid) to authenticated;
create function public.aureon_backtest_delete(p_job_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_delete(p_job_id)
$$;
revoke all on function public.aureon_backtest_delete(uuid) from public, anon, authenticated;
grant execute on function public.aureon_backtest_delete(uuid) to authenticated;


alter function public.aureon_backtest_overview() set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_overview() from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_overview() to authenticated;
create function public.aureon_backtest_overview() returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_overview()
$$;
revoke all on function public.aureon_backtest_overview() from public, anon, authenticated;
grant execute on function public.aureon_backtest_overview() to authenticated;


alter function public.aureon_backtest_worker_claim(jsonb) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_worker_claim(jsonb) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_worker_claim(jsonb) to authenticated;
create function public.aureon_backtest_worker_claim(p_capabilities jsonb default null) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_worker_claim(p_capabilities)
$$;
revoke all on function public.aureon_backtest_worker_claim(jsonb) from public, anon, authenticated;
grant execute on function public.aureon_backtest_worker_claim(jsonb) to authenticated;


alter function public.aureon_backtest_worker_heartbeat(uuid, integer, integer) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_worker_heartbeat(uuid, integer, integer) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_worker_heartbeat(uuid, integer, integer) to authenticated;
create function public.aureon_backtest_worker_heartbeat(p_job_id uuid, p_completed integer, p_total integer) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_worker_heartbeat(p_job_id, p_completed, p_total)
$$;
revoke all on function public.aureon_backtest_worker_heartbeat(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.aureon_backtest_worker_heartbeat(uuid, integer, integer) to authenticated;


alter function public.aureon_backtest_worker_store_trades(uuid, integer, jsonb) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_worker_store_trades(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_worker_store_trades(uuid, integer, jsonb) to authenticated;
create function public.aureon_backtest_worker_store_trades(p_job_id uuid, p_first_seq integer, p_trades jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_worker_store_trades(p_job_id, p_first_seq, p_trades)
$$;
revoke all on function public.aureon_backtest_worker_store_trades(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.aureon_backtest_worker_store_trades(uuid, integer, jsonb) to authenticated;


alter function public.aureon_backtest_worker_finish(uuid, text, text, text, jsonb) set schema aureon_research;
revoke all on function aureon_research.aureon_backtest_worker_finish(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_worker_finish(uuid, text, text, text, jsonb) to authenticated;
create function public.aureon_backtest_worker_finish(p_job_id uuid, p_outcome text, p_error_code text, p_error_message text, p_result jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select aureon_research.aureon_backtest_worker_finish(p_job_id, p_outcome, p_error_code, p_error_message, p_result)
$$;
revoke all on function public.aureon_backtest_worker_finish(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.aureon_backtest_worker_finish(uuid, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
