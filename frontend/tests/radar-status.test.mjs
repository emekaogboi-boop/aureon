import { test } from "node:test";
import assert from "node:assert/strict";
import { commonGateStatus, fvgRadarStatus, breakRetestRadarStatus, orbRadarStatus } from "../src/lib/radar-status.mjs";

test("green gate requires explicitly passed session, spread and news",()=>{
  const gates={session_ok:true,spread_ok:true,news_ok:true};
  assert.equal(commonGateStatus("Execution enabled",gates).tone,"good");
  assert.equal(commonGateStatus("News protection",{...gates,news_ok:false}).tone,"bad");
  assert.equal(commonGateStatus("Execution enabled",{...gates,news_ok:false}).tone,"bad");
  assert.equal(commonGateStatus(undefined,gates).tone,"neutral");
});

test("FVG reports only confirmed previous stages; waiting is never a confirmed setup",()=>{
  const stages=[
    ["Waiting for HTF mitigation","HTF FVG touched"],
    ["Waiting for M5 CHOCH","HTF mitigation reached"],
    ["Waiting for fresh M5 FVG","M5 CHOCH confirmed"],
    ["Waiting for executable M5 midpoint","M5 entry FVG armed"]
  ];
  for (const [stage,confirmed] of stages) {
    const status=fvgRadarStatus(true,stage);
    assert.equal(status.tone,"bad");
    assert.equal(status.confirmed,confirmed);
  }
  assert.equal(fvgRadarStatus(true,"Scanning higher-timeframe FVGs").confirmed,undefined);
  assert.equal(fvgRadarStatus(true,"unrecognized").tone,"neutral");
  assert.equal(fvgRadarStatus(false,"Waiting for fresh M5 FVG").confirmed,undefined);
});

test("break and retest never implies entry readiness from a touch alone",()=>{
  assert.equal(breakRetestRadarStatus({enabled:true,active:true,retest_touched:true}).tone,"bad");
  assert.equal(breakRetestRadarStatus({enabled:true,active:true,retest_touched:true}).confirmed,"Retest touched");
  assert.equal(breakRetestRadarStatus({enabled:true,active:false,retest_touched:true}).confirmed,undefined);
  assert.equal(breakRetestRadarStatus({enabled:false,active:true,retest_touched:true}).tone,"neutral");
});

test("only explicit ORB entry ready is green, disabled and unknown stay neutral",()=>{
  assert.equal(orbRadarStatus(true,"Breakout entry ready").tone,"good");
  assert.equal(orbRadarStatus(false,"Breakout entry ready").tone,"neutral");
  assert.equal(orbRadarStatus(true,"Building opening range").tone,"bad");
  assert.equal(orbRadarStatus(true,"Breakout invalidated").tone,"bad");
  assert.equal(orbRadarStatus(true,"Opening range traded").tone,"neutral");
  assert.equal(orbRadarStatus(true,"unrecognized").tone,"neutral");
});
