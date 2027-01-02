"use client";
import {useEffect,useState} from "react";
import {CalendarDays,ChevronLeft,ChevronRight} from "lucide-react";
import Link from "next/link";
import {secureFetch,profileQuery} from "@/src/lib/supabase";
import type {JournalRow,JournalData} from "@/src/lib/journal-types";
import {calendarWeeks,calendarTotal,shiftMonth} from "@/src/lib/trade-calendar.mjs";
import {Panel,Tag,ErrorBanner,signed,resultClass,formatUtc,strategyName} from "@/src/components/ui";

type History=Omit<JournalData,"days">&{month:string};
const names=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
export default function TradeCalendar({profileId}:{profileId:string}){
 const current=new Date().toISOString().slice(0,7);
 const [month,setMonth]=useState(current),[selected,setSelected]=useState<string|null>(null),[data,setData]=useState<History|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 useEffect(()=>{
   let canceled=false,seq=0;
   setData(null);setSelected(null);setLoading(true);
   async function load(){
     const run=++seq;
     try {
       const result:History=await secureFetch("/api/journal"+profileQuery(profileId)+"&month="+month);
       if(canceled||run!==seq)return;
       if(result.account.id!==profileId||result.month!==month)throw new Error("Calendar account or month did not match.");
       setData(result);setError("");
     }catch(e){if(!canceled&&run===seq){setData(null);setError(e instanceof Error?e.message:"Trade history unavailable");}}
     finally{if(!canceled&&run===seq)setLoading(false);}
   }
   void load();const timer=setInterval(load,30000);
   return()=>{canceled=true;clearInterval(timer)};
 },[profileId,month]);
 const scoped=data?.account.id===profileId&&data.month===month?data:null;
 const weeks=calendarWeeks(month,scoped?.rows??[]);
 const total=calendarTotal(weeks.flatMap(w=>w.days.flatMap(d=>d?.rows??[])));
 const chosen=weeks.flatMap(w=>w.days).find(d=>d?.key===selected);
 const title=new Date(month+"-01T00:00:00Z").toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"});
 const fmt=(v:number|null,c:string|null)=>v===null?"—":signed(v)+(c?" "+c:"");
 return <Panel title="Trade calendar" icon={<CalendarDays size={18}/>} description="Net results by final close date · UTC · account currency" actions={<Link href="/journal" className="au-btn">View journal</Link>}>
   <div className="au-calendar-toolbar">
     <div className="au-calendar-month"><button className="au-btn au-icon-btn" aria-label="Previous month" disabled={month==="2000-01"} onClick={()=>setMonth(shiftMonth(month,-1))}><ChevronLeft size={18}/></button><h3>{title}</h3><button className="au-btn au-icon-btn" aria-label="Next month" disabled={month>=current} onClick={()=>setMonth(shiftMonth(month,1))}><ChevronRight size={18}/></button></div>
     <div className="au-calendar-total"><span className="au-small au-muted">{scoped?.complete?"Month net":"Recorded month net"}</span><strong className={resultClass(total.net)}>{fmt(total.net,total.currency)}</strong><span className="au-small au-muted">{total.count} closes · {total.wins} W / {total.losses} L</span></div>
   </div>
   <ErrorBanner message={error}/>
   <div className="au-calendar-status"><Tag tone={scoped?.complete?"good":"neutral"} dot>{loading?"Loading history":scoped?.complete?"History synced":scoped?.truncated?"Partial · 500-record limit":"Coverage not verified"}</Tag>
     {!scoped?.complete&&<span className="au-muted au-small">Recorded results only. Blank days do not establish that no trades occurred.</span>}
   </div>
   <div className="au-calendar-scroll">
     <div className="au-calendar-grid" role="group" aria-label={title+" trade results"}>
       {names.map(name=><div className="au-calendar-dayname" key={name}>{name}</div>)}<div className="au-calendar-dayname au-calendar-weekname">Week net</div>
       {weeks.map((w,i)=><div className="au-calendar-week" key={i}>
         {w.days.map((d,j)=>!d?<div className="au-calendar-empty" key={j}/>:<button type="button" key={d.key} aria-pressed={selected===d.key} aria-label={d.key+", "+d.count+" closed positions, "+fmt(d.net,d.currency)} className={"au-calendar-day "+(d.net===null?"":d.net>0?"au-calendar-win":d.net<0?"au-calendar-loss":"au-calendar-flat")} onClick={()=>setSelected(d.key)}>
           <span className="au-calendar-date">{d.day}</span>{d.count>0?<><strong>{fmt(d.net,d.currency)}</strong><small>{d.wins} W · {d.losses} L</small><small>{d.count} {d.count===1?"trade":"trades"}</small></>:<span className="au-calendar-no-trades">{scoped?.complete&&d.key<=new Date().toISOString().slice(0,10)?"No closes":"—"}</span>}
         </button>)}
         <div className={"au-calendar-week-total "+resultClass(w.net)}><span className="au-muted au-small">Week {i+1}</span><strong>{fmt(w.net,w.currency)}</strong><small className="au-muted">{w.count} closes</small></div>
       </div>)}
     </div>
   </div>
   {chosen&&<section className="au-calendar-detail au-stack"><div className="au-settings-heading"><h3>{chosen.key} · {chosen.count} closed positions</h3><button className="au-btn" onClick={()=>setSelected(null)}>Close</button></div>
      {chosen.rows.length===0?<p className="au-small au-muted">{scoped?.complete?"No recorded closed positions.":"No verified close records available for that day."}</p>:<div className="au-table-wrap"><table className="au-table"><thead><tr><th>Closed UTC</th><th>Instrument</th><th>Strategy</th><th>Net P&amp;L</th></tr></thead><tbody>{chosen.rows.map((r:JournalRow)=><tr key={r.position_id}><td>{formatUtc(r.closed_at_utc)}</td><td>{r.symbol} <span className="au-muted">{r.direction}</span></td><td>{strategyName(r.strategy_id)}</td><td className={resultClass(r.pnl)}>{signed(r.pnl)} {r.currency}</td></tr>)}</tbody></table></div>}
   </section>}
   <p className="au-small au-muted au-calendar-foot">Includes linked costs on closed positions. Positions held across days are counted on their final closing date; open trades and unallocated cash movements are excluded.</p>
 </Panel>
}
