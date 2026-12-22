#ifndef AUREON_FVG_MANAGER_MQH
#define AUREON_FVG_MANAGER_MQH
#property strict
#include "RadarTrace.mqh"

// All arrays below are series of CLOSED broker chart bars (index 0 is newest).
// The same chart prices define both bullish and bearish zones; actual ask/bid
// is used only for executable-price checks. No synthetic historical ask bars.
struct FvgSetup
{
   bool history, bias, sweep, choch, displacement, gap, touched, confirmed, invalid, ready, replayComplete;
   int direction;
   datetime formed, touchTime, confirmTime;
   double low, high, midpoint, atr, tolerance, stop;
   string stage;
};

class CFVGManager
{
private:
   int m_left,m_right;
   double m_displacement,m_gapAtr,m_stopAtr,m_toleranceAtr;
   int m_expirySec,m_confirmSec;
   bool ValidBars(const MqlRates &r[],int minimum,int seconds,datetime now)
   {
      int n=ArraySize(r);
      if(n<minimum || !ArrayGetAsSeries(r) || r[0].time+seconds>now || now-r[0].time-seconds>=seconds) return false;
      for(int i=0;i<n;i++)
      {
         if(r[i].time<=0 || r[i].time+seconds>now || (i>0 && r[i-1].time<=r[i].time)) return false;
         if(!MathIsValidNumber(r[i].open) || !MathIsValidNumber(r[i].high) || !MathIsValidNumber(r[i].low) || !MathIsValidNumber(r[i].close)
            || r[i].low<=0 || r[i].low>MathMin(r[i].open,r[i].close) || r[i].high<MathMax(r[i].open,r[i].close)) return false;
      }
      return true;
   }
   double PriorATR(const MqlRates &r[],int index,int period=14)
   {
      if(index<0 || index+period>=ArraySize(r)) return 0.0;
      double sum=0;
      for(int i=index;i<index+period;i++)
         sum+=MathMax(r[i].high-r[i].low,MathMax(MathAbs(r[i].high-r[i+1].close),MathAbs(r[i].low-r[i+1].close)));
      return sum/period;
   }
   // Most recent pivot that was already confirmed BEFORE the sweep opened.
   bool Pivot(const MqlRates &r[],int before,bool high,double &level)
   {
      int size=ArraySize(r);
      for(int i=before+m_right+1;i+m_left<size && i<=before+40;i++)
      {
         bool ok=true;
         for(int j=1;j<=m_left;j++)
            if(high?r[i].high<=r[i+j].high:r[i].low>=r[i+j].low) ok=false;
         for(int j=1;j<=m_right;j++)
            if(high?r[i].high<=r[i-j].high:r[i].low>=r[i-j].low) ok=false;
         if(ok) { level=high?r[i].high:r[i].low; return true; }
      }
      return false;
   }
   bool SweepAt(const MqlRates &r[],int i,int dir,double &breakLevel)
   {
      double liquidity=0;
      if(!Pivot(r,i,dir<0,liquidity) || !Pivot(r,i,dir>0,breakLevel)) return false;
      return dir>0 ? r[i].low<liquidity && r[i].close>liquidity
                   : r[i].high>liquidity && r[i].close<liquidity;
   }
public:
   CFVGManager(int left=2,int right=2,double displacement=1.5,double gapAtr=0.05,double stopAtr=0.10,double toleranceAtr=0.05,int expiryMin=60,int confirmationMin=5)
   {
      m_left=left; m_right=right; m_displacement=displacement;
      m_gapAtr=gapAtr; m_stopAtr=stopAtr; m_toleranceAtr=toleranceAtr;
      m_expirySec=expiryMin*60; m_confirmSec=confirmationMin*60;
   }

