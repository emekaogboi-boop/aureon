import {monthBounds} from "./trade-calendar.mjs";
import {parseRegistration} from "./account-onboarding.mjs";
import {validateRuntime} from "./runtime-v3-validation.mjs";
import { radarFresh } from "./workspace-state.mjs";
// Server-route-only helpers. Never import this module from a client component.
// No service-role key is used by the web application.
const cookieName = "__Host-aureon-session";
const profilePattern = /^[A-Za-z0-9_-]{1,64}$/;
const strategies = new Set(["STRAT_01_LIQUIDITY_CHOCH_FVG", "STRAT_02_BREAK_RETEST", "STRAT_03_BREAKER_BLOCK"]);
const publicAccountFields = "id,owner_id,label,category,mt5_login,mt5_server,risk_basis,risk_pct,daily_loss_pct,max_dd_pct,dd_mode,entry_release_enabled";

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Vary": "Cookie", ...headers } });
}
export async function handle(fn) {
  try { return await fn(); }
  catch (e) {
    return e instanceof ApiError ? json({ error: e.message }, e.status) : json({ error: "Service unavailable" }, 503);
  }
}
function config() {
  const url = process.env.AUREON_SECURE_SUPABASE_URL;
  const key = process.env.AUREON_SECURE_SUPABASE_ANON_KEY;
  if (!url || !key || !/^https:\/\/[a-z0-9.-]+\/?$/i.test(url)) throw new ApiError(503, "Secure Supabase configuration is not available");
  // Prevent misconfigured legacy service role JWTs or secret keys being used as web API keys.
  try {
    if (key.startsWith("sb_secret_")) throw new Error();
    if (key.includes(".")) {
      const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      if (payload.role !== "anon") throw new Error();
    } else if (!key.startsWith("sb_publishable_")) throw new Error();
  } catch { throw new ApiError(503, "Secure Supabase public key is invalid"); }
  return { url: url.replace(/\/$/, ""), key };
}
export function sameOrigin(req) {
  const origin = req.headers.get("origin");
  if (origin !== new URL(req.url).origin) throw new ApiError(403, "Cross-origin request rejected");
}
export async function body(req, maxLength=4096) {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "JSON required");
  const text = await req.text();
  if (text.length > maxLength) throw new ApiError(413, "Request too large");
  try {
    const input = JSON.parse(text);
    if (!input || Array.isArray(input) || typeof input !== "object") throw new Error();
    return input;
  } catch { throw new ApiError(400, "Invalid request"); }
}
function cookieToken(req) {
  const matches = (req.headers.get("cookie") || "").split(";").map(p => p.trim()).filter(p => p.startsWith(cookieName + "="));
  if (matches.length !== 1) throw new ApiError(401, "Sign in required");
  const token = matches[0].slice(cookieName.length + 1);
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 3800) throw new ApiError(401, "Sign in required");
  return token;
}
function sessionCookie(token, seconds) {
  return cookieName + "=" + token + "; Path=/; Max-Age=" + seconds + "; HttpOnly; Secure; SameSite=Strict";
}
export async function sb(path, token, options = {}) {
  const { url, key } = config();
  const response = await fetch(url + path, {
    ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { apikey: key, ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json", ...(options.headers || {}) },
  });
  if (!response.ok) {
    if (response.status === 401) throw new ApiError(401, "Sign in required");
    if (response.status === 403) throw new ApiError(403, "Permission denied or execution locked");
    if (response.status === 429) throw new ApiError(429, "Too many requests; try again later");
    throw new ApiError(503, "Secure data service unavailable");
  }
  return response.status === 204 ? null : response.json();
}
export async function db(token, table, query, options = {}) {
  const result = await sb("/rest/v1/" + table + "?" + new URLSearchParams(query), token, options);
  if (!Array.isArray(result)) throw new ApiError(503, "Invalid data response");
  return result;
}
async function user(token) {
  const result = await sb("/auth/v1/user", token);
  if (!result || typeof result.id !== "string" || result.is_anonymous === true) throw new ApiError(401, "Sign in required");
  return result;
}
export async function session(req) {
  config();
  const token = cookieToken(req);
  return { token, user: await user(token) };
}
export async function accounts(ctx) {
  const query = { select: publicAccountFields, owner_id: "eq." + ctx.user.id, order: "id.asc" };
  let rows;
  try { rows = await db(ctx.token, "aureon_accounts", {...query, select: publicAccountFields + ",risk_config_revision,planned_account_size"}); }
  catch (e) {
    if (!(e instanceof ApiError) || e.status !== 503) throw e;
    // Existing deployments remain readable before the risk migration. Editing requires a real revision.
    try { rows = await db(ctx.token, "aureon_accounts", {...query, select:publicAccountFields+",risk_config_revision"}); }
    catch (fallback) { if (!(fallback instanceof ApiError) || fallback.status!==503) throw fallback; rows = await db(ctx.token,"aureon_accounts",query); }
  }
  if (rows.some(row => row.owner_id !== ctx.user.id || !profilePattern.test(row.id))) throw new ApiError(503, "Invalid account response");
  return rows.map(({ owner_id: _owner, ...row }) => row);
}
function profileID(value) {
  if (typeof value !== "string" || !profilePattern.test(value)) throw new ApiError(400, "Select an account");
  return value;
}
async function requireProfile(ctx, rawID) {
  const id = profileID(rawID);
  const rows = await accounts(ctx);
  const profile = rows.find(row => row.id === id);
  if (!profile) throw new ApiError(404, "Account not found");
  return profile;
}
async function scoped(ctx, profile, table, query = {}, options = {}) {
  const rows = await db(ctx.token, table, { ...query, profile_id: "eq." + profile.id }, options);
  // A second boundary even if the database is configured incorrectly.
  if (rows.some(row => row.profile_id !== profile.id)) throw new ApiError(503, "Invalid account response");
  return rows;
}
function queryProfile(req) { return new URL(req.url).searchParams.get("profile_id"); }
function fresh(value, maxSeconds = 45) {
  const age = (Date.now() - Date.parse(value)) / 1000;
  return Number.isFinite(age) && age >= -2 && age <= maxSeconds;
}
async function state(ctx, profile, kind) {
  const rows = await scoped(ctx, profile, "aureon_profile_state", { kind: "eq." + kind, select: "profile_id,kind,payload,updated_at_utc" });
  if (rows.length !== 1 || rows[0].kind !== kind || !fresh(rows[0].updated_at_utc)) return null;
  return rows[0];
}


export function sessionGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    return json({ authenticated: true, profiles: await accounts(ctx) });
  });
}
export function sessionPOST(req) {
  return handle(async () => {
    sameOrigin(req);
    config();
    const input = await body(req);
    if (typeof input.email !== "string" || input.email.length > 254 || typeof input.password !== "string" || input.password.length > 1024 || !input.password) throw new ApiError(400, "Email and password required");
    let data;
    try {
      data = await sb("/auth/v1/token?grant_type=password", null, {
        method: "POST", body: JSON.stringify({ email: input.email.trim(), password: input.password }),
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) throw e;
      throw new ApiError(401, "Sign in failed");
    }
    const token = data?.access_token;
    if (typeof token !== "string" || token.length > 3800 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new ApiError(401, "Sign in failed");
    const expires = Math.min(3600, Math.floor(Number(data.expires_in)));
    if (!Number.isFinite(expires) || expires <= 0) throw new ApiError(401, "Sign in failed");
    const ctx = { token, user: await user(token) };
    const profiles = await accounts(ctx);
    if (!profiles.length) throw new ApiError(403, "No account has been assigned to this user");
    return json({ authenticated: true, profiles }, 200, { "Set-Cookie": sessionCookie(token, expires) });
  });
}
export function sessionDELETE(req) {
  return handle(async () => {
    sameOrigin(req);
    return json({ authenticated: false }, 200, { "Set-Cookie": sessionCookie("", 0) });
  });
}
export function profilesGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    const profiles = await accounts(ctx);
    const id = queryProfile(req);
    const active = id ? await requireProfile(ctx, id) : profiles[0];
    const verify = active ? await state(ctx, active, "VERIFICATION") : null;
    const controls = active ? await scoped(ctx, active, "aureon_strategy_controls", { select: "*", order: "strategy_id.asc" }) : [];
    const commands = active ? await scoped(ctx, active, "aureon_account_commands", { select: "profile_id,algo_enabled" }) : [];
    return json({ profiles, onboarding_available: profiles.some(p=>Object.hasOwn(p,"planned_account_size")), active_profile_id: active?.id ?? null, verify: verify?.payload ?? null, controls,
      paused: commands.length === 1 && commands[0].algo_enabled === false });
  });
}
export function profilesPOST(req) {
  return handle(async () => {
    sameOrigin(req);
    const ctx=await session(req);
    const input=await body(req);
    if(input.action!=="create") throw new ApiError(403,"Existing account identities cannot be edited");
    const registration=parseRegistration(input);
    if(!registration)throw new ApiError(400,"Enter a valid account name, type, MT5 login, exact server and account size.");
    const profiles=await accounts(ctx);
    if(!profiles.length)throw new ApiError(403,"An authorized workspace is required");
    if(!profiles.some(p=>Object.hasOwn(p,"planned_account_size")))throw new ApiError(409,"Account registration database upgrade is not installed");
    if(profiles.some(p=>String(p.mt5_login)===String(registration.p_mt5_login)&&p.mt5_server.toLowerCase()===registration.p_mt5_server.toLowerCase()))
      throw new ApiError(409,"This MT5 account is already registered");
    const result=await sb("/rest/v1/rpc/aureon_register_account",ctx.token,{method:"POST",body:JSON.stringify(registration)});
    const id=typeof result==="string"?result:result?.id;
    if(typeof id!=="string"||!profilePattern.test(id))throw new ApiError(503,"No confirmed account registration");
    const profile=await requireProfile(ctx,id);
    if(profile.entry_release_enabled!==false||String(profile.mt5_login)!==String(registration.p_mt5_login)||profile.mt5_server!==registration.p_mt5_server||profile.category!==registration.p_category)
      throw new ApiError(503,"Account registration identity could not be verified");
    return json({profile},201);
  });
}
async function runtimeRow(ctx,profile) {
  const rows=await scoped(ctx,profile,"aureon_v3_runtime",{select:"*"});
  if(rows.length>1)throw new ApiError(503,"Invalid runtime settings");
  return rows[0]??null;
}
export function runtimeGET(req) {
 return handle(async()=>{
  const ctx=await session(req),profile=await requireProfile(ctx,queryProfile(req));
  return json({profile,runtime:await runtimeRow(ctx,profile),verification:(await state(ctx,profile,"VERIFICATION"))?.payload??null});
 });
}
export function runtimePOST(req) {
 return handle(async()=>{
  sameOrigin(req); const ctx=await session(req),input=await body(req,65536),profile=await requireProfile(ctx,input.profile_id);
  if(!["save","arm","disarm"].includes(input.action)||!Number.isSafeInteger(input.revision))throw new ApiError(400,"Invalid runtime command");
  if(input.action==="save"&&(!validateRuntime(input.config)||(profile.category!=="PERSONAL_DEMO"&&input.config.dd_enabled!==true)||
      profile.category==="PERSONAL_DEMO"&&input.config.broker_mode!=="DEMO"||profile.category==="PERSONAL_LIVE"&&input.config.broker_mode!=="REAL"))throw new ApiError(400,"Invalid strategy or risk settings");
  if(input.action==="arm"){
    const current=await runtimeRow(ctx,profile),verification=(await state(ctx,profile,"VERIFICATION"))?.payload;
    if(Object.prototype.hasOwnProperty.call(current?.config??{},"nasdaq_portfolio")||verification?.portfolio?.mode==="MONITOR_ONLY")
      throw new ApiError(403,"Nasdaq portfolio monitoring only; execution is not released");
  }
  if(input.action==="save"&&profile.category==="PERSONAL_LIVE"&&input.config?.nasdaq_portfolio)
    throw new ApiError(403,"Nasdaq portfolio monitoring is limited to simulated accounts");
  const data=await sb("/rest/v1/rpc/aureon_v3_runtime_command",ctx.token,{method:"POST",body:JSON.stringify({
    p_profile:profile.id,p_revision:input.revision,p_action:input.action,p_config:input.action==="save"?input.config:null,p_phrase:input.phrase??""})});
  const runtime=Array.isArray(data)?data[0]:data;
  if(runtime?.profile_id!==profile.id)throw new ApiError(503,"No verified command response");
  return json({runtime});
 });
}
export function telemetryGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    const profile = await requireProfile(ctx, queryProfile(req));
    const [statuses, controls, legacyTrades, commands] = await Promise.all([
      scoped(ctx, profile, "bot_status", { select: "*" }),
      scoped(ctx, profile, "aureon_strategy_controls", { select: "*", order: "strategy_id.asc" }),
      scoped(ctx, profile, "trades", { select: "*", order: "opened_at_utc.desc", limit: "25" }),
      scoped(ctx, profile, "aureon_account_commands", { select: "profile_id,algo_enabled" }),
    ]);
    if (statuses.length > 1 || commands.length !== 1) throw new ApiError(503, "Account state is incomplete");
    const status = statuses[0] ?? null;
    let runtime=null;
    try{runtime=await runtimeRow(ctx,profile);}catch(e){if(!(e instanceof ApiError)||e.status!==503)throw e;}
    const v3=!!runtime&&validateRuntime(runtime.config);
    const configured_rules_count=v3?Object.values(runtime.config.market_rules).flatMap(m=>Object.values(m)).filter(r=>r.enabled).length:null;
    const verifiedMode=profile.category==="PERSONAL_DEMO"?"DEMO":profile.category==="PERSONAL_LIVE"?"REAL":runtime?.config?.broker_mode;
    const reportedMode=verifiedMode==="REAL"?"LIVE":"DEMO";
    if (status && (String(status.account_login) !== String(profile.mt5_login) || status.execution_mode !== (v3?reportedMode:"DEMO"))) throw new ApiError(503, "Unverified telemetry identity");
    let trades=legacyTrades, trades_source="legacy_archive";
    if (profile.category==="PERSONAL_DEMO" || v3) {
      // Missing migration is an explicit archive fallback; never merge, double-count or estimate.
      let canonical;
      try { canonical=await scoped(ctx,profile,"aureon_journal_positions",{select:"*",order:"opened_at_utc.desc.nullslast",limit:"25"}); }
      catch(e) { if (!(e instanceof ApiError) || e.status!==503 || e.message!=="Secure data service unavailable") throw e; }
      if (canonical) {
        trades=journalIdentity(canonical,profile).filter(r=>r.status==="OPEN"||r.status==="CLOSED").map(r=>({
          ...r,id:r.position_id,ticket:r.position_id,execution_mode:v3?reportedMode:"DEMO",
          stop_loss:null,take_profit:null,breakeven_armed:false
        }));
        trades_source="broker_journal";
      }
    }
    const requested = v3 && runtime.armed===true;
    return json({ account: runtime?{...profile,...(v3?runtime.config:{}), v3_runtime:true, entry_release_enabled:v3}:profile, status: status ? {
      ...status, algo_enabled: v3 && requested && status.algo_enabled === true, gate_state: !fresh(status.last_heartbeat_utc) ? "STALE_FEED" :
        v3 && ["DAILY_LOSS_HALT","MAX_DD_HALT"].includes(status.gate_state) ? status.gate_state : !v3 || !requested ? "PAUSED" : ["ARMED", "PAUSED", "EMERGENCY_STOP", "DAILY_LOSS_HALT", "MAX_DD_HALT", "STALE_FEED"].includes(status.gate_state) ? status.gate_state : "PAUSED",
    } : null, controls, trades, trades_source, source: "supabase", validation_lock: !v3, master_requested: requested, runtime_revision:runtime?.revision??0, configured_rules_count });
  });
}
export function commandPATCH(req) {
  return handle(async () => {
    sameOrigin(req);
    const ctx = await session(req);
    const input = await body(req);
    const profile = await requireProfile(ctx, input.profile_id);
    if (input.action === "master" && input.enabled === true) throw new ApiError(403, "Use V3 execution settings to authorize entries");
    if ((input.action === "risk_config" || input.action === "strategy") && await runtimeRow(ctx,profile)) throw new ApiError(409, "Manage market and risk rules in V3 execution settings");
    if (input.action === "risk_config") {
      const validPct = v => typeof v === "number" && Number.isFinite(v) && v>=.001 && v<=100 && Math.abs(v*1000-Math.round(v*1000))<1e-8;
      if (!Number.isInteger(profile.risk_config_revision)) throw new ApiError(409, "Risk settings migration required");
      if (input.revision !== profile.risk_config_revision) throw new ApiError(409, "Risk settings changed; reload");
      if (Object.keys(input).some(k=>!["action","profile_id","revision","risk_pct","daily_loss_pct","strategies"].includes(k)) ||
          !validPct(input.risk_pct) || !validPct(input.daily_loss_pct) || input.risk_pct>input.daily_loss_pct ||
          !Array.isArray(input.strategies) || input.strategies.length!==strategies.size ||
          new Set(input.strategies.map(v=>v?.strategy_id)).size!==strategies.size ||
          input.strategies.some(v=>!v || typeof v!=="object" || Array.isArray(v) ||
            Object.keys(v).some(k=>!["strategy_id","risk_per_trade_pct","daily_loss_pct"].includes(k)) ||
            !strategies.has(v.strategy_id) || !validPct(v.risk_per_trade_pct) || !validPct(v.daily_loss_pct) ||
            v.risk_per_trade_pct>input.risk_pct || v.daily_loss_pct>input.daily_loss_pct || v.risk_per_trade_pct>v.daily_loss_pct))
        throw new ApiError(400, "Enter valid risk percentages; strategy limits cannot exceed account limits");
      const commands = await scoped(ctx,profile,"aureon_account_commands",{select:"profile_id,algo_enabled"});
      if (commands.length!==1 || commands[0].algo_enabled!==false) throw new ApiError(409,"Pause account before editing risk");
      const result=await sb("/rest/v1/rpc/aureon_save_risk_config",ctx.token,{method:"POST",body:JSON.stringify({
        p_profile_id:profile.id,p_expected_revision:input.revision,p_risk_pct:input.risk_pct,
        p_daily_loss_pct:input.daily_loss_pct,p_strategies:input.strategies
      })});
      if(result?.profile_id!==profile.id || result?.revision!==input.revision+1) throw new ApiError(409,"Risk settings not confirmed");
      return json({ok:true,profile_id:profile.id,revision:result.revision});
    }
    if (typeof input.enabled !== "boolean") throw new ApiError(400, "Explicit boolean required");
    let rows;
    if (input.action === "master") {
      rows = await scoped(ctx, profile, "aureon_account_commands", { select: "profile_id,algo_enabled" },
        { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ algo_enabled: input.enabled }) });
      if (rows.length !== 1 || rows[0].algo_enabled !== input.enabled) throw new ApiError(409, "Command not confirmed");
    } else if (input.action === "strategy" && strategies.has(input.strategy_id)) {
      rows = await scoped(ctx, profile, "aureon_strategy_controls", { strategy_id: "eq." + input.strategy_id, select: "profile_id,strategy_id,enabled" },
        { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ enabled: input.enabled }) });
      if (rows.length !== 1 || rows[0].strategy_id !== input.strategy_id || rows[0].enabled !== input.enabled) throw new ApiError(409, "Command not confirmed");
    } else throw new ApiError(400, "Unsupported command");
    return json({ ok: true, profile_id: profile.id });
  });
}
export function radarGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    const profile = await requireProfile(ctx, queryProfile(req));
    const row = await state(ctx, profile, "RADAR");
    if (row?.payload?.profile_id === profile.id) {
      const symbols = Object.fromEntries(Object.entries(row.payload.symbols ?? {}).filter(([symbol, snap]) =>
        snap && snap.profile_id === profile.id && snap.symbol === symbol &&
        String(snap.account_login) === String(profile.mt5_login) && snap.account_server === profile.mt5_server &&
        radarFresh(snap)));
      return json({ status: Object.keys(symbols).length ? "LIVE_SYNCED" : "AWAITING_MT5_RADAR", profile_id: profile.id, updated_utc: row.updated_at_utc, symbols });
    }
    return json({ status: "AWAITING_MT5_RADAR", profile_id: profile.id, updated_utc: null, symbols: {} });
  });
}
export function newsGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    const profile = await requireProfile(ctx, queryProfile(req));
    const row = await state(ctx, profile, "NEWS");
    if (row?.payload && fresh(row.payload.evaluated_at_utc)) return json(row.payload);
    return json({ evaluated_at_utc: null, feed_status: "UNAVAILABLE_FEED_LOCK", feed_healthy: false,
      in_blackout: false, entry_blocked: true, reason: "BLOCKED_BY_HIGH_IMPACT_NEWS_FEED_UNAVAILABLE", next_event: null, upcoming_windows: [] });
  });
}
export function autopsyGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    const profile = await requireProfile(ctx, queryProfile(req));
    return json(await scoped(ctx, profile, "autopsy_events", { select: "*", order: "created_at_utc.desc", limit: "100" }));
  });
}

