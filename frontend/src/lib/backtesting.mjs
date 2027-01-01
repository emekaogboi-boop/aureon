// Shared by the browser form and the server routes. No secrets, no network access.
const baseKeys = ["start_date", "end_date", "orb_minutes", "method", "starting_balance", "risk_percent",
  "reward_risk", "commission_percent", "slippage_points", "sizing", "dataset"];

const fibKeys = ["strategy", "confirmation_minutes", "fib_percent", "stop_buffer_points", "entry_cutoff", "session_exit"];
export const fibDefaults = Object.freeze({strategy:"orb_fib", orb_minutes:15, method:"B", reward_risk:2,
  confirmation_minutes:5, fib_percent:50, stop_buffer_points:0.25, entry_cutoff:945, session_exit:950});
export const fibEngine = "phase8-nq-orb-fib";
export const originalFibEngine = "phase9-nq-original-fib";
export const mnqProxyEngine = "phase10-nq-mnq-proxy";
export const structureEngine = "phase11-structure-research";

export const phase12Engine = "phase12-multi-market-research";
export const phase13Engine = "phase13-gold-futures-research";
export const phase12Labels = Object.freeze({
  nq_noise_band:"Nasdaq · Dynamic noise band", nq_volatility_breakout:"Nasdaq · Volatility breakout",
  gold_session_momentum:"Gold XAUUSD · Session momentum", gold_daily_breakout:"Gold XAUUSD · Previous daily breakout",
  gold_asia_breakout:"Gold XAUUSD · Asian range breakout", gold_h1_trend:"Gold XAUUSD · H1 trend following",
  gc_session_momentum:"Gold GC · Session momentum", gc_daily_breakout:"Gold GC · Previous daily breakout",
  gc_asia_breakout:"Gold GC · Asian range breakout", gc_h1_trend:"Gold GC · H1 trend following",
});
export const isGoldStrategy = s => typeof s==="string" && s.startsWith("gold_") && Object.hasOwn(phase12Labels,s);
export const isGcStrategy = s => typeof s==="string" && s.startsWith("gc_") && Object.hasOwn(phase12Labels,s);
const p12Common={orb_minutes:15,method:"B",risk_percent:1,risk_usd:1000,reward_risk:2,commission_percent:0.004,
  slippage_points:1,sizing:"mnq_proxy",dataset:"strict",confirmation_minutes:5,atr_period:10,threshold:1,stop_multiple:2,
  entry_start:600,entry_cutoff:945,session_exit:950};
const goldCommon={...p12Common,sizing:"gold_ounces",slippage_points:0.05,entry_start:420,entry_cutoff:1140,session_exit:1200};
const spotDefaults={
  nq_noise_band:Object.freeze({...p12Common,strategy:"nq_noise_band",lookback:10}),
  nq_volatility_breakout:Object.freeze({...p12Common,strategy:"nq_volatility_breakout",lookback:12,threshold:0.1}),
  gold_session_momentum:Object.freeze({...goldCommon,strategy:"gold_session_momentum",lookback:6}),
  gold_daily_breakout:Object.freeze({...goldCommon,strategy:"gold_daily_breakout",threshold:0.1}),
  gold_asia_breakout:Object.freeze({...goldCommon,strategy:"gold_asia_breakout",range_minutes:180,entry_start:180,entry_cutoff:720,session_exit:900,threshold:0.1}),
  gold_h1_trend:Object.freeze({...goldCommon,strategy:"gold_h1_trend",confirmation_minutes:60,atr_period:5,lookback:8,fast_period:3,threshold:0.1,entry_start:540}),
};
export const phase12Defaults=Object.freeze({...spotDefaults,...Object.fromEntries(Object.entries(spotDefaults).filter(([s])=>isGoldStrategy(s)).map(([s,v])=>["gc_"+s.slice(5),Object.freeze({...v,strategy:"gc_"+s.slice(5),sizing:"gc_whole",slippage_points:0.1})]))});
function validatePhase12(p) {
  const gc=isGcStrategy(p.strategy),s=gc?"gold_"+p.strategy.slice(3):p.strategy,gold=isGoldStrategy(s);
  const keys=[...Object.keys(phase12Defaults[p.strategy]),"start_date","end_date","starting_balance"];
  if(Object.keys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)))return fail("Unexpected or missing Phase 12 parameters");
  if(!calendarDate(p.start_date)||!calendarDate(p.end_date)||p.start_date<"2000-01-01"||p.end_date>"2100-01-01"||p.start_date>p.end_date)return fail("Invalid dates");
  if(p.method!=="B"||p.orb_minutes!==15||p.risk_percent!==1)return fail("Closed-candle confirmation and fixed risk required");
  if(gc?(!["gc_whole","mgc_proxy"].includes(p.sizing)||!["strict","full"].includes(p.dataset)):gold?(p.sizing!=="gold_ounces"||p.dataset!=="strict"):(!["fractional","whole","mnq_proxy"].includes(p.sizing)||!["strict","full"].includes(p.dataset)))return fail("Invalid sizing or dataset");
  for(const [k,lo,hi,zero] of [["starting_balance",0,1e12,false],["risk_usd",0,1e12,false],["reward_risk",.1,20,false],["commission_percent",0,1,true],["slippage_points",0,1000,true],["threshold",0,10,true],["stop_multiple",.1,10,false]]) {
    if(!finite(p[k])||p[k]<lo||p[k]>hi||(!zero&&p[k]===0))return fail("Invalid "+k);
  }
  if(gc&&(p.start_date<"2021-12-31"||p.end_date>"2026-12-29"))return fail("Dates outside verified GC range");
  const grid=gc?10:gold?1000:4; if(Math.abs(p.slippage_points*grid-Math.round(p.slippage_points*grid))>1e-7)return fail("Invalid slippage grid");
  if(!(s==="gold_h1_trend"?[60]:[1,5,15,30]).includes(p.confirmation_minutes))return fail("Invalid signal timeframe");
  const int=(k,lo,hi)=>Number.isInteger(p[k])&&p[k]>=lo&&p[k]<=hi;
  if(!int("atr_period",2,60)||(Object.hasOwn(p,"lookback")&&!int("lookback",2,60))||(Object.hasOwn(p,"fast_period")&&!int("fast_period",2,p.lookback-1))||(Object.hasOwn(p,"range_minutes")&&(!int("range_minutes",15,360)||p.range_minutes>p.entry_start)))return fail("Invalid lookback, ATR or range");
  const origin=gold?0:570, limit=gold?1200:950;
  if(!["entry_start","entry_cutoff","session_exit"].every(k=>int(k,0,1440))||!(origin<=p.entry_start&&p.entry_start<p.entry_cutoff&&p.entry_cutoff<p.session_exit&&p.session_exit<=limit)||((p.entry_start-origin)%p.confirmation_minutes)!==0)return fail("Invalid session times or candle alignment");
  if(p.entry_cutoff-origin<=p.atr_period*p.confirmation_minutes||(["nq_volatility_breakout","gold_session_momentum","gold_h1_trend"].includes(s)&&p.entry_cutoff-origin<=p.lookback*p.confirmation_minutes))return fail("Insufficient session warmup");
  return {ok:true,value:Object.fromEntries(keys.map(k=>[k,p[k]]))};
}

