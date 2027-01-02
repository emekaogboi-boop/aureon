"use client";
import {strategyKeys,frames, type MarketRules,type Market,type StrategyKey,type Rule} from "@/src/lib/strategy-settings";
const names = {fvg:"Multi-timeframe FVG",break_retest:"Break & Retest",orb:"Opening Range Breakout",breaker:"Breaker Block"};
const style="au-input";
export default function MarketRulesEditor({market,value,onChange,disabled,portfolioShown=false}:{market:Market;value:MarketRules;onChange:(r:MarketRules)=>void;disabled:boolean;portfolioShown?:boolean}){
  const primary:StrategyKey[]=market==="NASDAQ100"?(portfolioShown?[]:["orb","fvg","break_retest"]):["fvg","break_retest"];
  const other=strategyKeys.filter(s=>!primary.includes(s));
  const enabled=other.filter(s=>value[market][s].enabled);
  const render=(s:StrategyKey)=><StrategyRow key={s} market={market} strategy={s} r={value[market][s]} change={patch=>onChange({...value,[market]:{...value[market],[s]:{...value[market][s],...patch}}})}/>;
  return <fieldset disabled={disabled} className="au-settings-strategies">
    {primary.map(render)}
    <details className="au-settings-disclosure">
      <summary>{portfolioShown?"Existing Nasdaq execution strategies":"Other saved strategies"}{enabled.length>0?" · "+enabled.map(s=>names[s]).join(", ")+" enabled":" · all off"}</summary>
      <div className="au-settings-strategies">{other.map(render)}</div>
    </details>
  </fieldset>;
}
function StrategyRow({market,strategy,r,change}:{market:Market;strategy:StrategyKey;r:Rule;change:(patch:Partial<Rule>)=>void}){
  function num(label:string,key:keyof Rule,min:number,max:number,step:number=1){
    return <label className="text-xs font-semibold" key={key}>{label}<input className={style} type="number" min={min} max={max} step={step} value={r[key] as number} onChange={e=>change({[key]:e.target.valueAsNumber})}/></label>;
  }
  function time(label:string,key:keyof Rule){return <label className="text-xs font-semibold" key={key}>{label}<input className={style} type="time" value={r[key] as string} onChange={e=>change({[key]:e.target.value})}/></label>;}
  function check(label:string,key:keyof Rule,lock=false){return <label key={key} className="flex gap-2 items-center text-xs"><input type="checkbox" disabled={lock} checked={Boolean(r[key])} onChange={e=>change({[key]:e.target.checked})}/>{label}</label>;}
  return <div className="au-setting-strategy">
    <div className="au-setting-strategy-top"><div><strong>{names[strategy]}</strong><span className="au-muted au-small">{r.enabled?"Enabled":"Off"}</span></div>
      <label className="au-switch"><input type="checkbox" role="switch" aria-label={`${market} ${names[strategy]}`} checked={r.enabled} onChange={e=>change({enabled:e.target.checked})}/><span aria-hidden="true"/></label>
    </div>
    <details className="au-strategy-details">
      <summary>Strategy settings</summary>
      <div className="au-stack au-strategy-fields">
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {time("Session start (UTC)","session_start")}{time("Session end (UTC)","session_end")}
      <label className="text-xs font-semibold">Profit target method<select value={r.target_mode} onChange={e=>change({target_mode:e.target.value as Rule["target_mode"]})} className={style}><option value="FIXED_R">Fixed R multiple</option><option value="STRUCTURE">Nearest confirmed swing</option></select></label>{r.target_mode==="FIXED_R"?num("Take-profit (R)","rr",.5,10,.1):num("Minimum structural target (R)","min_structure_rr",.1,10,.1)}{num("Stop buffer (ATR multiple)","atr_buffer",0,2,.05)}
    </div>
    {check(strategy==="fvg"?"Closed M5 CHOCH (required)":"Require candle-close confirmation","close_confirmation",strategy==="fvg")}
    {strategy==="fvg"&&<div className="space-y-3">
      <div className="flex flex-wrap gap-3">{frames.map(tf=><label className="text-xs flex gap-1 items-center" key={tf}><input type="checkbox" checked={r.timeframes?.includes(tf)} onChange={e=>change({timeframes:e.target.checked?[...(r.timeframes??[]),tf]:(r.timeframes??[]).filter(t=>t!==tf)})}/>{tf}</label>)}</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{num("HTF mitigation (%)","mitigation_pct",0,100)}{num("M5 entry depth (%)","entry_pct",0,100)}{num("HTF lookback bars","lookback_bars",20,300)}</div>
      <p className="text-xs au-muted">New higher-timeframe gap required after each trade. Overlapping zones are journaled; identical M5 entries are deduplicated.</p>
    </div>}
    {strategy==="orb"&&<div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {time("Range start (New York)","range_start")}{num("Range duration (minutes)","range_minutes",1,120)}
      {time("Entry start (New York)","entry_start")}{time("Entry cutoff (New York)","entry_end")}{num("Breakout buffer (points)","breakout_buffer_points",0,100000)}
      {check("Require retest","retest")}<p className="col-span-2 text-xs au-muted">The default 09:15–09:30 pre-open range allows immediate entries at 09:30. An opening range must be complete before execution.</p>
    </div>}
    <details className="border-t pt-2">
      <summary className="text-xs font-semibold cursor-pointer">Optional trade management</summary>
      <div className="grid grid-cols-2 gap-3 mt-3">{check("Move to breakeven","breakeven")}{num("Breakeven trigger (R)","be_at_r",.1,10,.1)}
      {check("Trailing stop","trail")}{num("Trailing trigger (R)","trail_at_r",.1,10,.1)}{num("Trailing distance (R)","trail_distance_r",.1,10,.1)}
      {check("Partial close","partial")}{num("Partial trigger (R)","partial_at_r",.1,10,.1)}{num("Partial close (%)","partial_pct",1,99)}
      </div>
    </details>
      </div>
    </details>
  </div>;
}
