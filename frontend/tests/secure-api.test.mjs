import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sessionGET, sessionPOST, sessionDELETE, telemetryGET, commandPATCH, radarGET, newsGET, profilesPOST, autopsyGET, journalGET, runtimeGET, runtimePOST } from "../src/lib/secure-api.mjs";

const root = "https://aureon.test";
const token = "aaa.bbb.ccc";
const cookie = "__Host-aureon-session=" + token;
const owner = "11111111-1111-4111-8111-111111111111";
const profile = { id: "demo-a", owner_id: owner, label: "Demo A", mt5_login: 123, mt5_server: "Broker-Demo", category: "PERSONAL_DEMO", entry_release_enabled: false };
const priorFetch = globalThis.fetch;
process.env.AUREON_SECURE_SUPABASE_URL = "https://isolated.test";
process.env.AUREON_SECURE_SUPABASE_ANON_KEY = "sb_publishable_test_only";

function request(path, method = "GET", input, authenticated = true, origin = root) {
  return new Request(root + path, {
    method, headers: { Origin: origin, "Content-Type": "application/json", ...(authenticated ? { Cookie: cookie } : {}) },
    ...(input ? { body: JSON.stringify(input) } : {}),
  });
}
function reply(value, status = 200) { return Response.json(value, { status }); }
function mock(overrides = {}) {
  const calls = [];
  globalThis.fetch = async (uri, options) => {
    const u = new URL(uri);
    calls.push({ u, options });
    if (u.pathname === "/auth/v1/token") return reply({ access_token: token, expires_in: 3600 });
    if (u.pathname === "/auth/v1/user") return reply({ id: owner });
    assert.equal(options.headers.Authorization, "Bearer " + token);
    const table = u.pathname.split("/").at(-1);
    if (u.pathname==="/rest/v1/rpc/aureon_v3_runtime_command") return reply({profile_id:"demo-a",revision:2,armed:false});
    if (table === "aureon_accounts") return reply(overrides.accounts ?? [profile]);
    if (table === "aureon_save_risk_config") return reply(overrides[table] ?? {profile_id:"demo-a",revision:1});
    assert.equal(u.searchParams.get("profile_id"), "eq." + (overrides.accounts?.[0]?.id ?? "demo-a"));
    if (typeof overrides[table] === "function") return overrides[table](u, options);
    return reply(overrides[table] ?? (table === "aureon_account_commands" ? [{ profile_id: "demo-a", algo_enabled: false }] : []));
  };
  return calls;
}
afterEach(() => { globalThis.fetch = priorFetch; });

