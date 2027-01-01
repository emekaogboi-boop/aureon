-- Phase 12: six independent research profiles. Existing data and configured limits retained.
begin;


create or replace function public.aureon_backtest_phase12_invalid_reason(p jsonb) returns text
language plpgsql immutable set search_path = '' as $phase12$
declare
  s text := p->>'strategy';
  gold boolean := s in ('gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend');
  k text;
  keys text[] := array['strategy','start_date','end_date','orb_minutes','method','starting_balance','risk_percent','risk_usd','reward_risk','commission_percent','slippage_points','sizing','dataset','confirmation_minutes','atr_period','threshold','stop_multiple','entry_start','entry_cutoff','session_exit'];
  v numeric;
  d1 date; d2 date;
  origin integer := case when gold then 0 else 570 end;
  session_limit integer := case when gold then 1200 else 950 end;
  grid integer := case when gold then 1000 else 4 end;
begin
  if s not in ('nq_noise_band','nq_volatility_breakout','gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') or s is null then return 'Unknown Phase 12 strategy'; end if;
  if s in ('nq_noise_band','nq_volatility_breakout','gold_session_momentum','gold_h1_trend') then keys:=keys||array['lookback']; end if;
  if s='gold_h1_trend' then keys:=keys||array['fast_period']; end if;
  if s='gold_asia_breakout' then keys:=keys||array['range_minutes']; end if;
  if not (p ?& keys) or p-keys <> '{}'::jsonb then return 'Unexpected or missing Phase 12 parameters'; end if;
  foreach k in array array['start_date','end_date'] loop
    if jsonb_typeof(p->k) is distinct from 'string' or p->>k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return 'Invalid dates'; end if;
  end loop;
  begin d1:=(p->>'start_date')::date; d2:=(p->>'end_date')::date;
  exception when others then return 'Invalid calendar dates'; end;
  if d1<date '2000-01-01' or d2>date '2100-01-01' or d1>d2 then return 'Dates out of range'; end if;
  if p->'method' is distinct from '"B"'::jsonb or p->'orb_minutes' is distinct from '15'::jsonb or p->'risk_percent' is distinct from '1'::jsonb then return 'Phase 12 requires fixed-dollar risk and closed candle'; end if;
  if gold then
    if p->'sizing' is distinct from '"gold_ounces"'::jsonb or p->'dataset' is distinct from '"strict"'::jsonb then return 'Gold requires whole ounces and strict dataset'; end if;
  else
    if coalesce(p->>'sizing','') not in ('fractional','whole','mnq_proxy') or coalesce(p->>'dataset','') not in ('strict','full') then return 'Invalid NQ sizing or dataset'; end if;
  end if;
  foreach k in array keys loop
    if k in ('strategy','start_date','end_date','method','sizing','dataset') then continue; end if;
    if jsonb_typeof(p->k) is distinct from 'number' then return 'Numeric parameters required: '||k; end if;
    v:=(p->>k)::numeric;
    if (k in ('starting_balance','risk_usd') and (v<=0 or v>1000000000000))
      or (k='reward_risk' and (v<0.1 or v>20))
      or (k='commission_percent' and (v<0 or v>1))
      or (k='slippage_points' and (v<0 or v>1000 or v*grid<>trunc(v*grid)))
      or (k='threshold' and (v<0 or v>10))
      or (k='stop_multiple' and (v<0.1 or v>10))
      or (k in ('atr_period','lookback','fast_period') and (v<2 or v>60 or v<>trunc(v)))
      or (k='range_minutes' and (v<15 or v>360 or v<>trunc(v)))
      or (k in ('entry_start','entry_cutoff','session_exit') and (v<0 or v>1440 or v<>trunc(v)))
      or (k='confirmation_minutes' and ((s='gold_h1_trend' and v<>60) or (s<>'gold_h1_trend' and v not in (1,5,15,30)))) then return 'Invalid '||k; end if;
  end loop;
  if p ? 'fast_period' and (p->>'fast_period')::numeric >= (p->>'lookback')::numeric then return 'Invalid fast period'; end if;
  if p ? 'range_minutes' and (p->>'range_minutes')::numeric > (p->>'entry_start')::numeric then return 'Asian range must fit before entry'; end if;
  if not (origin<=(p->>'entry_start')::numeric and (p->>'entry_start')::numeric<(p->>'entry_cutoff')::numeric
    and (p->>'entry_cutoff')::numeric<(p->>'session_exit')::numeric and (p->>'session_exit')::numeric<=session_limit)
    or mod((p->>'entry_start')::numeric-origin,(p->>'confirmation_minutes')::numeric)<>0 then return 'Invalid session times or alignment'; end if;
  if (p->>'entry_cutoff')::numeric-origin<=(p->>'atr_period')::numeric*(p->>'confirmation_minutes')::numeric
    or (s in ('nq_volatility_breakout','gold_session_momentum','gold_h1_trend') and (p->>'entry_cutoff')::numeric-origin<=(p->>'lookback')::numeric*(p->>'confirmation_minutes')::numeric) then return 'Insufficient warmup'; end if;
  return null;
