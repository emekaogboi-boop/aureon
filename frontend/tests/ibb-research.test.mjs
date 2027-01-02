import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test,afterEach} from "node:test";
import {ibbGET,validIbbReport} from "../src/lib/ibb-research.mjs";
const metric={trades:2,wins:1,losses:1,win_rate_percent:50,ending_equity:1000,return_percent:0,max_daily_close_drawdown_percent:-1,profit_factor:1};
const caps=[10000,100000],costs=[0,.5,1,1.5,2,3];
const fixture=()=>({sessions:2,date_range:["2020-01-01","2020-01-02"],source_sha256:"a".repeat(64),assumptions:["Synthetic fixture, not market results"],
 stress:["whole_mnq","fractional_proxy"].flatMap(mode=>caps.flatMap(starting_equity=>costs.map(slippage_per_side=>({mode,starting_equity,slippage_per_side,...metric,yearly:[{year:"2020",...metric}]})))),
 baseline:Array.from({length:16},(_,i)=>"test_"+i).flatMap(c=>caps.flatMap(starting_equity=>[1,2].map(slippage_per_side=>({case:c,starting_equity,slippage_per_side,...metric})))),
 extensions:["long","short"].flatMap(side=>["close","wick"].flatMap(break_type=>[.1,.2,.3].map(extension=>({side,break_type,extension,hit_sessions:1,break_sessions:2,hit_rate_percent:50}))))
});
const oldFetch=globalThis.fetch;
process.env.AUREON_SECURE_SUPABASE_URL="https://isolated.test";
process.env.AUREON_SECURE_SUPABASE_ANON_KEY="sb_publishable_test_only";
const auth=new Request("https://site.test/api/ibb-research",{headers:{Cookie:"__Host-aureon-session=aaa.bbb.ccc"}});
afterEach(()=>{globalThis.fetch=oldFetch;});
test("rejects missing, duplicate or malformed study variants",()=>{
 const r=fixture();assert.equal(validIbbReport(r),true);
 r.stress[0]=r.stress[1];assert.equal(validIbbReport(r),false);
 const s=fixture();s.baseline.pop();assert.equal(validIbbReport(s),false);
 assert.equal(validIbbReport({}),false);
});
test("anonymous request cannot access private storage",async()=>{
 let called=false;globalThis.fetch=async()=>{called=true;throw Error("no call expected");};
 const res=await ibbGET(new Request("https://site.test/api/ibb-research"));
 assert.equal(res.status,401);assert.equal(called,false);
});
test("authenticated report uses caller JWT on a fixed private path and no-store caching",async()=>{
 let n=0;globalThis.fetch=async(uri,options)=>{
  n++;assert.equal(options.headers.Authorization,"Bearer aaa.bbb.ccc");
  assert.equal(options.cache,"no-store");
  if(n===1)return Response.json({id:"synthetic-user"});
  assert.equal(new URL(uri).pathname,"/storage/v1/object/authenticated/aureon-research-private/ibb-study-2027-01-02.json");
  return Response.json(fixture());
 };
 const res=await ibbGET(auth);assert.equal(res.status,200);assert.match(res.headers.get("cache-control"),/private, no-store/);
 assert.equal(n,2);assert.equal(validIbbReport((await res.json()).report),true);
});
test("storage refusal cannot leak research",async()=>{
 let n=0;globalThis.fetch=async()=>++n===1?Response.json({id:"stranger"}):Response.json({error:"denied"},{status:403});
 const res=await ibbGET(auth);assert.equal(res.status,403);assert.ok(!("report" in await res.json()));
});
test("malformed report fails closed and UI contains no order or bridge action",async()=>{
 let n=0;globalThis.fetch=async()=>++n===1?Response.json({id:"test"}):Response.json({fake:true});
 assert.equal((await ibbGET(auth)).status,503);
 const component=readFileSync(new URL("../src/components/InitialBalanceResearch.tsx",import.meta.url),"utf8");
 assert.match(component,/No live monitoring or order execution/);assert.doesNotMatch(component,/order_send|entry_release_enabled|localStorage|\/api\/commands/);
});
