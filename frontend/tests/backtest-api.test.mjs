import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { backtestsGET, backtestsPOST, backtestsDELETE, backtestCancelPOST, backtestTradesGET, backtestExportGET } from "../src/lib/backtest-api.mjs";
import { validateBacktestParameters, toCsv, originalFibDefaults, fibDefaults, researchDefaults } from "../src/lib/backtesting.mjs";

const root = "https://aureon.test";
const token = "aaa.bbb.ccc";
const owner = "11111111-1111-4111-8111-111111111111";
const stranger = "22222222-2222-4222-8222-222222222222";
const jobId = "33333333-3333-4333-8333-333333333333";
const params = { start_date: "2024-01-02", end_date: "2024-03-28", orb_minutes: 5, method: "A", starting_balance: 100000,
  risk_percent: 1, reward_risk: 1, commission_percent: 0.004, slippage_points: 1, sizing: "fractional", dataset: "strict" };
const job = { id: jobId, owner_id: owner, status: "COMPLETED", parameters: params, progress_completed: 61, progress_total: 61 };
const result = { job_id: jobId, owner_id: owner, trade_count: 2, monthly: [{ period: "2024-01", net_pnl: -7823.05 }], yearly: [],
  equity_curve: [{ session: "2024-01-02", equity: 100857.14, drawdown_percent: 0 }],
  summary: { parameters: params, metrics: { trade_count: 2, net_pnl: 266.94 }, dataset_provenance: { database_sha256: "abc" }, baseline_verification: { status: "not_applicable" } } };
const trade = seq => ({ job_id: jobId, seq, owner_id: owner, trade: { session: "2024-01-0" + (seq + 2), side: "short", net_pnl: seq ? -590.2 : 857.14 } });
const priorFetch = globalThis.fetch;
process.env.AUREON_SECURE_SUPABASE_URL = "https://isolated.test";
process.env.AUREON_SECURE_SUPABASE_ANON_KEY = "sb_publishable_test_only";
process.env.AUREON_BACKTESTING_ENABLED = "true";

function request(path, method = "GET", input, { authenticated = true, origin = root } = {}) {
  return new Request(root + path, { method,
    headers: { Origin: origin, "Content-Type": "application/json", ...(authenticated ? { Cookie: "__Host-aureon-session=" + token } : {}) },
    ...(input ? { body: JSON.stringify(input) } : {}) });
}
function reply(value, status = 200) { return Response.json(value, { status }); }
function mock(overrides = {}) {
  const calls = [];
  globalThis.fetch = async (uri, options) => {
    const u = new URL(uri);
    const name = u.pathname.split("/").at(-1);
    calls.push({ u, options, name, rpc: u.pathname.includes("/rpc/") });
    if (u.pathname === "/auth/v1/user") return reply({ id: owner });
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.headers.apikey, "sb_publishable_test_only");
    const value = typeof overrides[name] === "function" ? overrides[name](u, options) : overrides[name];
    if (value instanceof Response) return value;
    if (value !== undefined) return reply(value);
    if (name === "aureon_accounts") return reply([{ id: "demo-a", owner_id: owner }]);
    if (name === "aureon_backtest_jobs") return reply([job]);
    if (name === "aureon_backtest_results") return reply([result]);
    if (name === "aureon_backtest_trades") return reply([trade(0), trade(1)]);
    return reply({});
  };
  return calls;
}
afterEach(() => { globalThis.fetch = priorFetch; process.env.AUREON_BACKTESTING_ENABLED = "true"; });

const reads = [[backtestsGET, "/api/backtests"], [backtestsGET, "/api/backtests?id=" + jobId],
  [backtestTradesGET, "/api/backtests/trades?id=" + jobId], [backtestExportGET, "/api/backtests/export?id=" + jobId + "&file=trades"]];
const writes = [[backtestsPOST, "/api/backtests", "POST", params], [backtestsDELETE, "/api/backtests?id=" + jobId, "DELETE"],
  [backtestCancelPOST, "/api/backtests/cancel", "POST", { id: jobId }]];

