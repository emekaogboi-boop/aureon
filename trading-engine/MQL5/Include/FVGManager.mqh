//+------------------------------------------------------------------+
//|                                                 FVGManager.mqh   |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                   Active FVG Lifecycle & Midpoint|
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

#include "FVGDetector.mqh"
#include "RadarTrace.mqh"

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

   bool EvaluateExecutionGate(FairValueGapStruct &fvg, double ask, double bid, int spreadPoints, string m15Bias, datetime currentDt, double &outEntry, double &outSl, double &outTp, CRadarTrace &trace)
   {
      CheckDailyReset(currentDt);

      trace.Gate("fvg_session","FVG session",!(!IsWithinSession(currentDt)),"Inside 07:00-17:00 UTC","Outside 07:00-17:00 UTC");
      if(!IsWithinSession(currentDt))
      {
         trace.Stage("Outside 07:00-17:00 UTC");
         fvg.state = FVG_STATE_EXPIRED;
         EmitAutopsy("GATE_REJECTED_SESSION", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Outside session window");
         return false;
      }
      trace.Gate("fvg_spread","FVG spread",!(spreadPoints > m_maxSpreadPoints),"Within manager limit","Spread exceeds manager limit");
      if(spreadPoints > m_maxSpreadPoints)
      {
         trace.Stage("Spread exceeds manager limit");
         fvg.state = FVG_STATE_EXPIRED;
         EmitAutopsy("GATE_REJECTED_SPREAD", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Spread exceeded max allowed");
         return false;
      }
      trace.Gate("manager_positions","Manager exposure counter",!(m_openPositionsCount >= m_maxOpenPositions),"Below internal cap","Internal exposure counter reached cap");
      if(m_openPositionsCount >= m_maxOpenPositions)
      {
         trace.Stage("Internal exposure counter reached cap");
         EmitAutopsy("GATE_REJECTED_POSITIONS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Max open positions reached");
         return false;
      }
      trace.Gate("daily_count","Daily trade counter",!(m_dailyTradeCount >= m_maxTradesPerDay),"Below internal limit","Internal daily limit reached");
      if(m_dailyTradeCount >= m_maxTradesPerDay)
      {
         trace.Stage("Internal daily limit reached");
         EmitAutopsy("GATE_REJECTED_DAILY_LIMIT", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Daily trade limit reached");
         return false;
      }
      trace.Gate("loss_streak","Consecutive loss counter",!(m_consecutiveLosses >= m_consecutiveLossPause),"Below internal limit","Consecutive loss pause");
      if(m_consecutiveLosses >= m_consecutiveLossPause)
      {
         trace.Stage("Consecutive loss pause");
         EmitAutopsy("GATE_REJECTED_CONSECUTIVE_LOSS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Consecutive loss pause active");
         return false;
      }

      trace.Check("bias_alignment","M15 alignment",fvg.direction==m15Bias,"Gap direction matches M15 bias","Waiting for matching M15 bias");
      if(fvg.direction == "BULLISH" && m15Bias != "BULLISH")
      {
         trace.Stage("Waiting for matching M15 bias");
         fvg.state = FVG_STATE_INVALIDATED;
         EmitAutopsy("GATE_REJECTED_BIAS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Bullish FVG with non-bullish M15 bias");
         return false;
      }
      if(fvg.direction == "BEARISH" && m15Bias != "BEARISH")
      {
         trace.Stage("Waiting for matching M15 bias");
         fvg.state = FVG_STATE_INVALIDATED;
         EmitAutopsy("GATE_REJECTED_BIAS", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Bearish FVG with non-bearish M15 bias");
         return false;
      }

      if(fvg.direction == "BULLISH")
      {
         outEntry = ask;
         outSl = fvg.bottom - 2.0;
         double risk = outEntry - outSl;
         trace.Check("stop_distance","Stop distance",risk>0.0,"Positive stop distance","Invalid stop distance");
         if(risk <= 0.0) { trace.Stage("Invalid stop distance"); return false; }
         outTp = outEntry + (risk * m_targetRR);
      }
      else
      {
         outEntry = bid;
         outSl = fvg.top + 2.0;
         double risk = outSl - outEntry;
         trace.Check("stop_distance","Stop distance",risk>0.0,"Positive stop distance","Invalid stop distance");
         if(risk <= 0.0) { trace.Stage("Invalid stop distance"); return false; }
         outTp = outEntry - (risk * m_targetRR);
      }

      trace.Stage("FVG manager accepted candidate; submission not checked yet");
      fvg.state = FVG_STATE_TRADED;
      m_openPositionsCount++;
      m_dailyTradeCount++;
      EmitAutopsy("TRADE_EXECUTED", TimeToString(fvg.created_at_utc), spreadPoints, m15Bias, "Trade successfully executed");
      return true;
   }
};