   FvgSetup Scan(const MqlRates &m5[],const MqlRates &m1[],string bias,datetime serverNow,double tickSize)
   {
      FvgSetup f; ZeroMemory(f);
      f.stage="Waiting for complete closed M5 / M1 history";
      f.history=tickSize>0 && MathIsValidNumber(tickSize) && serverNow>0 && m_left>=1 && m_right>=1
         && ValidBars(m5,64,300,serverNow) && ValidBars(m1,90,60,serverNow);
      if(!f.history) return f;
      f.direction=bias=="BULLISH"?1:bias=="BEARISH"?-1:0;
      f.bias=f.direction!=0;
      if(!f.bias) { f.stage="Waiting for directional M15 bias"; return f; }

      // Scan newest impulse first; the third (gap-confirming) bar must have closed.
      // Track the nearest partial sequence for transparent waiting conditions.
      int best=0, maxImpulse=(int)MathMin(12,m_expirySec/300);
      for(int impulse=0;impulse<=maxImpulse;impulse++)
      {
         double atr=PriorATR(m5,impulse+1);
         if(atr<=0) continue;
         for(int s=impulse+1;s<=impulse+6;s++)
         {
            double level=0;
            if(!SweepAt(m5,s,f.direction,level)) continue;
            // No missing M5 interval between the sweep and the impulse.
            if(m5[impulse].time-m5[s].time!=(s-impulse)*300) continue;
            bool ch=f.direction>0 ? m5[impulse].close>level && m5[impulse+1].close<=level
                                   : m5[impulse].close<level && m5[impulse+1].close>=level;
            bool disp=f.direction*(m5[impulse].close-m5[impulse].open)>=m_displacement*atr;
            int strength=ch?(disp?3:2):1;
            if(strength>best) { best=strength; f.sweep=true; f.choch=ch; f.displacement=ch&&disp; }
            if(!ch || !disp || impulse==0) continue;
            int newest=impulse-1, oldest=impulse+1;
            if(m5[newest].time-m5[oldest].time!=600) continue;
            double lo=f.direction>0?m5[oldest].high:m5[newest].high;
            double hi=f.direction>0?m5[newest].low:m5[oldest].low;
            if(hi-lo<MathMax(2*tickSize,m_gapAtr*atr)) continue;
            datetime formed=m5[newest].time+300;
            if(serverNow-formed>=m_expirySec) continue;
            f.sweep=true; f.choch=true; f.displacement=true; f.gap=true;
            f.formed=formed; f.low=lo; f.high=hi; f.midpoint=(lo+hi)/2.0; f.atr=atr;
            f.tolerance=MathMin((hi-lo)/2.0,MathMax(2*tickSize,m_toleranceAtr*atr));
            double buffer=MathMax(2*tickSize,m_stopAtr*atr);
            f.stop=f.direction>0?lo-buffer:hi+buffer;
            break;
         }
         if(f.gap) break;
      }
      if(!f.sweep) { double unused=0; f.sweep=SweepAt(m5,0,f.direction,unused); }
      if(!f.gap)
      {
         f.stage=!f.sweep?"Waiting for M5 liquidity sweep":!f.choch?"Sweep detected; waiting for CHOCH close":!f.displacement?"CHOCH detected; waiting for displacement":"Displacement confirmed; waiting for M5 fair value gap";
         return f;
      }

      // Replay only M1 bars which OPENED at/after the formation close.
      // A touch and a confirmation must be distinct closed bars, in that order.
      datetime expected=f.formed;
      int n=ArraySize(m1);
      for(int i=n-16;i>=0;i--)
      {
         if(m1[i].time<f.formed) continue;
         if(m1[i].time!=expected) { f.stage="M5 gap armed; M1 history has a missing interval"; return f; }
         expected+=60;
         if(f.direction>0?m1[i].low<f.low:m1[i].high>f.high)
         {
            f.invalid=true; f.stage="M5 gap invalidated beyond far edge"; return f;
         }
         bool touches=f.direction>0?m1[i].low<=f.midpoint:m1[i].high>=f.midpoint;
         if(!f.touched && touches) { f.touched=true; f.touchTime=m1[i].time+60; continue; }
         if(!f.touched || f.confirmed) continue;
         double atr1=PriorATR(m1,i+1);
         bool reclaim=f.direction>0 ? m1[i].close>f.midpoint && m1[i].close>m1[i+1].high
                                       : m1[i].close<f.midpoint && m1[i].close<m1[i+1].low;
         if(atr1>0 && reclaim && f.direction*(m1[i].close-m1[i].open)>=0.50*atr1)
         { f.confirmed=true; f.confirmTime=m1[i].time+60; }
      }
      f.replayComplete=expected==m1[0].time+60;
      if(!f.replayComplete) f.stage="M5 gap armed; waiting for complete M1 history";
      else if(!f.touched) f.stage="M5 gap armed; waiting for midpoint retracement";
      else if(!f.confirmed) f.stage="M5 midpoint touched; waiting for M1 confirmation";
      else if(serverNow-f.confirmTime>=m_confirmSec) { f.invalid=true; f.stage="M1 confirmation expired; waiting for new M5 setup"; }
      else f.stage="M1 confirmed; waiting for executable midpoint retest";
      return f;
   }

