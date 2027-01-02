"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Radio, Settings2 } from "lucide-react";
import { type TradeJournalRow, fetchBotTelemetry, selectedProfileId, profileQuery, secureFetch } from "@/src/lib/supabase";
import { markets, strategyKeys, validateMarketRules, type MarketRules } from "@/src/lib/strategy-settings";
import NewsAndInstrumentsPanel from "@/src/components/NewsAndInstrumentsPanel";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import { Empty, ErrorBanner, PageHeader, Panel, RefreshButton, Tag } from "@/src/components/ui";

const labels={fvg:"Fair value gap",break_retest:"Break & retest",orb:"Opening range breakout",breaker:"Breaker block"};

export default function CommandCenterPage() {
  const [rules,setRules]=useState<MarketRules|null>(null);
  const [trades,setTrades]=useState<TradeJournalRow[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [label,setLabel]=useState("");
  const sequence=useRef(0);
  const profile=selectedProfileId();
  const refresh=useCallback(async()=>{
    const run=++sequence.current; setLoading(true);
    try {
      const [data,runtime]=await Promise.all([fetchBotTelemetry(profile),secureFetch("/api/runtime-v3"+profileQuery(profile))]);
      if(run!==sequence.current)return;
      const saved=runtime.runtime?.config?.market_rules;
      setRules(validateMarketRules(saved)?saved:null);
      setTrades(data.trades);setLabel(data.account.label);setError("");
    } catch(e) {
      if(run!==sequence.current)return;
      setRules(null);setTrades([]);setError(e instanceof Error?e.message:"Settings unavailable");
    } finally {if(run===sequence.current)setLoading(false);}
  },[profile]);
  useEffect(()=>{refresh();const timer=setInterval(refresh,15000);return()=>{++sequence.current;clearInterval(timer);};},[refresh]);
  const enabled=rules?markets.reduce((n,m)=>n+strategyKeys.filter(s=>rules[m][s].enabled).length,0):null;
  return <div className="au-page">
    <PageHeader title="Strategies & instruments" description={label?"Selected account · "+label:"Selected account market rules"} actions={<>
      <Tag tone="blue">{enabled!==null?enabled+" enabled rules":"Settings not saved"}</Tag>
      <Link href="/settings" className="au-btn au-btn-primary"><Settings2 size={15}/>Edit execution settings</Link>
      <Link href="/bot" className="au-btn"><Radio size={15}/>Radar <ArrowUpRight size={13}/></Link>
      <RefreshButton loading={loading} action={refresh}/>
    </>}/>
    <ErrorBanner message={error}/>
    {rules?<div className="au-grid-2">{markets.map(m=><CollapsiblePanel key={m} title={m} actions={<Tag tone="blue">{strategyKeys.filter(s=>rules[m][s].enabled).length} enabled</Tag>}>
      <dl className="au-detail-list">{strategyKeys.map(s=><div key={s} className="au-detail-row"><dt>{labels[s]}</dt><dd><Tag tone={rules[m][s].enabled?"good":"neutral"}>{rules[m][s].enabled?"Enabled":"Off"}</Tag></dd></div>)}</dl>
    </CollapsiblePanel>)}</div>:<Panel title="Market rules"><Empty title={loading?"Loading settings":"No saved market rules"} description="Save the account’s execution settings before enabling trading."/><Link href="/settings" className="au-btn">Open execution settings</Link></Panel>}
    <NewsAndInstrumentsPanel trades={trades}/>
  </div>;
}
