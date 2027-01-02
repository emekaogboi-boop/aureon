import {test} from "node:test";
import assert from "node:assert/strict";
import {parseRegistration} from "../src/lib/account-onboarding.mjs";
const valid={action:"create",label:"New firm 125k",category:"PROP_EVALUATION",mt5_login:123456,mt5_server:"NewBroker-MT5",planned_account_size:125000};
test("custom prop and live accounts accept arbitrary positive account sizes",()=>{
 for(const category of ["PERSONAL_DEMO","PERSONAL_LIVE","PROP_EVALUATION","PROP_FUNDED"]){
   const r=parseRegistration({...valid,category,planned_account_size:12345.67});
   assert.equal(r.p_category,category);assert.equal(r.p_planned_account_size,12345.67);assert.equal(r.p_mt5_login,123456);
 }
});
test("registration rejects injected privileged fields and malformed IDs",()=>{
 for(const bad of [{...valid,owner_id:"other"},{...valid,entry_release_enabled:true},{...valid,profile_id:"old"},{...valid,action:"edit"},{...valid,mt5_login:0},{...valid,mt5_server:" "},{...valid,planned_account_size:0},{...valid,planned_account_size:1.234},{...valid,category:"OTHER"},{...valid,password:"secret"}]) assert.equal(parseRegistration(bad),null);
});
import {profilesPOST} from "../src/lib/secure-api.mjs";
test("registration uses authenticated RPC, verifies new identity, and returns no owner or release",async()=>{
 const before=globalThis.fetch;
 process.env.AUREON_SECURE_SUPABASE_URL="https://isolated.test";
 process.env.AUREON_SECURE_SUPABASE_ANON_KEY="sb_publishable_test_only";
 const owner="test-owner",original={id:"existing",owner_id:owner,mt5_login:1,mt5_server:"Existing",category:"PERSONAL_DEMO",planned_account_size:null};
 const created={id:"acct_new",owner_id:owner,mt5_login:valid.mt5_login,mt5_server:valid.mt5_server,category:valid.category,planned_account_size:valid.planned_account_size,entry_release_enabled:false};
 let registered=false;
 globalThis.fetch=async(url,opts)=>{
   const u=new URL(url);
   if(u.pathname==="/auth/v1/user")return Response.json({id:owner});
   if(u.pathname.endsWith("/aureon_accounts"))return Response.json(registered?[original,created]:[original]);
   if(u.pathname.endsWith("/rpc/aureon_register_account")){
     assert.equal(opts.headers.Authorization,"Bearer aaa.bbb.ccc");
     assert.deepEqual(JSON.parse(opts.body),parseRegistration(valid));
     registered=true;return Response.json("acct_new");
   }
   throw Error("Unexpected request "+u.pathname);
 };
 try {
   const response=await profilesPOST(new Request("https://aureon.test/api/account-profiles",{method:"POST",headers:{"Origin":"https://aureon.test","Content-Type":"application/json","Cookie":"__Host-aureon-session=aaa.bbb.ccc"},body:JSON.stringify(valid)}));
   assert.equal(response.status,201);
   const result=await response.json();
   assert.equal(result.profile.id,"acct_new");assert.equal(result.profile.owner_id,undefined);assert.equal(result.profile.entry_release_enabled,false);
 } finally {globalThis.fetch=before;}
});
