"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Plus, ChevronDown } from "lucide-react";
import { secureFetch, type AccountProfile } from "@/src/lib/supabase";
import { ErrorBanner } from "@/src/components/ui";

export default function AccountRegistration({ available, children }: { available: boolean; children?: ReactNode }) {
  const [open,setOpen]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [label,setLabel]=useState(""), [category,setCategory]=useState<AccountProfile["category"]>("PROP_EVALUATION");
  const [login,setLogin]=useState(""), [server,setServer]=useState(""), [size,setSize]=useState("");
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(busy||!available)return;
    setBusy(true);setError("");
    try {
      const result=await secureFetch("/api/account-profiles",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"create",label:label.trim(),category,mt5_login:Number(login),mt5_server:server.trim(),planned_account_size:Number(size)
      })});
      if(typeof result.profile?.id!=="string")throw new Error("No confirmed account registration.");
      window.sessionStorage.setItem("aureon_selected_profile_id",result.profile.id);
      window.location.reload();
    } catch(e) {setError(e instanceof Error?e.message:"Account creation failed.");}
    finally {setBusy(false);}
  }
  return <section className="au-card au-registration">
    <div className="au-settings-heading">
      <div><h2>Trading accounts</h2><p className="au-muted au-small">Add a personal or prop firm profile, then connect its MT5 terminal.</p></div>
      <button className="au-btn au-btn-primary" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<ChevronDown size={16}/>:<Plus size={16}/>} {open?"Close":"Add account"}</button>
    </div>
    {children}
    {open&&<form onSubmit={submit} className="au-registration-form au-stack">
      {!available&&<div className="au-notice">Account registration requires the secure database update. Existing accounts and settings are unaffected.</div>}
      <div className="au-grid-2">
        <label className="au-field">Account name / firm<input className="au-input" required maxLength={100} placeholder="e.g. Orion — 10k" value={label} onChange={e=>setLabel(e.target.value)}/></label>
        <label className="au-field">Account type<select className="au-input" value={category} onChange={e=>setCategory(e.target.value as AccountProfile["category"])}>
          <option value="PROP_EVALUATION">Prop firm evaluation</option><option value="PROP_FUNDED">Prop firm funded</option>
          <option value="PERSONAL_DEMO">Personal practice</option><option value="PERSONAL_LIVE">Personal live</option>
        </select></label>
        <label className="au-field">MT5 login<input className="au-input" required inputMode="numeric" pattern="[0-9]+" maxLength={16} placeholder="Account number" value={login} onChange={e=>setLogin(e.target.value)}/></label>
        <label className="au-field">MT5 broker server<input className="au-input" required maxLength={100} placeholder="Exact server from MT5" value={server} onChange={e=>setServer(e.target.value)}/></label>
        <label className="au-field">Account size (account currency)<input className="au-input" required type="number" min=".01" max="1000000000000" step=".01" placeholder="e.g. 10000" value={size} onChange={e=>setSize(e.target.value)}/></label>
      </div>
      <p className="au-muted au-small">Account size is a planning reference. Verified MT5 equity and protected drawdown references control execution. No trading password is collected; sign in to the broker in MT5.</p>
      <ErrorBanner message={error}/>
      <div className="au-actions"><button className="au-btn au-btn-primary" type="submit" disabled={busy||!available}>{busy?"Creating…":"Create account profile"}</button></div>
    </form>}
  </section>;
}
