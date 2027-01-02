"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Wallet, ChartNoAxesCombined, TrendingUp, Layers, ShieldCheck, Power, AlertOctagon, ArrowUpRight, Clock3, Lock } from "lucide-react";
import { type AccountProfile, type BotStatusRow, type GateState, type StrategyControlRow, type TradeJournalRow, selectedProfileId, secureFetch, fetchBotTelemetry, triggerEmergencyStop, updateMasterAlgoEnabled } from "@/src/lib/supabase";
import { heartbeat, releaseEligible as isReleaseEligible, reportedGate } from "@/src/lib/workspace-state.mjs";
import TradeCalendar from "@/src/components/TradeCalendar";
import LiveSetupRadarPanel from "@/src/components/LiveSetupRadarPanel";
import { NewsGuardPanel } from "@/src/components/NewsAndInstrumentsPanel";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import { Empty, ErrorBanner, Metric, PageHeader, Panel, RefreshButton, Tag, number, signed, resultTone, resultClass, strategyName, formatUtc, type Tone } from "@/src/components/ui";

const gateMeta: Record<GateState, { title: string; text: string; tone: Tone }> = {
  ARMED: { title: "Bridge reports armed", text: "Eligible market and strategy rules remain subject to the shared account risk budget, a fresh verified lease and local terminal permission.", tone: "good" },
  PAUSED: { title: "Execution paused", text: "The master gate is paused. New entries require a fresh verified authorization.", tone: "neutral" },
  EMERGENCY_STOP: { title: "Halt requested", text: "New entries are halted. This does not confirm a broker position closure.", tone: "bad" },
  DAILY_LOSS_HALT: { title: "Daily loss halt", text: "The bridge reports a daily loss circuit breaker.", tone: "bad" },
  MAX_DD_HALT: { title: "Drawdown halt", text: "The bridge reports a drawdown circuit breaker.", tone: "bad" },
  STALE_FEED: { title: "Telemetry stale", text: "No fresh MT5 heartbeat. Do not assume the execution gate is ready.", tone: "bad" },
};

