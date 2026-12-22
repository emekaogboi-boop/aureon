//+------------------------------------------------------------------+
//|                                                 BreakerBlock.mqh |
//|                         Aureon Automated XAUUSD Execution Engine |
//|           STRAT_03_BREAKER_BLOCK — Failed Order Block Reversal   |
//+------------------------------------------------------------------+
#property strict
#include "RadarTrace.mqh"

struct BreakerSignal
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

struct H1OrderBlock
{
   bool     active;
   int      kind;            // 1 = BULLISH_OB, -1 = BEARISH_OB
   double   low;
   double   high;
   double   midpoint;
   datetime createdTime;
   int      h1BarsAge;
};

class CBreakerBlock
{
private:
   string       m_symbol;
   double       m_riskPct;
   double       m_targetRR;
   double       m_maxSpreadPrice;
   int          m_maxTradesPerDay;
   int          m_cooldownSec;
   int          m_h4Bias;            // 1 = BULLISH, -1 = BEARISH, 0 = NEUTRAL
   H1OrderBlock m_obs[8];
   bool         m_breakerActive;
   int          m_breakerDir;        // 1 = LONG, -1 = SHORT
   double       m_breakerLow;
   double       m_breakerHigh;
   double       m_breakerMid;
   datetime     m_convertedTime;
   int          m_breakerH1Age;
   bool         m_m15Reacted;
   int          m_m15BarsSinceConv;
   datetime     m_lastH1BarTime;
   datetime     m_lastM15BarTime;
   datetime     m_lastConsumedH1High;
   datetime     m_lastConsumedH1Low;
   datetime     m_lastSignalTime;
   int          m_tradesToday;
   int          m_currentDayOfYear;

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

   void UpdateH4Bias(const MqlRates &h4[])
   {
      int n = ArraySize(h4);
      if(n < 12) return;
      double h1 = 0, h2 = 0, l1 = 0, l2 = 0;
      int hCount = 0, lCount = 0;
      for(int p = 3; p < n - 2 && (hCount < 2 || lCount < 2); p++)
      {
         if(hCount < 2 && h4[p].high > h4[p+1].high && h4[p].high > h4[p+2].high && h4[p].high >= h4[p-1].high && h4[p].high >= h4[p-2].high)
         {
            if(hCount == 0) h2 = h4[p].high; else h1 = h4[p].high;
            hCount++;
         }
         if(lCount < 2 && h4[p].low < h4[p+1].low && h4[p].low < h4[p+2].low && h4[p].low <= h4[p-1].low && h4[p].low <= h4[p-2].low)
         {
            if(lCount == 0) l2 = h4[p].low; else l1 = h4[p].low;
            lCount++;
         }
      }
      if(hCount < 2 || lCount < 2) return;
      bool bull = (h2 > h1 && l2 > l1) || (h4[1].close > h2 && l2 >= l1);
      bool bear = (h2 < h1 && l2 < l1) || (h4[1].close < l2 && h2 <= l1);
      int target = (bull && !bear) ? 1 : ((bear && !bull) ? -1 : 0);
      if((m_h4Bias == 1 && target == -1) || (m_h4Bias == -1 && target == 1)) m_h4Bias = 0;
      else m_h4Bias = target;
   }

public:
   CBreakerBlock(string symbol = "XAUUSDm", double riskPct = 0.20, double targetRR = 2.0, double maxSpreadPrice = 0.300, int maxTrades = 2, int cooldownMin = 30)
   {
      m_symbol = symbol; m_riskPct = riskPct; m_targetRR = targetRR; m_maxSpreadPrice = maxSpreadPrice;
      m_maxTradesPerDay = maxTrades; m_cooldownSec = cooldownMin * 60; m_h4Bias = 0;
      m_breakerActive = false; m_m15Reacted = false; m_lastH1BarTime = 0; m_lastM15BarTime = 0;
      m_lastConsumedH1High = 0; m_lastConsumedH1Low = 0; m_lastSignalTime = 0; m_tradesToday = 0; m_currentDayOfYear = -1;
      for(int i = 0; i < 8; i++) m_obs[i].active = false;
   }

   bool IsBreakerActive() const { return m_breakerActive; }
   int GetBreakerDir() const { return m_breakerDir; }
   double GetBreakerLow() const { return m_breakerLow; }
   double GetBreakerHigh() const { return m_breakerHigh; }
   double GetBreakerMid() const { return m_breakerMid; }
   bool IsM15Reacted() const { return m_m15Reacted; }
   int GetH4Bias() const { return m_h4Bias; }

