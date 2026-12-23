import {test} from "node:test";
import assert from "node:assert/strict";
import {FVG,answerJournal,summarize,explainTrade,groupSetups} from "../src/lib/journal-insights.mjs";
const trade=(extra={})=>({status:"CLOSED",pnl:20,pnl_r:1,initial_risk:20,currency:"USD",symbol:"XAUUSD",direction:"LONG",strategy_id:FVG,revision:"FVG_V3",opened_at_utc:"2026-12-01T08:00:00Z",closed_at_utc:"2026-12-01T08:20:00Z",facts:{profit:22,commission:-2,swap:0,fee:0,exit_reasons:["Take profit"]},...extra});
const batch=(n,extra)=>Array.from({length:n},()=>trade(extra));
const question="Which FVG setups perform best?";
test("insufficient sample never claims best setup",()=>{
 const a=answerJournal(question,batch(19),true);
 assert.match(a.lines[0],/Not enough/);
 assert.equal(a.groups[0].eligible,false);
});
test("compare by mean R only with two eligible cohorts and complete history",()=>{
 const rows=[...batch(20,{}),...batch(20,{symbol:"BTCUSD",pnl_r:1.5,pnl:30})];
 const a=answerJournal(question,rows,true);
 assert.match(a.lines[0],/BTCUSD/);
 assert.match(a.lines[0],/1.50R/);
 assert.match(answerJournal(question,rows,false).lines[0],/No reliable ranking/);
});
test("unknown revisions or original risk cannot rank",()=>{
 const rows=[...batch(30,{revision:"UNKNOWN"}),...batch(20,{symbol:"BTCUSD",pnl_r:null,initial_risk:null})];
 assert.ok(groupSetups(rows).every(g=>!g.eligible));
 assert.match(answerJournal(question,rows,true).lines[0],/Not enough/);
});
test("open and incomplete outcomes are excluded from results",()=>{
 const s=summarize([trade(),trade({pnl:-2,pnl_r:-.1}),trade({status:"OPEN",pnl:1000}),trade({status:"INCOMPLETE",pnl:1200})]);
 assert.equal(s.closed,2);assert.equal(s.net,18);assert.equal(s.winRate,50);
});
test("win loss explanation separates broker facts from hypotheses",()=>{
 const lines=explainTrade(trade()).join(" ");
 assert.match(lines,/Take profit/);assert.match(lines,/No exact fill-linked/);assert.match(lines,/does not prove/);
 assert.match(explainTrade(trade({status:"INCOMPLETE"}))[0],/no outcome/);
});
test("unknown request is not fabricated",()=>assert.match(answerJournal("predict tomorrow's price",[],true).title,/not supported/));
test("session and ATR buckets use available evidence only",()=>{
 const rows=[...batch(20,{facts:{entry_evidence:[{fvg:{low:3000,high:3001,atr:10}}]}}),...batch(20,{symbol:"BTCUSD"})];
 const gap=groupSetups(rows,"gap");
 assert.equal(gap.find(g=>g.name.includes("BTCUSD")).eligible,false);
 assert.equal(gap.find(g=>g.name.includes("XAUUSD")).eligible,true);
 assert.match(groupSetups(rows,"session")[0].name,/07–12 UTC/);
});

test("all 12 forward cohorts include empty combinations and exclude unverified outcomes",()=>{
  const a=answerJournal("Compare all strategies and pairs",[
    trade({symbol:"XAUUSDm"}),trade({symbol:"BTCUSDm",strategy_id:"STRAT_02_BREAK_RETEST",revision:"BREAK_RETEST_V2",pnl:-10,pnl_r:-.5}),
    trade({symbol:"BTCUSDm",status:"OPEN"}),trade({symbol:"EURUSDm",revision:"UNKNOWN"})],true);
  assert.equal(a.groups.length,12);
  assert.equal(a.groups.reduce((sum,g)=>sum+g.closed,0),2);
  assert.equal(a.groups.find(g=>g.name==="BTCUSDm · Break & retest").net,-10);
  assert.ok(a.groups.every(g=>!g.eligible));
});