   // Recheck live price separately; only within the zone and its midpoint tolerance.
   bool QuoteReady(FvgSetup &f,datetime serverNow,double bid,double ask,datetime attempted)
   {
      f.ready=false;
      if(!f.gap || f.invalid || !f.replayComplete || !MathIsValidNumber(bid) || !MathIsValidNumber(ask) || bid<=0 || ask<bid) return false;
      if(serverNow-f.formed>=m_expirySec || (f.confirmed && serverNow-f.confirmTime>=m_confirmSec))
      { f.invalid=true; f.stage="Setup expired"; return false; }
      if(f.direction>0?bid<f.low:ask>f.high)
      { f.invalid=true; f.stage="Live quote invalidated M5 zone"; return false; }
      if(!f.confirmed) return false;
      if(attempted>=f.formed) { f.stage="Setup already attempted; waiting for new M5 gap"; return false; }
      double price=f.direction>0?ask:bid;
      f.ready=price>=f.low && price<=f.high && MathAbs(price-f.midpoint)<=f.tolerance;
      f.stage=f.ready?"All FVG criteria met; final execution gates still apply":"M1 confirmed; waiting for executable midpoint retest";
      return f.ready;
   }

   void Trace(const FvgSetup &f,datetime utc,CRadarTrace &t)
   {
      t.Reset(utc,f.stage);
      t.Check("fvg_history","Closed bar history",f.history,"Required closed M5/M1 bars available","Waiting for complete, current history");
      t.Add("bias","M15 bias",!f.history?"NOT_EVALUATED":f.bias?"PASS":"WAIT",f.bias?"Directional M15 bias":"Awaiting directional M15 bias");
      t.Add("liquidity_sweep","M5 liquidity sweep",!f.bias?"NOT_EVALUATED":f.sweep?"PASS":"WAIT",f.sweep?"Pierced and reclaimed a previously confirmed swing":"Waiting for sweep in bias direction");
      t.Add("choch","M5 CHOCH",!f.sweep?"NOT_EVALUATED":f.choch?"PASS":"WAIT",f.choch?"Closed across the opposite confirmed swing":"Waiting for structural break close after sweep");
      t.Add("displacement","M5 displacement",!f.choch?"NOT_EVALUATED":f.displacement?"PASS":"WAIT",f.displacement?"Impulse body meets prior ATR rule":"Waiting for directional displacement");
      t.Add("fvg","M5 fair value gap",!f.displacement?"NOT_EVALUATED":f.gap?"PASS":"WAIT",f.gap?"Three closed bars formed qualifying zone":"Waiting for closed three-bar gap");
      t.Add("midpoint_retrace","M5 midpoint retrace",!f.gap||!f.replayComplete?"NOT_EVALUATED":f.touched?"PASS":"WAIT",f.touched?"Post-formation M1 candle touched midpoint":"Waiting for closed M1 touch of M5 midpoint");
      t.Add("m1_confirmation","M1 confirmation",!f.touched||!f.replayComplete?"NOT_EVALUATED":f.confirmed?"PASS":"WAIT",f.confirmed?"Later M1 close reclaimed midpoint and broke prior candle with ATR body":"Waiting for subsequent qualifying M1 close");
      t.Add("zone_valid","Zone validity",f.invalid?"BLOCKED":!f.gap||!f.replayComplete?"NOT_EVALUATED":"PASS",f.invalid?"Zone invalidated or expired":"No recorded far-edge breach or expiry");
      t.Add("entry_price","Executable midpoint retest",!f.confirmed?"NOT_EVALUATED":f.invalid?"BLOCKED":f.ready?"PASS":"WAIT",f.ready?"Correct bid/ask inside midpoint tolerance":"Waiting for fresh executable quote at midpoint");
   }
};
#endif