export default function ExecutionOverview() {
  const [status, setStatus] = useState<BotStatusRow | null>(null);
  const [configuredRules,setConfiguredRules]=useState<number|null>(null);
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [tradesSource, setTradesSource] = useState("legacy_archive");
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [validationLock, setValidationLock] = useState(true);
  const [requested, setRequested] = useState(false);
  const [revision,setRevision]=useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmHalt, setConfirmHalt] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const profileId = selectedProfileId();
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    const run = ++sequence.current;
    setLoading(true);
    try {
      const data = await fetchBotTelemetry(profileId);
      if (run !== sequence.current) return;
      setStatus(data.status); setConfiguredRules(data.configured_rules_count??null); setControls(data.controls); setTrades(data.trades); setTradesSource(data.trades_source);
      setAccount(data.account); setRevision(data.runtime_revision??0); setRequested(data.master_requested); setValidationLock(data.validation_lock !== false); setError("");
    } catch (e) {
      if (run !== sequence.current) return;
      setError(e instanceof Error ? e.message : "Telemetry unavailable");
      setStatus(null); setConfiguredRules(null); setControls([]); setTrades([]); setValidationLock(true);
    } finally { if (run === sequence.current) setLoading(false); }
  }, [profileId]);

  useEffect(() => {
    refresh(); const poll = setInterval(refresh, 15000); const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { ++sequence.current; clearInterval(poll); clearInterval(clock); };
  }, [refresh]);

  const { fresh, age } = heartbeat(status, now);
  const releaseEligible = !validationLock && isReleaseEligible(account);
  const gate = (fresh && (status?.gate_state === "DAILY_LOSS_HALT" || status?.gate_state === "MAX_DD_HALT") ? status.gate_state : validationLock && fresh ? "PAUSED" : reportedGate(status, account, requested, now)) as GateState;
  const meta = gateMeta[gate] ?? gateMeta.PAUSED;
  const canArm = Boolean(account && releaseEligible && fresh && !error && !loading && account.category==="PERSONAL_DEMO");
  const metricsNote = status ? fresh ? "Latest bridge report" : "Last report · stale" : "Awaiting MT5 report";

  async function command(halt = false) {
    if (!account || busy || (!halt && !requested && !canArm)) return;
    const next = halt ? false : !requested;
    setBusy(true); setNotice(""); setError(""); ++sequence.current;
    try {
      if(account.v3_runtime){
        await secureFetch("/api/runtime-v3",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({profile_id:profileId,revision,action:next?"arm":"disarm"})});
      } else if (halt) await triggerEmergencyStop(profileId);
      else await updateMasterAlgoEnabled(next, profileId);
      setRequested(next); setConfirmHalt(false);
      setNotice(next ? "Arm request saved. Waiting for MT5 confirmation." : "Master pause saved for this account. Broker positions are not confirmed closed.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Command not confirmed"); }
    finally { setBusy(false); }
  }
  const risk = status?.open_risk_pct;
  const recent = trades.slice(0, 5);

  return <div className="au-page">
    <PageHeader title="Execution overview" description={account ? account.label + " · " + account.mt5_server + " · MT5 #" + account.mt5_login : "Selected account telemetry"} actions={<>
      <Tag tone={fresh ? "good" : status ? "bad" : "neutral"} dot>{fresh ? "Bridge synced · " + age + "s" : status ? "Stale report" : "Awaiting bridge"}</Tag>
      <RefreshButton action={refresh} loading={loading} />
    </>} />
    <ErrorBanner message={error} />
    <div className="au-grid-4" aria-label="Account snapshot">
      <Metric label="Equity" value={number(status?.equity)} icon={<Wallet size={17} />} detail={metricsNote + " · account currency"} />
      <Metric label="Balance" value={number(status?.balance)} icon={<ChartNoAxesCombined size={17} />} detail={metricsNote + " · account currency"} />
      <Metric label="Daily P&L" value={signed(status?.daily_pnl)} icon={<TrendingUp size={17} />} tone={resultTone(status?.daily_pnl)} detail={status?.daily_pnl_pct != null ? signed(status.daily_pnl_pct) + "% · " + metricsNote : metricsNote} />
      <Metric label="Open positions" value={number(status?.open_positions, 0)} icon={<Layers size={17} />} detail={metricsNote} />
    </div>
    <div className="au-grid-hero">
      <Panel title="Execution gate" icon={<ShieldCheck size={18} />} className={"au-gate au-gate-"+meta.tone} actions={<Tag tone={meta.tone} dot>{gate === "ARMED" ? "Reported armed" : gate === "PAUSED" ? "Paused" : meta.title}</Tag>}>
        <div className="au-gate-status">{!account ? "Awaiting account" : !releaseEligible ? "Execution locked" : meta.title}</div>
        <p className="au-gate-description">{validationLock ? "Execution is not configured. Monitoring remains available." : !releaseEligible ? "Execution release is locked for this profile. Review the execution settings for this account." : meta.text}</p>
        <dl className="au-grid-2" style={{ marginTop: 18, gap: 9 }}>
          <div className="au-info-box"><dt className="au-muted">Master command</dt><dd>{account ? requested ? "Arm requested" : "Pause requested" : "—"}</dd></div>
          <div className="au-info-box"><dt className="au-muted">Bridge gate</dt><dd>{status ? meta.title : "Awaiting heartbeat"}</dd></div>
        </dl>
        <div className="au-gate-controls">
          <button className="au-btn au-btn-primary" disabled={busy || !account || (!requested && !canArm)} onClick={() => command()}><Power size={16} />{requested ? "Pause entries" : "Request arm"}</button>
          <button className="au-btn au-btn-danger" disabled={busy || !account} onClick={() => setConfirmHalt(v => !v)}><AlertOctagon size={16} />Emergency halt</button>
          {!releaseEligible && <span className="au-muted au-small au-row"><Lock size={13} />Release locked</span>}
        </div>
        {confirmHalt && <div className="au-info-box au-stack" style={{ marginTop: 12 }}>
          <p className="au-small">Halt new entries on the selected account? This does not close or verify existing positions.</p>
          <div className="au-actions"><button className="au-btn au-btn-solid-danger" disabled={busy} onClick={() => command(true)}>Confirm halt</button><button className="au-btn" onClick={() => setConfirmHalt(false)} disabled={busy}>Cancel</button></div>
        </div>}
        {notice && <p role="status" className="au-small" style={{ marginTop: 12, color: "#e6f0ff" }}>{notice}</p>}
      </Panel>
      <CollapsiblePanel title="Risk snapshot" desktopOpen description="Reported values and stored limits" actions={<Link className="au-btn au-icon-btn" aria-label="View account risk" title="View account risk" href="/settings"><ArrowUpRight size={16} /></Link>}>
        <dl className="au-detail-list">
          <div className="au-detail-row"><dt>Open risk · reported</dt><dd>{risk != null ? number(risk) + "%" : "—"}</dd></div>
          <div className="au-detail-row"><dt>Drawdown · reported</dt><dd className={status && status.drawdown_pct > 0 ? "au-negative" : ""}>{status ? number(status.drawdown_pct) + "%" : "—"}</dd></div>
          <div className="au-detail-row"><dt>Daily loss limit · stored</dt><dd>{account ? number(account.daily_loss_pct) + "%" : "—"}</dd></div>
          <div className="au-detail-row"><dt>Reported spread {status?.symbol ? "· " + status.symbol : ""}</dt><dd>{status?.spread_points != null && status.spread_points>=0 ? number(status.spread_points, 0) + " pts" : "—"}</dd></div>
          <div className="au-detail-row"><dt>Enabled market-strategy rules</dt><dd>{configuredRules!==null?configuredRules:controls.length ? controls.filter(c => c.enabled).length + " / " + controls.length : "—"}</dd></div>
        </dl>
        <p className="au-small au-muted" style={{ marginTop: 10 }}>Review the configured limits and broker validation in Accounts & risk.</p>
      </CollapsiblePanel>
    </div>
    <LiveSetupRadarPanel profileId={profileId} />
    <TradeCalendar profileId={profileId}/>
    <div className="au-grid-hero">
      <Panel title="Recent trade records" actions={<Link href="/journal" className="au-btn">View journal <ArrowUpRight size={14} /></Link>} description={tradesSource==="broker_journal" ? "Reconciled broker records · realized P&L including linked costs" : "Legacy archive · not verified for performance analysis"}>
        <details className="au-settings-disclosure"><summary>Show recently recorded trades</summary>
        {!recent.length ? <Empty title={loading ? "Loading trades" : "No recent trades"} description={error ? "Trade history could not be loaded." : "Executed positions appear after the bridge records them."} /> :
          <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Instrument</th><th>Strategy</th><th>Status</th><th className="au-numeric">Recorded P&L</th></tr></thead><tbody>
            {recent.map(t => <tr key={t.id}><td><strong>{t.symbol}</strong><div className="au-muted au-small">{t.direction}</div></td><td>{strategyName(t.strategy_id)}</td><td><Tag tone={t.status === "OPEN" ? "blue" : "neutral"}>{t.status === "OPEN" ? "Open" : "Closed"}</Tag></td><td className={"au-numeric " + resultClass(t.pnl)}>{signed(t.pnl)}</td></tr>)}
          </tbody></table></div>}
        </details>
      </Panel>
      <NewsGuardPanel profileId={profileId} />
    </div>
    {status && <p className="au-row au-small au-muted"><Clock3 size={14} />Last reported: {formatUtc(status.last_heartbeat_utc)}</p>}
  </div>;
}