   BreakerSignal Evaluate(datetime utcNow, double bid, double ask, CRadarTrace &trace)
   {
      BreakerSignal sig; sig.valid = false; sig.strategyId = "STRAT_03_BREAKER_BLOCK"; sig.riskPct = m_riskPct;
      trace.Reset(utcNow,"Waiting for H4 / H1 / M15 / M5 history");
      MqlDateTime dt; TimeToStruct(utcNow, dt);
      if(dt.day_of_year != m_currentDayOfYear) { m_currentDayOfYear = dt.day_of_year; m_tradesToday = 0; }

      MqlRates h4[], h1[], m15[], m5[];
      ArraySetAsSeries(h4, true); ArraySetAsSeries(h1, true); ArraySetAsSeries(m15, true); ArraySetAsSeries(m5, true);
      if(CopyRates(m_symbol, PERIOD_H4, 0, 40, h4) < 15) return sig;
      if(CopyRates(m_symbol, PERIOD_H1, 0, 50, h1) < 15) return sig;
      if(CopyRates(m_symbol, PERIOD_M15, 0, 30, m15) < 20) return sig;
      if(CopyRates(m_symbol, PERIOD_M5, 0, 25, m5) < 20) return sig;

      trace.Add("history","Price history","PASS","Required rate reads returned data");
      UpdateH4Bias(h4);
      if(h1[1].time > m_lastH1BarTime)
      {
         m_lastH1BarTime = h1[1].time;
         if(m_breakerActive && ++m_breakerH1Age > 48) m_breakerActive = false;
         for(int i = 0; i < 8; i++)
         {
            if(!m_obs[i].active) continue;
            if(++m_obs[i].h1BarsAge > 48) { m_obs[i].active = false; continue; }
            if(m_obs[i].kind == -1 && h1[1].close > m_obs[i].high && m_h4Bias == 1)
            {
               m_breakerActive = true; m_breakerDir = 1; m_breakerLow = m_obs[i].low; m_breakerHigh = m_obs[i].high;
               m_breakerMid = m_obs[i].midpoint; m_convertedTime = h1[0].time; m_breakerH1Age = 0; m_m15Reacted = false; m_m15BarsSinceConv = 0;
               m_obs[i].active = false;
            }
            else if(m_obs[i].kind == 1 && h1[1].close < m_obs[i].low && m_h4Bias == -1)
            {
               m_breakerActive = true; m_breakerDir = -1; m_breakerLow = m_obs[i].low; m_breakerHigh = m_obs[i].high;
               m_breakerMid = m_obs[i].midpoint; m_convertedTime = h1[0].time; m_breakerH1Age = 0; m_m15Reacted = false; m_m15BarsSinceConv = 0;
               m_obs[i].active = false;
            }
         }
         double pHigh = 0, pLow = 0; datetime tHigh = 0, tLow = 0;
         for(int p = 3; p < 35; p++)
         {
            if(tHigh == 0 && h1[p].high > h1[p+1].high && h1[p].high > h1[p+2].high && h1[p].high >= h1[p-1].high && h1[p].high >= h1[p-2].high) { pHigh = h1[p].high; tHigh = h1[p].time; }
            if(tLow == 0 && h1[p].low < h1[p+1].low && h1[p].low < h1[p+2].low && h1[p].low <= h1[p-1].low && h1[p].low <= h1[p-2].low) { pLow = h1[p].low; tLow = h1[p].time; }
            if(tHigh > 0 && tLow > 0) break;
         }
         if(tHigh > 0 && tHigh != m_lastConsumedH1High && h1[1].close > pHigh)
         {
            m_lastConsumedH1High = tHigh;
            for(int k = 2; k <= 6; k++) if(h1[k].close < h1[k].open) { for(int s = 0; s < 8; s++) if(!m_obs[s].active) { m_obs[s].active = true; m_obs[s].kind = 1; m_obs[s].low = h1[k].low; m_obs[s].high = h1[k].high; m_obs[s].midpoint = 0.5*(h1[k].low+h1[k].high); m_obs[s].h1BarsAge = 0; break; } break; }
         }
         else if(tLow > 0 && tLow != m_lastConsumedH1Low && h1[1].close < pLow)
         {
            m_lastConsumedH1Low = tLow;
            for(int k = 2; k <= 6; k++) if(h1[k].close > h1[k].open) { for(int s = 0; s < 8; s++) if(!m_obs[s].active) { m_obs[s].active = true; m_obs[s].kind = -1; m_obs[s].low = h1[k].low; m_obs[s].high = h1[k].high; m_obs[s].midpoint = 0.5*(h1[k].low+h1[k].high); m_obs[s].h1BarsAge = 0; break; } break; }
         }
      }

      trace.Check("bias","H4 bias",m_h4Bias!=0,"Directional H4 bias","Waiting for directional H4 bias");
      trace.Check("breaker","H1 breaker conversion",m_breakerActive,"Active converted order block","Waiting for H1 breaker conversion");
      if(!m_breakerActive) { trace.Stage(m_h4Bias==0?"Waiting for H4 bias":"Waiting for H1 breaker conversion"); return sig; }
      if((m_breakerDir == 1 && m_h4Bias != 1) || (m_breakerDir == -1 && m_h4Bias != -1)) { m_breakerActive = false; trace.Stage("Breaker invalidated by H4 bias"); return sig; }

      if(m15[1].time > m_lastM15BarTime && m15[0].time > m_convertedTime)
      {
         m_lastM15BarTime = m15[1].time;
         if(++m_m15BarsSinceConv > 12 && !m_m15Reacted) { m_breakerActive = false; trace.Stage("Breaker reaction expired"); return sig; }
         double atrM15 = ComputeATR(m15, 1, 14);
         if(atrM15 > 0.0 && !m_m15Reacted && m15[1].low <= m_breakerHigh && m15[1].high >= m_breakerLow && MathAbs(m15[1].close - m15[1].open) >= 0.50 * atrM15)
         {
            if((m_breakerDir == 1 && m15[1].close > m15[1].open && m15[1].close > m_breakerMid) || (m_breakerDir == -1 && m15[1].close < m15[1].open && m15[1].close < m_breakerMid))
               m_m15Reacted = true;
         }
      }

      double atrM5 = ComputeATR(m5, 1, 14);
      trace.Check("reaction","M15 reaction",m_m15Reacted,"Zone reaction meets rule","Waiting for M15 reaction at breaker zone");
      trace.Check("m5_data","M5 candle and ATR",m5[0].time>m_convertedTime && atrM5>0.0,"M5 data valid after conversion","Waiting for M5 data after conversion");
      if(!m_m15Reacted || m5[0].time <= m_convertedTime || atrM5 <= 0.0) { trace.Stage(!m_m15Reacted?"Breaker armed; waiting for M15 reaction":"Waiting for valid M5 candle and ATR"); return sig; }

      bool canTrade = (m_tradesToday < m_maxTradesPerDay) && ((ask - bid) <= m_maxSpreadPrice) && (m_lastSignalTime == 0 || (utcNow - m_lastSignalTime) >= m_cooldownSec);
      trace.Gate("trade_limit","Daily trade limit",m_tradesToday<m_maxTradesPerDay,"Below limit","Daily limit reached");
      trace.Gate("spread","Strategy spread",(ask-bid)<=m_maxSpreadPrice,"Within price spread limit","Spread too wide");
      trace.Gate("cooldown","Cooldown",m_lastSignalTime==0 || utcNow-m_lastSignalTime>=m_cooldownSec,"Cooldown clear","Waiting for cooldown");
      if(!canTrade) { trace.Stage("Blocked by strategy trade limit, spread or cooldown"); return sig; }
      bool candleOk=(m_breakerDir==1 && m5[1].close>m5[1].open && m5[1].close>m_breakerMid) || (m_breakerDir==-1 && m5[1].close<m5[1].open && m5[1].close<m_breakerMid);
      trace.Check("confirmation","M5 confirmation",candleOk,"Directional close beyond midpoint","Waiting for M5 close beyond midpoint");
      trace.Stage(candleOk?"Checking stop distance":"M15 reaction confirmed; waiting for M5 close beyond midpoint");

      if(m_breakerDir == 1 && m5[1].close > m5[1].open && m5[1].close > m_breakerMid)
      {
         double sl = NormalizeDouble(m_breakerLow - 0.10 * atrM5, _Digits);
         double risk = ask - sl;
         trace.Check("stop_distance","Stop distance",risk>0.0,"Positive stop distance","Invalid stop distance");
         if(risk > 0.0) { sig.valid = true; sig.direction = 1; sig.entryPrice = ask; sig.stopLoss = sl; sig.takeProfit = NormalizeDouble(ask + m_targetRR * risk, _Digits); sig.beTriggerPrice = NormalizeDouble(ask + risk, _Digits); m_tradesToday++; m_lastSignalTime = utcNow; m_breakerActive = false; }
      }
      else if(m_breakerDir == -1 && m5[1].close < m5[1].open && m5[1].close < m_breakerMid)
      {
         double sl = NormalizeDouble(m_breakerHigh + 0.10 * atrM5, _Digits);
         double risk = sl - bid;
         trace.Check("stop_distance","Stop distance",risk>0.0,"Positive stop distance","Invalid stop distance");
         if(risk > 0.0) { sig.valid = true; sig.direction = -1; sig.entryPrice = bid; sig.stopLoss = sl; sig.takeProfit = NormalizeDouble(bid - m_targetRR * risk, _Digits); sig.beTriggerPrice = NormalizeDouble(bid - risk, _Digits); m_tradesToday++; m_lastSignalTime = utcNow; m_breakerActive = false; }
      }
      if(sig.valid) trace.Stage("Breaker signal valid; submission not checked yet");
      return sig;
   }
};