test("anonymous requests cannot reach private DB", async () => {
  const calls = mock();
  for (const fn of [sessionGET, telemetryGET, newsGET, radarGET, autopsyGET, journalGET]) {
    assert.equal((await fn(request("/api?profile_id=demo-a", "GET", undefined, false))).status, 401);
  }
  assert.equal(calls.length, 0);
});
test("password login issues only a secure HttpOnly cookie", async () => {
  mock();
  const response = await sessionPOST(request("/api/session", "POST", { email: "user@example.test", password: "synthetic" }, false));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Strict/);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const data = await response.json();
  assert.equal(data.authenticated, true);
  assert.equal(data.profiles[0].owner_id, undefined);
  assert.equal(JSON.stringify(data).includes(token), false);
  const logout = await sessionDELETE(request("/api/session", "DELETE"));
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
});
test("session refuses unassigned user", async () => {
  mock({ accounts: [] });
  const response = await sessionPOST(request("/api/session", "POST", { email: "user@example.test", password: "synthetic" }, false));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
});
test("cross-origin mutation refused before any backend call", async () => {
  const calls = mock();
  const res = await commandPATCH(request("/api/commands", "PATCH", { profile_id: "demo-a", action: "master", enabled: false }, true, "https://other.test"));
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});
test("foreign profile denied on read and write", async () => {
  const calls = mock();
  assert.equal((await telemetryGET(request("/api?profile_id=demo-b"))).status, 404);
  assert.equal((await commandPATCH(request("/api", "PATCH", { profile_id: "demo-b", action: "master", enabled: false }))).status, 404);
  assert.equal(calls.filter(c => c.u.pathname.endsWith("/bot_status") || c.u.pathname.endsWith("/aureon_account_commands")).length, 0);
});
test("server checks returned profile boundary even if upstream misconfigured", async () => {
  mock({ trades: [{ profile_id: "demo-b" }] });
  assert.equal((await telemetryGET(request("/api?profile_id=demo-a"))).status, 503);
});
test("no synthetic status when bridge has not reported", async () => {
  mock();
  const response = await telemetryGET(request("/api?profile_id=demo-a"));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.status, null);
  assert.deepEqual(data.trades, []);
});
test("demo release and live/prop arm are fail-closed", async () => {
  for (const account of [profile, {...profile, entry_release_enabled:true}, { ...profile, category: "PROP_EVALUATION", entry_release_enabled: true }, { ...profile, category: "PERSONAL_LIVE", entry_release_enabled: true }]) {
    const calls = mock({ accounts: [account] });
    assert.equal((await commandPATCH(request("/api", "PATCH", { profile_id: "demo-a", action: "master", enabled: true }))).status, 403);
    assert.equal(calls.filter(c => c.options.method === "PATCH").length, 0);
  }
});
test("master pause modifies only the selected command and requires affected row", async () => {
  const calls = mock();
  assert.equal((await commandPATCH(request("/api", "PATCH", { profile_id: "demo-a", action: "master", enabled: false }))).status, 200);
  const update = calls.find(c => c.options.method === "PATCH");
  assert.equal(update.u.pathname, "/rest/v1/aureon_account_commands");
  assert.equal(update.u.searchParams.get("profile_id"), "eq.demo-a");
  assert.deepEqual(JSON.parse(update.options.body), { algo_enabled: false });
  mock({ aureon_account_commands: [] });
  assert.equal((await commandPATCH(request("/api", "PATCH", { profile_id: "demo-a", action: "master", enabled: false }))).status, 409);
});
test("stale news and wrong-identity radar never become clear or live", async () => {
  mock({ aureon_profile_state: (u) => reply(u.searchParams.get("kind") === "eq.NEWS" ?
    [{ profile_id: "demo-a", kind: "NEWS", updated_at_utc: "2000-01-01", payload: { entry_blocked: false } }] :
    [{ profile_id: "demo-a", kind: "RADAR", updated_at_utc: new Date().toISOString(), payload: { profile_id: "demo-a",
       symbols: { XAUUSD: { profile_id: "demo-b", symbol: "XAUUSD", account_login: 123, account_server: "Broker-Demo", observed_epoch: Date.now()/1000 } } } }]) });
  const n = await (await newsGET(request("/api?profile_id=demo-a"))).json();
  assert.equal(n.entry_blocked, true);
  const r = await (await radarGET(request("/api?profile_id=demo-a"))).json();
  assert.deepEqual(r.symbols, {});
  assert.equal(r.status, "AWAITING_MT5_RADAR");
});
test("profile identity cannot be edited via browser route", async () => {
  const calls = mock();
  assert.equal((await profilesPOST(request("/api", "POST", { profiles: [{ ...profile, mt5_login: 0 }] }))).status, 403);
  assert.equal(calls.filter(c => c.options.method === "POST").length, 0);
});
test("legacy public env and privileged API key cannot enable secure routes", async () => {
  const previous = process.env.AUREON_SECURE_SUPABASE_ANON_KEY;
  try {
    const calls = mock();
    delete process.env.AUREON_SECURE_SUPABASE_ANON_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "legacy";
    assert.equal((await sessionGET(request("/api"))).status, 503);
    process.env.AUREON_SECURE_SUPABASE_ANON_KEY = "sb_secret_test";
    assert.equal((await sessionGET(request("/api"))).status, 503);
    assert.equal(calls.length, 0);
  } finally { process.env.AUREON_SECURE_SUPABASE_ANON_KEY = previous; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; }
});


test("journal rejects foreign profile and invalid period",async()=>{
  mock();
  assert.equal((await journalGET(request("/api/journal?profile_id=demo-b"))).status,404);
  assert.equal((await journalGET(request("/api/journal?profile_id=demo-a&days=14"))).status,400);
});
test("journal verifies broker identity in every returned row",async()=>{
  mock({aureon_journal_positions:[{profile_id:"demo-a",account_login:999,account_server:"Broker-Demo"}]});
  assert.equal((await journalGET(request("/api/journal?profile_id=demo-a"))).status,503);
});
test("journal completeness requires fresh exact-account scan with full coverage",async()=>{
  const now=new Date();
  const identity={profile_id:"demo-a",account_login:123,account_server:"Broker-Demo",currency:"USD"};
  const sync={...identity,status:"SYNCED",pending:0,incomplete:0,history_from_utc:new Date(now-90*86400000).toISOString(),history_through_utc:now.toISOString(),updated_at_utc:now.toISOString()};
  mock({aureon_journal_sync:[sync]});
  assert.equal((await (await journalGET(request("/api/journal?profile_id=demo-a&days=90"))).json()).complete,true);
  mock({aureon_journal_sync:[{...sync,history_through_utc:"2020-01-01"}]});
  assert.equal((await (await journalGET(request("/api/journal?profile_id=demo-a&days=90"))).json()).complete,false);
  mock({aureon_journal_sync:[sync],aureon_journal_positions:Array.from({length:501},()=>({...identity,status:"CLOSED"}))});
  const result=await (await journalGET(request("/api/journal?profile_id=demo-a"))).json();
  assert.equal(result.truncated,true);assert.equal(result.complete,false);assert.equal(result.rows.length,500);
});
test("journal does not query live or prop broker records",async()=>{
  const calls=mock({accounts:[{...profile,category:"PROP_FUNDED"}]});
  const result=await (await journalGET(request("/api/journal?profile_id=demo-a"))).json();
  assert.deepEqual(result.rows,[]);assert.equal(result.complete,false);
  assert.equal(calls.filter(c=>c.u.pathname.includes("aureon_journal")).length,0);
});



