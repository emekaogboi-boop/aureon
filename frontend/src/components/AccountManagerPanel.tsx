"use client";

import { useEffect, useState } from "react";
import { Wallet, ShieldCheck } from "lucide-react";
import { type AccountProfile, profileQuery, secureFetch } from "@/src/lib/supabase";
import V3RuntimePanel from "@/src/components/V3RuntimePanel";
import AccountRegistration from "@/src/components/AccountRegistration";
import { Empty, ErrorBanner, Panel, Tag, number } from "@/src/components/ui";

interface Verification { verified: boolean; reason?: string; mt5_login?: number; mt5_server?: string }
const categories = {PERSONAL_DEMO:"Personal practice",PERSONAL_LIVE:"Personal live",PROP_EVALUATION:"Prop evaluation",PROP_FUNDED:"Prop funded"};
export default function AccountManagerPanel() {
  const [account,setAccount]=useState<AccountProfile|null>(null);
  const [accounts,setAccounts]=useState<AccountProfile[]>([]);
  const [verify,setVerify]=useState<Verification|null>(null);
  const [available,setAvailable]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let cancelled=false, sequence=0;
    const load=async()=>{
      const run=++sequence;
      try{
        const data=await secureFetch("/api/account-profiles"+profileQuery());
        if(cancelled||run!==sequence)return;
        setAccounts(data.profiles);
        setAccount(data.profiles.find((p:AccountProfile)=>p.id===data.active_profile_id)??null);
        setAvailable(data.onboarding_available===true);
        setVerify(data.verify);setError("");
      }catch(e){
        if(cancelled||run!==sequence)return;
        setVerify(null);setAccount(null);setAccounts([]);setAvailable(false);setError(e instanceof Error?e.message:"Account unavailable");
      }
    };
    load();const timer=setInterval(load,15000);
    return()=>{cancelled=true;clearInterval(timer)};
  },[]);
  function selectAccount(id:string) {
    if(id===account?.id||!accounts.some(p=>p.id===id))return;
    window.sessionStorage.setItem("aureon_selected_profile_id",id);
    window.location.reload();
  }
  return <div className="au-page au-settings">
    <AccountRegistration available={available}>
      {accounts.length>0&&<div className="au-accounts-grid" role="group" aria-label="Trading account profiles">
        {accounts.map(p=><button type="button" key={p.id} className="au-account-card" aria-pressed={p.id===account?.id} onClick={()=>selectAccount(p.id)}>
          <div className="au-account-card-top"><span className="au-account-card-icon"><Wallet size={17}/></span>{p.id===account?.id&&<Tag tone="blue" dot>Selected</Tag>}</div>
          <strong>{p.label}</strong>
          <span className="au-small au-muted">{categories[p.category]} · #{p.mt5_login}</span>
          <div className="au-account-card-meta">
            <span className="au-small au-muted">Planned size</span><span className="au-account-card-size">{p.planned_account_size!=null?number(p.planned_account_size,2):"Not set"}</span>
          </div>
        </button>)}
      </div>}
    </AccountRegistration>
    {!account?<Panel title="Account details"><ErrorBanner message={error}/><Empty title="Awaiting account details"/></Panel>:<>
      <Panel title={account.label} icon={<Wallet size={18}/>} description={categories[account.category]} actions={<Tag tone={verify?.verified===true?"good":verify?"bad":"neutral"} dot>{verify?.verified===true?"MT5 verified":verify?"Binding mismatch":"Awaiting MT5 bridge"}</Tag>}>
        <div className="au-account-summary">
          <div><span className="au-muted au-small">MT5 login</span><strong className="au-mono">#{account.mt5_login}</strong></div>
          <div><span className="au-muted au-small">Broker server</span><strong>{account.mt5_server}</strong></div>
          <div><span className="au-muted au-small">Planned account size</span><strong>{account.planned_account_size!=null?number(account.planned_account_size,2):"Not set"}</strong></div>
        </div>
        <details className="au-settings-disclosure">
          <summary><ShieldCheck size={15}/> Terminal verification details</summary>
          <dl className="au-detail-list">
            <div className="au-detail-row"><dt>Profile ID</dt><dd className="au-mono">{account.id}</dd></div>
            <div className="au-detail-row"><dt>Binding report</dt><dd>{verify?.verified?"Matched":verify?"Not matched":"Not available"}</dd></div>
            <div className="au-detail-row"><dt>Reported login</dt><dd>{verify?.mt5_login??"—"}</dd></div>
            <div className="au-detail-row"><dt>Reported server</dt><dd>{verify?.mt5_server??"—"}</dd></div>
          </dl>
          <p className="au-muted au-small">Changing the selected account does not switch the running MT5 terminal. Execution authorization is separate.</p>
        </details>
      </Panel>
      <V3RuntimePanel key={account.id}/>
    </>}
  </div>;
}
