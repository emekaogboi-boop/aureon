"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, Radio, MinusCircle } from "lucide-react";
import { validRadar as validateSnapshot, radarHints } from "@/src/lib/workspace-state.mjs";
import { secureFetch, profileQuery } from "@/src/lib/supabase";
import { Empty, Panel, Tag, number } from "@/src/components/ui";

interface SymbolRadarData {
  symbol: string; timestamp_utc: string; m15_bias: string; h1_bias: string; h4_bias: string;
  gates: { session_ok: boolean; spread_ok: boolean; news_ok: boolean };
  strat_01: { enabled: boolean; fvg_present: boolean; direction: string; zone_low: number; zone_high: number };
  strat_02: { enabled: boolean; active: boolean; direction: number; breakout_level: number; retest_touched: boolean };
  strat_03: { enabled: boolean; active: boolean; direction: number; zone_mid: number; m15_reacted: boolean };
}
function Criterion({ label, met, detail }: { label: string; met: boolean; detail: string }) {
  return <div className="au-criterion"><span>{met ? <CheckCircle2 size={15} className="au-positive" /> : <Clock3 size={15} className="au-subtle" />}{label}</span><strong className={met ? "au-positive" : "au-muted"}>{detail}</strong></div>;
}
function validRadar(value: unknown): value is SymbolRadarData {
  return validateSnapshot(value);
}
export default function LiveSetupRadarPanel({ profileId }: { profileId: string }) {
  const [symbols, setSymbols] = useState<Record<string, SymbolRadarData>>({});
  const [selected, setSelected] = useState("");
  const [state, setState] = useState("SYNCING");
  useEffect(() => {
    let active = true; let sequence = 0;
    setSymbols({}); setState("SYNCING");
    async function refresh() {
      const run = ++sequence;
      try {
        const data = await secureFetch("/api/setup-radar" + profileQuery(profileId));
        if (!active || run !== sequence) return;
        setSymbols(Object.fromEntries(Object.entries(data.symbols ?? {}).filter((entry): entry is [string, SymbolRadarData] => validRadar(entry[1]))));
        setState(data.status ?? "AWAITING_MT5_RADAR");
      } catch {
        if (active && run === sequence) { setSymbols({}); setState("RADAR_UNAVAILABLE"); }
      }
    }
    refresh(); const timer = setInterval(refresh, 10000);
    return () => { active = false; clearInterval(timer); };
  }, [profileId]);
  const keys = Object.keys(symbols);
  const key = keys.includes(selected) ? selected : keys[0] ?? "";
  const r = symbols[key];
  const hints = radarHints(r);
  const directional = (bias: string) => bias === "BULLISH" || bias === "BEARISH";
  const status = r ? "Recent M5 snapshot" : state === "SYNCING" ? "Syncing" : state === "RADAR_UNAVAILABLE" ? "Unavailable" : "Awaiting snapshot";
  return <Panel title="Live setup radar" description="Criteria reported by MT5 for the selected account. A detected setup is not an order authorization." icon={<Radio size={18} />} actions={<Tag tone={r ? "good" : state === "RADAR_UNAVAILABLE" ? "bad" : "neutral"} dot>{status}</Tag>}>
    {!r ? <Empty icon={<Radio />} title={status} description="The instrument checklist will populate when a fresh, account-verified MT5 radar snapshot arrives." /> : <div className="au-stack">
      <div className="au-tabs" aria-label="Radar instruments">{keys.map(symbol => <button key={symbol} className="au-tab" aria-pressed={symbol === key} onClick={() => setSelected(symbol)}>{symbol}</button>)}</div>
      <div className="au-grid-3">
        {[["Session", r.gates.session_ok, "Open", "Closed"], ["Spread", r.gates.spread_ok, "Within limit", "Blocked"], ["News", r.gates.news_ok, "Clear", "Locked"]].map(([label, ok, yes, no]) =>
          <div className="au-info-box au-row" style={{ justifyContent: "space-between" }} key={String(label)}><span className="au-muted au-small">{label}</span><Tag tone={ok ? "good" : "bad"}>{ok ? yes : no}</Tag></div>
        )}
      </div>
      <div className="au-grid-3">
        <section className="au-strategy"><div className="au-strategy-title"><h3>Liquidity + FVG</h3><Tag tone={r.strat_01.enabled ? "blue" : "neutral"}>{r.strat_01.enabled ? "Enabled" : "Off"}</Tag></div>
          <div className="au-strategy-state">{hints[0]}</div>
          <Criterion label="M15 bias" met={directional(r.m15_bias)} detail={r.m15_bias ?? "Unreported"} />
          <Criterion label="M5 FVG" met={r.strat_01.fvg_present} detail={r.strat_01.fvg_present ? r.strat_01.direction : "Not detected"} />
          <Criterion label="Zone" met={r.strat_01.fvg_present} detail={r.strat_01.fvg_present ? number(r.strat_01.zone_low, 5) + " – " + number(r.strat_01.zone_high, 5) : "—"} />
          <div className="au-criterion au-muted"><span><MinusCircle size={15} />M1 confirmation</span><strong>Not reported</strong></div>
        </section>
        <section className="au-strategy"><div className="au-strategy-title"><h3>Break &amp; retest</h3><Tag tone={r.strat_02.enabled ? "blue" : "neutral"}>{r.strat_02.enabled ? "Enabled" : "Off"}</Tag></div>
          <div className="au-strategy-state">{hints[1]}</div>
          <Criterion label="H1 bias" met={directional(r.h1_bias)} detail={r.h1_bias ?? "Unreported"} />
          <Criterion label="Structure break" met={r.strat_02.active} detail={r.strat_02.active ? number(r.strat_02.breakout_level, 5) : "Not detected"} />
          <Criterion label="Retest touch" met={r.strat_02.retest_touched} detail={r.strat_02.retest_touched ? "Touched" : "Waiting"} />
        </section>
        <section className="au-strategy"><div className="au-strategy-title"><h3>Breaker block</h3><Tag tone={r.strat_03.enabled ? "blue" : "neutral"}>{r.strat_03.enabled ? "Enabled" : "Off"}</Tag></div>
          <div className="au-strategy-state">{hints[2]}</div>
          <Criterion label="H4 bias" met={directional(r.h4_bias)} detail={r.h4_bias ?? "Unreported"} />
          <Criterion label="Breaker zone" met={r.strat_03.active} detail={r.strat_03.active ? number(r.strat_03.zone_mid, 5) : "Not detected"} />
          <Criterion label="M15 reaction" met={r.strat_03.m15_reacted} detail={r.strat_03.m15_reacted ? "Detected" : "Waiting"} />
        </section>
      </div>
      <p className="au-small au-muted">Snapshot: {r.timestamp_utc} UTC</p>
    </div>}
  </Panel>;
}
