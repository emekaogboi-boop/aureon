"use client";
import {useState} from "react";
import {markets,strategyKeys,frames, type MarketRules,type Market,type StrategyKey,type Rule} from "@/src/lib/strategy-settings";
const titles = {NASDAQ100:"NASDAQ",XAUUSD:"Gold",BTCUSD:"Bitcoin",EURUSD:"EUR/USD"};
const names = {fvg:"Multi-timeframe FVG",break_retest:"Break & Retest",orb:"Opening Range Breakout",breaker:"Breaker Block"};
const style="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm";
export default function MarketRulesEditor({value,onChange,disabled}:{value:MarketRules;onChange:(r:MarketRules)=>void;disabled:boolean}){
  const [market,setMarket]=useState<Market>("NASDAQ100");
  const [strategy,setStrategy]=useState<StrategyKey>("fvg");
  const r=value[market][strategy];
  const change=(patch:Partial<Rule>)=>onChange({...value,[market]:{...value[market],[strategy]:{...r,...patch}}});
  function num(label:string,key:keyof Rule,min:number,max:number,step:number=1){
    return <label className="text-xs font-semibold" key={key}>{label}<input className={style} type="number" min={min} max={max} step={step} value={r[key] as number} onChange={e=>change({[key]:e.target.valueAsNumber})}/></label>;
  }
  function time(label:string,key:keyof Rule){return <label className="text-xs font-semibold" key={key}>{label}<input className={style} type="time" value={r[key] as string} onChange={e=>change({[key]:e.target.value})}/></label>;}
  function check(label:string,key:keyof Rule,lock=false){return <label key={key} className="flex gap-2 items-center text-xs"><input type="checkbox" disabled={lock} checked={Boolean(r[key])} onChange={e=>change({[key]:e.target.checked})}/>{label}</label>;}
  return <fieldset disabled={disabled} className="rounded-lg border border-slate-200 p-3 space-y-3">
    <legend className="text-sm font-bold px-1">Instrument &amp; strategy configuration</legend>
    <div className="flex flex-wrap gap-2">{markets.map(m=><button type="button" key={m} onClick={()=>setMarket(m)} className={m===market?"rounded-md bg-blue-700 text-white px-3 py-2 text-xs":"rounded-md border border-slate-300 px-3 py-2 text-xs"}>{titles[m]}</button>)}</div>
    <div className="grid grid-cols-2 gap-2">{strategyKeys.map(s=><button type="button" key={s} onClick={()=>setStrategy(s)} className={s===strategy?"rounded-md bg-slate-800 text-white p-2 text-xs":"rounded-md border border-slate-300 p-2 text-xs"}>{names[s]} · {value[market][s].enabled?"ON":"OFF"}</button>)}</div>
    {check("Enable strategy for this instrument","enabled")}
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {time("Session start (UTC)","session_start")}{time("Session end (UTC)","session_end")}
      <label className="text-xs font-semibold">Profit target method<select value={r.target_mode} onChange={e=>change({target_mode:e.target.value as Rule["target_mode"]})} className={style}><option value="FIXED_R">Fixed R multiple</option><option value="STRUCTURE">Nearest confirmed swing</option></select></label>{r.target_mode==="FIXED_R"?num("Take-profit (R)","rr",.5,10,.1):num("Minimum structural target (R)","min_structure_rr",.1,10,.1)}{num("Stop buffer (ATR multiple)","atr_buffer",0,2,.05)}
    </div>
    {check(strategy==="fvg"?"Closed M5 CHOCH (required)":"Require candle-close confirmation","close_confirmation",strategy==="fvg")}
    {strategy==="fvg"&&<div className="space-y-3">
      <div className="flex flex-wrap gap-3">{frames.map(tf=><label className="text-xs flex gap-1 items-center" key={tf}><input type="checkbox" checked={r.timeframes?.includes(tf)} onChange={e=>change({timeframes:e.target.checked?[...(r.timeframes??[]),tf]:(r.timeframes??[]).filter(t=>t!==tf)})}/>{tf}</label>)}</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{num("HTF mitigation (%)","mitigation_pct",0,100)}{num("M5 entry depth (%)","entry_pct",0,100)}{num("HTF lookback bars","lookback_bars",20,300)}</div>
      <p className="text-xs text-slate-500">New higher-timeframe gap required after each trade. Overlapping zones are journaled; identical M5 entries are deduplicated.</p>
    </div>}
    {strategy==="orb"&&<div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {time("Range start (New York)","range_start")}{num("Range duration (minutes)","range_minutes",1,120)}
      {time("Entry start (New York)","entry_start")}{time("Entry cutoff (New York)","entry_end")}{num("Breakout buffer (points)","breakout_buffer_points",0,100000)}
      {check("Require retest","retest")}<p className="col-span-2 text-xs text-slate-500">The default 09:15–09:30 pre-open range allows immediate entries at 09:30. An opening range must be complete before execution.</p>
    </div>}
    <details className="border-t border-slate-200 pt-2">
      <summary className="text-xs font-semibold cursor-pointer">Optional trade management</summary>
      <div className="grid grid-cols-2 gap-3 mt-3">{check("Move to breakeven","breakeven")}{num("Breakeven trigger (R)","be_at_r",.1,10,.1)}
      {check("Trailing stop","trail")}{num("Trailing trigger (R)","trail_at_r",.1,10,.1)}{num("Trailing distance (R)","trail_distance_r",.1,10,.1)}
      {check("Partial close","partial")}{num("Partial trigger (R)","partial_at_r",.1,10,.1)}{num("Partial close (%)","partial_pct",1,99)}
      </div>
    </details>
  </fieldset>;
}
