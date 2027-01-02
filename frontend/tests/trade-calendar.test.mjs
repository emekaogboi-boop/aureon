import {test} from "node:test";
import assert from "node:assert/strict";
import {monthBounds,calendarWeeks,calendarTotal,shiftMonth} from "../src/lib/trade-calendar.mjs";
const row=(closed_at_utc,pnl,status="CLOSED",currency="USD")=>({closed_at_utc,pnl,status,currency});
test("UTC month boundaries, leap years and year changes",()=>{
 assert.deepEqual(monthBounds("2028-02"),{start:"2028-02-01T00:00:00.000Z",end:"2028-03-01T00:00:00.000Z"});
 assert.equal(shiftMonth("2027-01",-1),"2026-12");assert.equal(monthBounds("2027-13"),null);
});
test("daily and weekly totals group only closed positions in selected month",()=>{
 const weeks=calendarWeeks("2027-01",[row("2027-01-01T01:00:00Z",100),row("2027-01-01T23:59:59Z",-25),row("2027-01-02T01:00:00Z","10"),row("2027-01-01T01:00:00Z",500,"OPEN"),row("2026-12-31T23:59:59Z",25),row("2027-02-01T00:00:00Z",25),row("2027-01-01T01:00:00Z",null)]);
 const d=weeks[0].days[4];assert.equal(d.day,1);assert.equal(d.net,75);assert.equal(d.count,2);assert.equal(weeks[0].net,85);
 assert.equal(weeks[0].days[0],null);assert.equal(weeks[0].days[6].net,null);
});
test("mixed currencies never sum",()=>assert.equal(calendarTotal([row("2027-01-01",30),row("2027-01-01",20,"CLOSED","CAD")]).net,null));
