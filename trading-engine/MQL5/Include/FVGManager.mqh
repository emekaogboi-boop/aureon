//+------------------------------------------------------------------+
//|                                                 FVGManager.mqh   |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                   Active FVG Lifecycle & Midpoint|
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

#include "FVGDetector.mqh"

struct AutopsyLogEntry
{
   datetime timestamp_utc;
   string   event_type;
   string   fvg_id;
   int      spread_points;
   string   m15_bias;
   string   reason;
};

class CFVGManager
{
private:
   CFVGDetector     m_detector;
   FairValueGapStruct m_fvgs[];
   AutopsyLogEntry  m_autopsyLogs[];
   int              m_maxSpreadPoints;
   int              m_maxOpenPositions;
   int              m_maxTradesPerDay;
   int              m_consecutiveLossPause;
   double           m_targetRR;
   int              m_dailyTradeCount;
   int              m_consecutiveLosses;
   int              m_openPositionsCount;
   string           m_currentDateStr;

public:
   CFVGManager(int maxSpread = 35, int maxPositions = 1, int maxTrades = 5, int lossPause = 3, double targetRR = 2.0)
   {
      m_maxSpreadPoints = maxSpread;
      m_maxOpenPositions = maxPositions;
      m_maxTradesPerDay = maxTrades;
      m_consecutiveLossPause = lossPause;
      m_targetRR = targetRR;
      m_dailyTradeCount = 0;
      m_consecutiveLosses = 0;
      m_openPositionsCount = 0;
      m_currentDateStr = "";
   }

   void AddFVG(const FairValueGapStruct &fvg)
   {
      int sz = ArraySize(m_fvgs);
      ArrayResize(m_fvgs, sz + 1);
      m_fvgs[sz] = fvg;
   }

   void EmitAutopsy(string eventType, string fvgId, int spreadPoints, string m15Bias, string reason)
   {
      int sz = ArraySize(m_autopsyLogs);
      ArrayResize(m_autopsyLogs, sz + 1);
      m_autopsyLogs[sz].timestamp_utc = TimeGMT();
      m_autopsyLogs[sz].event_type = eventType;
      m_autopsyLogs[sz].fvg_id = fvgId;
      m_autopsyLogs[sz].spread_points = spreadPoints;
      m_autopsyLogs[sz].m15_bias = m15Bias;
      m_autopsyLogs[sz].reason = reason;
   }

   bool IsWithinSession(datetime dt)
   {
      MqlDateTime mdt;
      TimeToStruct(dt, mdt);
      int mins = mdt.hour * 60 + mdt.min;
      return (mins >= 7 * 60 && mins < 17 * 60);
   }

   void CheckDailyReset(datetime dt)
   {
      MqlDateTime mdt;
      TimeToStruct(dt, mdt);
      string dateStr = StringFormat("%04d-%02d-%02d", mdt.year, mdt.mon, mdt.day);
      if(m_currentDateStr == "")
      {
         m_currentDateStr = dateStr;
      }
      else if(m_currentDateStr != dateStr)
      {
         m_currentDateStr = dateStr;
         m_dailyTradeCount = 0;
         m_consecutiveLosses = 0;
      }
   }

   bool EvaluateExecutionGate(FairValueGapStruct &fvg, double ask, double bid, int spreadPoints, string m15Bias, datetime currentDt, double &outEntry, double &outSl, double &outTp)
   {
      CheckDailyReset(currentDt);

      if(!IsWithinSession(currentDt))
      {
         fvg.state = FVG_STATE_EXPIRED;
         EmitAutopsy("GATE_REJECTED_SESSION", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Outside session window");
         return false;
      }
      if(spreadPoints > m_maxSpreadPoints)
      {
         fvg.state = FVG_STATE_EXPIRED;
         EmitAutopsy("GATE_REJECTED_SPREAD", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Spread exceeded max allowed");
         return false;
      }
      if(m_openPositionsCount >= m_maxOpenPositions)
      {
         EmitAutopsy("GATE_REJECTED_POSITIONS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Max open positions reached");
         return false;
      }
      if(m_dailyTradeCount >= m_maxTradesPerDay)
      {
         EmitAutopsy("GATE_REJECTED_DAILY_LIMIT", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Daily trade limit reached");
         return false;
      }
      if(m_consecutiveLosses >= m_consecutiveLossPause)
      {
         EmitAutopsy("GATE_REJECTED_CONSECUTIVE_LOSS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Consecutive loss pause active");
         return false;
      }

      if(fvg.direction == "BULLISH" && m15Bias != "BULLISH")
      {
         fvg.state = FVG_STATE_INVALIDATED;
         EmitAutopsy("GATE_REJECTED_BIAS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Bullish FVG with non-bullish M15 bias");
         return false;
      }
      if(fvg.direction == "BEARISH" && m15Bias != "BEARISH")
      {
         fvg.state = FVG_STATE_INVALIDATED;
         EmitAutopsy("GATE_REJECTED_BIAS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Bearish FVG with non-bearish M15 bias");
         return false;
      }

      if(fvg.direction == "BULLISH")
      {
         outEntry = ask;
         outSl = fvg.bottom - 2.0;
         double risk = outEntry - outSl;
         if(risk <= 0.0) return false;
         outTp = outEntry + (risk * m_targetRR);
      }
      else
      {
         outEntry = bid;
         outSl = fvg.top + 2.0;
         double risk = outSl - outEntry;
         if(risk <= 0.0) return false;
         outTp = outEntry - (risk * m_targetRR);
      }

      fvg.state = FVG_STATE_TRADED;
      m_openPositionsCount++;
      m_dailyTradeCount++;
      EmitAutopsy("TRADE_EXECUTED", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Trade successfully executed");
      return true;
   }
};
