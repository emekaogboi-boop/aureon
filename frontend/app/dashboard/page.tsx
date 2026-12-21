"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Radio, ArrowUpRight } from "lucide-react";
import { type StrategyControlRow, type TradeJournalRow, fetchBotTelemetry, updateStrategyEnabled, selectedProfileId } from "@/src/lib/supabase";
import StrategyControlsPanel from "@/src/components/StrategyControlsPanel";
import NewsAndInstrumentsPanel from "@/src/components/NewsAndInstrumentsPanel";
import { ErrorBanner, PageHeader, RefreshButton, Tag } from "@/src/components/ui";

export default function CommandCenterPage() {
  const [controls, setControls] = useState<StrategyControlRow[]>([]);
  const [trades, setTrades] = useState<TradeJournalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [label, setLabel] = useState("");
  const sequence = useRef(0);
  const profile = selectedProfileId();
  const refresh = useCallback(async () => {
    const run = ++sequence.current; setLoading(true);
    try {
      const data = await fetchBotTelemetry(profile);
      if (run !== sequence.current) return;
      setControls(data.controls); setTrades(data.trades); setLabel(data.account.label); setError("");
    } catch (e) {
      if (run !== sequence.current) return;
      setError(e instanceof Error ? e.message : "Telemetry unavailable"); setControls([]); setTrades([]);
    } finally { if (run === sequence.current) setLoading(false); }
  }, [profile]);
  useEffect(() => { refresh(); const timer = setInterval(refresh, 15000); return () => { ++sequence.current; clearInterval(timer); }; }, [refresh]);
  async function toggle(row: StrategyControlRow) {
    if (busyId || row.profile_id !== profile) return;
    setBusyId(row.strategy_id); setNotice(""); setError(""); ++sequence.current;
    try {
      await updateStrategyEnabled(row.strategy_id, !row.enabled, profile);
      setNotice("Strategy command saved for this account. Order readiness remains subject to the execution gate.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Strategy command not confirmed"); }
    finally { setBusyId(null); }
  }
  return <div className="au-page">
    <PageHeader title="Strategies & instruments" description={label ? "Selected account · " + label : "Selected account strategy commands"} actions={<>
      <Tag tone="blue">{controls.length ? controls.filter(c => c.enabled).length + " / " + controls.length + " enabled" : "Awaiting controls"}</Tag>
      <Link href="/bot" className="au-btn"><Radio size={15} />Radar <ArrowUpRight size={13} /></Link><RefreshButton loading={loading} action={refresh} />
    </>} />
    <ErrorBanner message={error} />
    {notice && <div role="status" className="au-notice">{notice}</div>}
    <StrategyControlsPanel controls={controls} trades={trades} busyId={busyId} onToggleStrategy={toggle} />
    <NewsAndInstrumentsPanel trades={trades} />
  </div>;
}
