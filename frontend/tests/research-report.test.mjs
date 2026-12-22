import { test } from "node:test";
import assert from "node:assert/strict";
import {parseResearchFile,parseResearchReport,parseCoverage} from "../src/lib/research-report.mjs";
const digest="a".repeat(64),start="2025-01-01T00:00:00Z",end="2025-01-02T00:00:00Z";
const coverage={source:"DUKASCOPY_BI5_V1",symbol:"XAUUSD",start_utc:start,end_utc_exclusive:end,ticks:100,hours:24,counts:{VERIFIED:20,REVIEWED_CLOSED:4,MISSING:0,EMPTY:0,NOT_FOUND:0,FAILED:0,CORRUPT:0},complete:true,archive_sha256:digest,unresolved_examples:[]};
const period={label:"full",start_utc:start,end_utc_exclusive:end,warmup_from_utc:start,status:"HISTORICAL_RESEARCH",data:coverage,observed_ticks:100,metrics:{totalTrades:0,wins:0,losses:0,breakeven:0,winRate:null,profitFactor:null,expectancy:null,netPnl:0,maxDrawdown:0,finalBalance:1000,endingMarkedEquity:1000,openAtEnd:false},curve:[{timestamp:start,equity:1000,drawdown:0}],recent_trades:[],limitations:[],trade_file_sha256:digest};
const report={schema_version:1,kind:"FVG_V3_TICK_RESEARCH",strategy_revision:"FVG_V3",account_scope:"SIMULATION",symbol:"XAUUSD",currency:"USD",validation:"MQL_PARITY_AND_DEMO_TEST_PENDING",status:"HISTORICAL_RESEARCH",config:{symbol:"XAUUSD",source_reviewed:true,specification_source:"fixture only",starting_balance:"1000",risk_pct:"1"},config_sha256:digest,news_sha256:digest,news_source:"fixture",periods:[period],limitations:[]};
test("coverage import does not generate performance metrics",()=>assert.equal(parseResearchFile(JSON.stringify(coverage)).kind,"coverage"));
test("declared complete coverage cannot hide unresolved hours",()=>assert.throws(()=>parseCoverage({...coverage,counts:{...coverage.counts,REVIEWED_CLOSED:3,NOT_FOUND:1}})));
test("strict report imports with zero-trade unknown win rate",()=>{
 assert.equal(parseResearchFile(JSON.stringify(report)).data.periods[0].metrics.winRate,null);
});
test("report cannot present historical research without news hash and source review",()=>{
 assert.throws(()=>parseResearchReport({...report,news_sha256:null}));
 assert.throws(()=>parseResearchReport({...report,config:{...report.config,source_reviewed:false}}));
});
test("legacy or live reports are rejected",()=>{
 assert.throws(()=>parseResearchReport({...report,strategy_revision:"legacy-pre-phase5"}));
 assert.throws(()=>parseResearchReport({...report,account_scope:"LIVE"}));
});
test("overlapping validation windows are rejected",()=>assert.throws(()=>parseResearchReport({...report,periods:[period,{...period,label:"holdout"}]})));
test("unknown win rate remains null instead of zero for no completed trades",()=>assert.throws(()=>parseResearchReport({...report,periods:[{...period,metrics:{...period.metrics,winRate:0}}]})));
test("schema 2 accepts each independent strategy and validates matching revision",()=>{
  for(const strategy_revision of ["FVG_V3","BREAK_RETEST_V2","BREAKER_BLOCK_V2"]){
    const current={...report,schema_version:2,kind:"AUREON_TICK_RESEARCH",strategy_revision,config:{...report.config,freeze_points:"0"},periods:[{...period,strategy_revision}]};
    assert.equal(parseResearchFile(JSON.stringify(current)).data.strategy_revision,strategy_revision);
    assert.throws(()=>parseResearchReport({...current,periods:[{...period,strategy_revision:"unknown"}]}));
    const trade={direction:"LONG",entry_ms:Date.parse(start),exit_ms:Date.parse(start)+1000,net_pnl:"1",net_r:"1",exit_reason:"TARGET",strategy_revision:"unknown"};
    const p={...current.periods[0],metrics:{...period.metrics,totalTrades:1,wins:1,winRate:100,netPnl:1,expectancy:1},recent_trades:[trade]};
    assert.throws(()=>parseResearchReport({...current,periods:[p]}));
    assert.doesNotThrow(()=>parseResearchReport({...current,periods:[{...p,recent_trades:[{...trade,strategy_revision}]}]}));
    if(strategy_revision!=="FVG_V3")assert.throws(()=>parseResearchReport({...current,config:report.config}));
  }
});
