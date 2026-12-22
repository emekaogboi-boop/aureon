// Local import is intentionally not a server-trusted or broker-verified report.
const states=["VERIFIED","REVIEWED_CLOSED","MISSING","EMPTY","NOT_FOUND","FAILED","CORRUPT"];
const symbols=["XAUUSD","BTCUSD","EURUSD","NASDAQ100"];
const revisions=["FVG_V3","BREAK_RETEST_V2","BREAKER_BLOCK_V2"];
export function researchStrategyName(revision){return {FVG_V3:"FVG v3",BREAK_RETEST_V2:"Break & retest v2",BREAKER_BLOCK_V2:"Breaker block v2"}[revision]??"Unknown strategy";}
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const date=v=>typeof v==="string"&&v.endsWith("Z")&&Number.isFinite(Date.parse(v));
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
function check(condition,message) {if(!condition)throw new Error(message);}
export function parseCoverage(d) {
  check(d&&d.source==="DUKASCOPY_BI5_V1"&&symbols.includes(d.symbol)&&date(d.start_utc)&&date(d.end_utc_exclusive)&&Date.parse(d.start_utc)<Date.parse(d.end_utc_exclusive),"Not an Aureon research coverage report.");
  check(whole(d.hours)&&d.hours===(Date.parse(d.end_utc_exclusive)-Date.parse(d.start_utc))/3600000&&whole(d.ticks)&&d.counts&&states.every(s=>whole(d.counts[s]))&&states.reduce((n,s)=>n+d.counts[s],0)===d.hours&&digest(d.archive_sha256),"Invalid coverage counts or fingerprint.");
  check(d.complete===(d.ticks>0&&d.counts.VERIFIED+d.counts.REVIEWED_CLOSED===d.hours),"Coverage completeness contradicts counts.");
  check(Array.isArray(d.unresolved_examples)&&d.unresolved_examples.length<=100&&d.unresolved_examples.every(date),"Invalid unresolved hour list.");
  return d;
}
export function parseResearchReport(d) {
  const old=d?.schema_version===1&&d.kind==="FVG_V3_TICK_RESEARCH"&&d.strategy_revision==="FVG_V3";
  const current=d?.schema_version===2&&d.kind==="AUREON_TICK_RESEARCH"&&revisions.includes(d.strategy_revision);
  check(d&&(old||current)&&d.account_scope==="SIMULATION"&&symbols.includes(d.symbol)&&d.currency==="USD"&&d.validation==="MQL_PARITY_AND_DEMO_TEST_PENDING"&&["DIAGNOSTIC","HISTORICAL_RESEARCH"].includes(d.status)&&digest(d.config_sha256),"Not a recognized Aureon research report.");
  check(d.config&&d.config.symbol===d.symbol&&typeof d.config.source_reviewed==="boolean"&&typeof d.config.specification_source==="string"&&typeof d.config.starting_balance==="string"&&Number.isFinite(Number(d.config.starting_balance))&&typeof d.config.risk_pct==="string"&&Number.isFinite(Number(d.config.risk_pct))&&(d.news_source===null||typeof d.news_source==="string")&&Array.isArray(d.periods)&&d.periods.length>=1&&d.periods.length<=3&&Array.isArray(d.limitations)&&d.limitations.every(v=>typeof v==="string"),"Invalid report scope.");
  if(current&&d.strategy_revision!=="FVG_V3")check(typeof d.config.freeze_points==="string"&&d.config.freeze_points.trim()!==""&&Number.isFinite(Number(d.config.freeze_points))&&Number(d.config.freeze_points)>=0,"Continuation research requires a modeled freeze distance.");
  let prevEnd=0;
  for(const p of d.periods) {
    check(["full","development","validation","holdout"].includes(p.label)&&date(p.start_utc)&&date(p.end_utc_exclusive)&&date(p.warmup_from_utc)&&Date.parse(p.warmup_from_utc)<=Date.parse(p.start_utc)&&Date.parse(p.start_utc)>=prevEnd&&Date.parse(p.start_utc)<Date.parse(p.end_utc_exclusive),"Invalid or overlapping evaluation periods.");
    prevEnd=Date.parse(p.end_utc_exclusive);
    if(current) check(p.strategy_revision===d.strategy_revision,"Period strategy revision does not match report.");
    const c=parseCoverage(p.data),m=p.metrics;
    check(c.symbol===d.symbol&&c.start_utc===p.warmup_from_utc&&c.end_utc_exclusive===p.end_utc_exclusive&&["DIAGNOSTIC","HISTORICAL_RESEARCH"].includes(p.status),"Coverage and evaluation period differ.");
    check(p.status!=="HISTORICAL_RESEARCH"||(c.complete&&digest(d.news_sha256)&&d.config.source_reviewed===true),"Research result lacks declared complete inputs.");
    check(c.ticks>0&&whole(p.observed_ticks)&&p.observed_ticks>0&&p.observed_ticks<=c.ticks&&m&&[m.totalTrades,m.wins,m.losses,m.breakeven].every(whole)&&m.wins+m.losses+m.breakeven===m.totalTrades,"Invalid trade or tick counts.");
    check([m.netPnl,m.maxDrawdown,m.finalBalance,m.endingMarkedEquity].every(finite)&&m.maxDrawdown>=0&&typeof m.openAtEnd==="boolean"&&[m.winRate,m.profitFactor,m.expectancy].every(x=>x===null||finite(x))&&(m.winRate===null||m.winRate>=0&&m.winRate<=100),"Invalid simulation metrics.");
    check(m.totalTrades>0?m.winRate!==null&&Math.abs(m.winRate-m.wins/m.totalTrades*100)<1e-6:m.winRate===null&&m.expectancy===null&&m.netPnl===0,"Win rate contradicts trade counts.");
    check(Array.isArray(p.curve)&&p.curve.length>=1&&p.curve.length<=4000&&p.curve.every((x,i)=>date(x.timestamp)&&finite(x.equity)&&finite(x.drawdown)&&x.drawdown>=0&&Date.parse(x.timestamp)>=Date.parse(p.start_utc)&&Date.parse(x.timestamp)<prevEnd&&(i===0||Date.parse(x.timestamp)>=Date.parse(p.curve[i-1].timestamp))),"Invalid equity curve.");
    check(Array.isArray(p.recent_trades)&&p.recent_trades.length<=30&&p.recent_trades.length<=m.totalTrades&&p.recent_trades.every(t=>t&&(!current||t.strategy_revision===d.strategy_revision)&&["LONG","SHORT"].includes(t.direction)&&whole(t.entry_ms)&&whole(t.exit_ms)&&t.exit_ms>=t.entry_ms&&t.entry_ms>=Date.parse(p.start_utc)&&t.exit_ms<prevEnd&&typeof t.net_pnl==="string"&&t.net_pnl.trim()!==""&&Number.isFinite(Number(t.net_pnl))&&typeof t.net_r==="string"&&Number.isFinite(Number(t.net_r))&&typeof t.exit_reason==="string"),"Invalid recent trades.");
    check(Array.isArray(p.limitations)&&p.limitations.every(v=>typeof v==="string")&&digest(p.trade_file_sha256),"Invalid report provenance.");
  }
  check((d.status==="DIAGNOSTIC")===d.periods.some(p=>p.status==="DIAGNOSTIC"),"Overall status contradicts period status.");
  return d;
}
export function parseResearchFile(text) {
  if(typeof text!=="string"||text.length>8*1024*1024)throw new Error("Report too large (8 MiB limit).");
  let data;try{data=JSON.parse(text);}catch{throw new Error("Invalid JSON report.");}
  return ["FVG_V3_TICK_RESEARCH","AUREON_TICK_RESEARCH"].includes(data?.kind)?{kind:"report",data:parseResearchReport(data)}:{kind:"coverage",data:parseCoverage(data)};
}
