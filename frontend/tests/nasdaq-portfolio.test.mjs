import {test} from "node:test";
import assert from "node:assert/strict";
import {validatePortfolio,validateRuntime} from "../src/lib/runtime-v3-validation.mjs";
const names=["noise_band","orb_30m","premarket_breakout"];
const p=Object.fromEntries(names.map(n=>[n,{enabled:true,risk_pct:.25}]));
const c={nasdaq_portfolio:p,risk_pct:.25,daily_loss_pct:1,max_open_risk_pct:.75};
test("three enabled strategies fit shared caps",()=>assert.equal(validatePortfolio(c),true));
test("no portfolio remains backwards compatible",()=>assert.equal(validatePortfolio({}),true));
test("invalid risk rejected",()=>{
 for(const config of [{...c,max_open_risk_pct:.5},{...c,risk_pct:.1},{...c,daily_loss_pct:.5},{...c,nasdaq_portfolio:null},{...c,nasdaq_portfolio:{...p,extra:{enabled:false,risk_pct:.1}}},{...c,nasdaq_portfolio:{...p,noise_band:{enabled:true,risk_pct:NaN}}}])assert.equal(validatePortfolio(config),false);
});
const common={enabled:false,close_confirmation:true,breakeven:false,trail:false,partial:false,rr:2,atr_buffer:.1,min_structure_rr:.5,be_at_r:1,trail_at_r:1,trail_distance_r:1,partial_at_r:1,partial_pct:50,session_start:"00:00",session_end:"23:59",target_mode:"FIXED_R"};
const marketRules=Object.fromEntries(["NASDAQ100","XAUUSD","BTCUSD","EURUSD"].map(m=>[m,{
 fvg:{...common,timeframes:["M15"],mitigation_pct:50,entry_pct:50,lookback_bars:96},
 orb:{...common,range_start:"09:30",range_minutes:30,entry_start:"10:00",entry_end:"15:45",retest:false,breakout_buffer_points:0},
 break_retest:common,breaker:common
}]));
const full={...c,dd_mode:"STATIC",dd_enabled:true,max_dd_pct:5,max_spread_points:500,max_crypto_spread_points:5000,
 news_pre_minutes:5,news_post_minutes:5,news_enabled:true,news_flatten:true,trade_cap:3,cooldown_minutes:0,session_start:"00:00",session_end:"23:59",enabled_symbols:["USTECm"],market_rules:marketRules,broker_mode:"DEMO"};
test("optional portfolio is accepted by full runtime validator and protects the account caps",()=>{
 assert.equal(validateRuntime(full),true);
 const {nasdaq_portfolio,...old}=full;assert.equal(validateRuntime(old),true);
 assert.equal(validateRuntime({...full,risk_pct:.1}),false);
 assert.equal(validateRuntime({...full,unexpected:true}),false);
});
import {runtimePOST} from "../src/lib/secure-api.mjs";
test("API refuses arm for saved portfolio without touching execution RPC",async()=>{
 const before=globalThis.fetch;
 const root="https://aureon.test",owner="owner",profile={id:"practice",owner_id:owner,category:"PERSONAL_DEMO",mt5_login:7,mt5_server:"Exness-Demo"};
 const used=[];
 process.env.AUREON_SECURE_SUPABASE_URL="https://isolated.test";
 process.env.AUREON_SECURE_SUPABASE_ANON_KEY="sb_publishable_test_only";
 globalThis.fetch=async(uri,options)=>{
  const u=new URL(uri);used.push(u.pathname);
  if(u.pathname==="/auth/v1/user")return Response.json({id:owner});
  if(u.pathname.endsWith("/aureon_accounts"))return Response.json([profile]);
  if(u.pathname.endsWith("/aureon_v3_runtime"))return Response.json([{profile_id:profile.id,config:full,armed:false,revision:1}]);
  if(u.pathname.endsWith("/aureon_profile_state"))return Response.json([]);
  throw Error("Unexpected request: "+u.pathname);
 };
 try{
  const r=await runtimePOST(new Request(root+"/api/runtime-v3",{method:"POST",headers:{Origin:root,"Content-Type":"application/json",Cookie:"__Host-aureon-session=aaa.bbb.ccc"},body:JSON.stringify({profile_id:profile.id,action:"arm",revision:1})}));
  assert.equal(r.status,403);
  assert.ok(used.includes("/rest/v1/aureon_v3_runtime"));
  assert.equal(used.some(s=>s.includes("/rpc/")),false);
 }finally{globalThis.fetch=before;}
});