const researchCommon = {orb_minutes:15, method:"B", reward_risk:2, risk_percent:1, risk_usd:1000,
  sizing:"mnq_proxy", confirmation_minutes:5, stop_buffer_points:0.25, entry_cutoff:945, session_exit:950};
export const researchDefaults = Object.freeze({
  orb_breakout: Object.freeze({...researchCommon, strategy:"orb_breakout", orb_minutes:30, method:"A", breakout_buffer_points:0}),
  orb_retest: Object.freeze({...researchCommon, strategy:"orb_retest", entry_cutoff:720}),
  choch_fvg: Object.freeze({...researchCommon, strategy:"choch_fvg", htf_minutes:60, motivation_percent:50, entry_percent:50}),
});
const researchKeys = ["strategy","confirmation_minutes","stop_buffer_points","entry_cutoff","session_exit","risk_usd"];
export const originalFibDefaults = Object.freeze({...fibDefaults,strategy:"orb_fib_original",
  risk_percent:1,risk_usd:1000,entry_cutoff:720,session_exit:960});

// The audited Phase 2 baseline settings.
export const backtestDefaults = Object.freeze({
  start_date: "", end_date: "", orb_minutes: 5, method: "A", starting_balance: 100000, risk_percent: 1,
  reward_risk: 1, commission_percent: 0.004, slippage_points: 1, sizing: "fractional", dataset: "strict",
});
export const activeStatuses = Object.freeze(["QUEUED", "RUNNING", "CANCEL_REQUESTED"]);
export const exportFiles = Object.freeze(["summary", "trades", "equity_curve", "monthly", "yearly"]);

function calendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const finite = value => typeof value === "number" && Number.isFinite(value);
const fail = error => ({ ok: false, error });

