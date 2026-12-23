// Deterministic, local analytics. No prompts/data are sent to an external model.
export const MIN_FVG_SAMPLE=20;
export const FVG="STRAT_01_LIQUIDITY_CHOCH_FVG";
export const finite=v=>v!==null && v!==undefined && v!=="" && Number.isFinite(Number(v));
export const verifiedClosed=rows=>rows.filter(r=>r.status==="CLOSED" && finite(r.pnl));
export function summarize(rows) {
  const closed=verifiedClosed(rows), withR=closed.filter(r=>finite(r.pnl_r)&&finite(r.initial_risk)&&Number(r.initial_risk)>0);
  const currencies=new Set(closed.map(r=>r.currency));
  const wins=closed.filter(r=>Number(r.pnl)>0).length, losses=closed.filter(r=>Number(r.pnl)<0).length;
  const net=closed.length && currencies.size===1?closed.reduce((a,r)=>a+Number(r.pnl),0):null;
  return {closed:closed.length,wins,losses,flat:closed.length-wins-losses,
    winRate:closed.length?wins/closed.length*100:null,net,currency:currencies.size===1?[...currencies][0]:null,
    rCount:withR.length,meanR:closed.length&&withR.length===closed.length?withR.reduce((a,r)=>a+Number(r.pnl_r),0)/closed.length:null};
}
function session(r) {
  const h=new Date(r.opened_at_utc).getUTCHours();
  return !Number.isFinite(h)?"Unknown":h<7?"00–07 UTC":h<12?"07–12 UTC":h<17?"12–17 UTC":"17–24 UTC";
}
function gapBand(r) {
  const entries=r.facts?.entry_evidence;
  if (!Array.isArray(entries)||entries.length!==1) return "Unknown";
  const f=entries[0]?.fvg;
  if (!f || ![f.low,f.high,f.atr].every(finite) || Number(f.atr)<=0 || Number(f.high)<=Number(f.low)) return "Unknown";
  const size=(Number(f.high)-Number(f.low))/Number(f.atr);
  return size<.25?"<0.25 ATR":size<.5?"0.25–0.5 ATR":"≥0.5 ATR";
}
export function groupSetups(rows,mode="instrument") {
  const groups=new Map();
  for (const r of verifiedClosed(rows).filter(r=>r.strategy_id===FVG)) {
    const key=[r.symbol,r.direction??"Unknown",r.revision??"UNKNOWN",...(mode==="session"?[session(r)]:mode==="gap"?[gapBand(r)]:[])].join(" · ");
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(r);
  }
  return [...groups.entries()].map(([name,items])=>({name,...summarize(items),
    eligible:items.length>=MIN_FVG_SAMPLE && items.every(r=>r.revision==="FVG_V3" && finite(r.pnl_r) && finite(r.initial_risk) && Number(r.initial_risk)>0) &&
      !(mode==="gap"&&name.endsWith("Unknown")) && !(mode==="session"&&name.endsWith("Unknown"))}))
    .sort((a,b)=>a.name.localeCompare(b.name));
}
const fmt=v=>finite(v)?Number(v).toFixed(2):"unavailable";
export function explainTrade(r) {
  if (!r || r.status==="INCOMPLETE") return ["The broker position does not reconcile; no outcome or causal explanation is asserted.",r?.facts?.issue??"No verified record."];
  const s=r.facts??{}, reasons=Array.isArray(s.exit_reasons)&&s.exit_reasons.length?s.exit_reasons.join(", "):"No broker exit reason recorded";
  const outcome=r.status==="OPEN"?"Open — outcome not final":Number(r.pnl)>0?"Win":Number(r.pnl)<0?"Loss":"Breakeven";
  const result=[outcome+". Realized net: "+fmt(r.pnl)+" "+r.currency+". "+(r.status==="OPEN"?"Partial realizations and linked costs only. ":"")+"Broker exit evidence: "+reasons+".",
    "Gross "+fmt(s.profit)+", commission "+fmt(s.commission)+", swap "+fmt(s.swap)+", fees "+fmt(s.fee)+" "+r.currency+".",
    r.status==="OPEN"?"Floating P&L (separate): "+fmt(s.floating_pnl)+" "+r.currency+".":finite(r.pnl_r)?"Net R: "+fmt(r.pnl_r)+"R, based on captured fill-time stop-risk estimate.":"R unavailable — original fill-time risk was not fully captured."]; 
  const evidence=Array.isArray(s.entry_evidence)?s.entry_evidence:[];
  if(evidence.length) {
    const e=evidence[0], criteria=Array.isArray(e.trace?.criteria)?e.trace.criteria:[];
    result.push("Matched entry evidence: "+r.revision+"; "+evidence.length+" captured entry fill(s). Recorded checks: "+criteria.filter(x=>x.state==="PASS").map(x=>x.label).join(", ")+".");
    if (e.fvg && finite(e.fvg.low) && finite(e.fvg.high)) result.push("Recorded M5 fair value gap: "+e.fvg.low+"–"+e.fvg.high+"; midpoint "+e.fvg.midpoint+".");
  } else result.push("No exact fill-linked setup trace exists for this record; entry conditions cannot be reconstructed reliably.");
  if (r.status==="CLOSED") {
    if (finite(s.profit) && Number(s.profit)>0 && Number(r.pnl)<=0) result.push("Review finding: linked trading costs erased the positive gross result. Review spread and fee burden before drawing a setup conclusion.");
    if (s.exit_reasons?.includes("Take profit")) result.push("Review hypothesis: the broker recorded a target exit, consistent with price reaching a profit objective. The setup checklist alone cannot establish why price moved.");
    if (s.exit_reasons?.includes("Stop loss")) result.push("Review hypothesis: a protective stop was triggered. Review post-entry excursion, entry location and possible gap invalidation; the broker reason does not distinguish these causes.");
    if (s.exit_reasons?.includes("Stop out")) result.push("Review finding: the broker classified an exit as stop out. Review account/margin exposure; do not attribute this automatically to the signal.");
    if (s.exit_reasons?.some(x=>["Expert advisor","Desktop terminal","Mobile terminal","Web terminal"].includes(x))) result.push("Review focus: an advisor or terminal exit is recorded. A specific news, breakeven or discretionary cause requires a matched exit event; none is inferred.");
  }
  result.push("Review hypothesis and facts are separate: a broker exit reason or passed checklist does not prove what caused the outcome.");
  return result;
}
const FORWARD_STRATEGIES = [
  [FVG,"Liquidity + FVG","FVG_V3"],
  ["STRAT_02_BREAK_RETEST","Break & retest","BREAK_RETEST_V2"],
  ["STRAT_03_BREAKER_BLOCK","Breaker block","BREAKER_BLOCK_V2"]
];
export function compareForwardCohorts(rows) {
  const closed=verifiedClosed(rows);
  const groups=[];
  for(const symbol of ["XAUUSDm","BTCUSDm","EURUSDm","USTECm"]) {
    for(const [id,label,revision] of FORWARD_STRATEGIES) {
      const selected=closed.filter(r=>r.symbol===symbol&&r.strategy_id===id&&r.revision===revision);
      const stats=summarize(selected);
      groups.push({name:symbol+" · "+label,...stats,eligible:stats.closed>=20&&stats.rCount===stats.closed});
    }
  }
  return groups;
}
export function answerJournal(question,rows,complete) {
  const q=String(question??"").trim().toLowerCase();
  const summary=summarize(rows);
  if (!q) return {title:"Ask about your journal",lines:["Choose a suggested question or type your own."],groups:[]};
  if (/compare|perform|best|worst/.test(q) && /strategies|strategy|pairs|instruments/.test(q) && !q.includes("fvg")) {
    const groups=compareForwardCohorts(rows);
    return {title:"Strategy × instrument performance",lines:[
      complete?"Compare verified closed outcomes, net P&L after linked costs, and mean R.":"History is incomplete, stale or unavailable; visible data cannot establish relative performance.",
      "All 12 approved combinations are listed. Zero trades means no verified closes, not a losing strategy. Only matching strategy revisions are included.",
      "20 verified closes with original risk evidence is a minimum review threshold, not proof of robustness. One shared position slot, session restrictions and setup frequency affect sampling."
    ],groups};
  }
  if (q.includes("fvg") && /best|perform|compare|setup|session|gap/.test(q)) {
    const mode=/session|time of day/.test(q)?"session":/gap size|atr/.test(q)?"gap":"instrument";
    const groups=groupSetups(rows,mode);
    const eligible=groups.filter(g=>g.eligible && finite(g.meanR)).sort((a,b)=>b.meanR-a.meanR);
    const top=complete&&eligible.length>=2?eligible[0]:null;
    const tied=top?eligible.filter(g=>Math.abs(g.meanR-top.meanR)<1e-9):[];
    return {title:"FVG setup performance",lines:[
      top?(tied.length>1?"Highest observed mean R is tied among "+tied.map(g=>g.name).join("; ")+".":"Highest observed mean R among eligible cohorts: "+top.name+" ("+fmt(top.meanR)+"R; "+top.closed+" closed positions)."):
      !complete?"No reliable ranking: the broker history is stale, incomplete, truncated or not yet synchronized.":"Not enough comparable evidence to name a best setup. At least two FVG v3 cohorts must each have 20 closed positions and complete original-risk evidence.",
      "Groups use the selected account, date range and instrument/strategy filters; outcome filters are excluded to avoid selection bias. Unknown revisions are shown but never ranked.",
      "Rankings are descriptive demo history, not causal conclusions or predictions. Linked fees are included; account-wide unallocated charges are excluded."
    ],groups};
  }
  if (/last|latest|recent|why/.test(q) && /trade|win|loss|lose|lost/.test(q)) {
    const eligible=verifiedClosed(rows).filter(r=>/loss|lose|lost/.test(q)?Number(r.pnl)<0:/win|won/.test(q)?Number(r.pnl)>0:true)
      .sort((a,b)=>Date.parse(b.closed_at_utc)-Date.parse(a.closed_at_utc));
    return {title:eligible.length?"Latest matching closed position · "+eligible[0].symbol:"No matching closed position",lines:eligible.length?explainTrade(eligible[0]):["There is no verified closed position matching this question in the selected scope."],groups:[]};
  }
  if (/loss|exit|stop|cost|fee|reason/.test(q)) {
    const loss=verifiedClosed(rows).filter(r=>Number(r.pnl)<0), counts=new Map();
    for(const r of loss) for(const why of new Set(r.facts?.exit_reasons??["Unknown"])) counts.set(why,(counts.get(why)??0)+1);
    return {title:"Loss and exit review",lines:[loss.length+" verified losing positions in this scope.",
      ...[...counts].map(([reason,count])=>reason+": "+count+" losing position(s)."),
      "Positions may have multiple exit reasons. These counts describe recorded broker outcomes, not causal attribution."],groups:[]};
  }
  if (/summary|win rate|profit|performance|result|how did/.test(q)) return {title:"Journal summary",lines:[
    summary.closed+" verified closed positions: "+summary.wins+" wins, "+summary.losses+" losses, "+summary.flat+" breakeven.",
    "Net realized P&L: "+fmt(summary.net)+(summary.currency?" "+summary.currency:"")+". Win rate: "+fmt(summary.winRate)+(summary.winRate===null?"":"%")+".",
    "Original risk evidence: "+summary.rCount+"/"+summary.closed+". "+(complete?"Broker scan complete within the bounded history.":"Coverage is incomplete or stale; visible records are descriptive only.")],groups:[]};
  return {title:"Question not supported yet",lines:["I can compare FVG setups, sessions or gap sizes; explain the latest win/loss; review losses and fees; or summarize verified history. I will not invent an answer outside the recorded evidence."],groups:[]};
}
