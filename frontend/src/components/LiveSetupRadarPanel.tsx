"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, Clock3, Radio, MinusCircle, ShieldAlert } from "lucide-react";
import { radarFresh, isV3Radar } from "@/src/lib/workspace-state.mjs";
import { commonGateStatus, fvgRadarStatus, breakRetestRadarStatus, orbRadarStatus } from "@/src/lib/radar-status.mjs";
import { secureFetch, profileQuery } from "@/src/lib/supabase";
import { Empty, Panel, Tag, number, formatUtc } from "@/src/components/ui";

type CriterionState = "PASS" | "WAIT" | "BLOCKED" | "NOT_EVALUATED" | "NOT_IMPLEMENTED";
interface CriterionData { id: string; label: string; state: CriterionState; detail: string }
interface Trace { stage: string; evaluated_epoch: number; criteria: CriterionData[] }
interface EvidenceStrategy { availability: string; decision: Trace }
interface Evidence {
  gates: Trace; fvg_observation: string;
  strat_01: EvidenceStrategy; strat_02: EvidenceStrategy; strat_03: EvidenceStrategy;
}
interface SymbolRadarData {
  schema_version?: number; observed_epoch: number; symbol: string; timestamp_utc: string;
  m15_bias: string; h1_bias: string; h4_bias: string;
  gates: { session_ok: boolean; spread_ok: boolean; news_ok: boolean };
  strat_01: { enabled: boolean; fvg_present: boolean; direction: string; zone_low: number; zone_high: number };
  strat_02: { enabled: boolean; active: boolean; direction: number; breakout_level: number; retest_touched: boolean };
  strat_03: { enabled: boolean; active: boolean; direction: number; zone_mid: number; m15_reacted: boolean };
  evidence?: Evidence;
  execution_status?:string; mtf_fvg?:{status:string;timeframe:string;overlap_count:number;overlap_frames:string;entry_low:number;entry_high:number}; orb?:{enabled:boolean;status:string;range_low:number;range_high:number};
}
const stateMeta = {
  PASS: { label: "Passed", tone: "good", Icon: CheckCircle2 },
  WAIT: { label: "Waiting", tone: "bad", Icon: Clock3 },
  BLOCKED: { label: "Blocked", tone: "bad", Icon: ShieldAlert },
  NOT_EVALUATED: { label: "Not checked", tone: "neutral", Icon: MinusCircle },
  NOT_IMPLEMENTED: { label: "Not implemented", tone: "neutral", Icon: MinusCircle },
} as const;
function Criterion({ item }: { item: CriterionData }) {
  const meta = stateMeta[item.state];
  return <div className="au-radar-criterion"><div className="au-row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
    <span className="au-radar-label"><meta.Icon size={15} className={item.state === "PASS" ? "au-positive" : ["WAIT","BLOCKED"].includes(item.state) ? "au-negative" : "au-muted"} />{item.label}</span>
    <Tag tone={meta.tone}>{meta.label}</Tag></div><p>{item.detail}</p></div>;
}
const strategyIds = ["strat_01","strat_02","strat_03"] as const;
const names = ["FVG scalper","Break & retest","Breaker block"];
function LastDecision({ trace, now, isFvg }: { trace: Trace; now: number; isFvg: boolean }) {
  const age = trace.evaluated_epoch ? Math.max(0, Math.floor(now/1000-trace.evaluated_epoch)) : null;
  return <><div className="au-radar-decision"><span className="au-muted au-small">{age === null ? "No decision this cycle" : age > 360 ? "Last decision · historical" : isFvg ? "Latest FVG observation" : "Last closed-M5 evaluation"}</span>
    <strong>{trace.stage}</strong>{trace.evaluated_epoch > 0 && <span className="au-small au-muted">{formatUtc(new Date(trace.evaluated_epoch*1000).toISOString())}</span>}</div>
    {!trace.criteria.length && <p className="au-small au-muted">No strategy criteria evaluated.</p>}
    {trace.criteria.map(item => <Criterion key={item.id} item={item} />)}</>;
}
function RadarCard({ title, status, children }: { title: string; status: ReturnType<typeof fvgRadarStatus>; children?: ReactNode }) {
  return <div className="au-info-box au-radar-status" data-tone={status.tone}>
    <div className="au-radar-card-heading"><strong>{title}</strong><Tag tone={status.tone} dot>{status.label}</Tag></div>
    <p className="au-radar-status-message">{status.message}</p>
    {status.confirmed && <div className="au-radar-confirmed"><CheckCircle2 size={15}/><span>{status.confirmed}</span></div>}
    {children}
  </div>;
}