// Mirrors the engine's validate_parameters. The database and the engine both check again.
export function validateBacktestParameters(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("Backtest parameters are required");
  if(Object.hasOwn(phase12Defaults,input.strategy))return validatePhase12(input);
  const original = input.strategy === "orb_fib_original";
  const fib = original || input.strategy === "orb_fib";
  const research = Object.hasOwn(researchDefaults,input.strategy);
  const breakout = input.strategy === "orb_breakout", choch = input.strategy === "choch_fvg";
  const keys = research ? [...baseKeys,...researchKeys,...(breakout?["breakout_buffer_points"]:choch?["htf_minutes","motivation_percent","entry_percent"]:[])] : original ? [...baseKeys,...fibKeys,"risk_usd"] : fib ? [...baseKeys, ...fibKeys] : baseKeys;
  if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) {
    return fail("Unexpected or missing backtest parameters");
  }
  if (!calendarDate(input.start_date) || !calendarDate(input.end_date)) return fail("Enter valid start and end dates");
  if (input.start_date < "2000-01-01" || input.end_date > "2100-01-01") return fail("Dates are out of range");
  if (input.end_date < input.start_date) return fail("End date must be on or after start date");
  if (![5, 15, 30].includes(input.orb_minutes)) return fail("Opening range must be 5, 15 or 30 minutes");
  if (!["A", "B"].includes(input.method)) return fail("Entry method must be A or B");
  if (!["strict", "full"].includes(input.dataset)) return fail("Dataset must be strict or full");
  if (!["fractional", "whole", "mnq_proxy"].includes(input.sizing)) return fail("Sizing must be fractional, whole NQ, or MNQ proxy");
  if (!finite(input.starting_balance) || input.starting_balance <= 0 || input.starting_balance > 1e12) {
    return fail("Starting balance must be above 0");
  }
  if (!finite(input.risk_percent) || input.risk_percent <= 0 || input.risk_percent > 100) {
    return fail("Risk percentage must be above 0 and at most 100");
  }
  if (!finite(input.reward_risk) || input.reward_risk <= 0 || input.reward_risk > 100) {
    return fail("Reward to risk must be above 0 and at most 100");
  }
  if (!finite(input.commission_percent) || input.commission_percent < 0 || input.commission_percent > 100) {
    return fail("Commission percentage must be between 0 and 100");
  }
  if (!finite(input.slippage_points) || input.slippage_points < 0 || input.slippage_points > 1000
      || !Number.isInteger(input.slippage_points * 4)) {
    return fail("Slippage must be 0 to 1000 points in 0.25 steps");
  }
  if ((original || research) && (!finite(input.risk_usd) || input.risk_usd <= 0 || input.risk_usd > 1e12 || input.risk_percent !== 1)) return fail("Invalid fixed dollar risk");
  if (fib) {
    if (![1,5,15].includes(input.confirmation_minutes) || input.orb_minutes % input.confirmation_minutes) return fail("Confirmation timeframe must divide opening range");
    if (!finite(input.fib_percent) || input.fib_percent <= 0 || input.fib_percent >= 100) return fail("Fibonacci percentage must be between 0 and 100");
    if (!finite(input.stop_buffer_points) || input.stop_buffer_points <= 0 || input.stop_buffer_points > 1000 || !Number.isInteger(input.stop_buffer_points*4)) return fail("Stop buffer must be 0.25 to 1000 in 0.25 steps");
    if (!Number.isInteger(input.entry_cutoff) || !Number.isInteger(input.session_exit) || !(570+input.orb_minutes+input.confirmation_minutes < input.entry_cutoff && input.entry_cutoff < input.session_exit && input.session_exit <= (original ? 960 : 950))) return fail("Entry cutoff must follow confirmation and precede exit (latest 16:00 original; 15:50 other profiles)");
  }
  if (research) {
    if (!breakout && input.method !== "B") return fail("This profile requires candle confirmation");
    if (!(breakout?[1,5,15,30]:[1,5,15]).includes(input.confirmation_minutes) || input.orb_minutes % input.confirmation_minutes) return fail("Confirmation timeframe must divide opening range");
    if (!finite(input.stop_buffer_points) || input.stop_buffer_points < 0.25 || input.stop_buffer_points > 1000 || !Number.isInteger(input.stop_buffer_points*4)) return fail("Stop buffer must be 0.25 to 1000 in 0.25 steps");
    if (breakout && (!finite(input.breakout_buffer_points) || input.breakout_buffer_points < 0 || input.breakout_buffer_points > 1000 || !Number.isInteger(input.breakout_buffer_points*4))) return fail("Breakout buffer must be 0 to 1000 in 0.25 steps");
    if (choch && (input.orb_minutes!==15 || input.confirmation_minutes!==5 || ![15,30,60,120,240].includes(input.htf_minutes) || ![input.motivation_percent,input.entry_percent].every(v=>finite(v)&&v>0&&v<100))) return fail("Invalid HTF or FVG retracement");
    const earliest = choch?600:570+input.orb_minutes+(breakout?(input.method==="B"?input.confirmation_minutes:0):2*input.confirmation_minutes);
    if (!Number.isInteger(input.entry_cutoff) || !Number.isInteger(input.session_exit) || !(earliest<input.entry_cutoff && input.entry_cutoff<input.session_exit && input.session_exit<=950)) return fail("Entry cutoff must follow confirmation and precede exit (latest 15:50 NY)");
  }
  return { ok: true, value: Object.fromEntries(keys.map(key => [key, input[key]])) };
}

// Spreadsheets run a text cell that starts with one of these as a formula.
function csvCell(value) {
  let text = value === null || value === undefined ? ""
    : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (typeof value !== "number" && /^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function toCsv(rows) {
  const columns = [];
  for (const row of rows) for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
  return [columns, ...rows.map(row => columns.map(key => row[key]))]
    .map(line => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
export function summaryRow(summary) {
  const part = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return { ...part(summary?.parameters), ...part(summary?.metrics), ...part(summary?.dataset_provenance),
    baseline_verification: part(summary?.baseline_verification).status ?? "" };
}
