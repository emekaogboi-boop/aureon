import { test } from "node:test";
import assert from "node:assert/strict";
import { validRadar, radarFresh } from "../src/lib/workspace-state.mjs";

const observed = 1797854400;
const row = (id, state = "PASS") => ({id,label:id,state,detail:"Observed"});
const trace = (criteria, epoch = observed) => ({stage:"Observed", evaluated_epoch:epoch,criteria});
const snapshot = {
  schema_version:2, observed_epoch:observed, symbol:"XAUUSDm", timestamp_utc:"2026.12.21 12:00:00",
  m15_bias:"BULLISH",h1_bias:"NEUTRAL",h4_bias:"BEARISH",
  gates:{session_ok:true,spread_ok:true,news_ok:false},
  strat_01:{enabled:false,fvg_present:true,direction:"BULLISH",zone_low:2000,zone_high:2001},
  strat_02:{enabled:false,active:false,retest_touched:false,breakout_level:0},
  strat_03:{enabled:false,active:false,m15_reacted:false,zone_mid:0},
  evidence:{
    gates:trace(["local","lease","news","master","tick","fvg_spread","history","session","daily_loss","open_risk","correlation"].map(id=>row(id,id==="news"?"BLOCKED":"PASS"))),
    fvg_observation:"Ask inside zone",
    strat_01:{availability:"News blackout",decision:trace(["liquidity_sweep","choch","displacement","midpoint_retrace","m1_confirmation"].map(id=>row(id,"NOT_IMPLEMENTED")),0)},
    strat_02:{availability:"News blackout",decision:trace([],0)},
    strat_03:{availability:"News blackout",decision:trace([],0)}
  }
};
test("v2 accepts complete explicit decisions and distinguishes missing strategy rules",()=>{
  assert.equal(validRadar(snapshot),true);
  const broken=structuredClone(snapshot);
  broken.evidence.strat_01.decision.criteria[4].state="PASS";
  assert.equal(validRadar(broken),false);
  broken.evidence.strat_01.decision.evaluated_epoch=observed;
  assert.equal(validRadar(broken),false);
});
test("stale and future evidence is rejected even if uploaded again",()=>{
  assert.equal(radarFresh(snapshot,(observed+35)*1000),true);
  assert.equal(radarFresh(snapshot,(observed+35.1)*1000),false);
  assert.equal(radarFresh(snapshot,(observed-3)*1000),false);
  assert.equal(radarFresh({...snapshot,observed_epoch:String(observed)},observed*1000),false);
});
test("reject malformed, partial, duplicate or fabricated v2 evidence",()=>{
  for (const mutate of [
    s=>delete s.evidence,
    s=>s.schema_version=3,
    s=>s.evidence.gates.criteria.pop(),
    s=>s.evidence.gates.criteria.push(s.evidence.gates.criteria[0]),
    s=>s.evidence.gates.evaluated_epoch=observed-1,
    s=>s.evidence.strat_03.decision.evaluated_epoch=observed+1,
    s=>s.evidence.strat_02.decision.criteria.push(row("fake","PASS")),
    s=>s.evidence.strat_02.decision.criteria.push(row("fake","READY")),
  ]) {
    const s=structuredClone(snapshot); mutate(s); assert.equal(validRadar(s),false);
  }
});
test("legacy snapshots may be shown only as legacy, not v2 evidence",()=>{
  const legacy=structuredClone(snapshot); delete legacy.schema_version; delete legacy.evidence;
  assert.equal(radarFresh(legacy,observed*1000),true);
  legacy.evidence=snapshot.evidence;
  assert.equal(validRadar(legacy),false);
});
const v3 = structuredClone(snapshot);
v3.schema_version=3;
v3.evidence.gates.criteria.push(row("validation","BLOCKED"));
v3.evidence.strat_01.decision=trace(["fvg_history","bias","liquidity_sweep","choch","displacement","fvg","midpoint_retrace","m1_confirmation","zone_valid","entry_price"].map(id=>row(id)));
v3.evidence.strat_01.availability="Phase 5 validation lock; orders disabled";
test("v3 accepts actual sequential criteria, but requires the validation lock",()=>{
  assert.equal(validRadar(v3),true);
  for (const mutate of [
    s=>s.evidence.gates.criteria.find(c=>c.id==="validation").state="PASS",
    s=>s.evidence.strat_01.decision.criteria.find(c=>c.id==="midpoint_retrace").state="WAIT",
    s=>s.evidence.strat_01.decision.criteria.find(c=>c.id==="m1_confirmation").state="NOT_IMPLEMENTED",
    s=>s.evidence.strat_01.decision.criteria.find(c=>c.id==="zone_valid").state="BLOCKED",
    s=>s.strat_01.zone_high=s.strat_01.zone_low,
  ]) {
    const s=structuredClone(v3); mutate(s); assert.equal(validRadar(s),false);
  }
});
test("v3 accepts a real waiting state; no readiness fabricated",()=>{
  const s=structuredClone(v3);
  for (const c of s.evidence.strat_01.decision.criteria)
    if (c.id==="midpoint_retrace") c.state="WAIT"; else if (["m1_confirmation","entry_price"].includes(c.id)) c.state="NOT_EVALUATED";
  assert.equal(validRadar(s),true);
  assert.equal(radarFresh(s,(observed+36)*1000),false);
});

