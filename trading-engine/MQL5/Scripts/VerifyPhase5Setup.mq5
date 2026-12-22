// Synthetic validation script; no account, network or order operations.
#property strict
#property version "1.00"
#include "..\Include\FVGManager.mqh"

const datetime FORMED=(datetime)1800000000;
const datetime NOW=(datetime)1800000180;
int failures=0, checks=0;

void Check(bool result,string label)
{
   checks++;
   if(!result) { failures++; Print("FAIL: ",label); }
   else Print("PASS: ",label);
}
void SetBar(MqlRates &bar,datetime at,double o,double h,double l,double c)
{
   ZeroMemory(bar); bar.time=at; bar.open=o; bar.high=h; bar.low=l; bar.close=c;
}
void Mirror(MqlRates &bar)
{
   double hi=bar.high;
   bar.open=200-bar.open; bar.high=200-bar.low; bar.low=200-hi; bar.close=200-bar.close;
}
void Scenario(MqlRates &m5[],MqlRates &m1[],bool mirror=false)
{
   ArrayResize(m5,80); ArrayResize(m1,100);
   ArraySetAsSeries(m5,true); ArraySetAsSeries(m1,true);
   for(int i=0;i<80;i++) SetBar(m5[i],FORMED-(i+1)*300,100,102,98,100);
   SetBar(m5[7],m5[7].time,100,102,96,99);
   SetBar(m5[6],m5[6].time,100,104,99,101);
   SetBar(m5[3],m5[3].time,99,102,95,98);
   SetBar(m5[2],m5[2].time,99,101,98,100);
   SetBar(m5[1],m5[1].time,100,111,99,110);
   SetBar(m5[0],m5[0].time,110,112,105,111);
   for(int i=0;i<100;i++) SetBar(m1[i],NOW-(i+1)*60,104.5,105,104,104.5);
   SetBar(m1[2],FORMED,104,105,102.8,103.2);
   SetBar(m1[1],FORMED+60,103.2,107,103,106);
   SetBar(m1[0],FORMED+120,106,106.1,102.9,103.1);
   if(mirror)
   {
      for(int i=0;i<80;i++) Mirror(m5[i]);
      for(int i=0;i<100;i++) Mirror(m1[i]);
   }
}
void OnStart()
{
   CFVGManager scanner;
   MqlRates m5[],m1[];
   Scenario(m5,m1);
   FvgSetup f=scanner.Scan(m5,m1,"BULLISH",NOW,0.01);
   Check(f.history && f.sweep && f.choch && f.displacement && f.gap && f.touched && f.confirmed && !f.invalid,"Bullish full sequence");
   Check(f.formed==FORMED && f.touchTime==FORMED+60 && f.confirmTime==FORMED+120 && MathAbs(f.midpoint-103)<1e-8,"Bullish formation/touch/confirmation timestamps");
   Check(scanner.QuoteReady(f,NOW,103,103.05,0),"Bullish correct executable midpoint quote");
   Check(!scanner.QuoteReady(f,NOW,104,104.1,0) && !f.invalid,"No chasing price");
   Check(!scanner.QuoteReady(f,NOW,103,103.05,FORMED),"One attempt per formation");
   Check(!scanner.QuoteReady(f,NOW,100.9,101,0) && f.invalid,"Far-edge live invalidation");
   Scenario(m5,m1,true);
   f=scanner.Scan(m5,m1,"BEARISH",NOW,0.01);
   Check(f.gap && f.touched && f.confirmed && MathAbs(f.midpoint-97)<1e-8,"Bearish mirrored full sequence");
   Check(scanner.QuoteReady(f,NOW,96.95,97,0),"Bearish executable midpoint quote");
   Scenario(m5,m1); m5[3].low=97;
   f=scanner.Scan(m5,m1,"BULLISH",NOW,0.01);
   Check(!f.gap && !f.sweep,"Missing sweep blocked");
   Scenario(m5,m1); m5[1].open=104.3; m5[1].close=104.5;
   f=scanner.Scan(m5,m1,"BULLISH",NOW,0.01);
   Check(f.choch && !f.displacement && !f.gap,"Missing displacement blocked");
   Scenario(m5,m1); SetBar(m1[1],FORMED+60,103.2,104.2,102.9,103.5);
   f=scanner.Scan(m5,m1,"BULLISH",NOW,0.01);
   Check(f.touched && !f.confirmed && !scanner.QuoteReady(f,NOW,103,103.05,0),"Missing M1 confirmation blocked");
   Scenario(m5,m1); m1[0].low=100.9;
   f=scanner.Scan(m5,m1,"BULLISH",NOW,0.01);
   Check(f.invalid && !f.ready,"Closed far-edge breach blocks");
   Scenario(m5,m1); f=scanner.Scan(m5,m1,"NEUTRAL",NOW,0.01);
   Check(!f.gap && !f.bias,"Neutral bias blocked");
   Scenario(m5,m1); f=scanner.Scan(m5,m1,"BULLISH",NOW+60,0.01);
   Check(!f.history,"Stale history blocked");
   Scenario(m5,m1); f=scanner.Scan(m5,m1,"BULLISH",NOW,0.01);
   Check(!scanner.QuoteReady(f,FORMED+600,103,103.05,0) && f.invalid,"Expired confirmation blocked");
   PrintFormat("PHASE5 FVG SYNTHETIC CHECKS: %d/%d passed; %d failed. Not historical profitability or broker validation.",checks-failures,checks,failures);
}
