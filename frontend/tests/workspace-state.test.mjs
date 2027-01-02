import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { heartbeat, releaseEligible, reportedGate, validRadar, radarHints } from "../src/lib/workspace-state.mjs";

const now = Date.parse("2026-12-21T12:00:00Z");
const status = { last_heartbeat_utc: new Date(now-1000).toISOString(), gate_state: "ARMED" };
const demo = { category: "PERSONAL_DEMO", entry_release_enabled: true };
test("overview does not infer armed when missing, stale, future, or not requested", () => {
  assert.equal(reportedGate(null, demo, true, now), "PAUSED");
  assert.equal(reportedGate(status, demo, false, now), "PAUSED");
  assert.equal(reportedGate({...status,last_heartbeat_utc:new Date(now-46000).toISOString()}, demo, true, now), "STALE_FEED");
  assert.equal(reportedGate({...status,last_heartbeat_utc:new Date(now+3000).toISOString()}, demo, true, now), "STALE_FEED");
  assert.equal(heartbeat({last_heartbeat_utc:"bad"},now).fresh,false);
  assert.equal(reportedGate({...status,gate_state:"unexpected"}, demo,true,now),"PAUSED");
});
test("only personal demo with explicit release can display reported arm", () => {
  for (const category of ["PERSONAL_LIVE","PROP_EVALUATION","PROP_FUNDED"]) {
    assert.equal(releaseEligible({category,entry_release_enabled:true}),false);
    assert.equal(reportedGate(status,{category,entry_release_enabled:true},true,now),"PAUSED");
  }
  assert.equal(reportedGate(status,{...demo,entry_release_enabled:false},true,now),"PAUSED");
  assert.equal(reportedGate(status,demo,true,now),"ARMED");
});
const snap = {
  symbol:"XAUUSD", timestamp_utc:"2026.12.21 12:00:00", m15_bias:"BULLISH", h1_bias:"BULLISH", h4_bias:"BEARISH",
  gates:{session_ok:true,spread_ok:true,news_ok:false},
  strat_01:{enabled:true,fvg_present:true,direction:"BULLISH",zone_low:100,zone_high:101},
  strat_02:{enabled:true,active:true,retest_touched:false,breakout_level:102},
  strat_03:{enabled:true,active:true,m15_reacted:false,zone_mid:99}
};
test("radar accepts explicit flags and never infers unreported confirmation", () => {
  assert.equal(validRadar(snap),true);
  assert.equal(validRadar({...snap,strat_01:{...snap.strat_01,fvg_present:"false"}}),false);
  assert.equal(validRadar({...snap,strat_01:null}),false);
  assert.match(radarHints(snap)[0],/unreported/);
  assert.match(radarHints(snap)[1],/Waiting for M5 retest/);
  assert.match(radarHints(snap)[2],/Waiting for M15 reaction/);
  assert.match(radarHints({...snap,strat_01:{...snap.strat_01,enabled:false}})[0],/disabled/);
  assert.match(radarHints({})[0],/Awaiting/);
});
const css = readFileSync(new URL("../app/globals.css",import.meta.url),"utf8");
function tokens(section) {
  return Object.fromEntries([...section.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map(m=>[m[1],m[2]]));
}
function lum(hex) {
  const rgb = hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
function ratio(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
test("light and dark palette semantic text pairs meet 4.5:1 contrast", () => {
  const light = tokens(css.match(/:root\s*\{([^}]+)\}/)[1]);
  const dark = {...light,...tokens(css.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)[1])};
  for (const palette of [light,dark]) {
    for (const [fg,bg] of [["text","page"],["text","surface"],["muted","surface"],["muted","raised"],["accent","accent-soft"],["negative","negative-soft"],["positive","positive-soft"],["nav-text","nav"],["subtle","raised"]]) {
      assert.ok(ratio(palette[fg],palette[bg])>=4.5,fg+"/"+bg+" "+ratio(palette[fg],palette[bg]));
    }
    assert.ok(ratio(palette["accent-on"],palette["accent-strong"])>=4.5, "primary button text contrast");
    assert.ok(ratio(palette["accent-on"],palette["accent-hover"])>=4.5, "hover button text contrast");
  }
});
test("both themes, responsive layout and reduced motion rules exist", () => {
  assert.match(css,/prefers-color-scheme: dark/);
  assert.match(css,/data-theme="dark"/);
  assert.match(css,/max-width: 680px/);
  assert.match(css,/prefers-reduced-motion: reduce/);
});