function V3Radar({ radar: r }: { radar: SymbolRadarData }) {
  const gate = commonGateStatus(r.execution_status, r.gates);
  return <>
    <div className="au-radar-banner au-radar-status" data-tone={gate.tone}>
      {gate.tone === "good" ? <CheckCircle2 size={20}/> : <ShieldAlert size={20}/>}
      <div className="au-radar-gate-content">
        <div className="au-radar-card-heading"><span className="au-small au-muted">Current common gates</span><Tag tone={gate.tone} dot>{gate.label}</Tag></div>
        <strong className="au-radar-status-message">{gate.message}</strong>
      </div>
    </div>
    <details className="au-radar-gates"><summary>Execution gate checklist</summary>
      <div className="au-grid-2">{[{label:"Account session",state:r.gates.session_ok},{label:"Spread",state:r.gates.spread_ok},{label:"News protection",state:r.gates.news_ok}].map(g=><div key={g.label} className="au-detail-row"><span>{g.label}</span><Tag tone={g.state?"good":"bad"}>{g.state?"Passed":"Waiting or blocked"}</Tag></div>)}</div>
    </details>
    <div className="au-grid-2">
      <RadarCard title="Multi-timeframe FVG" status={fvgRadarStatus(r.strat_01.enabled, r.mtf_fvg?.status)}>
        {r.strat_01.enabled && <p className="au-small au-muted">Timeframe: {r.mtf_fvg?.timeframe||"—"} · Overlap: {r.mtf_fvg?.overlap_count??0} ({r.mtf_fvg?.overlap_frames||"—"})</p>}
      </RadarCard>
      <RadarCard title="Break & retest" status={breakRetestRadarStatus(r.strat_02)}/>
      <RadarCard title="Opening range breakout" status={orbRadarStatus(r.orb?.enabled, r.orb?.status)}/>
    </div>
  </>;
}

