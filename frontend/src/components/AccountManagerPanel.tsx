"use client";

import { useEffect, useState } from "react";
import { Lock, Server, ShieldCheck } from "lucide-react";
import { type AccountProfile, profileQuery, secureFetch } from "@/src/lib/supabase";
import V3RuntimePanel from "@/src/components/V3RuntimePanel";
import { Empty, ErrorBanner, Metric, Panel, Tag, number } from "@/src/components/ui";

interface Verification { verified: boolean; reason?: string; mt5_login?: number; mt5_server?: string }
export default function AccountManagerPanel() {
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [verify, setVerify] = useState<Verification | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false; let sequence = 0;
    const load = async () => {
      const run = ++sequence;
      try {
        const data = await secureFetch("/api/account-profiles" + profileQuery());
        if (cancelled || run !== sequence) return;
        setAccount(data.profiles.find((p: AccountProfile) => p.id === data.active_profile_id) ?? null);
        setVerify(data.verify); setError("");
      } catch (e) {
        if (cancelled || run !== sequence) return;
        setVerify(null); setAccount(null); setError(e instanceof Error ? e.message : "Account unavailable");
      }
    };
    load(); const timer = setInterval(load, 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);
  if (!account) return <Panel title="Account details"><ErrorBanner message={error} /><Empty title="Awaiting account details" /></Panel>;
  const eligible = verify?.verified===true;
  return <div className="au-page">
    <div className="au-grid-2">
      <Panel title={account.label} icon={<Server size={17} />} description={account.category.replaceAll("_", " ")} actions={<Tag tone={eligible ? "blue" : "bad"}>{eligible ? "Binding verified" : "Awaiting verification"}</Tag>}>
        <dl className="au-detail-list"><div className="au-detail-row"><dt>MT5 login</dt><dd className="au-mono">#{account.mt5_login}</dd></div>
          <div className="au-detail-row"><dt>Broker server</dt><dd>{account.mt5_server}</dd></div>
          <div className="au-detail-row"><dt>Profile ID</dt><dd className="au-mono">{account.id}</dd></div>
          <div className="au-detail-row"><dt>Account category</dt><dd>{account.category.replaceAll("_"," ")}</dd></div></dl>
        <p className="au-muted au-small" style={{marginTop:12}}>The account selector changes the displayed workspace only. An administrator manages the immutable MT5 binding.</p>
      </Panel>
      <Panel title="Terminal verification" icon={<ShieldCheck size={17} />} actions={<Tag tone={verify?.verified ? "good" : verify ? "bad" : "neutral"} dot>{verify?.verified ? "Verified" : verify ? "Mismatch" : "Awaiting bridge"}</Tag>}>
        <dl className="au-detail-list"><div className="au-detail-row"><dt>Execution release</dt><dd>{eligible ? "See execution settings" : "Not verified"}</dd></div><div className="au-detail-row"><dt>Binding report</dt><dd>{verify?.verified ? "Matched" : verify ? "Not matched" : "Not available"}</dd></div><div className="au-detail-row"><dt>Reported login</dt><dd>{verify?.mt5_login ?? "—"}</dd></div><div className="au-detail-row"><dt>Reported server</dt><dd>{verify?.mt5_server ?? "—"}</dd></div></dl>
        <div className="au-notice au-row" style={{marginTop:12}}><Lock size={15} />Execution authorization is managed separately below.</div>
      </Panel>
    </div>
    <V3RuntimePanel key={account.id}/>
  </div>;
}
