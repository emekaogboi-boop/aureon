// Display-only interpretation of V3 telemetry. A confirmed stage is not an
// authorization to trade. Unknown states must never be presented as confirmed.
/** @typedef {{tone: "good" | "bad" | "neutral", label: string, message: string, confirmed?: string}} RadarStatus */

/** @returns {RadarStatus} */
export function commonGateStatus(status, gates) {
  if (status === "Execution enabled" && gates?.session_ok === true && gates?.spread_ok === true && gates?.news_ok === true)
    return {tone:"good",label:"Passed",message:status};
  if (["Execution disabled","Risk limit reached","News protection","Outside account session","Spread above limit","Execution enabled"].includes(status))
    return {tone:"bad",label:"Blocked",message:status === "Execution enabled" ? "Execution gates not all passed" : status};
  if (status === "Waiting for account configuration")
    return {tone:"bad",label:"Waiting",message:status};
  return {tone:"neutral",label:"Not confirmed",message:status || "Status unavailable"};
}

/** @returns {RadarStatus} */
export function fvgRadarStatus(enabled, status) {
  if (!enabled || status === "Disabled") return {tone:"neutral",label:"Disabled",message:"Disabled"};
  if (status === "Waiting for HTF mitigation")
    return {tone:"bad",label:"Waiting",message:status,confirmed:"HTF FVG touched"};
  if (status === "Waiting for M5 CHOCH")
    return {tone:"bad",label:"Waiting",message:status,confirmed:"HTF mitigation reached"};
  if (status === "Waiting for fresh M5 FVG")
    return {tone:"bad",label:"Waiting",message:status,confirmed:"M5 CHOCH confirmed"};
  if (status === "Waiting for executable M5 midpoint")
    return {tone:"bad",label:"Waiting",message:status,confirmed:"M5 entry FVG armed"};
  if (status === "Scanning higher-timeframe FVGs" || status === "Waiting for closed bar history" || status === "Waiting for price data")
    return {tone:"bad",label:status.startsWith("Scanning")?"Scanning":"Waiting",message:status};
  return {tone:"neutral",label:"Not confirmed",message:status || "Status unavailable"};
}

/** @returns {RadarStatus} */
export function breakRetestRadarStatus(rule) {
  if (!rule?.enabled) return {tone:"neutral",label:"Disabled",message:"Disabled"};
  if (rule.active && rule.retest_touched)
    return {tone:"bad",label:"Waiting",message:"Retest touched · final entry confirmation not reported",confirmed:"Retest touched"};
  if (rule.active) return {tone:"bad",label:"Waiting",message:"Waiting for retest",confirmed:"Breakout detected"};
  return {tone:"bad",label:"Scanning",message:"Scanning"};
}

/** @returns {RadarStatus} */
export function orbRadarStatus(enabled, status) {
  if (!enabled || status === "Disabled") return {tone:"neutral",label:"Disabled",message:"Disabled"};
  if (status === "Breakout entry ready") return {tone:"good",label:"Confirmed",message:status};
  if (status === "Opening range traded") return {tone:"neutral",label:"Already traded",message:status};
  if (status === "Breakout invalidated" || status === "Opening range contains missing bars" || status === "Entry window closed")
    return {tone:"bad",label:"Blocked",message:status};
  if (["Waiting for opening range","Building opening range","Waiting for entry window","Waiting for complete M1 range","Waiting for breakout","Waiting for retest","Waiting for breakout continuation"].includes(status))
    return {tone:"bad",label:"Waiting",message:status};
  return {tone:"neutral",label:"Not confirmed",message:status || "Status unavailable"};
}
