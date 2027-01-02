"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Activity, BookOpen, TrendingUp, Layers, Target, ChevronDown, MessageSquare, ArrowUp, ShieldCheck } from "lucide-react";
import { profileQuery, secureFetch, selectedProfileId, type TradeJournalRow } from "@/src/lib/supabase";
import type { JournalData } from "@/src/lib/journal-types";
import { answerJournal, explainTrade, summarize } from "@/src/lib/journal-insights.mjs";
import CollapsiblePanel from "@/src/components/CollapsiblePanel";
import { Empty, ErrorBanner, Metric, PageHeader, Panel, RefreshButton, Tag, number, signed, resultClass, resultTone, strategyName, formatUtc } from "@/src/components/ui";

const suggestions=["Compare all strategies and pairs","Which FVG setups perform best?","Compare FVG sessions","Compare FVG gap sizes","Why did the latest win happen?","Why did the latest loss happen?","Review losses and exit reasons","Summarize my journal"];
export default function JournalPage() {
  const [archive,setArchive]=useState<{profile:string;rows:TradeJournalRow[]}|null>(null);
  const [archiveError,setArchiveError]=useState("");
  const [data,setData]=useState<JournalData|null>(null);
  const [days,setDays]=useState(30);
  const [symbol,setSymbol]=useState("ALL");
  const [outcome,setOutcome]=useState("ALL");
  const [strategy,setStrategy]=useState("ALL");
  const [selected,setSelected]=useState<string|null>(null);
  const [query,setQuery]=useState("");
  const [question,setQuestion]=useState(suggestions[0]);
  const [answerOpen,setAnswerOpen]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const seq=useRef(0);
  const profile=selectedProfileId();
  const refresh=useCallback(async()=>{
    const run=++seq.current;
    setLoading(true);
    try {
      const result:JournalData=await secureFetch("/api/journal"+profileQuery(profile)+"&days="+days);
      if(run===seq.current){setData(result);setError("");}
    } catch(e) {
      if(run===seq.current){setData(null);setError(e instanceof Error?e.message:"Journal unavailable");}
    } finally {if(run===seq.current)setLoading(false);}
  },[profile,days]);
  useEffect(()=>{
    setData(null);setSelected(null);refresh();
    const timer=setInterval(refresh,30000);
    return()=>{++seq.current;clearInterval(timer);};
  },[refresh]);
  const current=data?.account.id===profile&&data?.days===days?data:null;
  const rows=current?.rows??[];
  const symbols=[...new Set(rows.map(r=>r.symbol))].sort();
  const strategies=[...new Set(rows.map(r=>r.strategy_id))].sort();
  const scope=rows.filter(r=>(symbol==="ALL"||r.symbol===symbol)&&(strategy==="ALL"||r.strategy_id===strategy));
  const filtered=scope.filter(r=>outcome==="ALL"||r.status===outcome||
    (r.status==="CLOSED"&&(outcome==="WIN"?Number(r.pnl)>0:outcome==="LOSS"?Number(r.pnl)<0:outcome==="FLAT"&&Number(r.pnl)===0)));
  const totals=summarize(scope);
  const detail=filtered.find(r=>r.position_id===selected);
  const answer=answerJournal(question,scope,current?.complete===true);
  const sync=current?.sync;
  const loadArchive=async()=>{
    if(archive?.profile===profile){setArchive(null);return;}
    setArchiveError("");
    try {const r=await secureFetch("/api/journal"+profileQuery(profile)+"&archive=1");setArchive({profile,rows:r.rows});}
    catch(e){setArchiveError(e instanceof Error?e.message:"Archive unavailable");}
  };
  const ask=(q:string)=>{if(q.trim()){setQuestion(q.trim().slice(0,240));setQuery("");setAnswerOpen(true);}};
  return <div className="au-page">
    <PageHeader title="Trading journal" description="Broker-reconciled performance, trade evidence and setup insights." actions={<>
      <Link className="au-btn" href="/autopsy"><Activity size={16}/>Decision log</Link><RefreshButton action={refresh} loading={loading}/>
    </>}/>
    <ErrorBanner message={error ? error+" · Verified journal needs the Phase 6 staging migration and bridge." : ""}/>
    <div className="au-journal-context">
      <div className="au-row"><ShieldCheck size={19}/><div><strong>{current?.account.label??"Selected account"}</strong><p className="au-small au-muted">{current?.account.category?.replaceAll("_"," ")??"Account-scoped"} · Account-scoped journal</p></div></div>
      <div className="au-row au-journal-period" aria-label="Journal period">{[7,30,90].map(d=><button key={d} type="button" aria-pressed={days===d} className={"au-btn"+(days===d?" au-journal-active":"")} onClick={()=>setDays(d)}>{d}d</button>)}</div>
      <div><Tag tone={current?.complete?"good":"neutral"} dot>{current?.complete?"Broker history synced":sync?.status==="PARTIAL"?"Reconciling history":sync?.status==="ERROR"?"Sync error":loading?"Loading":"Awaiting verified sync"}</Tag><p className="au-small au-muted">{sync?.history_through_utc?formatUtc(sync.history_through_utc):"No verified scan yet"}</p></div>
    </div>
    {current&&!current.complete&&<div className="au-info-box au-small">{current.truncated?"Results exceed the 500-position display limit.":sync?.message??"No verified journal sync available for this account."} Rankings are withheld until coverage is complete and fresh.</div>}
    <div className="au-toolbar au-journal-filters">
      <label className="au-field">Instrument<select className="au-input" value={symbol} onChange={e=>{setSymbol(e.target.value);setSelected(null);}}><option value="ALL">All instruments</option>{symbols.map(s=><option key={s}>{s}</option>)}</select></label>
      <label className="au-field">Strategy<select className="au-input" value={strategy} onChange={e=>{setStrategy(e.target.value);setSelected(null);}}><option value="ALL">All strategies</option>{strategies.map(s=><option key={s} value={s}>{strategyName(s)}</option>)}</select></label>
      <button className="au-btn" onClick={()=>{setSymbol("ALL");setStrategy("ALL");setOutcome("ALL");setSelected(null);}}>Reset filters</button>
    </div>
    <div className="au-grid-4">
      <Metric label="Verified closed" value={current?number(totals.closed,0):"—"} detail={totals.wins+" wins · "+totals.losses+" losses"} icon={<Layers size={17}/>}/>
      <Metric label="Win rate" value={totals.winRate===null?"—":number(totals.winRate,1)+"%"} detail="All verified closed positions" icon={<Target size={17}/>}/>
      <Metric label="Net realized P&L" value={totals.net===null?"—":signed(totals.net)+" "+totals.currency} tone={resultTone(totals.net)} detail="Includes linked commission, swaps & fees" icon={<TrendingUp size={17}/>}/>
      <Metric label="Mean net R" value={totals.meanR===null?"—":signed(totals.meanR)+"R"} tone={resultTone(totals.meanR)} detail={totals.rCount+"/"+totals.closed+" original-risk records"}/>
    </div>
    <Panel className="au-journal-assistant" title="Ask your journal" description="Private, evidence-based analysis of this account. No external AI subscription." icon={<MessageSquare size={19}/>} actions={<Tag tone="blue">Local analysis</Tag>}>
      <form className="au-journal-ask" onSubmit={e=>{e.preventDefault();ask(query);}}><input value={query} className="au-input" maxLength={240} onChange={e=>setQuery(e.target.value)} placeholder="Ask about setups, wins, losses or costs…" aria-label="Journal question"/><button className="au-btn au-journal-send" type="submit" disabled={!query.trim()} aria-label="Ask journal"><ArrowUp size={18}/>Ask</button></form>
      <details className="au-settings-disclosure au-journal-suggestions"><summary>Suggested questions</summary>
      <div className="au-journal-prompts">{suggestions.map(q=><button type="button" className={"au-btn"+(question===q?" au-journal-active":"")} key={q} onClick={()=>ask(q)}>{q}</button>)}</div></details>
      <CollapsiblePanel nested className="au-journal-answer" title={question} description={answer.title} open={answerOpen} onOpenChange={setAnswerOpen}>
        <div className="au-journal-response" aria-live="polite">
        {answer.lines.map((line,i)=><p key={i}>{line}</p>)}
        {answer.groups.length>0&&<div className="au-table-wrap"><table className="au-table"><thead><tr><th>Setup cohort</th><th>Closed</th><th>Win rate</th><th>Net P&L</th><th>Mean R</th><th>Risk evidence</th></tr></thead><tbody>
          {answer.groups.map(g=><tr key={g.name}><td>{g.name}</td><td>{g.closed}</td><td>{g.winRate===null?"—":number(g.winRate,1)+"%"}</td><td className={resultClass(g.net)}>{g.net===null?"—":signed(g.net)+" "+g.currency}</td><td className={resultClass(g.meanR)}>{g.meanR===null?"—":signed(g.meanR)+"R"}</td><td><Tag tone={g.eligible?"good":"neutral"}>{g.rCount}/{g.closed}{g.eligible?" · eligible":""}</Tag></td></tr>)}
        </tbody></table></div>}
        </div>
      </CollapsiblePanel>

    </Panel>
    <CollapsiblePanel title="Position history" icon={<BookOpen size={17}/>} description="One row per broker position; partial exits remain open." actions={<Tag tone="blue">{filtered.length} positions</Tag>}>
      <label className="au-field au-journal-outcome">Outcome<select value={outcome} className="au-input" onChange={e=>{setOutcome(e.target.value);setSelected(null);}}>{["ALL","OPEN","CLOSED","WIN","LOSS","FLAT","INCOMPLETE"].map(o=><option key={o} value={o}>{o==="ALL"?"All outcomes":o==="FLAT"?"Breakeven":o[0]+o.slice(1).toLowerCase()}</option>)}</select></label>
      {filtered.length===0?<Empty title={loading?"Loading journal":"No verified positions match"} description="Broker records appear after the isolated demo bridge and journal migration are active. No sample trades are invented."/>:
      <div className="au-table-wrap au-record-list" role="region" tabIndex={0} aria-label="Position history"><table className="au-table"><thead><tr><th>Opened UTC</th><th>Instrument</th><th>Strategy</th><th>Status</th><th>Realized net</th><th>Net R</th><th>Evidence</th></tr></thead><tbody>{filtered.map(r=><tr key={r.position_id}>
        <td className="au-small au-mono">{formatUtc(r.opened_at_utc)}</td><td><strong>{r.symbol}</strong><div className="au-small au-muted">{r.direction??"Unknown"}</div></td><td>{strategyName(r.strategy_id)}<div className="au-small au-muted">{r.revision}</div></td>
        <td><Tag tone={r.status==="INCOMPLETE"?"bad":r.status==="OPEN"?"blue":resultTone(r.pnl)}>{r.status==="CLOSED"?(Number(r.pnl)>0?"Win":Number(r.pnl)<0?"Loss":"Breakeven"):r.status}</Tag></td>
        <td className={resultClass(r.pnl)}>{signed(r.pnl)} {r.pnl!==null?r.currency:""}</td><td className={resultClass(r.pnl_r)}>{r.pnl_r===null?"—":signed(r.pnl_r)+"R"}</td><td><button className="au-btn" aria-expanded={selected===r.position_id} onClick={()=>setSelected(selected===r.position_id?null:r.position_id)}>Review <ChevronDown size={14}/></button></td>
      </tr>)}</tbody></table></div>}
      {detail&&<section className="au-info-box au-stack au-journal-detail"><div className="au-row" style={{justifyContent:"space-between"}}><h3>{detail.symbol} · {strategyName(detail.strategy_id)}</h3><button className="au-btn" onClick={()=>setSelected(null)}>Close</button></div>
        <dl className="au-grid-3"><div><dt>Position ID</dt><dd>{detail.position_id}</dd></div><div><dt>Entry (weighted)</dt><dd>{number(detail.entry_price,5)}</dd></div><div><dt>Exit (weighted)</dt><dd>{number(detail.exit_price,5)}</dd></div><div><dt>Entered / remaining lots</dt><dd>{number(detail.lots,3)} / {number(detail.remaining_lots,3)}</dd></div><div><dt>Initial stop risk estimate</dt><dd>{number(detail.initial_risk)} {detail.currency}</dd></div><div><dt>Closed UTC</dt><dd>{formatUtc(detail.closed_at_utc)}</dd></div></dl>
        <h3>Outcome review</h3>{explainTrade(detail).map((line,i)=><p key={i}>{line}</p>)}
        {(detail.facts.entry_evidence??[]).map(e=><div key={e.deal_id} className="au-journal-trace"><strong>Recorded entry · Deal {e.deal_id}</strong><p className="au-small au-muted">Filled {number(e.filled_price,5)} · Stop {number(e.stop,5)} · Target {number(e.take_profit,5)}</p>{(e.trace?.criteria??[]).map((c,i)=><div className="au-journal-criterion" key={c.id+i}><Tag tone={c.state==="PASS"?"good":c.state==="BLOCKED"?"bad":"neutral"}>{c.state}</Tag><div><strong>{c.label}</strong><p className="au-small au-muted">{c.detail}</p></div></div>)}</div>)}
        {!!detail.facts.fills?.length&&<><h3>Broker fills {detail.facts.fills_truncated?"(first 100)":""}</h3><div className="au-table-wrap"><table className="au-table"><thead><tr><th>Deal</th><th>Type</th><th>Time UTC</th><th>Lots</th><th>Price</th><th>Reason</th></tr></thead><tbody>{detail.facts.fills.map(f=><tr key={f.deal_id}><td>{f.deal_id}</td><td>{f.entry===0?"Entry":"Exit"}</td><td>{formatUtc(f.time_utc)}</td><td>{number(f.volume,3)}</td><td>{number(f.price,5)}</td><td>{f.reason}</td></tr>)}</tbody></table></div></>}
      </section>}
    </CollapsiblePanel>
    <Panel title="Legacy trade archive" description="Original records retained for reference only. Historical R and partial-close estimates are not used in analysis." actions={<button className="au-btn" onClick={loadArchive} aria-expanded={archive?.profile===profile}>{archive?.profile===profile?"Hide archive":"View archive"}</button>}>
      <ErrorBanner message={archiveError}/>
      {archive?.profile===profile&&(archive.rows.length?<div className="au-table-wrap"><table className="au-table"><thead><tr><th>Opened UTC</th><th>Instrument</th><th>Strategy</th><th>Recorded status</th><th>Legacy P&L</th></tr></thead><tbody>{archive.rows.map(r=><tr key={r.id}><td>{formatUtc(r.opened_at_utc)}</td><td>{r.symbol}</td><td>{strategyName(r.strategy_id)}</td><td>{r.status}</td><td>{signed(r.pnl)}</td></tr>)}</tbody></table></div>:<Empty title="No archived records"/>)}
    </Panel>
  </div>;
}
