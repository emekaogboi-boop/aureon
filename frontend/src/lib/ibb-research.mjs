// Owner-scoped private report, fixed path; no browser-side credentials or order operations.
import {ApiError, handle, json, sb, session} from "./secure-api.mjs";
const costs=[0,.5,1,1.5,2,3], caps=[10000,100000], modes=["whole_mnq","fractional_proxy"];
const file="/storage/v1/object/authenticated/aureon-research-private/ibb-study-2027-01-02.json";
export function validIbbReport(r){
  if(!r||typeof r!=="object"||Array.isArray(r)||!Number.isInteger(r.sessions)||r.sessions<=0||
    !Array.isArray(r.date_range)||r.date_range.length!==2||!r.date_range.every(d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d))||
    !Array.isArray(r.assumptions)||r.assumptions.length>30||!r.assumptions.every(x=>typeof x==="string"&&x.length<500)||
    !/^[0-9a-f]{64}$/.test(r.source_sha256??"")||!Array.isArray(r.stress)||r.stress.length!==24||
    !Array.isArray(r.baseline)||r.baseline.length!==64||!Array.isArray(r.extensions)||r.extensions.length!==12)return false;
  const metric=x=>x&&["trades","wins","losses","win_rate_percent","ending_equity","return_percent","max_daily_close_drawdown_percent","profit_factor"].every(k=>x[k]===null||Number.isFinite(x[k]))&&Number.isInteger(x.trades)&&x.trades>=0&&Number.isInteger(x.wins)&&x.wins>=0&&Number.isInteger(x.losses)&&x.losses>=0&&x.wins+x.losses<=x.trades;
  if(!r.stress.every(s=>metric(s)&&modes.includes(s.mode)&&caps.includes(s.starting_equity)&&costs.includes(s.slippage_per_side)&&Array.isArray(s.yearly)&&s.yearly.length<=10&&s.yearly.every(y=>metric(y)&&typeof y.year==="string"&&/^\d{4}$/.test(y.year))))return false;
  if(new Set(r.stress.map(s=>[s.mode,s.starting_equity,s.slippage_per_side].join("/"))).size!==24)return false;
  if(!r.baseline.every(s=>metric(s)&&caps.includes(s.starting_equity)&&[1,2].includes(s.slippage_per_side)&&typeof s.case==="string"&&/^[a-z0-9_]{1,96}$/.test(s.case)))return false;
  if(new Set(r.baseline.map(s=>[s.case,s.starting_equity,s.slippage_per_side].join("/"))).size!==64)return false;
  return r.extensions.every(e=>e&&["long","short"].includes(e.side)&&["close","wick"].includes(e.break_type)&&[.1,.2,.3].includes(e.extension)&&Number.isInteger(e.hit_sessions)&&Number.isInteger(e.break_sessions)&&e.hit_sessions>=0&&e.break_sessions>=e.hit_sessions&&Number.isFinite(e.hit_rate_percent)&&e.hit_rate_percent>=0&&e.hit_rate_percent<=100);
}
export function ibbGET(req){
 return handle(async()=>{
  const ctx=await session(req);
  const report=await sb(file,ctx.token);
  if(!validIbbReport(report))throw new ApiError(503,"Invalid historical research report");
  return json({report});
 });
}