test("every route fails closed with no backend call unless staging enables it", async () => {
  for (const flag of [undefined, "false", "1", "TRUE"]) {
    if (flag === undefined) delete process.env.AUREON_BACKTESTING_ENABLED; else process.env.AUREON_BACKTESTING_ENABLED = flag;
    const calls = mock();
    for (const [fn, path, method, input] of [...reads, ...writes]) assert.equal((await fn(request(path, method, input))).status, 503);
    assert.equal(calls.length, 0);
  }
});
test("anonymous requests never reach the queue", async () => {
  const calls = mock();
  for (const [fn, path, method, input] of [...reads, ...writes]) {
    assert.equal((await fn(request(path, method, input, { authenticated: false }))).status, 401);
  }
  assert.equal(calls.length, 0);
});
test("cross-origin writes are refused before any backend call", async () => {
  const calls = mock();
  for (const [fn, path, method, input] of writes) {
    assert.equal((await fn(request(path, method, input, { origin: "https://other.test" }))).status, 403);
  }
  assert.equal(calls.length, 0);
});
test("a signed-in user with no assigned account cannot use backtesting", async () => {
  const calls = mock({ aureon_accounts: [] });
  for (const [fn, path, method, input] of [...reads, ...writes]) assert.equal((await fn(request(path, method, input))).status, 403);
  assert.equal(calls.filter(c => c.rpc || c.name.startsWith("aureon_backtest")).length, 0);
});

test("submission validates first and forwards exactly the checked parameters", async () => {
  const calls = mock({ aureon_backtest_submit: { status: "ACCEPTED", job: { id: jobId, status: "QUEUED" } } });
  const response = await backtestsPOST(request("/api/backtests", "POST", params));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).job.id, jobId);
  const submit = calls.filter(c => c.rpc);
  assert.equal(submit.length, 1);
  assert.equal(submit[0].options.method, "POST");
  assert.deepEqual(JSON.parse(submit[0].options.body), { p_parameters: params });

  for (const change of [{ timeout_seconds: 99999 }, { owner_id: stranger }, { orb_minutes: 7 }, { orb_minutes: "5" }, { start_date: "2024-02-31" },
    { end_date: "2023-12-31" }, { risk_percent: 0 }, { risk_percent: 100.01 }, { slippage_points: 0.1 }, { starting_balance: Infinity },
    { method: "C" }, { dataset: "all" }, { sizing: "lots" }, { commission_percent: -0.1 }, { reward_risk: null }]) {
    const rejected = mock();
    assert.equal((await backtestsPOST(request("/api/backtests", "POST", { ...params, ...change }))).status, 400, JSON.stringify(change));
    assert.equal(rejected.filter(c => c.rpc).length, 0);
  }
  const { dataset: _dropped, ...missing } = params;
  assert.equal(validateBacktestParameters(missing).ok, false);
  assert.equal(validateBacktestParameters({ ...params, slippage_points: 0.25, orb_minutes: 30, method: "B" }).ok, true);
});
test("queue limits map to clear responses", async () => {
  for (const [outcome, status, header] of [[{ status: "RATE_LIMITED", retry_after_seconds: 1800 }, 429, "1800"],
    [{ status: "RATE_LIMITED", retry_after_seconds: "soon" }, 429, "3600"], [{ status: "TOO_MANY_ACTIVE" }, 409, null],
    [{ status: "STORAGE_FULL" }, 409, null], [{ status: "QUEUE_FULL" }, 503, "60"], [{ status: "INVALID", reason: "Dates are out of range" }, 400, null],
    [{ status: "ACCEPTED", job: { id: "not-a-uuid" } }, 503, null], [{}, 503, null]]) {
    mock({ aureon_backtest_submit: outcome });
    const response = await backtestsPOST(request("/api/backtests", "POST", params));
    assert.equal(response.status, status, JSON.stringify(outcome));
    assert.equal(response.headers.get("retry-after"), header);
    assert.equal(typeof (await response.json()).error, "string");
  }
  mock({ aureon_backtest_submit: reply({ message: "rate limit" }, 429) });
  assert.equal((await backtestsPOST(request("/api/backtests", "POST", params))).status, 429);
});

