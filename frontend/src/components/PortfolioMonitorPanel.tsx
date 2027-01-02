"use client";
import {Tag} from "@/src/components/ui";
const names={noise_band:"Dynamic noise band",orb_30m:"30-minute ORB",premarket_breakout:"Pre-market range breakout"} as const;
type Name=keyof typeof names;
type Rule={enabled:boolean;risk_pct:number};
export type PortfolioSettings=Record<Name,Rule>;
export function defaultPortfolio():PortfolioSettings{return {noise_band:{enabled:false,risk_pct:.25},orb_30m:{enabled:false,risk_pct:.25},premarket_breakout:{enabled:false,risk_pct:.25}};}
type Signal={state:string;direction?:string;reason?:string|null;signal_utc?:string;risk_pct?:number|null};
export type PortfolioSnapshot={
 mode:"MONITOR_ONLY";profile_id:string;revision:number;symbol:string|null;evaluated_at_utc:string;
 news_clear:boolean;risk_percent:number|null;combined_open_risk_percent:number|null;status:string;balance?:number|null;equity?:number|null;
 strategies?:Partial<Record<Name,Signal>>
};
export default function PortfolioMonitorPanel({profileId,revision,armed,snapshot,value,disabled,dirty,onChange,accountRisk,dailyCap,openCap}:{
 profileId:string;revision?:number;armed:boolean;snapshot?:PortfolioSnapshot|null;value:PortfolioSettings;disabled:boolean;dirty:boolean;
 onChange:(v:PortfolioSettings)=>void;accountRisk:number;dailyCap:number;openCap:number;
}){
 const age=Date.now()-Date.parse(snapshot?.evaluated_at_utc??"");
 const valid=!!snapshot&&snapshot.mode==="MONITOR_ONLY"&&snapshot.profile_id===profileId&&
 snapshot.revision===revision&&Number.isFinite(age)&&age>=0&&age<=45000&&!armed&&!dirty;
 const keys=Object.keys(names) as Name[];
 const total=keys.reduce((sum,k)=>sum+(value[k].enabled?value[k].risk_pct:0),0);
 const invalid=keys.some(k=>!Number.isFinite(value[k].risk_pct)||value[k].risk_pct<.01||value[k].risk_pct>10||value[k].enabled&&value[k].risk_pct>Math.min(accountRisk,dailyCap))||total>Math.min(dailyCap,openCap)+1e-9;
 function edit(k:Name,r:Partial<Rule>){onChange({...value,[k]:{...value[k],...r}})}
 return <section className="au-settings-portfolio">
   <div className="au-row"><Tag tone="neutral">Monitor only</Tag></div>
   <p className="au-muted au-small">Uses the existing account settings and news guard. No MT5 orders are submitted.</p>
   <p className="au-small">{armed?"Disarm existing execution before validating this portfolio.":dirty?"Save settings before the next scan.":valid?snapshot.status.replaceAll("_"," "):"Waiting for a verified portfolio bridge heartbeat."}</p>
   {valid&&<p className="au-small">{snapshot.symbol??"No Nasdaq symbol"} · News: {snapshot.news_clear?"clear":"blocked"} · Balance: {snapshot.balance?.toFixed(2)??"—"} · Equity: {snapshot.equity?.toFixed(2)??"—"}</p>}
   <div className="au-settings-strategies">{keys.map(k=>{
     const sig=valid?snapshot.strategies?.[k]:null;
     return <div key={k} className="au-setting-strategy au-monitor-row">
      <div className="au-setting-strategy-top"><div><strong>{names[k]}</strong><span className="au-muted au-small">{!value[k].enabled?"Off":sig?.state?.replaceAll("_"," ")??"Waiting for verified data"}{sig?.direction?" · "+sig.direction:""}</span></div>
      <label className="au-switch"><input type="checkbox" role="switch" aria-label={"Monitor "+names[k]} checked={value[k].enabled} disabled={disabled||armed} onChange={e=>edit(k,{enabled:e.target.checked})}/><span aria-hidden="true"/></label></div>
      <label className="au-field au-monitor-risk">Research risk (%)<input className="au-input" type="number" min={.01} max={10} step={.01} value={Number.isFinite(value[k].risk_pct)?value[k].risk_pct:""} disabled={disabled||armed} onChange={e=>edit(k,{risk_pct:e.target.valueAsNumber})}/></label>
      {sig?.reason&&<p className="au-muted au-small">{sig.reason}</p>}
     </div>;
   })}</div>
   <p className="au-small">Combined research risk: {Number.isFinite(total)?total.toFixed(2):"—"}% · Account limit: {Math.min(openCap,dailyCap)}%</p>
   {invalid&&<p role="alert">Each enabled strategy must fit the per-trade limit, and combined risk must fit both daily and open-risk limits.</p>}
 </section>;
}

