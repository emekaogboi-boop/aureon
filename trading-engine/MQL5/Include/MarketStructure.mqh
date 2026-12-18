//+------------------------------------------------------------------+
//|                                               MarketStructure.mqh|
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                  Deterministic Swing & Bias      |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

struct SwingPoint { int index; datetime timestamp_utc; double price; bool is_high; };
struct SweepEvent { string type; double level; datetime timestamp_utc; int index; };
struct ChoCHEvent { string type; datetime timestamp_utc; double price; };

class CMarketStructure
{
private:
   int m_swingLeft;
   int m_swingRight;
   double m_displacementMult;
public:
   CMarketStructure(int l=2, int r=2, double mult=1.5) { m_swingLeft=l; m_swingRight=r; m_displacementMult=mult; }
   double CalculateATR(const MqlRates &rates[], int period=14)
   {
      int n=ArraySize(rates); if(n<2) return 1.0;
      double trSum=0.0; int count=0;
      for(int i=1; i<n && i<=period; i++)
      {
         double hl=rates[i].high-rates[i].low;
         double hc=MathAbs(rates[i].high-rates[i-1].close);
         double lc=MathAbs(rates[i].low-rates[i-1].close);
         trSum+=MathMax(hl,MathMax(hc,lc)); count++;
      }
      return (count>0)?(trSum/count):1.0;
   }
   void DetectSwingPoints(const MqlRates &rates[], SwingPoint &highs[], SwingPoint &lows[])
   {
      ArrayResize(highs,0); ArrayResize(lows,0); int n=ArraySize(rates);
      if(n<(m_swingLeft+m_swingRight+1)) return;
      for(int i=m_swingLeft; i<n-m_swingRight; i++)
      {
         bool isHigh=true, isLow=true; double curH=rates[i].high, curL=rates[i].low;
         for(int l=1; l<=m_swingLeft; l++) { if(rates[i-l].high>=curH) isHigh=false; if(rates[i-l].low<=curL) isLow=false; }
         for(int r=1; r<=m_swingRight; r++) { if(rates[i+r].high>=curH) isHigh=false; if(rates[i+r].low<=curL) isLow=false; }
         if(isHigh) { int sz=ArraySize(highs); ArrayResize(highs,sz+1); highs[sz].index=i; highs[sz].timestamp_utc=rates[i].time; highs[sz].price=curH; highs[sz].is_high=true; }
         if(isLow) { int sz=ArraySize(lows); ArrayResize(lows,sz+1); lows[sz].index=i; lows[sz].timestamp_utc=rates[i].time; lows[sz].price=curL; lows[sz].is_high=false; }
      }
   }
   string DetermineM15Bias(const MqlRates &m15Rates[])
   {
      SwingPoint highs[], lows[]; DetectSwingPoints(m15Rates,highs,lows);
      int hSz=ArraySize(highs), lSz=ArraySize(lows); if(hSz<1 || lSz<1) return "NEUTRAL";
      double lastH=highs[hSz-1].price, prevH=(hSz>=2)?highs[hSz-2].price:lastH;
      double lastL=lows[lSz-1].price, prevL=(lSz>=2)?lows[lSz-2].price:lastL;
      if(lastH>prevH && lastL>prevL) return "BULLISH";
      if(lastH<prevH && lastL<prevL) return "BEARISH";
      int n=ArraySize(m15Rates);
      if(n>0) { if(m15Rates[n-1].close>lastH) return "BULLISH"; if(m15Rates[n-1].close<lastL) return "BEARISH"; }
      return "NEUTRAL";
   }
   bool DetectLiquiditySweep(const MqlRates &rates[], const SwingPoint &highs[], const SwingPoint &lows[], SweepEvent &sweep)
   {
      int n=ArraySize(rates); if(n==0) return false; const MqlRates latest=rates[n-1];
      for(int i=0; i<ArraySize(highs); i++) { if(highs[i].index<n-1 && latest.high>highs[i].price && latest.close<highs[i].price) { sweep.type="BEARISH_SWEEP"; sweep.level=highs[i].price; sweep.timestamp_utc=latest.time; sweep.index=n-1; return true; } }
      for(int i=0; i<ArraySize(lows); i++) { if(lows[i].index<n-1 && latest.low<lows[i].price && latest.close>lows[i].price) { sweep.type="BULLISH_SWEEP"; sweep.level=lows[i].price; sweep.timestamp_utc=latest.time; sweep.index=n-1; return true; } }
      return false;
   }
   bool DetectChoCHAndDisplacement(const MqlRates &rates[], const SweepEvent &sweep, double atrVal, ChoCHEvent &choch)
   {
      int n=ArraySize(rates); if(n==0) return false; const MqlRates latest=rates[n-1];
      double bodySize=MathAbs(latest.close-latest.open), totalRange=latest.high-latest.low; if(totalRange==0.0) return false;
      bool isDisp=(bodySize>=(m_displacementMult*atrVal));
      if(sweep.type=="BULLISH_SWEEP" && latest.close>latest.open && isDisp) { choch.type="BULLISH_CHOCH"; choch.timestamp_utc=latest.time; choch.price=latest.close; return true; }
      if(sweep.type=="BEARISH_SWEEP" && latest.close<latest.open && isDisp) { choch.type="BEARISH_CHOCH"; choch.timestamp_utc=latest.time; choch.price=latest.close; return true; }
      return false;
   }
};
