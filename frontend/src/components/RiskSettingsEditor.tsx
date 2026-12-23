"use client";

import { useState, type FormEvent } from "react";
import { type AccountProfile, type StrategyControlRow, secureFetch, selectedProfileId } from "@/src/lib/supabase";
import { ErrorBanner, Panel, Tag, number, strategyName } from "@/src/components/ui";

const percent = (v: string) => v.trim() !== "" && Number.isFinite(Number(v)) &&
  Number(v) >= .001 && Number(v) <= 100 && Math.abs(Number(v)*1000-Math.round(Number(v)*1000)) < 1e-8;

export default function RiskSettingsEditor({ account, controls, paused, synced, reportedReference, dailyHalted, drawdownHalted, onSaved }: {
  account: AccountProfile; controls: StrategyControlRow[]; paused: boolean; synced: boolean; reportedReference?: number | null; dailyHalted: boolean; drawdownHalted: boolean; onSaved: () => void;
}) {
  const [accountRisk, setAccountRisk] = useState(String(account.risk_pct));
  const [accountDaily, setAccountDaily] = useState(String(account.daily_loss_pct));
  const [strategies, setStrategies] = useState(controls.map(c => ({
    strategy_id: c.strategy_id, risk: String(c.risk_per_trade_pct), daily: String(c.daily_loss_pct ?? ""),
  })));
  const [reference, setReference] = useState("1000");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const ready = Number.isInteger(account.risk_config_revision) && controls.length === 3 &&
    controls.every(c => c.profile_id === account.id && c.risk_config_revision === account.risk_config_revision &&
      typeof c.daily_loss_pct === "number");
  const valid = percent(accountRisk) && percent(accountDaily) && Number(accountRisk)<=Number(accountDaily) &&
    strategies.every(c=>percent(c.risk)&&percent(c.daily)&&Number(c.risk)<=Number(accountRisk)&&
      Number(c.daily)<=Number(accountDaily)&&Number(c.risk)<=Number(c.daily));
  const preview = (p: string) => percent(p) && reference.trim() && Number.isFinite(Number(reference)) && Number(reference)>0
    ? number(Number(reference)*Number(p)/100,2) : "—";
  const disabled = !ready || !paused || saving;
  const update = (id: string, field: "risk"|"daily", value: string) =>
    setStrategies(s=>s.map(c=>c.strategy_id===id?{...c,[field]:value}:c));
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(disabled || !valid || selectedProfileId()!==account.id) return;
    setSaving(true); setError("");
    try {
      await secureFetch("/api/commands",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        action:"risk_config",profile_id:account.id,revision:account.risk_config_revision,risk_pct:Number(accountRisk),
        daily_loss_pct:Number(accountDaily),strategies:strategies.map(c=>({strategy_id:c.strategy_id,risk_per_trade_pct:Number(c.risk),daily_loss_pct:Number(c.daily)}))
      })});
      onSaved();
    } catch(e) { setError(e instanceof Error?e.message:"Risk settings could not be saved"); }
    finally { setSaving(false); }
  }
  return <Panel title="Risk limits" description="Settings apply to this account only. Change while paused; no code edits needed."
    actions={<Tag tone={dailyHalted||drawdownHalted?"bad":synced?"good":"neutral"}>{drawdownHalted?"Drawdown halt":dailyHalted?"Daily loss halt":synced?"Bridge received":"Stored / not verified"}</Tag>}>
    <ErrorBanner message={error}/>
    {!ready && <p className="au-notice">Risk configuration migration or a matching configuration revision is required before editing.</p>}
    {!paused && <p className="au-notice">Pause execution before changing risk settings.</p>}
    <form className="au-page" onSubmit={save}>
      <div className="au-form-grid">
        <label className="au-field">Account risk ceiling per trade (%)<input className="au-input" type="number" min=".001" max="100" step=".001" required disabled={disabled} value={accountRisk} onChange={e=>setAccountRisk(e.target.value)}/></label>
        <label className="au-field">Overall daily loss ceiling (%)<input className="au-input" type="number" min=".001" max="100" step=".001" required disabled={disabled} value={accountDaily} onChange={e=>setAccountDaily(e.target.value)}/><span className="au-muted">All strategies and pairs combined, based on day-start equity.</span></label>
      </div>
      {typeof reportedReference==="number" && Number.isFinite(reportedReference) && reportedReference>0 &&
        <div className="au-info-box"><dl className="au-detail-list">
          <div className="au-detail-row"><dt>Verified daily reference (account currency)</dt><dd>{number(reportedReference)}</dd></div>
          <div className="au-detail-row"><dt>Stored daily loss ceiling (account currency)</dt><dd>{number(reportedReference*account.daily_loss_pct/100)}</dd></div>
        </dl></div>}
      <div className="au-info-box">
        <label className="au-field">Example equity (account currency)<input className="au-input" type="number" min=".01" step=".01" value={reference} onChange={e=>setReference(e.target.value)}/></label>
        <dl className="au-detail-list">
          <div className="au-detail-row"><dt>Maximum planned loss per trade</dt><dd>{preview(accountRisk)}</dd></div>
          <div className="au-detail-row"><dt>Combined daily loss ceiling</dt><dd>{preview(accountDaily)}</dd></div>
          <div className="au-detail-row"><dt>Existing maximum drawdown (separate)</dt><dd>{number(account.max_dd_pct)}%</dd></div>
        </dl>
      </div>
      <div className="au-grid-3">{strategies.map(c=><section className="au-strategy" key={c.strategy_id}>
        <h3>{strategyName(c.strategy_id)}</h3>
        <label className="au-field">Risk per trade (%)<input className="au-input" type="number" min=".001" max="100" step=".001" required disabled={disabled} value={c.risk} onChange={e=>update(c.strategy_id,"risk",e.target.value)}/><span className="au-muted">Example: {preview(c.risk)}</span></label>
        <label className="au-field">Strategy daily loss ceiling (%)<input className="au-input" type="number" min=".001" max="100" step=".001" required disabled={disabled} value={c.daily} onChange={e=>update(c.strategy_id,"daily",e.target.value)}/><span className="au-muted">Example: {preview(c.daily)} across its pairs</span></label>
      </section>)}</div>
      <p className="au-muted au-small">The strictest account, strategy, drawdown and local safety limit wins. Strategy budgets sum losing positions including linked costs; wins do not refill them. The overall daily ceiling is not multiplied by the number of strategies. Limits can be exceeded by gaps, fills or fees; settings never authorize an order.</p>
      {account.category==="PERSONAL_DEMO"?<p className="au-muted au-small">Demo pilot local ceilings: 1% per trade, 10% daily and 10% static overall drawdown; a stricter dashboard limit takes priority. Saving does not arm orders or change existing stops.</p>:<p className="au-muted au-small">Live and prop settings are stored only. Execution remains locked.</p>}
      {!valid && ready && <p className="au-muted au-small">Use positive percentages (up to three decimal places). Per-trade risk cannot exceed the strategy or account daily ceiling; strategy budgets cannot exceed account limits.</p>}
      <div className="au-actions">
        {account.category==="PERSONAL_DEMO"&&<button className="au-btn" type="button" disabled={disabled} onClick={()=>{setAccountRisk("1");setAccountDaily("10");setStrategies(s=>s.map(c=>({...c,risk:"1",daily:"10"})));}}>Use 1% / 10% preset</button>}
        <button className="au-btn au-btn-primary" type="submit" disabled={disabled||!valid}>{saving?"Saving…":"Save risk settings"}</button>
      </div>
    </form>
  </Panel>;
}
