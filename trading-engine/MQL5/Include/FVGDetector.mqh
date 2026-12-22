#ifndef AUREON_FVG_DETECTOR_MQH
#define AUREON_FVG_DETECTOR_MQH
//+------------------------------------------------------------------+
//|                                                 FVGDetector.mqh  |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                     BID & ASK FVG M5/M1 Detection|
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

enum FVGDirection
{
   FVG_BULLISH,
   FVG_BEARISH
};

enum FVGStateEnum
{
   FVG_STATE_DETECTED,
   FVG_STATE_CONFIRMED,
   FVG_STATE_ACTIVE,
   FVG_STATE_APPROACHING,
   FVG_STATE_TOUCHED,
   FVG_STATE_MITIGATED,
   FVG_STATE_INVALIDATED,
   FVG_STATE_EXPIRED,
   FVG_STATE_TRADED
};

struct FairValueGapStruct
{
   string         direction; // "BULLISH" or "BEARISH"
   double         top;
   double         bottom;
   double         midpoint;
   datetime       created_at_utc;
   FVGStateEnum   state;
   string         timeframe; // "M5" or "M1"
};

class CFVGDetector
{
private:
   double m_minGapPoints;

public:
   CFVGDetector(double minGapPoints = 1.0)
   {
      m_minGapPoints = minGapPoints;
   }

   int DetectFVGs(const MqlRates &candles[], string side, string timeframe, FairValueGapStruct &outFvgs[])
   {
      ArrayResize(outFvgs, 0);
      int n = ArraySize(candles);
      if(n < 3) return 0;

      bool series=ArrayGetAsSeries(candles);
      const MqlRates c3 = candles[series?2:n-3];
      const MqlRates c1 = candles[series?0:n-1];

      if(side == "BID")
      {
         // Bullish FVG on BID: c1.low > c3.high
         if(c1.low > c3.high)
         {
            double gap = c1.low - c3.high;
            if(gap >= m_minGapPoints)
            {
               int sz = ArraySize(outFvgs);
               ArrayResize(outFvgs, sz + 1);
               outFvgs[sz].direction = "BULLISH";
               outFvgs[sz].top = c1.low;
               outFvgs[sz].bottom = c3.high;
               outFvgs[sz].midpoint = (c1.low + c3.high) / 2.0;
               outFvgs[sz].created_at_utc = c1.time;
               outFvgs[sz].state = FVG_STATE_DETECTED;
               outFvgs[sz].timeframe = timeframe;
            }
         }
      }
      else if(side == "ASK")
      {
         // Bearish FVG on ASK: c1.high < c3.low
         if(c1.high < c3.low)
         {
            double gap = c3.low - c1.high;
            if(gap >= m_minGapPoints)
            {
               int sz = ArraySize(outFvgs);
               ArrayResize(outFvgs, sz + 1);
               outFvgs[sz].direction = "BEARISH";
               outFvgs[sz].top = c3.low;
               outFvgs[sz].bottom = c1.high;
               outFvgs[sz].midpoint = (c3.low + c1.high) / 2.0;
               outFvgs[sz].created_at_utc = c1.time;
               outFvgs[sz].state = FVG_STATE_DETECTED;
               outFvgs[sz].timeframe = timeframe;
            }
         }
      }

      return ArraySize(outFvgs);
   }

   double RefineWithM1(const FairValueGapStruct &m5Fvg, const MqlRates &m1Candles[])
   {
      FairValueGapStruct m1Fvgs[];
      string side = (m5Fvg.direction == "BULLISH") ? "BID" : "ASK";
      DetectFVGs(m1Candles, side, "M1", m1Fvgs);

      double refinedMidpoint = m5Fvg.midpoint;
      for(int i = 0; i < ArraySize(m1Fvgs); i++)
      {
         if(m1Fvgs[i].direction == m5Fvg.direction && 
            m1Fvgs[i].bottom >= m5Fvg.bottom && 
            m1Fvgs[i].top <= m5Fvg.top)
         {
            refinedMidpoint = m1Fvgs[i].midpoint;
         }
      }
      return refinedMidpoint;
   }
};

#endif