test("list is owner-filtered, hides ownership and carries queue overview", async () => {
  const calls = mock({ aureon_backtest_overview: { limits: { max_active: 2, max_submissions_per_hour: 10, max_saved: 30, timeout_seconds: 300 },
    usage: { active: 1, submissions_last_hour: 3, saved: 4 }, worker: { online: true, coverage_start: "2021-12-31", coverage_end: "C:\\data" }, internal: "x" } });
  const response = await backtestsGET(request("/api/backtests"));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(data.jobs[0].owner_id, undefined);
  assert.equal(JSON.stringify(data).includes(owner), false);
  assert.deepEqual(data.overview.worker, { online: true, coverage_start: "2021-12-31", coverage_end: null });
  assert.equal(data.overview.internal, undefined);
  const list = calls.find(c => c.name === "aureon_backtest_jobs");
  assert.equal(list.u.searchParams.get("owner_id"), "eq." + owner);
  assert.equal(list.u.searchParams.get("limit"), "30");
  assert.equal(list.u.searchParams.get("select").includes("worker_id"), false);
});
test("another owner's rows are rejected even if the database returns them", async () => {
  mock({ aureon_backtest_jobs: [{ ...job, owner_id: stranger }] });
  assert.equal((await backtestsGET(request("/api/backtests"))).status, 503);
  assert.equal((await backtestsGET(request("/api/backtests?id=" + jobId))).status, 503);
  mock({ aureon_backtest_results: [{ ...result, owner_id: stranger }] });
  assert.equal((await backtestsGET(request("/api/backtests?id=" + jobId))).status, 503);
  mock({ aureon_backtest_trades: [{ ...trade(0), owner_id: stranger }] });
  assert.equal((await backtestTradesGET(request("/api/backtests/trades?id=" + jobId))).status, 503);
  assert.equal((await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=trades"))).status, 503);
});
test("unknown, foreign and malformed ids disclose nothing", async () => {
  const calls = mock({ aureon_backtest_jobs: [] });
  for (const [fn, path] of reads.slice(1)) assert.equal((await fn(request(path))).status, 404);
  assert.equal(calls.filter(c => c.name === "aureon_backtest_results" || c.name === "aureon_backtest_trades").length, 0);
  const malformed = mock();
  for (const id of ["1", "eq.x", jobId + "&owner_id=eq." + stranger, "../" + jobId]) {
    assert.equal((await backtestsGET(request("/api/backtests?id=" + encodeURIComponent(id)))).status, 400);
    assert.equal((await backtestsDELETE(request("/api/backtests?id=" + encodeURIComponent(id), "DELETE"))).status, 400);
    assert.equal((await backtestCancelPOST(request("/api/backtests/cancel", "POST", { id }))).status, 400);
  }
  assert.equal(malformed.filter(c => c.rpc || c.name.startsWith("aureon_backtest")).length, 0);
});
test("results, trades and exports wait for completion", async () => {
  for (const status of ["QUEUED", "RUNNING", "CANCEL_REQUESTED", "FAILED", "CANCELLED", "TIMED_OUT"]) {
    const calls = mock({ aureon_backtest_jobs: [{ ...job, status }] });
    const detail = await (await backtestsGET(request("/api/backtests?id=" + jobId))).json();
    assert.equal(detail.job.status, status);
    assert.equal(detail.result, null);
    assert.equal((await backtestTradesGET(request("/api/backtests/trades?id=" + jobId))).status, 409);
    assert.equal((await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=summary"))).status, 409);
    assert.equal(calls.filter(c => c.name === "aureon_backtest_results" || c.name === "aureon_backtest_trades").length, 0);
  }
});
test("trade history is paginated and scoped to the run and owner", async () => {
  const calls = mock();
  const data = await (await backtestTradesGET(request("/api/backtests/trades?id=" + jobId + "&page=0"))).json();
  assert.deepEqual([data.page, data.page_size, data.total, data.trades.length], [0, 50, 2, 2]);
  assert.deepEqual(data.trades[0], { seq: 0, session: "2024-01-02", side: "short", net_pnl: 857.14 });
  const query = calls.find(c => c.name === "aureon_backtest_trades").u.searchParams;
  assert.deepEqual([query.get("job_id"), query.get("owner_id"), query.get("order"), query.get("limit"), query.get("offset")],
    ["eq." + jobId, "eq." + owner, "seq.asc", "50", "0"]);
  for (const page of ["-1", "1.5", "100", "x"]) assert.equal((await backtestTradesGET(request("/api/backtests/trades?id=" + jobId + "&page=" + page))).status, 400);
});

test("CSV exports download as attachments and neutralize spreadsheet formulas", async () => {
  mock({ aureon_backtest_trades: [{ ...trade(0), trade: { session: "2024-01-02", exit_reason: "=HYPERLINK(\"http://x\")", net_pnl: -590.2, note: "a,\"b\"" } }],
    aureon_backtest_results: [{ ...result, trade_count: 1 }] });
  const response = await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=trades"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="aureon-backtest-33333333-trades.csv"');
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(await response.text(), '"seq","session","exit_reason","net_pnl","note"\r\n"0","2024-01-02","\'=HYPERLINK(""http://x"")","-590.2","a,""b"""\r\n');

  mock();
  const summary = await (await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=summary"))).text();
  assert.match(summary.split("\r\n")[0], /"start_date".*"trade_count".*"database_sha256","baseline_verification"/);
  assert.match(await (await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=monthly"))).text(), /"2024-01","-7823.05"/);
  assert.match(await (await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=equity_curve"))).text(), /"2024-01-02","100857.14","0"/);
  for (const file of ["events", "", "../trades", "bars"]) assert.equal((await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=" + file))).status, 400);
  assert.equal(toCsv([{ a: 1 }, { b: "+2" }]), '"a","b"\r\n"1",""\r\n"","\'+2"\r\n');
});
test("trade export reads every page and fails rather than truncating", async () => {
  const pages = [];
  const page = (u) => { const offset = Number(u.searchParams.get("offset")); pages.push(offset);
    return Array.from({ length: Math.min(1000, 1500 - offset) }, (_, i) => trade(offset + i)); };
  mock({ aureon_backtest_results: [{ ...result, trade_count: 1500 }], aureon_backtest_trades: page });
  const csv = await (await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=trades"))).text();
  assert.equal(csv.trim().split("\r\n").length, 1501);
  assert.deepEqual(pages, [0, 1000]);
  mock({ aureon_backtest_results: [{ ...result, trade_count: 1500 }], aureon_backtest_trades: u => u.searchParams.get("offset") === "0" ? [trade(0)] : [] });
  assert.equal((await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=trades"))).status, 503);
});

test("cancel and delete act only through the owner-checked functions", async () => {
  let calls = mock({ aureon_backtest_cancel: { status: "OK", job: { id: jobId, status: "CANCEL_REQUESTED" } } });
  const cancelled = await backtestCancelPOST(request("/api/backtests/cancel", "POST", { id: jobId }));
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).job.status, "CANCEL_REQUESTED");
  assert.deepEqual(JSON.parse(calls.find(c => c.rpc).options.body), { p_job_id: jobId });
  for (const [outcome, status] of [[{ status: "NOT_FOUND" }, 404], [{ status: "NOT_CANCELLABLE" }, 409], [{ status: "OK", job: { id: stranger } }, 503], [{}, 503]]) {
    mock({ aureon_backtest_cancel: outcome });
    assert.equal((await backtestCancelPOST(request("/api/backtests/cancel", "POST", { id: jobId }))).status, status);
  }
  calls = mock({ aureon_backtest_delete: { status: "OK" } });
  assert.equal((await backtestsDELETE(request("/api/backtests?id=" + jobId, "DELETE"))).status, 200);
  assert.deepEqual(JSON.parse(calls.find(c => c.rpc).options.body), { p_job_id: jobId });
  assert.equal(calls.filter(c => ["PATCH", "DELETE", "PUT"].includes(c.options.method)).length, 0);
  for (const [outcome, status] of [[{ status: "NOT_FOUND" }, 404], [{ status: "STILL_ACTIVE" }, 409], [{}, 503]]) {
    mock({ aureon_backtest_delete: outcome });
    assert.equal((await backtestsDELETE(request("/api/backtests?id=" + jobId, "DELETE"))).status, status);
  }
});
test("no route touches a trading table or function", async () => {
  const calls = mock({ aureon_backtest_submit: { status: "ACCEPTED", job: { id: jobId } }, aureon_backtest_cancel: { status: "OK", job: { id: jobId } }, aureon_backtest_delete: { status: "OK" } });
  for (const [fn, path, method, input] of [...reads, ...writes]) await fn(request(path, method, input));
  const allowed = new Set(["user", "aureon_accounts", "aureon_backtest_jobs", "aureon_backtest_results", "aureon_backtest_trades",
    "aureon_backtest_overview", "aureon_backtest_submit", "aureon_backtest_cancel", "aureon_backtest_delete"]);
  assert.deepEqual([...new Set(calls.map(c => c.name))].filter(name => !allowed.has(name)), []);
  assert.equal(calls.filter(c => c.name === "aureon_accounts" && c.options.method && c.options.method !== "GET").length, 0);
});

test("trade export refuses duplicate sequence numbers and excess rows", async () => {
  mock({ aureon_backtest_trades: [trade(0), trade(0)] });
  assert.equal((await backtestExportGET(request("/api/backtests/export?id=" + jobId + "&file=trades"))).status, 503);
  mock({ aureon_backtest_trades: [trade(0), trade(1), trade(2)] });
  assert.equal((await backtestTradesGET(request("/api/backtests/trades?id=" + jobId))).status, 503);
});

test("Fibonacci parameters validate and old ORB retains the exact legacy payload", async () => {
  const fib = {...params, strategy:"orb_fib", orb_minutes:15, method:"B", reward_risk:2,
    confirmation_minutes:5, fib_percent:50, stop_buffer_points:.25, entry_cutoff:945, session_exit:950};
  const calls = mock({aureon_backtest_submit:{ status:"ACCEPTED", job:{ id:jobId,status:"QUEUED" }}});
  assert.deepEqual(validateBacktestParameters(fib).value,fib);
  assert.equal((await backtestsPOST(request("/api/backtests","POST",fib))).status,201);
  assert.deepEqual(JSON.parse(calls.find(c=>c.rpc).options.body).p_parameters,fib);
  for(const invalid of [{fib_percent:100},{fib_percent:"50"},{stop_buffer_points:0},{stop_buffer_points:.1},
    {confirmation_minutes:15,orb_minutes:5},{session_exit:951},{entry_cutoff:950},{strategy:"other"},{unknown:1}]) {
    assert.equal(validateBacktestParameters({...fib,...invalid}).ok,false);
  }
  assert.deepEqual(validateBacktestParameters(params).value,params);
});


test("original EA profile uses fixed risk and separate session rules", () => {
  const original={...params,...originalFibDefaults};
  assert.deepEqual(validateBacktestParameters(original),{ok:true,value:original});
  for (const malformed of [{...original,risk_usd:0},{...original,risk_percent:2},{...original,session_exit:961},{...original,entry_cutoff:960}]) {
    assert.equal(validateBacktestParameters(malformed).ok,false);
  }
  assert.equal(validateBacktestParameters({...params,...fibDefaults,session_exit:960}).ok,false);
  assert.equal(validateBacktestParameters({...params,...fibDefaults}).ok,true);
  assert.equal(validateBacktestParameters(params).ok,true);
});

test("MNQ proxy sizing validated and passed through without changing NQ modes", async () => {
  for (const strategy of [{}, fibDefaults, originalFibDefaults]) {
    for (const sizing of ["fractional", "whole", "mnq_proxy"]) {
      const input = {...params, ...strategy, sizing};
      const checked = validateBacktestParameters(input);
      assert.equal(checked.ok, true);
      assert.equal(checked.value.sizing, sizing);
    }
  }
  const input = {...params, ...originalFibDefaults, sizing:"mnq_proxy"};
  const calls=mock({aureon_backtest_submit:{status:"ACCEPTED",job:{id:jobId,status:"QUEUED"}}});
  assert.equal((await backtestsPOST(request("/api/backtests","POST",input))).status,201);
  assert.deepEqual(JSON.parse(calls.find(c=>c.rpc).options.body),{p_parameters:input});
});

test("Phase 11 strategy profiles validate and POST without changing their parameters", async () => {
  for (const defaults of Object.values(researchDefaults)) {
    const p = {...params,...defaults};
    assert.deepEqual(validateBacktestParameters(p), {ok:true,value:p});
    const calls=mock({aureon_backtest_submit:{status:"ACCEPTED",job:{id:jobId,status:"QUEUED"}}});
    assert.equal((await backtestsPOST(request("/api/backtests","POST",p))).status,201);
    assert.deepEqual(JSON.parse(calls.find(c=>c.rpc).options.body).p_parameters,p);
  }
  const b={...params,...researchDefaults.orb_breakout,method:"B",confirmation_minutes:30};
  assert.equal(validateBacktestParameters(b).ok,true);
  for(const p of [
    {...b,orb_minutes:15},{...b,entry_cutoff:630},{...b,breakout_buffer_points:0.1},
    {...params,...researchDefaults.orb_retest,method:"A"},
    {...params,...researchDefaults.choch_fvg,htf_minutes:10},
    {...params,...researchDefaults.choch_fvg,entry_percent:100},
    {...params,...researchDefaults.choch_fvg,risk_usd:0}
  ]) assert.equal(validateBacktestParameters(p).ok,false);
  const c={...params,...researchDefaults.choch_fvg};delete c.motivation_percent;
  assert.equal(validateBacktestParameters(c).ok,false);
});

test("all Phase 12 and 13C profiles preserve exact parameters and reject invalid inputs", async () => {
  const {phase12Defaults,isGoldStrategy}=await import("../src/lib/backtesting.mjs");
  for(const [strategy,defaults] of Object.entries(phase12Defaults)){
    const p={...params,...defaults};
    const checked=validateBacktestParameters(p);
    assert.equal(checked.ok,true,JSON.stringify(checked));
    assert.deepEqual(checked.value,p);
    assert.equal(validateBacktestParameters({...p,risk_usd:0}).ok,false);
    assert.equal(validateBacktestParameters({...p,threshold:11}).ok,false);
    assert.equal(validateBacktestParameters({...p,sizing:isGoldStrategy(strategy)?"mnq_proxy":"gold_ounces"}).ok,false);
    assert.equal(validateBacktestParameters({...p,entry_cutoff:p.entry_start}).ok,false);
    const {atr_period,...missing}=p;
    assert.equal(validateBacktestParameters(missing).ok,false);
    const call=mock({aureon_backtest_submit:{status:"ACCEPTED",job:{...job,parameters:p}}});
    const response=await backtestsPOST(request("/api/backtests","POST",p));
    assert.ok(response.ok,await response.clone().text());
    const submitted=call.find(c=>c.name==="aureon_backtest_submit");
    assert.deepEqual(JSON.parse(submitted.options.body).p_parameters,p);
  }
});

test("GC profiles use independent sizing, 0.10 price grid, and verified dates", async () => {
  const {phase12Defaults,isGcStrategy}=await import("../src/lib/backtesting.mjs");
  for(const [strategy,d] of Object.entries(phase12Defaults).filter(([s])=>isGcStrategy(s))){
    const p={...params,...d,start_date:"2022-01-03",end_date:"2026-12-29"};
    assert.equal(validateBacktestParameters(p).ok,true);
    assert.equal(validateBacktestParameters({...p,sizing:"mgc_proxy",dataset:"full",slippage_points:.2}).ok,true);
    for(const bad of [{sizing:"gold_ounces"},{slippage_points:.05},{start_date:"2021-12-30"},{end_date:"2026-12-30"}])
      assert.equal(validateBacktestParameters({...p,...bad}).ok,false);
  }
});
