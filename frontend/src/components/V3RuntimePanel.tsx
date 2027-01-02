"use client";
import {useEffect,useState} from "react";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import {Panel,Tag,ErrorBanner} from "@/src/components/ui";
import {profileQuery,secureFetch,type AccountProfile} from "@/src/lib/supabase";
import AccountSizePlanner from "@/src/components/AccountSizePlanner";
import MarketRulesEditor from "@/src/components/MarketRulesEditor";
import {defaultRules,markets,strategyKeys,type MarketRules} from "@/src/lib/strategy-settings";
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
 function num(label:string,k:keyof Config,min:number,max:number,step=1){return <label className="au-field">{label}<input className="au-input" type="number" value={Number.isFinite(Number(config![k]))?Number(config![k]):""} min={min} max={max} step={step} onChange={e=>change({[k]:e.target.valueAsNumber})}/></label>}
 function chk(label:string,k:keyof Config){return <label className="au-row au-small"><input type="checkbox" checked={Boolean(config![k])} disabled={k==="dd_enabled"&&privateMode} onChange={e=>change({[k]:e.target.checked})}/>{label}</label>}
 const showPortfolio=profile.category!=="PERSONAL_LIVE";
 const marketNames={NASDAQ100:"Nasdaq",XAUUSD:"Gold",BTCUSD:"Bitcoin",EURUSD:"EUR/USD"};
 return <div className="au-page au-settings-runtime">
  <ErrorBanner message={error}/>
  <Panel title="Risk limits" description="Shared across this account’s strategies." actions={<Tag tone={runtime?.armed?"good":"neutral"}>{runtime?.armed?"Arm requested":"Entries off"}</Tag>}>
    <fieldset disabled={busy} className="au-stack">
      <div className="au-grid-4 au-risk-grid">
        {num("Risk per trade (%)","risk_pct",.01,10,.01)}{num("Daily loss limit (%)","daily_loss_pct",.1,99.9,.1)}
        {num("Overall drawdown (%)","max_dd_pct",.1,99.9,.1)}{num("Max combined open risk (%)","max_open_risk_pct",.1,100,.1)}
      </div>
      <div className="au-grid-2 au-risk-reference">
        <label className="au-field">Drawdown reference<select className="au-input" value={config.dd_mode} onChange={e=>change({dd_mode:e.target.value})}><option value="STATIC">Fixed</option><option value="TRAILING_HWM">Intraday high-water equity</option><option value="EOD_TRAILING">End-of-day balance high-water</option></select></label>
        {chk("Overall drawdown protection","dd_enabled")}
      </div>
      <details className="au-settings-disclosure">
        <summary>Advanced account settings &amp; risk preview</summary>
        <div className="au-stack au-disclosure-content">
          <div className="au-grid-3">
            <label className="au-field">Broker account type<select className="au-input" value={config.broker_mode} disabled={profile.category.startsWith("PERSONAL")} onChange={e=>change({broker_mode:e.target.value})}><option value="DEMO">Practice</option><option value="REAL">Real</option><option value="CONTEST">Contest</option></select></label>
            {num("Spread points","max_spread_points",1,100000)}{num("Crypto spread points","max_crypto_spread_points",1,100000)}
            {num("Daily trade cap (0 unlimited)","trade_cap",0,1000)}{num("Cooldown (minutes)","cooldown_minutes",0,1440)}
            <label className="au-field">Account session start (UTC)<input className="au-input" type="time" value={config.session_start} onChange={e=>change({session_start:e.target.value})}/></label>
            <label className="au-field">Account session end (UTC)<input className="au-input" type="time" value={config.session_end} onChange={e=>change({session_end:e.target.value})}/></label>
          </div>
          <label className="au-field">Allowed broker symbols (comma separated; blank = attached symbols)<input className="au-input" value={config.enabled_symbols.join(",")} onChange={e=>change({enabled_symbols:e.target.value.split(",").map(s=>s.trim()).filter(Boolean)})}/></label>
          <AccountSizePlanner key={profile.id} profileId={profile.id} config={config} plannedSize={profile.planned_account_size}/>
        </div>
      </details>
    </fieldset>
  </Panel>
  <Panel title="News protection" description="Applies to all strategies on this account." actions={<Tag tone={config.news_enabled?"good":"neutral"}>{config.news_enabled?"Enabled":"Off"}</Tag>}>
    <fieldset disabled={busy} className="au-news-grid">
      <div className="au-stack">{chk("High-impact news protection","news_enabled")}{chk("Close positions during blackout","news_flatten")}</div>
      {num("Minutes before","news_pre_minutes",5,120)}{num("Minutes after","news_post_minutes",5,120)}
    </fieldset>
  </Panel>
  <section className="au-stack">
    <div className="au-settings-heading"><div><h2>Strategies by market</h2><p className="au-small au-muted">Each market has its own strategy controls.</p></div></div>
    <div className="au-market-grid">
      {markets.map(m=><CollapsiblePanel key={m} title={marketNames[m]} description={m==="NASDAQ100"&&showPortfolio?m+" · portfolio monitor only":m} actions={<Tag tone="blue">{strategyKeys.filter(s=>config.market_rules[m][s].enabled).length} rules enabled</Tag>}>
        <div className="au-stack">
        {m==="NASDAQ100"&&showPortfolio&&<PortfolioMonitorPanel profileId={profile.id} revision={runtime?.revision} armed={runtime?.armed===true} snapshot={verify?.verified===true?verify.portfolio:null} value={config.nasdaq_portfolio??defaultPortfolio()} disabled={busy} dirty={dirty} onChange={nasdaq_portfolio=>change({nasdaq_portfolio})} accountRisk={config.risk_pct} dailyCap={config.daily_loss_pct} openCap={config.max_open_risk_pct}/>}
        <MarketRulesEditor market={m} value={config.market_rules} onChange={market_rules=>change({market_rules})} disabled={busy} portfolioShown={m==="NASDAQ100"&&showPortfolio}/>
        </div>
      </CollapsiblePanel>)}
    </div>
  </section>
  <section className="au-card au-settings-actions">
    <div className="au-settings-heading"><div><h2>Execution control</h2><p className="au-small au-muted">{dirty?"Unsaved changes. Save to apply and disarm.":monitorOnly?"Nasdaq portfolio is monitoring only. Entry release remains off.":"Saving settings disarms new entries. Arm requires a verified MT5 heartbeat."}</p></div><Tag tone={runtime?.armed?"good":"neutral"}>{runtime?.armed?"Arm requested":"Entries off"}</Tag></div>
    {privateMode&&!monitorOnly&&<label className="au-field">To authorize live/prop, type I_ACCEPT_LIVE_RISK<input className="au-input" value={phrase} disabled={busy} onChange={e=>setPhrase(e.target.value)}/></label>}
    <div className="au-actions"><button type="button" className="au-btn au-btn-primary" disabled={busy} onClick={()=>command("save")}>Save settings &amp; disarm</button>
      <button className="au-btn" disabled={busy||runtime?.armed||!canArm} onClick={()=>command("arm")}>{monitorOnly?"Monitor only — entry release off":"Request arm"}</button>
      <button className="au-btn au-btn-danger" disabled={busy} onClick={()=>command("disarm")}>Disarm entries</button></div>
    {notice&&<p role="status">{notice}</p>}
  </section>
 </div>;
}