end $phase12$;
revoke all on function public.aureon_backtest_phase12_invalid_reason(jsonb) from public, anon, authenticated;

create or replace function public.aureon_backtest_invalid_reason(p jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v numeric;
  d1 date;
  d2 date;
  original boolean;
  research boolean;
  choch boolean;
  breakout boolean;
  earliest integer;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'Parameters must be an object'; end if;
  if p->>'strategy' in ('nq_noise_band','nq_volatility_breakout','gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') then return public.aureon_backtest_phase12_invalid_reason(p); end if;
  original := coalesce(p->>'strategy' = 'orb_fib_original', false);
  research := coalesce(p->>'strategy' in ('orb_retest','choch_fvg','orb_breakout'), false);
  choch := coalesce(p->>'strategy' = 'choch_fvg',false);
  breakout := coalesce(p->>'strategy' = 'orb_breakout',false);
  if original or research then
    if jsonb_typeof(p->'risk_usd') is distinct from 'number' then return 'Fixed risk must be numeric'; end if;
    v := (p->>'risk_usd')::numeric;
    if v <= 0 or v > 1000000000000 or p->'risk_percent' is distinct from '1'::jsonb then return 'Invalid fixed risk'; end if;
    p := p - 'risk_usd';
  end if;
  if research then
    foreach k in array array['confirmation_minutes','stop_buffer_points','entry_cutoff','session_exit','orb_minutes'] loop
      if jsonb_typeof(p->k) is distinct from 'number' then return 'Research parameters must be numbers'; end if;
    end loop;
    if (p->>'orb_minutes') not in ('5','15','30')
      or (p->>'confirmation_minutes') not in ('1','5','15','30')
      or (not breakout and p->>'confirmation_minutes' = '30') then return 'Invalid opening range or confirmation timeframe'; end if;
    if mod((p->>'orb_minutes')::int,(p->>'confirmation_minutes')::int) <> 0 then return 'Confirmation timeframe must divide opening range'; end if;
    if (p->>'method') not in ('A','B') or (not breakout and p->>'method' <> 'B') then return 'Invalid research entry method'; end if;
    v := (p->>'stop_buffer_points')::numeric;
    if v <= 0 or v > 1000 or v*4 <> trunc(v*4) then return 'Invalid stop buffer'; end if;
    if choch then
      if (p->>'confirmation_minutes') <> '5' or (p->>'orb_minutes') <> '15' then return 'CHOCH requires M5 confirmation'; end if;
      if jsonb_typeof(p->'htf_minutes') is distinct from 'number' or (p->>'htf_minutes') not in ('15','30','60','120','240') then return 'Invalid HTF'; end if;
      foreach k in array array['motivation_percent','entry_percent'] loop
        if jsonb_typeof(p->k) is distinct from 'number' then return 'FVG retracement must be numeric'; end if;
        v := (p->>k)::numeric;
        if v <= 0 or v >= 100 then return 'Invalid FVG retracement'; end if;
      end loop;
      p := p - array['htf_minutes','motivation_percent','entry_percent'];
    end if;
    if breakout then
      if jsonb_typeof(p->'breakout_buffer_points') is distinct from 'number' then return 'Breakout buffer must be numeric'; end if;
      v := (p->>'breakout_buffer_points')::numeric;
      if v < 0 or v > 1000 or v*4 <> trunc(v*4) then return 'Invalid breakout buffer'; end if;
      p := p - 'breakout_buffer_points';
    end if;
    if p->>'entry_cutoff' !~ '^[0-9]{1,3}$' or p->>'session_exit' !~ '^[0-9]{1,3}$' then return 'Session times must be whole minutes'; end if;
    earliest := case when choch then 600
      when breakout then 570+(p->>'orb_minutes')::int+case when p->>'method' = 'B' then (p->>'confirmation_minutes')::int else 0 end
      else 570+(p->>'orb_minutes')::int+2*(p->>'confirmation_minutes')::int end;
    if not (earliest < (p->>'entry_cutoff')::int and (p->>'entry_cutoff')::int < (p->>'session_exit')::int
      and (p->>'session_exit')::int <= 950) then return 'Invalid session times'; end if;
    p := p - array['strategy','confirmation_minutes','stop_buffer_points','entry_cutoff','session_exit'];
  end if;
  if p->>'strategy' in ('orb_fib','orb_fib_original') then
    if (select array_agg(key order by key) from jsonb_object_keys(p) as key) is distinct from
      array['commission_percent','confirmation_minutes','dataset','end_date','entry_cutoff','fib_percent','method',
      'orb_minutes','reward_risk','risk_percent','session_exit','sizing','slippage_points','start_date',
      'starting_balance','stop_buffer_points','strategy'] then
      return 'Unexpected or missing Fibonacci parameters';
    end if;
    if jsonb_typeof(p->'strategy') <> 'string' then return 'Invalid strategy'; end if;
    foreach k in array array['confirmation_minutes','fib_percent','stop_buffer_points','entry_cutoff','session_exit','orb_minutes'] loop
      if jsonb_typeof(p->k) <> 'number' then return 'Fibonacci parameters must be numbers'; end if;
    end loop;
    if (p->>'confirmation_minutes') not in ('1','5','15')
      or (p->>'orb_minutes') not in ('5','15','30') then return 'Invalid confirmation timeframe'; end if;
    if mod((p->>'orb_minutes')::int,(p->>'confirmation_minutes')::int) <> 0 then return 'Confirmation timeframe must divide opening range'; end if;
    if (p->>'fib_percent')::numeric <= 0 or (p->>'fib_percent')::numeric >= 100 then return 'Invalid Fibonacci percentage'; end if;
    v := (p->>'stop_buffer_points')::numeric;
    if v <= 0 or v > 1000 or v*4 <> trunc(v*4) then return 'Invalid stop buffer'; end if;
    if (p->>'entry_cutoff') !~ '^[0-9]{1,3}$' or (p->>'session_exit') !~ '^[0-9]{1,3}$' then return 'Session times must be whole minutes'; end if;
    if not (570+(p->>'orb_minutes')::int+(p->>'confirmation_minutes')::int < (p->>'entry_cutoff')::int
      and (p->>'entry_cutoff')::int < (p->>'session_exit')::int and (p->>'session_exit')::int <= case when original then 960 else 950 end) then return 'Invalid session times'; end if;
    p := p - array['strategy','confirmation_minutes','fib_percent','stop_buffer_points','entry_cutoff','session_exit'];
  end if;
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
  if jsonb_typeof(p->'sizing') <> 'string' or (p->>'sizing') not in ('fractional','whole','mnq_proxy') then return 'Sizing must be fractional, whole NQ, or MNQ proxy'; end if;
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

create or replace function aureon_research.aureon_backtest_submit(p_parameters jsonb) returns jsonb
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
  if p_parameters->>'strategy' in ('orb_retest','choch_fvg','orb_breakout') and not exists (
    select 1 from public.aureon_backtest_workers where enabled
      and capabilities->>'engine' in ('phase11-structure-research','phase12-multi-market-research')
      and last_seen_at_utc > now() - make_interval(secs => (lim->>'worker_online_seconds')::int)
  ) then return jsonb_build_object('status','INVALID','reason','Phase 11 research worker upgrade required or offline'); end if;
  if p_parameters->>'sizing' = 'mnq_proxy' and not exists (
    select 1 from public.aureon_backtest_workers where enabled
      and capabilities->>'engine' in ('phase10-nq-mnq-proxy','phase11-structure-research','phase12-multi-market-research')
      and last_seen_at_utc > now() - make_interval(secs => (lim->>'worker_online_seconds')::int)
  ) then return jsonb_build_object('status','INVALID','reason','MNQ proxy worker upgrade required or offline'); end if;
  if p_parameters->>'strategy' in ('orb_fib','orb_fib_original') and not exists (
    select 1 from public.aureon_backtest_workers where enabled
      and (capabilities->>'engine' in ('phase9-nq-original-fib','phase10-nq-mnq-proxy','phase11-structure-research','phase12-multi-market-research')
        or (p_parameters->>'strategy' = 'orb_fib' and capabilities->>'engine' = 'phase8-nq-orb-fib'))
      and last_seen_at_utc > now() - make_interval(secs => (lim->>'worker_online_seconds')::int)
  ) then return jsonb_build_object('status','INVALID','reason','Fibonacci worker upgrade required or offline'); end if;
  if p_parameters->>'strategy' in ('nq_noise_band','nq_volatility_breakout','gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') and not exists (
    select 1 from public.aureon_backtest_workers where enabled
      and capabilities->>'engine' = 'phase12-multi-market-research'
      and last_seen_at_utc > now() - make_interval(secs => (lim->>'worker_online_seconds')::int)
      and (p_parameters->>'strategy' not in ('gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') or
        (capabilities->>'gold_coverage_start' <= p_parameters->>'start_date'
         and capabilities->>'gold_coverage_end' >= p_parameters->>'end_date'))
  ) then return jsonb_build_object('status','INVALID','reason','Phase 12 worker offline or Gold archive not prepared for dates'); end if;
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
    values (uid, p_parameters, case when p_parameters->>'strategy' in ('gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') then greatest(900,(lim->>'timeout_seconds')::int) else (lim->>'timeout_seconds')::int end) returning * into job;
  insert into public.aureon_backtest_audit(owner_id, job_id, action) values (uid, job.id, 'SUBMIT');
  return jsonb_build_object('status', 'ACCEPTED', 'job', public.aureon_backtest_job_json(job));
end $$;

create or replace function aureon_research.aureon_backtest_overview() returns jsonb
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
      'coverage_end', worker.capabilities->'coverage_end',
      'engine', worker.capabilities->'engine',
      'gold_coverage_start', worker.capabilities->'gold_coverage_start',
      'gold_coverage_end', worker.capabilities->'gold_coverage_end'));
