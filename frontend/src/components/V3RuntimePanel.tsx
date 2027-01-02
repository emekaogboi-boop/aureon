"use client";
import {useEffect,useState} from "react";
import {Panel,Tag,ErrorBanner} from "@/src/components/ui";
import {profileQuery,secureFetch,type AccountProfile} from "@/src/lib/supabase";
import AccountSizePlanner from "@/src/components/AccountSizePlanner";
import MarketRulesEditor from "@/src/components/MarketRulesEditor";
import {defaultRules,type MarketRules} from "@/src/lib/strategy-settings";
import PortfolioMonitorPanel,{defaultPortfolio,type PortfolioSettings,type PortfolioSnapshot} from "@/src/components/PortfolioMonitorPanel";
type Config={risk_pct:number;daily_loss_pct:number;max_dd_pct:number;max_open_risk_pct:number;dd_mode:string;dd_enabled:boolean;max_spread_points:number;max_crypto_spread_points:number;news_enabled:boolean;news_flatten:boolean;news_pre_minutes:number;news_post_minutes:number;trade_cap:number;cooldown_minutes:number;session_start:string;session_end:string;enabled_symbols:string[];market_rules:MarketRules;broker_mode:string;nasdaq_portfolio?:PortfolioSettings};
function defaults(p:AccountProfile):Config{const practice=p.category==="PERSONAL_DEMO";return{risk_pct:practice?1:p.risk_pct,daily_loss_pct:practice?10:p.daily_loss_pct,max_dd_pct:practice?10:(p.max_dd_pct||5),max_open_risk_pct:practice?10:3,dd_mode:p.dd_mode,dd_enabled:true,max_spread_points:500,max_crypto_spread_points:5000,news_enabled:true,news_flatten:true,news_pre_minutes:5,news_post_minutes:5,trade_cap:practice?0:2,cooldown_minutes:practice?0:30,session_start:"00:00",session_end:"23:59",enabled_symbols:[],market_rules:defaultRules(),broker_mode:p.category==="PERSONAL_LIVE"?"REAL":"DEMO"};}
export default function V3RuntimePanel(){
 const [profile,setProfile]=useState<AccountProfile|null>(null),[config,setConfig]=useState<Config|null>(null);
 const [runtime,setRuntime]=useState<{revision:number;armed:boolean}|null>(null),[verify,setVerify]=useState<{verified?:boolean;v3_config_valid?:boolean;v3_revision?:number;broker_mode?:string;portfolio?:PortfolioSnapshot}|null>(null);
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[phrase,setPhrase]=useState("");
 async function load(initial=false){
  try{const d=await secureFetch("/api/runtime-v3"+profileQuery());setProfile(d.profile);setRuntime(old=>initial||old===null||old.revision===d.runtime?.revision?d.runtime:old);setVerify(d.verification);
   if(initial)setConfig(d.runtime?.config?.market_rules?d.runtime.config:defaults(d.profile));setError("");
  }catch(e){setError(e instanceof Error?e.message:"Runtime unavailable");}
 }
 useEffect(()=>{void load(true);const t=setInterval(()=>void load(),10000);return()=>clearInterval(t)},[]);
 function change(p:Partial<Config>){setConfig(c=>c?{...c,...p}:c);setDirty(true);}
 async function command(action:"save"|"arm"|"disarm"){
  if(!profile||!config||busy)return;setBusy(true);setError("");setNotice("");
  try{const d=await secureFetch("/api/runtime-v3",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({profile_id:profile.id,action,revision:runtime?.revision??1,config:action==="save"?config:null,phrase})});setRuntime(d.runtime);if(action==="save"){setDirty(false);setNotice(config.nasdaq_portfolio?"Saved. Nasdaq portfolio is monitoring only; entry release remains off.":"Saved. Execution is disarmed until a fresh verified heartbeat and explicit arm.");}else{setNotice(action==="arm"?"Arm requested; verify broker heartbeat.":"New entries disarmed.");setPhrase("");}await load();}
  catch(e){setError(e instanceof Error?e.message:"Command not confirmed");}finally{setBusy(false);}
 }
 if(!config||!profile)return <Panel title="V3 runtime settings"><ErrorBanner message={error}/><p>Waiting for account configuration.</p></Panel>;
 const privateMode=profile.category!=="PERSONAL_DEMO";
 const monitorOnly=!!config.nasdaq_portfolio||verify?.portfolio?.mode==="MONITOR_ONLY";
 const canArm=!monitorOnly&&!!runtime&&!dirty&&verify?.verified===true&&verify.v3_config_valid===true&&verify.v3_revision===runtime.revision&&(!privateMode||phrase==="I_ACCEPT_LIVE_RISK");
 function num(label:string,k:keyof Config,min:number,max:number,step=1){return <label className="au-small">{label}<input className="au-input" type="number" value={Number(config![k])} min={min} max={max} step={step} onChange={e=>change({[k]:e.target.valueAsNumber})}/></label>}
 function chk(label:string,k:keyof Config){return <label className="au-row au-small"><input type="checkbox" checked={Boolean(config![k])} disabled={k==="dd_enabled"&&privateMode} onChange={e=>change({[k]:e.target.checked})}/>{label}</label>}
 return <Panel title="Execution settings" description="Per-account runtime settings; saving disarms entries." actions={<Tag tone={runtime?.armed?"good":"neutral"}>{runtime?.armed?"Arm requested":"Off"}</Tag>}>
  <ErrorBanner message={error}/><div className="au-stack">
   <div className="au-grid-3">{num("Risk per trade (%)","risk_pct",.01,10,.01)}{num("Daily loss limit (%)","daily_loss_pct",.1,99.9,.1)}{num("Overall drawdown (%)","max_dd_pct",.1,99.9,.1)}{num("Combined open risk (%)","max_open_risk_pct",.1,100,.1)}
   <label className="au-small">Overall drawdown reference<select className="au-input" value={config.dd_mode} onChange={e=>change({dd_mode:e.target.value})}><option value="STATIC">Fixed</option><option value="TRAILING_HWM">Intraday high-water equity</option><option value="EOD_TRAILING">End-of-day balance high-water</option></select></label>
   {chk("Overall drawdown protection","dd_enabled")}
   <label className="au-small">Broker account type<select className="au-input" value={config.broker_mode} disabled={profile.category.startsWith("PERSONAL")} onChange={e=>change({broker_mode:e.target.value})}><option value="DEMO">Practice</option><option value="REAL">Real</option><option value="CONTEST">Contest</option></select></label>
   {num("Spread points","max_spread_points",1,100000)}{num("Crypto spread points","max_crypto_spread_points",1,100000)}{num("Daily trade cap (0 unlimited)","trade_cap",0,1000)}{num("Cooldown (minutes)","cooldown_minutes",0,1440)}
   <label className="au-small">Account session start (UTC)<input className="au-input" type="time" value={config.session_start} onChange={e=>change({session_start:e.target.value})}/></label>
   <label className="au-small">Account session end (UTC)<input className="au-input" type="time" value={config.session_end} onChange={e=>change({session_end:e.target.value})}/></label>
   </div>
   <label className="au-small">Allowed broker symbols (comma separated; blank = attached symbols)<input className="au-input" value={config.enabled_symbols.join(",")} onChange={e=>change({enabled_symbols:e.target.value.split(",").map(s=>s.trim()).filter(Boolean)})}/></label><h3>News guard</h3><div className="au-grid-3">{chk("High-impact news protection","news_enabled")}{chk("Flatten during blackout","news_flatten")}{num("Minutes before","news_pre_minutes",5,120)}{num("Minutes after","news_post_minutes",5,120)}</div>
   {profile.category!=="PERSONAL_LIVE"&&<PortfolioMonitorPanel profileId={profile.id} revision={runtime?.revision} armed={runtime?.armed===true} snapshot={verify?.verified===true?verify.portfolio:null} value={config.nasdaq_portfolio??defaultPortfolio()} disabled={busy} dirty={dirty} onChange={nasdaq_portfolio=>change({nasdaq_portfolio})} accountRisk={config.risk_pct} dailyCap={config.daily_loss_pct} openCap={config.max_open_risk_pct}/>}
   <AccountSizePlanner key={profile.id} profileId={profile.id} config={config}/>
   <MarketRulesEditor value={config.market_rules} onChange={market_rules=>change({market_rules})} disabled={busy}/>
   <button type="button" className="au-btn au-btn-primary" disabled={busy} onClick={()=>command("save")}>Save settings &amp; disarm</button>
   {privateMode&&!monitorOnly&&<label className="au-small">To authorize live/prop, type I_ACCEPT_LIVE_RISK<input className="au-input" value={phrase} onChange={e=>setPhrase(e.target.value)}/></label>}
   <div className="au-actions"><button className="au-btn au-btn-primary" disabled={busy||runtime?.armed||!canArm} onClick={()=>command("arm")}>{monitorOnly?"Monitor only — entry release off":"Request arm"}</button><button className="au-btn au-btn-danger" disabled={busy} onClick={()=>command("disarm")}>Disarm entries</button></div>
   {notice&&<p role="status">{notice}</p>}
  </div>
 </Panel>;
}

