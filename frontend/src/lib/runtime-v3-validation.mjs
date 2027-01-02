const isNum=(x,a,b)=>typeof x==="number"&&Number.isFinite(x)&&x>=a&&x<=b;
const isTime=x=>typeof x==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
const minutes=x=>Number(x.slice(0,2))*60+Number(x.slice(3));
const markets=["NASDAQ100","XAUUSD","BTCUSD","EURUSD"],strategies=["fvg","break_retest","orb","breaker"],frames=["M15","M30","H1","H2","H4"];
export const portfolioNames=["noise_band","orb_30m","premarket_breakout"];
export function validatePortfolio(c){
 const p=c?.nasdaq_portfolio;
 if(p===undefined)return !Object.prototype.hasOwnProperty.call(c??{},"nasdaq_portfolio");
 if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).length!==3)return false;
 let total=0;
 for(const n of portfolioNames){
  const r=p[n];
  if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).length!==2||typeof r.enabled!=="boolean"||!isNum(r.risk_pct,.01,10))return false;
  if(r.enabled){if(r.risk_pct>c.risk_pct||r.risk_pct>c.daily_loss_pct)return false;total+=r.risk_pct;}
 }
 return total<=Math.min(c.max_open_risk_pct,c.daily_loss_pct)+1e-9;
}
export function validateRuntime(c){
 if(!c||typeof c!=="object"||Array.isArray(c))return false;
 const nums={risk_pct:[.01,10],daily_loss_pct:[.1,99.9],max_dd_pct:[.1,99.9],max_open_risk_pct:[.1,100],max_spread_points:[1,100000],max_crypto_spread_points:[1,100000],news_pre_minutes:[5,120],news_post_minutes:[5,120],trade_cap:[0,1000],cooldown_minutes:[0,1440]};
 const ints=["max_spread_points","max_crypto_spread_points","news_pre_minutes","news_post_minutes","trade_cap","cooldown_minutes"];
 const fields=[...Object.keys(nums),"dd_mode","news_enabled","news_flatten","dd_enabled","session_start","session_end","enabled_symbols","market_rules","broker_mode"];
 if(!fields.every(k=>Object.prototype.hasOwnProperty.call(c,k))||Object.keys(c).some(k=>!fields.includes(k)&&k!=="nasdaq_portfolio"))return false;
 if(!Object.entries(nums).every(([k,[a,b]])=>isNum(c[k],a,b))||!ints.every(k=>Number.isInteger(c[k]))||!["STATIC","TRAILING_HWM","EOD_TRAILING"].includes(c.dd_mode)||!["DEMO","REAL","CONTEST"].includes(c.broker_mode)||!["dd_enabled","news_enabled","news_flatten"].every(k=>typeof c[k]==="boolean")||!isTime(c.session_start)||!isTime(c.session_end))return false;
 if(!Array.isArray(c.enabled_symbols)||c.enabled_symbols.length>30||c.enabled_symbols.some(s=>typeof s!=="string"||!/^[A-Za-z0-9._#-]{1,24}$/.test(s)))return false;
 if(!c.market_rules||Object.keys(c.market_rules).length!==4||!validatePortfolio(c))return false;
 return markets.every(m=>c.market_rules[m]&&Object.keys(c.market_rules[m]).length===4&&strategies.every(s=>{
  const r=c.market_rules[m][s];if(!r||typeof r!=="object")return false;
  const numeric={rr:[.5,10],atr_buffer:[0,2],min_structure_rr:[.1,10],be_at_r:[.1,10],trail_at_r:[.1,10],trail_distance_r:[.1,10],partial_at_r:[.1,10],partial_pct:[1,99]};
  const bool=["enabled","close_confirmation","breakeven","trail","partial"];
  const common=[...Object.keys(numeric),...bool,"session_start","session_end","target_mode"];
  const extra=s==="fvg"?["timeframes","mitigation_pct","entry_pct","lookback_bars"]:s==="orb"?["range_start","range_minutes","entry_start","entry_end","retest","breakout_buffer_points"]:[];
  if(Object.keys(r).length!==common.length+extra.length||Object.keys(r).some(k=>!common.includes(k)&&!extra.includes(k)))return false;
  if(!Object.entries(numeric).every(([k,[a,b]])=>isNum(r[k],a,b))||!bool.every(k=>typeof r[k]==="boolean")||!["FIXED_R","STRUCTURE"].includes(r.target_mode)||!isTime(r.session_start)||!isTime(r.session_end))return false;
  if(s==="fvg")return r.close_confirmation&&Array.isArray(r.timeframes)&&r.timeframes.length>0&&new Set(r.timeframes).size===r.timeframes.length&&r.timeframes.every(tf=>frames.includes(tf))&&isNum(r.mitigation_pct,0,100)&&isNum(r.entry_pct,0,100)&&Number.isInteger(r.lookback_bars)&&isNum(r.lookback_bars,20,300);
  if(s==="orb")return isTime(r.range_start)&&isTime(r.entry_start)&&isTime(r.entry_end)&&Number.isInteger(r.range_minutes)&&isNum(r.range_minutes,1,120)&&minutes(r.range_start)+r.range_minutes<=minutes(r.entry_end)&&minutes(r.entry_start)<minutes(r.entry_end)&&typeof r.retest==="boolean"&&Number.isInteger(r.breakout_buffer_points)&&isNum(r.breakout_buffer_points,0,100000);
  return true;
 }));
}

