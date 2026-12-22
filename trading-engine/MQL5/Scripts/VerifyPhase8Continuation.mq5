// Closed-bar phase 8 fixture; matches tests/test_continuation_v2.py. No trade calls.
#property strict
#property script_show_inputs
#include "../Include/BreakRetest.mqh"
#include "../Include/BreakerBlock.mqh"
const datetime NOW=1800000000;
int checks=0,failures=0;
void Check(bool ok,string label)
{
   checks++;
   if(!ok) { failures++; Print("FAIL: ",label); } else Print("PASS: ",label);
}
void SetBar(MqlRates &b,datetime at,double o,double h,double l,double c)
{
   ZeroMemory(b); b.time=at; b.open=o; b.high=h; b.low=l; b.close=c;
}
void Flat(MqlRates &a[],datetime now,int step,int closed)
{
   ArrayResize(a,closed+1); ArraySetAsSeries(a,true);
   for(int i=0;i<=closed;i++) SetBar(a[i],now-i*step,100,101,99,100);
}
void Put(MqlRates &a[],int i,double o,double h,double l,double c)
{
   SetBar(a[i+1],a[i+1].time,o,h,l,c);
}
void Bias(MqlRates &a[],datetime now,int step,int closed)
{
   Flat(a,now,step,closed);
   Put(a,5,100,110,99,100); Put(a,11,100,106,99,100);
   Put(a,8,100,101,96,100); Put(a,14,100,101,92,100);
}
void Mirror(MqlRates &a[])
{
   for(int i=0;i<ArraySize(a);i++)
   {
      double hi=a[i].high;
      a[i].open=200-a[i].open; a[i].high=200-a[i].low;
      a[i].low=200-hi; a[i].close=200-a[i].close;
   }
}
void Advance(MqlRates &a[],int step,double o,double h,double l,double c,int d)
{
   for(int i=ArraySize(a)-1;i>1;i--) a[i]=a[i-1];
   if(d==1) SetBar(a[1],a[0].time,o,h,l,c);
   else SetBar(a[1],a[0].time,200-o,200-l,200-h,200-c);
   SetBar(a[0],a[0].time+step,100,101,99,100);
}
void TestBR(int d)
{
   MqlRates h1[],m15[],m5[];
   Bias(h1,NOW,3600,49); Flat(m15,NOW,900,44); Flat(m5,NOW,300,24);
   Put(m15,4,100,105,99,100); Put(m15,0,102,111,101,110);
   if(d<0) { Mirror(h1); Mirror(m15); Mirror(m5); }
   CBreakRetest br("XAUUSD",1.0,2.0,0.5,2,30); CRadarTrace trace;
   double bid=d>0?106:93.95, ask=d>0?106.05:94;
   BreakRetestSignal s=br.EvaluateRates(NOW,NOW,bid,ask,0,0,2,h1,m15,m5,trace);
   Check(!s.valid && br.IsSetupActive() && br.GetSetupDir()==d,"BR break armed; no same-bar confirmation");
   Advance(m5,300,104,107,103.8,106.4,d);
   s=br.EvaluateRates(NOW+300,NOW+300,bid,ask,0,0,2,h1,m15,m5,trace);
   Check(s.valid && s.direction==d && MathAbs(s.stopLoss-(d>0?103.6:96.4))<1e-8,"BR later retest, expected stop");
   Check(br.IsSetupActive(),"BR signal observation does not consume");
   s=br.EvaluateRates(NOW+300,NOW+300,bid,ask,2,0,2,h1,m15,m5,trace);
   Check(!s.valid,"BR cap");
   s=br.EvaluateRates(NOW+300,NOW+300,bid,ask,1,NOW,2,h1,m15,m5,trace);
   Check(!s.valid,"BR cooldown");
   br.ConfirmFill();
   s=br.EvaluateRates(NOW+300,NOW+300,bid,ask,0,0,2,h1,m15,m5,trace);
   Check(!s.valid && !br.IsSetupActive(),"BR fill consumes setup");
}
void TestBB(int d)
{
   MqlRates h4[],h1[],m15[],m5[];
   Bias(h4,NOW,14400,39); Flat(h1,NOW,3600,49);
   Put(h1,4,100,101,95,100); Put(h1,1,100,104,99,103); Put(h1,0,100,101,93,94);
   Flat(m15,NOW,900,29); Flat(m5,NOW,300,24);
   if(d<0) { Mirror(h4); Mirror(h1); Mirror(m15); Mirror(m5); }
   CBreakerBlock bb("XAUUSD",1.0,2.0,0.5,2,30); CRadarTrace trace;
   double bid=d>0?106:93.95, ask=d>0?106.05:94;
   BreakerSignal s=bb.EvaluateRates(NOW,NOW,bid,ask,0,0,2,h4,h1,m15,m5,trace);
   Check(!s.valid && !bb.IsBreakerActive(),"BB order block, no conversion yet");
   Advance(h1,3600,94,108,93,106,d);
   datetime t=NOW+3600; Flat(m15,t,900,29); Flat(m5,t,300,24);
   s=bb.EvaluateRates(t,t,bid,ask,0,0,2,h4,h1,m15,m5,trace);
   Check(!s.valid && bb.IsBreakerActive() && !bb.IsM15Reacted(),"BB conversion cannot react beforehand");
   Advance(m15,900,100,104,99,103,d); t+=900; Flat(m5,t,300,24);
   s=bb.EvaluateRates(t,t,bid,ask,0,0,2,h4,h1,m15,m5,trace);
   Check(!s.valid && bb.IsM15Reacted(),"BB M15 reaction cannot be simultaneous M5 confirmation");
   Advance(m5,300,102,105,101,104,d); t+=300;
   s=bb.EvaluateRates(t,t,bid,ask,0,0,2,h4,h1,m15,m5,trace);
   Check(s.valid && s.direction==d && MathAbs(s.stopLoss-(d>0?98.8:101.2))<1e-8,"BB later M5 confirmation, expected stop");
   Check(bb.IsBreakerActive(),"BB signal observation does not consume");
   bb.ConfirmFill(); Check(!bb.IsBreakerActive(),"BB fill consumes setup");
}
void OnStart()
{
   TestBR(1); TestBR(-1); TestBB(1); TestBB(-1);
   MqlRates h1[],m15[],m5[];
   Bias(h1,NOW,3600,49); Flat(m15,NOW,900,44); Flat(m5,NOW,300,24);
   Put(h1,5,100,105,99,100); Put(h1,0,100,101,90,95);
   CBreakRetest br("XAUUSD",1,2,0.5,2,30); CRadarTrace trace;
   BreakRetestSignal s=br.EvaluateRates(NOW,NOW,106,106.05,0,0,2,h1,m15,m5,trace);
   Check(br.GetH1Bias()==-1,"Corrected bearish fallback");
   m5[1].time=m5[0].time;
   Check(!ContinuationHistoryValid(m5,20,300,NOW),"Reject malformed history");
   PrintFormat("PHASE8 CONTINUATION SYNTHETIC CHECKS: %d/%d passed; %d failed. Not historical or broker validation.",checks-failures,checks,failures);
}
