// Presentation-only helpers: no requests, credentials or execution decisions.
const knownGates = new Set(["ARMED","PAUSED","EMERGENCY_STOP","DAILY_LOSS_HALT","MAX_DD_HALT","STALE_FEED"]);

export function heartbeat(status, now = Date.now()) {
  const seconds = status ? (now - Date.parse(status.last_heartbeat_utc)) / 1000 : NaN;
  return { fresh: Number.isFinite(seconds) && seconds >= -2 && seconds <= 45,
    age: Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : null };
}
export function releaseEligible(account) {
  return account?.category === "PERSONAL_DEMO" && account.entry_release_enabled === true;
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
export function validRadar(r) {
  return !!r && typeof r.symbol === "string" && typeof r.timestamp_utc === "string" &&
    bias(r.m15_bias) && bias(r.h1_bias) && bias(r.h4_bias) &&
    !!r.gates && bool(r.gates.session_ok) && bool(r.gates.spread_ok) && bool(r.gates.news_ok) &&
    !!r.strat_01 && bool(r.strat_01.enabled) && bool(r.strat_01.fvg_present) &&
    typeof r.strat_01.direction === "string" && finite(r.strat_01.zone_low) && finite(r.strat_01.zone_high) &&
    !!r.strat_02 && bool(r.strat_02.enabled) && bool(r.strat_02.active) && bool(r.strat_02.retest_touched) && finite(r.strat_02.breakout_level) &&
    !!r.strat_03 && bool(r.strat_03.enabled) && bool(r.strat_03.active) && bool(r.strat_03.m15_reacted) && finite(r.strat_03.zone_mid);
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