end $$;

create or replace function aureon_research.aureon_backtest_worker_claim(p_capabilities jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wid uuid := public.aureon_backtest_require_worker();
  lim jsonb := public.aureon_backtest_limits();
  job public.aureon_backtest_jobs%rowtype;
begin
  if p_capabilities is not null then
    if jsonb_typeof(p_capabilities) <> 'object'
      or (p_capabilities - 'coverage_start' - 'coverage_end' - 'engine' - 'gold_coverage_start' - 'gold_coverage_end') <> '{}'::jsonb
      or coalesce(p_capabilities->>'coverage_start', '2000-01-01') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_capabilities->>'coverage_end', '2000-01-01') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_capabilities->>'engine', '') !~ '^[A-Za-z0-9_.-]{0,40}$' then
      raise exception 'Invalid worker capabilities' using errcode = '22023';
    end if;
    if (p_capabilities ? 'gold_coverage_start') <> (p_capabilities ? 'gold_coverage_end') then
      raise exception 'Incomplete Gold coverage' using errcode = '22023';
    end if;
    if p_capabilities ? 'gold_coverage_start' then
      if p_capabilities->>'engine' is distinct from 'phase12-multi-market-research'
        or coalesce(p_capabilities->>'gold_coverage_start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or coalesce(p_capabilities->>'gold_coverage_end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or (p_capabilities->>'gold_coverage_start')::date > (p_capabilities->>'gold_coverage_end')::date then
        raise exception 'Invalid Gold coverage' using errcode = '22023';
      end if;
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
    and (parameters->>'sizing' is distinct from 'mnq_proxy'
      or exists (select 1 from public.aureon_backtest_workers w where w.user_id = wid
        and w.capabilities->>'engine' in ('phase10-nq-mnq-proxy','phase11-structure-research','phase12-multi-market-research')))
    and (parameters->>'strategy' is null
      or exists (select 1 from public.aureon_backtest_workers w where w.user_id = wid
        and (w.capabilities->>'engine' in ('phase11-structure-research','phase12-multi-market-research')
          or (parameters->>'strategy' in ('orb_fib','orb_fib_original') and w.capabilities->>'engine' in ('phase9-nq-original-fib','phase10-nq-mnq-proxy'))
          or (parameters->>'strategy' = 'orb_fib' and w.capabilities->>'engine' = 'phase8-nq-orb-fib'))))
    and (coalesce(parameters->>'strategy','') not in ('nq_noise_band','nq_volatility_breakout','gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') or exists (
      select 1 from public.aureon_backtest_workers w where w.user_id = wid
        and w.capabilities->>'engine' = 'phase12-multi-market-research'
        and (parameters->>'strategy' not in ('gold_session_momentum','gold_daily_breakout','gold_asia_breakout','gold_h1_trend') or
          (w.capabilities->>'gold_coverage_start' <= parameters->>'start_date'
           and w.capabilities->>'gold_coverage_end' >= parameters->>'end_date'))))
    order by queue_seq for update skip locked limit 1;
  if not found then return jsonb_build_object('job', null); end if;
  update public.aureon_backtest_jobs set status = 'RUNNING', worker_id = wid, started_at_utc = now(),
    heartbeat_at_utc = now(), progress_completed = 0, progress_total = null,
    deadline_at_utc = now() + make_interval(secs => job.timeout_seconds + (lim->>'deadline_grace_seconds')::int)
    where id = job.id;
  return jsonb_build_object('job', jsonb_build_object('id', job.id, 'parameters', job.parameters,
    'timeout_seconds', job.timeout_seconds));
end $$;
revoke all on function public.aureon_backtest_invalid_reason(jsonb) from public, anon, authenticated;
revoke all on function aureon_research.aureon_backtest_submit(jsonb), aureon_research.aureon_backtest_overview(),
  aureon_research.aureon_backtest_worker_claim(jsonb) from public, anon, authenticated;
grant execute on function aureon_research.aureon_backtest_submit(jsonb), aureon_research.aureon_backtest_overview(),
  aureon_research.aureon_backtest_worker_claim(jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