export default function LiveSetupRadarPanel({ profileId }: { profileId: string }) {
  const [result, setResult] = useState<{ profileId: string; symbols: Record<string, SymbolRadarData>; state: string }>({ profileId: "", symbols: {}, state: "SYNCING" });
  const [selected, setSelected] = useState("");
  const [activeStrategy, setActiveStrategy] = useState<typeof strategyIds[number]>("strat_01");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let active = true; let pending = false; let controller: AbortController | null = null;
    async function refresh() {
      if (pending) return;
      pending = true; controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 8000);
      try {
        const data = await secureFetch("/api/setup-radar" + profileQuery(profileId), { signal: controller.signal });
        if (!active) return;
        const symbols = data.profile_id === profileId ? Object.fromEntries(Object.entries(data.symbols ?? {}).filter(([key, val]) =>
          (val as SymbolRadarData)?.symbol === key && radarFresh(val))) as Record<string, SymbolRadarData> : {};
        setResult({ profileId, symbols, state: data.profile_id === profileId ? data.status ?? "AWAITING_MT5_RADAR" : "RADAR_UNAVAILABLE" });
      } catch {
        if (active) setResult({ profileId, symbols: {}, state: "RADAR_UNAVAILABLE" });
      } finally { clearTimeout(timeout); pending = false; }
    }
    refresh(); const timer = setInterval(refresh, 10000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; controller?.abort(); clearInterval(timer); clearInterval(clock); };
  }, [profileId]);
  const symbols = result.profileId === profileId ? result.symbols : {};
  const keys = Object.keys(symbols).filter(key => radarFresh(symbols[key], now));
  const key = keys.includes(selected) ? selected : keys[0] ?? "";
  const r = symbols[key];
  const v3 = isV3Radar(r);
  const evidence = r && !v3 && [2,3,4,5,6].includes(r.schema_version ?? 0) ? r.evidence : undefined;
  const phase5 = [3,4,5,6].includes(r?.schema_version ?? 0);
  const pilot = r?.schema_version === 4;
  const state = result.profileId === profileId ? result.state : "SYNCING";
  const status = v3 ? "Verified V3 telemetry" : r?.schema_version === 6 ? "Concurrent demo test" : r?.schema_version === 5 ? "Continuous demo test" : pilot ? "Supervised demo pilot" : phase5 ? "Validation · orders locked" : evidence ? "Verified telemetry" : r ? "Legacy snapshot" : state === "SYNCING" ? "Syncing" : state === "RADAR_UNAVAILABLE" ? "Unavailable" : "Awaiting fresh snapshot";
  const current = evidence?.[activeStrategy];
  return <Panel title="Live setup radar" description="See what MT5 is observing and the criteria it checked. Readiness never authorizes an order." icon={<Radio size={18} />} actions={<Tag tone={v3 || evidence ? "blue" : state === "RADAR_UNAVAILABLE" ? "bad" : "neutral"} dot>{status}</Tag>}>
    {!r ? <Empty icon={<Radio />} title={status} description="Waiting for an account-verified snapshot less than 35 seconds old." /> : <div className="au-stack">
      <div className="au-tabs" aria-label="Radar instruments">{keys.map(symbol => <button key={symbol} className="au-tab" aria-pressed={symbol === key} onClick={() => setSelected(symbol)}>{symbol}</button>)}</div>
      {v3 ? <V3Radar radar={r}/>:!evidence ? <div className="au-info-box"><strong>Legacy MT5 radar</strong><p className="au-muted au-small">This EA version does not report the decision checklist. Update the demo EA to see actual waiting conditions.</p>
        <p className="au-small">M15: {r.m15_bias} · H1: {r.h1_bias} · H4: {r.h4_bias}</p></div> : <>
        <div className="au-radar-banner"><ShieldAlert size={20} /><div><span className="au-small au-muted">Current common gates</span><strong>{evidence.gates.stage}</strong></div></div>
        <details className="au-radar-gates"><summary>Execution gate checklist</summary><div className="au-grid-2">
          {evidence.gates.criteria.map(item => <Criterion key={item.id} item={item} />)}</div></details>
        <div className="au-radar-strategy-tabs" aria-label="Radar strategies">{strategyIds.map((id, i) => <button type="button" key={id} className="au-radar-strategy-tab" aria-pressed={activeStrategy === id} onClick={() => setActiveStrategy(id)}><strong>{names[i]}</strong><span>{evidence[id].availability}</span></button>)}</div>
        {current && <section className="au-strategy">
          <div className="au-strategy-title"><h3>{names[strategyIds.indexOf(activeStrategy)]}</h3><Tag tone="neutral">Strategy observation</Tag></div>
          <div className="au-strategy-state">{current.availability}</div>
          {activeStrategy === "strat_01" && <div className="au-info-box au-stack">
            <strong className="au-small">{phase5 ? "Qualified M5 setup zone" : "M5 zone observation (legacy detector)"}</strong>
            <span className="au-small">M15 bias: {r.m15_bias} · {evidence.fvg_observation}</span>
            {r.strat_01.fvg_present && <span className="au-small">{r.strat_01.direction} · {number(r.strat_01.zone_low,5)} – {number(r.strat_01.zone_high,5)} · Midpoint {number((r.strat_01.zone_low+r.strat_01.zone_high)/2,5)}</span>}
            <span className="au-muted au-small">{phase5 ? "Entry requires a closed M1 midpoint touch, a later M1 confirmation, and a fresh bid/ask within midpoint tolerance. All execution gates must pass." : "Price location is observational, not a required retracement or confirmation."}</span>
          </div>}
          <LastDecision trace={current.decision} now={now} isFvg={phase5 && activeStrategy === "strat_01"} />
        </section>}
      </>}
      <p className="au-small au-muted">Observed: {formatUtc(new Date(r.observed_epoch*1000).toISOString())} · {Math.max(0,Math.floor(now/1000-r.observed_epoch))}s ago</p>
    </div>}
  </Panel>;
}