test("V3 runtime routes reject anonymous, foreign-owner and cross-origin requests", async()=>{
  const calls=mock();
  assert.equal((await runtimeGET(request("/api/runtime-v3?profile_id=demo-a","GET",undefined,false))).status,401);
  assert.equal((await runtimeGET(request("/api/runtime-v3?profile_id=demo-b"))).status,404);
  assert.equal((await runtimePOST(request("/api/runtime-v3","POST",{profile_id:"demo-a",revision:1,action:"disarm"},true,"https://foreign.test"))).status,403);
  assert.equal(calls.filter(c=>c.u.pathname.includes("/rpc/")).length,0);
});
test("V3 API refuses incomplete configuration and forwards scoped disarm only",async()=>{
  const calls=mock();
  assert.equal((await runtimePOST(request("/api/runtime-v3","POST",{profile_id:"demo-a",revision:1,action:"save",config:{risk_pct:1}}))).status,400);
  assert.equal(calls.filter(c=>c.u.pathname.includes("/rpc/")).length,0);
  const resp=await runtimePOST(request("/api/runtime-v3","POST",{profile_id:"demo-a",revision:1,action:"disarm"}));
  assert.equal(resp.status,200);
  const rpc=calls.find(c=>c.u.pathname.includes("/rpc/"));
  assert.deepEqual(JSON.parse(rpc.options.body),{p_profile:"demo-a",p_revision:1,p_action:"disarm",p_config:null,p_phrase:""});
});

const riskProfile={...profile,risk_config_revision:0};
const riskInput={action:"risk_config",profile_id:"demo-a",revision:0,risk_pct:1,daily_loss_pct:10,
  strategies:["STRAT_01_LIQUIDITY_CHOCH_FVG","STRAT_02_BREAK_RETEST","STRAT_03_BREAKER_BLOCK"].map(strategy_id=>({strategy_id,risk_per_trade_pct:1,daily_loss_pct:10}))};
test("risk configuration is a single scoped authenticated RPC and never changes release",async()=>{
  const calls=mock({accounts:[riskProfile]});
  assert.equal((await commandPATCH(request("/api","PATCH",riskInput))).status,200);
  const rpc=calls.filter(c=>c.u.pathname.endsWith("/rpc/aureon_save_risk_config"));
  assert.equal(rpc.length,1);
  assert.deepEqual(JSON.parse(rpc[0].options.body),{p_profile_id:"demo-a",p_expected_revision:0,p_risk_pct:1,p_daily_loss_pct:10,p_strategies:riskInput.strategies});
  assert.equal(calls.filter(c=>c.options.method==="PATCH").length,0);
});
test("risk configuration refuses unsafe or inconsistent fields before RPC",async()=>{
  for(const change of [{entry_release_enabled:true},{revision:1},{daily_loss_pct:0},{risk_pct:1.0001},
    {strategies:[...riskInput.strategies.slice(0,2),riskInput.strategies[0]]},
    {strategies:riskInput.strategies.map(c=>({...c,daily_loss_pct:11}))},
    {strategies:riskInput.strategies.map(c=>({...c,risk_per_trade_pct:2}))}]){
    const calls=mock({accounts:[riskProfile]});
    const res=await commandPATCH(request("/api","PATCH",{...riskInput,...change}));
    assert.ok([400,409].includes(res.status));
    assert.equal(calls.filter(c=>c.u.pathname.includes("/rpc/")).length,0);
  }
});
test("risk save rejects armed, foreign and unmigrated profiles",async()=>{
  for(const [overrides,input,status] of [
    [{accounts:[riskProfile],aureon_account_commands:[{profile_id:"demo-a",algo_enabled:true}]},riskInput,409],
    [{accounts:[riskProfile]},{...riskInput,profile_id:"demo-b"},404],
    [{accounts:[profile]},riskInput,409]]) {
    const calls=mock(overrides);
    assert.equal((await commandPATCH(request("/api","PATCH",input))).status,status);
    assert.equal(calls.filter(c=>c.u.pathname.includes("/rpc/")).length,0);
  }
});

