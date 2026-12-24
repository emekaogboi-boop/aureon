export const markets = ["NASDAQ100","XAUUSD","BTCUSD","EURUSD"] as const;
export const strategyKeys = ["fvg","break_retest","orb","breaker"] as const;
export const frames = ["M15","M30","H1","H2","H4"] as const;
export type Market = typeof markets[number];
export type StrategyKey = typeof strategyKeys[number];
export type Rule = {
  enabled:boolean; session_start:string; session_end:string; rr:number; atr_buffer:number;
  target_mode:"FIXED_R"|"STRUCTURE"; min_structure_rr:number; close_confirmation:boolean; breakeven:boolean; trail:boolean; partial:boolean;
  be_at_r:number; trail_at_r:number; trail_distance_r:number; partial_at_r:number; partial_pct:number;
  timeframes?:string[]; mitigation_pct?:number; entry_pct?:number; lookback_bars?:number;
  range_start?:string; range_minutes?:number; entry_start?:string; entry_end?:string; retest?:boolean; breakout_buffer_points?:number;
};
export type MarketRules = Record<Market,Record<StrategyKey,Rule>>;
export function defaultRules(): MarketRules {
  return Object.fromEntries(markets.map(m=>[m,Object.fromEntries(strategyKeys.map(s=>[s,{
    enabled:m!=="EURUSD"&&(s==="fvg"||s==="break_retest"||s==="orb"&&m==="NASDAQ100"),
    session_start:"00:00",session_end:"23:59",rr:2,atr_buffer:.1,target_mode:"FIXED_R",min_structure_rr:.5,close_confirmation:s!=="orb",
    breakeven:false,trail:false,partial:false,be_at_r:1,trail_at_r:1.5,trail_distance_r:1,partial_at_r:1,partial_pct:50,
    ...(s==="fvg"?{timeframes:[...frames],mitigation_pct:50,entry_pct:50,lookback_bars:96}:{}),
    ...(s==="orb"?{range_start:"09:15",range_minutes:15,entry_start:"09:30",entry_end:"11:30",retest:false,breakout_buffer_points:0}:{})
  }]))])) as MarketRules;
}
const time=(s:unknown)=>typeof s==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));
const n=(v:unknown,a:number,b:number)=>typeof v==="number"&&Number.isFinite(v)&&v>=a&&v<=b;
export function validateMarketRules(raw:unknown):raw is MarketRules {
  if (!raw||typeof raw!=="object"||Array.isArray(raw)) return false;
  const value=raw as MarketRules, defaults=defaultRules();
  if(Object.keys(value).length!==markets.length)return false;
  return markets.every(m=>value[m]&&Object.keys(value[m]).length===strategyKeys.length&&strategyKeys.every(s=>{
    const r=value[m][s]; if(!r||Object.keys(r).length!==Object.keys(defaults[m][s]).length||Object.keys(r).some(k=>!(k in defaults[m][s]))) return false;
    if(![r.enabled,r.close_confirmation,r.breakeven,r.trail,r.partial].every(v=>typeof v==="boolean")||!time(r.session_start)||!time(r.session_end)||
      !["FIXED_R","STRUCTURE"].includes(r.target_mode)||!n(r.min_structure_rr,.1,10)||!n(r.rr,.5,10)||!n(r.atr_buffer,0,2)||![r.be_at_r,r.trail_at_r,r.trail_distance_r,r.partial_at_r].every(v=>n(v,.1,10))||!n(r.partial_pct,1,99)) return false;
    if(s==="fvg")return r.close_confirmation&&Array.isArray(r.timeframes)&&r.timeframes.length>0&&new Set(r.timeframes).size===r.timeframes.length&&r.timeframes.every(f=>frames.some(t=>t===f))&&n(r.mitigation_pct,0,100)&&n(r.entry_pct,0,100)&&n(r.lookback_bars,20,300)&&Number.isInteger(r.lookback_bars);
    if(s==="orb")return time(r.range_start)&&time(r.entry_start)&&time(r.entry_end)&&n(r.range_minutes,1,120)&&Number.isInteger(r.range_minutes)&&minutes(r.range_start!)+r.range_minutes!<=minutes(r.entry_end!)&&minutes(r.entry_start!)<minutes(r.entry_end!)&&typeof r.retest==="boolean"&&n(r.breakout_buffer_points,0,100000)&&Number.isInteger(r.breakout_buffer_points);
    return true;
  }));
}