function journalIdentity(rows, profile) {
  if (rows.some(row => String(row.account_login) !== String(profile.mt5_login) || row.account_server !== profile.mt5_server))
    throw new ApiError(503, "Journal account identity mismatch");
  return rows;
}

export function journalGET(req) {
  return handle(async () => {
    const ctx = await session(req);
    const profile = await requireProfile(ctx, queryProfile(req));
    const params = new URL(req.url).searchParams;
    if (params.get("archive")==="1") {
      const rows=await scoped(ctx,profile,"trades",{select:"*",order:"opened_at_utc.desc",limit:"100"});
      return json({rows,source:"legacy_archive"});
    }
    const month=params.get("month");
    if(month!==null){
      const bounds=monthBounds(month);
      if(!bounds||Date.parse(bounds.start)>Date.now())throw new ApiError(400,"Choose a valid current or past month");
      if(profile.category!=="PERSONAL_DEMO"){
        const runtime=await runtimeRow(ctx,profile).catch(()=>null);
        if(!runtime||!validateRuntime(runtime.config))return json({account:profile,rows:[],sync:null,month,truncated:false,complete:false});
      }
      const [raw,syncRows]=await Promise.all([
        scoped(ctx,profile,"aureon_journal_positions",{select:"*",status:"eq.CLOSED",and:"(closed_at_utc.gte."+bounds.start+",closed_at_utc.lt."+bounds.end+")",order:"closed_at_utc.asc,position_id.asc",limit:"501"}),
        scoped(ctx,profile,"aureon_journal_sync",{select:"*",limit:"2"})
      ]);
      const rows=journalIdentity(raw,profile);
      const sync=journalIdentity(syncRows,profile)[0]??null;
      if(syncRows.length>1)throw new ApiError(503,"Invalid journal sync state");
      const truncated=rows.length>500;
      const from=Date.parse(sync?.history_from_utc),through=Date.parse(sync?.history_through_utc);
      const end=Math.min(Date.parse(bounds.end),Date.now());
      const complete=Boolean(sync&&sync.status==="SYNCED"&&sync.incomplete===0&&sync.pending===0&&
        Number.isFinite(from)&&from<=Date.parse(bounds.start)&&through>=end-360000&&fresh(sync.history_through_utc,360)&&!truncated&&
        rows.every(r=>r.status==="CLOSED"&&r.pnl!==null&&Number.isFinite(Number(r.pnl))&&r.currency===sync.currency));
      return json({account:profile,rows:rows.slice(0,500),sync,month,truncated,complete});
    }
    const days = Number(params.get("days") ?? "30");
    if (![7,30,90].includes(days)) throw new ApiError(400,"Choose 7, 30 or 90 days");

    if(profile.category!=="PERSONAL_DEMO"){
      const runtime=await runtimeRow(ctx,profile).catch(()=>null);
      if(!runtime||!validateRuntime(runtime.config))return json({account:profile,rows:[],sync:null,days,truncated:false,complete:false});
    }
    const cutoff = new Date(Date.now()-days*86400000).toISOString();
    const [raw,syncRows] = await Promise.all([
      scoped(ctx,profile,"aureon_journal_positions",{select:"*",or:"(closed_at_utc.gte."+cutoff+",closed_at_utc.is.null)",order:"opened_at_utc.desc.nullslast,position_id.asc",limit:"501"}),
      scoped(ctx,profile,"aureon_journal_sync",{select:"*",limit:"2"})
    ]);
    const rows=journalIdentity(raw,profile);
    const sync=journalIdentity(syncRows,profile)[0]??null;
    if (syncRows.length>1) throw new ApiError(503,"Invalid journal sync state");
    const truncated=rows.length>500;
    // 90-day coverage is evaluated at the broker scan's cutoff, not invented current coverage.
    const through=Date.parse(sync?.history_through_utc);
    const from=Date.parse(sync?.history_from_utc);
    const complete=Boolean(sync && sync.status==="SYNCED" && sync.incomplete===0 && sync.pending===0 &&
      fresh(sync.history_through_utc,360) && Number.isFinite(from) && from<=through-days*86400000 &&
      !truncated && rows.every(r=>r.status!=="INCOMPLETE" && r.currency===sync.currency));
    return json({account:profile,rows:rows.slice(0,500),sync,days,truncated,complete});
  });
}