test("v4 requires a one-attempt gate and only permits gold on the isolated pilot profile",()=>{
  const s=structuredClone(v3);
  s.schema_version=4;
  s.profile_id="local-validation-261";
  s.evidence.gates.criteria.find(c=>c.id==="validation").state="PASS";
  assert.equal(validRadar(s),false);
  s.evidence.gates.criteria.push(row("pilot_attempt","PASS"));
  assert.equal(validRadar(s),true);
  assert.equal(validRadar({...s,symbol:"BTCUSDm"}),false);
  assert.equal(validRadar({...s,profile_id:"other"}),false);
  s.evidence.gates.criteria.find(c=>c.id==="pilot_attempt").state="BLOCKED";
  assert.equal(validRadar(s),true);
});

test("v5 requires slot and execution latch and permits exactly four demo symbols",()=>{
  const s=structuredClone(v3);
  s.schema_version=5;s.profile_id="local-validation-261";
  s.evidence.gates.criteria.find(c=>c.id==="validation").state="PASS";
  s.evidence.gates.criteria.push(row("account_slot","PASS"),row("execution_latch","PASS"));
  for(const symbol of ["XAUUSDm","BTCUSDm","EURUSDm","USTECm"]) assert.equal(validRadar({...s,symbol}),true);
  assert.equal(validRadar({...s,symbol:"US30m"}),false);
  assert.equal(validRadar({...s,profile_id:"other"}),false);
  s.evidence.gates.criteria.pop();assert.equal(validRadar(s),false);
});

test("v6 permits concurrent portfolio radar and requires exposure plus execution latch",()=>{
  const s=structuredClone(v3);
  s.schema_version=6;s.profile_id="local-validation-261";
  s.evidence.gates.criteria.find(c=>c.id==="validation").state="PASS";
  s.evidence.gates.criteria.push(row("portfolio_exposure","PASS"),row("execution_latch","PASS"));
  for(const symbol of ["XAUUSDm","BTCUSDm","EURUSDm","USTECm"]) assert.equal(validRadar({...s,symbol}),true);
  assert.equal(validRadar({...s,symbol:"US30m"}),false);
  s.evidence.gates.criteria.find(c=>c.id==="portfolio_exposure").id="account_slot";
  assert.equal(validRadar(s),false);
});

test("Aureon 3.01 schema 4 is distinct from legacy supervised pilot schema 4",()=>{
  const s={...snapshot,schema_version:4,profile_id:"practice",execution_status:"Paused",
    mtf_fvg:{status:"Waiting",timeframe:"M15",overlap_count:0},
    orb:{status:"Waiting",enabled:true}};
  delete s.evidence;
  assert.equal(validRadar(s),true);
  assert.equal(validRadar({...s,orb:undefined}),false);
  assert.equal(radarFresh(s,(observed+36)*1000),false);
});
