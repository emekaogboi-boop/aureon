//+------------------------------------------------------------------+
//|                                                  BreakRetest.mqh |
//|                         Aureon Automated XAUUSD Execution Engine |
//|           STRAT_02_BREAK_RETEST — Structure-Break Continuation   |
//+------------------------------------------------------------------+
#property strict
#include "RadarTrace.mqh"
#include "ContinuationHistory.mqh"

struct BreakRetestSignal
{
   bool     valid;
   int      direction;       // 1 = LONG, -1 = SHORT
   double   entryPrice;
   double   stopLoss;
   double   takeProfit;
   double   beTriggerPrice;
   double   riskPct;
   string   strategyId;
};

class CBreakRetest
{
private:
   string   m_symbol;
   double   m_riskPct;
   double   m_targetRR;
   double   m_maxSpreadPrice;
   int      m_maxTradesPerDay;
   int      m_cooldownSec;
   int      m_h1Bias;           // 1 = BULLISH, -1 = BEARISH, 0 = NEUTRAL
   bool     m_setupActive;
   int      m_setupDir;         // 1 = LONG, -1 = SHORT
   double   m_breakoutLevel;
   double   m_retestExtreme;
   bool     m_retestTouched;
   int      m_m5BarsElapsed;
   datetime m_breakoutTime;
   datetime m_lastM15BarTime;
   datetime m_lastConsumedHigh;
   datetime m_lastConsumedLow;
   datetime m_lastSignalTime;
   int      m_tradesToday;
   int      m_currentDayOfYear;

   double ComputeATR(const MqlRates &rates[], int startShift, int period = 14)
   {
      if(ArraySize(rates) <= startShift + period) return 0.0;
      double sum = 0.0;
      for(int i = startShift; i < startShift + period; i++)
      {
         double tr1 = rates[i].high - rates[i].low;
         double tr2 = MathAbs(rates[i].high - rates[i + 1].close);
         double tr3 = MathAbs(rates[i].low - rates[i + 1].close);
         sum += MathMax(tr1, MathMax(tr2, tr3));
      }
      return sum / (double)period;
   }

   void UpdateH1Bias(const MqlRates &h1[])
   {
      int n = ArraySize(h1);
      if(n < 12) return;
      double h1p = 0, h2p = 0, l1p = 0, l2p = 0;
      int hCount = 0, lCount = 0;
      for(int p = 3; p < n - 2 && (hCount < 2 || lCount < 2); p++)
      {
         if(hCount < 2 && h1[p].high > h1[p+1].high && h1[p].high > h1[p+2].high && h1[p].high >= h1[p-1].high && h1[p].high >= h1[p-2].high)
         {
            if(hCount == 0) h2p = h1[p].high; else h1p = h1[p].high;
            hCount++;
         }
         if(lCount < 2 && h1[p].low < h1[p+1].low && h1[p].low < h1[p+2].low && h1[p].low <= h1[p-1].low && h1[p].low <= h1[p-2].low)
         {
            if(lCount == 0) l2p = h1[p].low; else l1p = h1[p].low;
            lCount++;
         }
      }
      if(hCount < 2 || lCount < 2) { m_h1Bias=0; return; }
      bool bull = (h2p > h1p && l2p > l1p) || (h1[1].close > h2p && l2p >= l1p);
      bool bear = (h2p < h1p && l2p < l1p) || (h1[1].close < l2p && h2p <= h1p);
      int target = (bull && !bear) ? 1 : ((bear && !bull) ? -1 : 0);
      if((m_h1Bias == 1 && target == -1) || (m_h1Bias == -1 && target == 1)) m_h1Bias = 0;
      else m_h1Bias = target;
   }

public:
   CBreakRetest(string symbol = "XAUUSDm", double riskPct = 0.20, double targetRR = 2.0, double maxSpreadPrice = 0.300, int maxTrades = 2, int cooldownMin = 30)
   {
      m_symbol = symbol; m_riskPct = riskPct; m_targetRR = targetRR; m_maxSpreadPrice = maxSpreadPrice;
      m_maxTradesPerDay = maxTrades; m_cooldownSec = cooldownMin * 60; m_h1Bias = 0;
      m_setupActive = false; m_retestTouched = false; m_lastM15BarTime = 0;
      m_lastConsumedHigh = 0; m_lastConsumedLow = 0; m_lastSignalTime = 0; m_tradesToday = 0; m_currentDayOfYear = -1;
   }

   bool IsSetupActive() const { return m_setupActive; }
   int GetSetupDir() const { return m_setupDir; }
   double GetBreakoutLevel() const { return m_breakoutLevel; }
   bool IsRetestTouched() const { return m_retestTouched; }
   int GetH1Bias() const { return m_h1Bias; }

   datetime GetFormation() const { return m_breakoutTime; }

   void ConfirmFill() { m_setupActive=false; }