test("legacy master cannot arm even with a fresh pilot heartbeat", async () => {
  const id = "local-validation-261";
  const pilot = {...profile,id,entry_release_enabled:true};
  const row = {profile_id:id,kind:"VERIFICATION",updated_at_utc:new Date().toISOString(),
    payload:{verified:true,forward_v266_ready:true,pilot_risk_status:"BASELINE_AND_LIMITS_READY",mt5_login:123,mt5_server:"Broker-Demo"}};
  const arm = () => commandPATCH(request("/api","PATCH",{profile_id:id,action:"master",enabled:true}));
  const commands = [{profile_id:id,algo_enabled:true}];
  for(const verification of [[],[{...row,updated_at_utc:"2000-01-01"}],[{...row,payload:{...row.payload,forward_v266_ready:false}}],
                               [{...row,payload:{...row.payload,mt5_login:456}}]]) {
    const calls=mock({accounts:[pilot],aureon_profile_state:verification,aureon_account_commands:commands});
    assert.equal((await arm()).status,403);
    assert.equal(calls.filter(c=>c.options.method==="PATCH").length,0);
  }
  mock({accounts:[pilot],aureon_profile_state:[row],aureon_account_commands:commands});
  assert.equal((await arm()).status,403);
  for (const a of [{...pilot,entry_release_enabled:false},{...pilot,category:"PERSONAL_LIVE"},{...pilot,category:"PROP_EVALUATION"}]) {
    const calls=mock({accounts:[a],aureon_profile_state:[row],aureon_account_commands:commands});
    assert.equal((await arm()).status,403);
    assert.equal(calls.filter(c=>c.options.method==="PATCH").length,0);
  }
});

test("V3 profile rejects competing legacy strategy and risk edits before writing",async()=>{
  const calls=mock({accounts:[riskProfile],aureon_v3_runtime:[{profile_id:"demo-a",config:{},revision:1,armed:false}]});
  assert.equal((await commandPATCH(request("/api","PATCH",riskInput))).status,409);
  assert.equal((await commandPATCH(request("/api","PATCH",{profile_id:"demo-a",action:"strategy",strategy_id:"STRAT_01_LIQUIDITY_CHOCH_FVG",enabled:true}))).status,409);
  assert.equal(calls.filter(c=>c.options.method==="PATCH"||c.u.pathname.includes("/rpc/")).length,0);
});

test("new registration remains unavailable until the database upgrade exists",async()=>{
  const calls=mock();
  const input={action:"create",label:"Firm 125k",category:"PROP_EVALUATION",mt5_login:456,mt5_server:"Firm-Demo",planned_account_size:125000};
  assert.equal((await profilesPOST(request("/api","POST",input))).status,409);
  assert.equal(calls.some(c=>c.u.pathname.includes("/rpc/")),false);
});

test("registration cannot accept an owner, runtime config, or execution release",async()=>{
  const calls=mock({accounts:[{...profile,planned_account_size:null}]});
  const input={action:"create",label:"Firm",category:"PROP_FUNDED",mt5_login:456,mt5_server:"Firm-Demo",planned_account_size:10000,entry_release_enabled:true};
  assert.equal((await profilesPOST(request("/api","POST",input))).status,400);
  assert.equal(calls.some(c=>c.u.pathname.includes("/rpc/")),false);
});

test("month calendar scopes closed positions to UTC month boundaries",async()=>{
  const calls=mock();
  const result=await journalGET(request("/api/journal?profile_id=demo-a&month=2026-12"));
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.month,"2026-12");
  assert.equal(body.complete,false);
  const query=calls.find(c=>c.u.pathname.endsWith("aureon_journal_positions")).u.searchParams;
  assert.equal(query.get("status"),"eq.CLOSED");
  assert.equal(query.get("profile_id"),"eq.demo-a");
  assert.equal(query.get("and"),"(closed_at_utc.gte.2026-12-01T00:00:00.000Z,closed_at_utc.lt.2027-01-01T00:00:00.000Z)");
});
