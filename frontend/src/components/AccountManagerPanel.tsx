"use client";

import { useEffect, useState } from "react";
import { Lock, Server, ShieldCheck } from "lucide-react";
import { type AccountProfile, type StrategyControlRow, profileQuery, secureFetch } from "@/src/lib/supabase";
import { Empty, ErrorBanner, Panel, Tag } from "@/src/components/ui";

import RiskSettingsEditor from "./RiskSettingsEditor";

interface Verification { verified: boolean; reason?: string; mt5_login?: number; mt5_server?: string; risk_config_revision?: number; pilot_risk_status?: string; daily_risk_reference?: number | null }
export default function AccountManagerPanel() {
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [verify, setVerify] = useState<Verification | null>(null);
  const [error, setError] = useState("");
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [paused, setPaused] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let cancelled = false; let sequence = 0;
    const load = async () => {
      const run = ++sequence;
      try {
        const data = await secureFetch("/api/account-profiles" + profileQuery());
        if (cancelled || run !== sequence) return;
        setAccount(data.profiles.find((p: AccountProfile) => p.id === data.active_profile_id) ?? null);
        setVerify(data.verify); setControls(data.controls ?? []); setPaused(data.paused === true); setError("");
      } catch (e) {
        if (cancelled || run !== sequence) return;
        setVerify(null); setAccount(null); setPaused(false); setControls([]); setError(e instanceof Error ? e.message : "Account unavailable");
      }
    };
    load(); const timer = setInterval(load, 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [refresh]);
  if (!account) return <Panel title="Account details"><ErrorBanner message={error} /><Empty title="Awaiting account details" /></Panel>;
  const eligible = account.category === "PERSONAL_DEMO" && account.entry_release_enabled;
  return <div className="au-page">
    <div className="au-grid-2">
      <Panel title={account.label} icon={<Server size={17} />} description={account.category.replaceAll("_", " ")} actions={<Tag tone={eligible ? "blue" : "bad"}>{eligible ? "Demo eligible" : "Execution locked"}</Tag>}>
        <dl className="au-detail-list"><div className="au-detail-row"><dt>MT5 login</dt><dd className="au-mono">#{account.mt5_login}</dd></div>
          <div className="au-detail-row"><dt>Broker server</dt><dd>{account.mt5_server}</dd></div>
          <div className="au-detail-row"><dt>Profile ID</dt><dd className="au-mono">{account.id}</dd></div>
          <div className="au-detail-row"><dt>Account category</dt><dd>{account.category.replaceAll("_"," ")}</dd></div></dl>
        <p className="au-muted au-small" style={{marginTop:12}}>The account selector changes the displayed workspace only. An administrator manages the immutable MT5 binding.</p>
      </Panel>
      <Panel title="Terminal verification" icon={<ShieldCheck size={17} />} actions={<Tag tone={verify?.verified ? "good" : verify ? "bad" : "neutral"} dot>{verify?.verified ? "Verified" : verify ? "Mismatch" : "Awaiting bridge"}</Tag>}>
        <dl className="au-detail-list"><div className="au-detail-row"><dt>Execution release</dt><dd>{eligible ? "Eligible for demo testing" : "Locked"}</dd></div><div className="au-detail-row"><dt>Binding report</dt><dd>{verify?.verified ? "Matched" : verify ? "Not matched" : "Not available"}</dd></div><div className="au-detail-row"><dt>Reported login</dt><dd>{verify?.mt5_login ?? "—"}</dd></div><div className="au-detail-row"><dt>Reported server</dt><dd>{verify?.mt5_server ?? "—"}</dd></div></dl>
        <div className="au-notice au-row" style={{marginTop:12}}><Lock size={15} />Real and prop execution remain locked in development.</div>
      </Panel>
    </div>
    {saved && <div className="au-notice" role="status">Risk settings saved. Await bridge confirmation; execution remains locked.</div>}
    <RiskSettingsEditor key={account.id+":"+String(account.risk_config_revision)+":"+String(controls[0]?.risk_config_revision)}
      account={account} controls={controls} paused={paused}
      reportedReference={verify?.verified===true?verify.daily_risk_reference:null}
      dailyHalted={verify?.verified===true&&verify.pilot_risk_status==="DAILY_LOSS_HALT"}
      drawdownHalted={verify?.verified===true&&verify.pilot_risk_status==="MAX_DD_HALT"}
      synced={verify?.verified===true && verify.pilot_risk_status==="BASELINE_AND_LIMITS_READY" &&
        Number.isInteger(account.risk_config_revision) && verify.risk_config_revision===account.risk_config_revision}
      onSaved={()=>{setSaved(true);setRefresh(n=>n+1);}} />
    <Panel title="Account safety policy" description="Separate from editable daily loss limits.">
      <dl className="au-detail-list"><div className="au-detail-row"><dt>Risk basis</dt><dd>{account.risk_basis.replaceAll("_"," ")}</dd></div><div className="au-detail-row"><dt>Drawdown method</dt><dd>{account.dd_mode.replaceAll("_"," ")}</dd></div></dl>
    </Panel>
  </div>;
}