   BreakRetestSignal Evaluate(datetime utcNow, double bid, double ask, int tradesToday, datetime lastFillUtc, CRadarTrace &trace)
   {
      BreakRetestSignal sig; sig.valid = false; sig.strategyId = "STRAT_02_BREAK_RETEST"; sig.riskPct = m_riskPct;
      trace.Reset(utcNow,"Waiting for H1 / M15 / M5 history");
      m_tradesToday=tradesToday; m_lastSignalTime=lastFillUtc;

      MqlRates h1[], m15[], m5[];
      ArraySetAsSeries(h1, true); ArraySetAsSeries(m15, true); ArraySetAsSeries(m5, true);
      if(CopyRates(m_symbol, PERIOD_H1, 0, 50, h1) < 38) return sig;
      if(CopyRates(m_symbol, PERIOD_M15, 0, 45, m15) < 40) return sig;
      if(CopyRates(m_symbol, PERIOD_M5, 0, 25, m5) < 20) return sig;

      return EvaluateRates(utcNow,TimeTradeServer(),bid,ask,tradesToday,lastFillUtc,(int)SymbolInfoInteger(m_symbol,SYMBOL_DIGITS),h1,m15,m5,trace);
   }

   // Evaluation only. Rate arrays include current index 0; synthetic and live calls share this path.
   BreakRetestSignal EvaluateRates(datetime utcNow, datetime serverNow, double bid, double ask, int tradesToday, datetime lastFillUtc, int digits, const MqlRates &h1[], const MqlRates &m15[], const MqlRates &m5[], CRadarTrace &trace)
   {
      BreakRetestSignal sig; sig.valid = false; sig.strategyId = "STRAT_02_BREAK_RETEST"; sig.riskPct = m_riskPct;
      trace.Reset(utcNow,"Waiting for H1 / M15 / M5 history");
      m_tradesToday=tradesToday; m_lastSignalTime=lastFillUtc;

      if(digits<0 || digits>8 || !MathIsValidNumber(bid) || !MathIsValidNumber(ask) || bid<=0 || ask<bid ||
         !ContinuationHistoryValid(h1,38,3600,serverNow) ||
         !ContinuationHistoryValid(m15,40,900,serverNow) ||
         !ContinuationHistoryValid(m5,20,300,serverNow)) return sig;
      trace.Add("history","Price history","PASS","Required rate reads returned data");
      UpdateH1Bias(h1);
      if(m15[1].time > m_lastM15BarTime)
      {
         m_lastM15BarTime = m15[1].time;
         double atrM15 = ComputeATR(m15, 2, 14);
         double bodyM15 = MathAbs(m15[1].close - m15[1].open);
         if(atrM15 > 0.0 && bodyM15 >= 1.0 * atrM15)
         {
            double pHigh = 0, pLow = 0; datetime tHigh = 0, tLow = 0;
            for(int p = 4; p < 38; p++)
            {
               if(tHigh == 0 && m15[p].high > m15[p+1].high && m15[p].high > m15[p+2].high && m15[p].high >= m15[p-1].high && m15[p].high >= m15[p-2].high) { pHigh = m15[p].high; tHigh = m15[p].time; }
               if(tLow == 0 && m15[p].low < m15[p+1].low && m15[p].low < m15[p+2].low && m15[p].low <= m15[p-1].low && m15[p].low <= m15[p-2].low) { pLow = m15[p].low; tLow = m15[p].time; }
               if(tHigh > 0 && tLow > 0) break;
            }
            if(m_h1Bias == 1 && tHigh > 0 && tHigh != m_lastConsumedHigh && m15[1].close > m15[1].open && m15[1].close > pHigh && m15[1].open <= pHigh)
            {
               m_lastConsumedHigh = tHigh; m_setupActive = true; m_setupDir = 1; m_breakoutLevel = pHigh;
               m_breakoutTime = m15[0].time; m_m5BarsElapsed = 0; m_retestTouched = false; m_retestExtreme = 0.0;
            }
            else if(m_h1Bias == -1 && tLow > 0 && tLow != m_lastConsumedLow && m15[1].close < m15[1].open && m15[1].close < pLow && m15[1].open >= pLow)
            {
               m_lastConsumedLow = tLow; m_setupActive = true; m_setupDir = -1; m_breakoutLevel = pLow;
               m_breakoutTime = m15[0].time; m_m5BarsElapsed = 0; m_retestTouched = false; m_retestExtreme = 0.0;
            }
         }
      }

      trace.Check("bias","H1 bias",m_h1Bias!=0,"Directional H1 bias","Waiting for directional H1 bias");
      trace.Check("breakout","M15 displacement break",m_setupActive,"Active structure break","Waiting for qualifying structure break");
      if(!m_setupActive) { trace.Stage(m_h1Bias==0?"Waiting for H1 bias":"Waiting for M15 displacement break"); return sig; }
      if((m_setupDir == 1 && m_h1Bias != 1) || (m_setupDir == -1 && m_h1Bias != -1)) { m_setupActive = false; trace.Stage("Break invalidated by H1 bias"); return sig; }
      if(m5[1].time < m_breakoutTime) { trace.Stage("Waiting for next M5 candle after break"); return sig; }

      if(m5[1].time<m_breakoutTime || m5[1].time-m_breakoutTime>=12*300) { m_setupActive = false; trace.Stage("Break retest expired"); return sig; }
      double atrM5 = ComputeATR(m5, 2, 14);
      if(atrM5 <= 0.0) { trace.Stage("Waiting for valid M5 ATR"); return sig; }

      double band = 0.10 * atrM5;
      if((m_setupDir==1 && m5[1].close<m_breakoutLevel-band) || (m_setupDir==-1 && m5[1].close>m_breakoutLevel+band))
      { m_setupActive=false; trace.Stage("Retest closed beyond invalidation band"); return sig; }
      bool canTrade = (m_tradesToday >= 0 && m_tradesToday < m_maxTradesPerDay) && ((ask - bid) <= m_maxSpreadPrice) && (m_lastSignalTime == 0 || (utcNow - m_lastSignalTime) >= m_cooldownSec);

      trace.Gate("trade_limit","Daily trade limit",m_tradesToday>=0 && m_tradesToday<m_maxTradesPerDay,"Below limit","Daily limit reached or deal history unavailable");
      trace.Gate("spread","Strategy spread",(ask-bid)<=m_maxSpreadPrice,"Within price spread limit","Spread too wide");
      trace.Gate("cooldown","Cooldown",m_lastSignalTime==0 || utcNow-m_lastSignalTime>=m_cooldownSec,"Cooldown clear","Waiting for cooldown");
      if(m_setupDir == 1)
      {
         if(m5[1].low <= m_breakoutLevel + band && m5[1].high >= m_breakoutLevel - band)
         {
            m_retestExtreme = (!m_retestTouched) ? m5[1].low : MathMin(m_retestExtreme, m5[1].low);
            m_retestTouched = true;
         }
         trace.Check("retest","M5 retest",m_retestTouched,"Retest band touched","Waiting for M5 retest");
         bool candleOk=(m5[1].close > m5[1].open && m5[1].close > m_breakoutLevel && (m5[1].close - m5[1].open) >= 0.50 * atrM5);
         trace.Check("confirmation","M5 confirmation",candleOk,"Directional close and body meet rule","Waiting for qualifying M5 candle");
         trace.Stage(!canTrade?"Blocked by strategy trade limit, spread or cooldown":!m_retestTouched?"Waiting for M5 retest":!candleOk?"Retest touched; waiting for M5 confirmation":"Checking stop distance");
         if(canTrade && m_retestTouched && m5[1].close > m5[1].open && m5[1].close > m_breakoutLevel && (m5[1].close - m5[1].open) >= 0.50 * atrM5)
         {
            double sl = NormalizeDouble(m_retestExtreme - 0.10 * atrM5, digits);
            double risk = ask - sl;
            trace.Check("stop_distance","Stop distance",risk>0.0,"Positive stop distance","Invalid stop distance");
            if(risk > 0.0) { sig.valid = true; sig.direction = 1; sig.entryPrice = ask; sig.stopLoss = sl; sig.takeProfit = NormalizeDouble(ask + m_targetRR * risk, digits); sig.beTriggerPrice = NormalizeDouble(ask + risk, digits);  }
         }
      }
      else
      {
         if(m5[1].high >= m_breakoutLevel - band && m5[1].low <= m_breakoutLevel + band)
         {
            m_retestExtreme = (!m_retestTouched) ? m5[1].high : MathMax(m_retestExtreme, m5[1].high);
            m_retestTouched = true;
         }
         trace.Check("retest","M5 retest",m_retestTouched,"Retest band touched","Waiting for M5 retest");
         bool candleOk=(m5[1].close < m5[1].open && m5[1].close < m_breakoutLevel && (m5[1].open - m5[1].close) >= 0.50 * atrM5);
         trace.Check("confirmation","M5 confirmation",candleOk,"Directional close and body meet rule","Waiting for qualifying M5 candle");
         trace.Stage(!canTrade?"Blocked by strategy trade limit, spread or cooldown":!m_retestTouched?"Waiting for M5 retest":!candleOk?"Retest touched; waiting for M5 confirmation":"Checking stop distance");
         if(canTrade && m_retestTouched && m5[1].close < m5[1].open && m5[1].close < m_breakoutLevel && (m5[1].open - m5[1].close) >= 0.50 * atrM5)
         {
            double sl = NormalizeDouble(m_retestExtreme + 0.10 * atrM5, digits);
            double risk = sl - bid;
            trace.Check("stop_distance","Stop distance",risk>0.0,"Positive stop distance","Invalid stop distance");
            if(risk > 0.0) { sig.valid = true; sig.direction = -1; sig.entryPrice = bid; sig.stopLoss = sl; sig.takeProfit = NormalizeDouble(bid - m_targetRR * risk, digits); sig.beTriggerPrice = NormalizeDouble(bid - risk, digits);  }
         }
      }
      if(sig.valid) trace.Stage("Break/retest signal valid; submission not checked yet");
      return sig;
   }
};
