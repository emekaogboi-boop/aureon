// Presentation-only helpers: no requests, credentials or execution decisions.
const knownGates = new Set(["ARMED","PAUSED","EMERGENCY_STOP","DAILY_LOSS_HALT","MAX_DD_HALT","STALE_FEED"]);

export function heartbeat(status, now = Date.now()) {
  const seconds = status ? (now - Date.parse(status.last_heartbeat_utc)) / 1000 : NaN;
  return { fresh: Number.isFinite(seconds) && seconds >= -2 && seconds <= 45,
    age: Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : null };
}
export function releaseEligible(account) {
  return account?.v3_runtime === true || (account?.category === "PERSONAL_DEMO" && account.entry_release_enabled === true);
}
export function reportedGate(status, account, requested, now = Date.now()) {
  if (!status) return "PAUSED";
  if (!heartbeat(status, now).fresh) return "STALE_FEED";
  if (!releaseEligible(account) || requested !== true) return "PAUSED";
  return knownGates.has(status.gate_state) ? status.gate_state : "PAUSED";
}

const bool = v => typeof v === "boolean";
const finite = v => typeof v === "number" && Number.isFinite(v);
const bias = v => ["BULLISH","BEARISH","NEUTRAL"].includes(v);
const directional = v => v === "BULLISH" || v === "BEARISH";
function legacyRadarShape(r) {
  return !!r && typeof r.symbol === "string" && typeof r.timestamp_utc === "string" &&
    bias(r.m15_bias) && bias(r.h1_bias) && bias(r.h4_bias) &&
    !!r.gates && bool(r.gates.session_ok) && bool(r.gates.spread_ok) && bool(r.gates.news_ok) &&
    !!r.strat_01 && bool(r.strat_01.enabled) && bool(r.strat_01.fvg_present) &&
    typeof r.strat_01.direction === "string" && finite(r.strat_01.zone_low) && finite(r.strat_01.zone_high) &&
    !!r.strat_02 && bool(r.strat_02.enabled) && bool(r.strat_02.active) && bool(r.strat_02.retest_touched) && finite(r.strat_02.breakout_level) &&
    !!r.strat_03 && bool(r.strat_03.enabled) && bool(r.strat_03.active) && bool(r.strat_03.m15_reacted) && finite(r.strat_03.zone_mid);
}
const states = new Set(["PASS", "WAIT", "BLOCKED", "NOT_EVALUATED", "NOT_IMPLEMENTED"]);
const gateIds = ["local","lease","news","master","tick","fvg_spread","history","session","daily_loss","open_risk","correlation"];
const missingFvg = ["liquidity_sweep","choch","displacement","midpoint_retrace","m1_confirmation"];
const bounded = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
export const RADAR_MAX_AGE_SECONDS = 35;
function validTrace(t, observed) {
  if (!t || !Number.isInteger(t.evaluated_epoch) || t.evaluated_epoch < 0 || t.evaluated_epoch > observed ||
      !bounded(t.stage, 220) || !Array.isArray(t.criteria) || t.criteria.length > 32) return false;
  const ids = new Set();
  for (const c of t.criteria) {
    if (!c || !bounded(c.id, 64) || ids.has(c.id) || !bounded(c.label, 90) ||
        !states.has(c.state) || !bounded(c.detail, 240) || (t.evaluated_epoch === 0 && !["NOT_IMPLEMENTED","NOT_EVALUATED"].includes(c.state))) return false;
    ids.add(c.id);
  }
  return true;
}
export function isV3Radar(r) {
  return r?.schema_version===4 && (r.execution_status!==undefined || r.mtf_fvg!==undefined || r.orb!==undefined);
}
export function validRadar(r) {
  if(isV3Radar(r))return legacyRadarShape(r)&&Number.isInteger(r.observed_epoch)&&typeof r.profile_id==="string"&&typeof r.execution_status==="string"&&typeof r.mtf_fvg?.status==="string"&&Number.isInteger(r.mtf_fvg?.overlap_count)&&typeof r.orb?.status==="string";
  if (!legacyRadarShape(r)) return false;
  if (r.schema_version === undefined || r.schema_version === 1) return r.evidence === undefined;
  if (![2,3,4,5,6].includes(r.schema_version) || !Number.isInteger(r.observed_epoch) || r.observed_epoch <= 0) return false;
  const e = r.evidence;
  if (!e || !bounded(e.fvg_observation, 160) || !validTrace(e.gates, r.observed_epoch) ||
      e.gates.evaluated_epoch !== r.observed_epoch ||
      !gateIds.every(id => e.gates.criteria.some(c => c.id === id))) return false;
  for (const id of ["strat_01","strat_02","strat_03"]) {
    if (!e[id] || !bounded(e[id].availability, 180) || !validTrace(e[id].decision, r.observed_epoch)) return false;
  }
  if (r.schema_version === 2) return missingFvg.every(id => e.strat_01.decision.criteria.some(c => c.id === id && c.state === "NOT_IMPLEMENTED"));
  const release = e.gates.criteria.find(c => c.id === "validation");
  // This protocol belongs to the development validation build, whose
  // hard-coded source lock cannot be reported as passed.
  if (r.schema_version === 3 && release?.state !== "BLOCKED") return false;
  if (r.schema_version === 4) {
    if (!["BLOCKED","PASS"].includes(release?.state)) return false;
    if (release.state === "PASS" && (r.profile_id !== "local-validation-261" || r.symbol !== "XAUUSDm")) return false;
    if (!e.gates.criteria.some(c => c.id === "pilot_attempt" && ["PASS","BLOCKED"].includes(c.state))) return false;
  }
  if ([5,6].includes(r.schema_version)) {
    if (!["BLOCKED","PASS"].includes(release?.state)) return false;
    if (release.state === "PASS" && (r.profile_id !== "local-validation-261" || !["XAUUSDm","BTCUSDm","EURUSDm","USTECm"].includes(r.symbol))) return false;
    if (![r.schema_version === 6 ? "portfolio_exposure" : "account_slot","execution_latch"].every(id=>e.gates.criteria.some(c=>c.id===id&&["PASS","BLOCKED"].includes(c.state)))) return false;
  }
  const criteria = Object.fromEntries(e.strat_01.decision.criteria.map(c => [c.id,c.state]));
  const ordered = ["fvg_history","bias","liquidity_sweep","choch","displacement","fvg","midpoint_retrace","m1_confirmation","zone_valid","entry_price"];
  if (!ordered.every(id => criteria[id] && criteria[id] !== "NOT_IMPLEMENTED")) return false;
  // A confirmed entry price must have all rule checks and validity passed;
  // a confirmed M1 close cannot precede a recorded retrace.
  if (criteria.entry_price === "PASS" && ordered.some(id => criteria[id] !== "PASS")) return false;
  for (const [current, prior] of [["choch","liquidity_sweep"],["displacement","choch"],["fvg","displacement"],["midpoint_retrace","fvg"],["m1_confirmation","midpoint_retrace"]]) {
    if (criteria[current] === "PASS" && criteria[prior] !== "PASS") return false;
  }
  if (r.strat_01.fvg_present && (!["BULLISH","BEARISH"].includes(r.strat_01.direction) || r.strat_01.zone_low <= 0 || r.strat_01.zone_high <= r.strat_01.zone_low || criteria.fvg !== "PASS")) return false;
  return true;
}
export function radarFresh(r, now = Date.now()) {
  if (!validRadar(r) || !Number.isFinite(r.observed_epoch)) return false;
  const age = now/1000 - r.observed_epoch;
  return age >= -2 && age <= RADAR_MAX_AGE_SECONDS;
}
export function radarHints(r) {
  if (!validRadar(r)) return ["Awaiting verified snapshot","Awaiting verified snapshot","Awaiting verified snapshot"];
  return [
    !r.strat_01.enabled ? "Strategy disabled" : !directional(r.m15_bias) ? "Waiting for M15 bias" :
      !r.strat_01.fvg_present ? "Waiting for M5 fair value gap" : "M5 FVG detected · further confirmation unreported",
    !r.strat_02.enabled ? "Strategy disabled" : !directional(r.h1_bias) ? "Waiting for H1 bias" :
      !r.strat_02.active ? "Waiting for structure break" : !r.strat_02.retest_touched ? "Waiting for M5 retest" : "Retest touched · further confirmation unreported",
    !r.strat_03.enabled ? "Strategy disabled" : !directional(r.h4_bias) ? "Waiting for H4 bias" :
      !r.strat_03.active ? "Waiting for breaker block" : !r.strat_03.m15_reacted ? "Waiting for M15 reaction" : "Reaction detected · further confirmation unreported",
  ];
}

