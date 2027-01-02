import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCOUNT_SIZE_PRESETS, parsePlanningSize, sizePreset, previewRiskAmount, accountSizeStorageKey } from "../src/lib/account-size-planner.mjs";

test("common sizes are distinct, sorted; custom sizes need no new presets", () => {
  assert.equal(new Set(ACCOUNT_SIZE_PRESETS).size, ACCOUNT_SIZE_PRESETS.length);
  assert.ok(ACCOUNT_SIZE_PRESETS.every((n,i) => i===0 || n>ACCOUNT_SIZE_PRESETS[i-1]));
  for (const size of [5000,10000,25000,50000,100000,200000,500000,1000000]) {
    assert.ok(ACCOUNT_SIZE_PRESETS.includes(size));
    assert.equal(sizePreset(String(size)), String(size));
  }
  assert.equal(parsePlanningSize("33500.25"),33500.25);
  assert.equal(sizePreset("33500.25"),"custom");
});

test("reject blank, negative, exponent, malformed and impractically large planning amounts", () => {
  for (const invalid of ["","-1000","0","1.234","0.001","1e3","1234x","NaN","Infinity","1000000000000.01",{},null]) {
    assert.equal(parsePlanningSize(invalid),null);
    assert.equal(previewRiskAmount(invalid,1),null);
  }
  assert.equal(parsePlanningSize("0.01"),.01);
  assert.equal(parsePlanningSize("1000000000000"),1e12);
});

test("calculate risk previews dynamically across amounts and editable percentages", () => {
  assert.equal(previewRiskAmount("10000",.5),50);
  assert.equal(previewRiskAmount("100000",.5),500);
  assert.equal(previewRiskAmount("50000",1),500);
  assert.equal(previewRiskAmount("50000",5),2500);
  assert.equal(previewRiskAmount("50000",10),5000);
  assert.equal(previewRiskAmount("50000",0),0);
  for (const p of [NaN,Infinity,-1,101,"1",null]) assert.equal(previewRiskAmount("10000",p),null);
});

test("browser preference keys are profile-specific and reject invalid identity", () => {
  assert.notEqual(accountSizeStorageKey("demo"),accountSizeStorageKey("prop_eval_100k"));
  assert.equal(accountSizeStorageKey("../prop"),null);
  assert.equal(accountSizeStorageKey(""),null);
});

test("planner is isolated from execution commands and binding mutations", () => {
  const c = readFileSync(new URL("../src/components/AccountSizePlanner.tsx",import.meta.url),"utf8");
  const integration = readFileSync(new URL("../src/components/V3RuntimePanel.tsx",import.meta.url),"utf8");
  assert.match(c,/localStorage/);
  assert.match(c,/Preview only/);
  assert.doesNotMatch(c,/secureFetch|\/api\/|broker_mode|initial_balance/);
  assert.match(integration,/<AccountSizePlanner key=\{profile\.id\} profileId=\{profile\.id\} config=\{config\} plannedSize=\{profile\.planned_account_size\}\/>/);
  assert.match(integration,/config:action==="save"\?config:null/);
});
