//+------------------------------------------------------------------+
//|                                                 RiskManager.mqh  |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                     0.25% Risk, Normalization &  |
//|                                     Circuit Breakers             |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

class CRiskManager
{
private:
   double   m_riskPerTradePct;
   double   m_dailyLossLimitPct;
   double   m_maxDrawdownPct;
   int      m_maxSpreadPoints;
   string   m_symbol;

public:
   CRiskManager(string symbol = "XAUUSD", double riskPct = 0.25, double dailyLossPct = 1.0, double maxDDPct = 5.0, int maxSpread = 35)
   {
      m_symbol = symbol;
      m_riskPerTradePct = riskPct;
      m_dailyLossLimitPct = dailyLossPct;
      m_maxDrawdownPct = maxDDPct;
      m_maxSpreadPoints = maxSpread;
   }

   double CalculateLotSize(double accountEquity, double entryPrice, double stopLossPrice)
   {
      double riskAmount = accountEquity * (m_riskPerTradePct / 100.0);
      double riskPerUnit = MathAbs(entryPrice - stopLossPrice);
      if(riskPerUnit <= 0.0) return 0.0;

      double contractSize = SymbolInfoDouble(m_symbol, SYMBOL_TRADE_CONTRACT_SIZE);
      if(contractSize <= 0.0) contractSize = 100.0; // Standard gold contract default

      double rawLots = riskAmount / (riskPerUnit * contractSize);

      double minVol = SymbolInfoDouble(m_symbol, SYMBOL_VOLUME_MIN);
      double maxVol = SymbolInfoDouble(m_symbol, SYMBOL_VOLUME_MAX);
      double stepVol = SymbolInfoDouble(m_symbol, SYMBOL_VOLUME_STEP);

      if(minVol <= 0.0) minVol = 0.01;
      if(maxVol <= 0.0) maxVol = 100.0;
      if(stepVol <= 0.0) stepVol = 0.01;

      // Normalize to step
      double lots = MathRound(rawLots / stepVol) * stepVol;
      if(lots < minVol) lots = minVol;
      if(lots > maxVol) lots = maxVol;

      return lots;
   }

   bool ValidateSpread(int spreadPoints)
   {
      return (spreadPoints <= m_maxSpreadPoints);
   }

   bool CheckDailyLossLimit(double initialEquity, double currentDailyPnL)
   {
      double maxLoss = initialEquity * (m_dailyLossLimitPct / 100.0);
      return (currentDailyPnL <= -maxLoss);
   }

   bool CheckMaxDrawdown(double peakEquity, double currentEquity)
   {
      if(peakEquity <= 0.0) return false;
      double ddPct = ((peakEquity - currentEquity) / peakEquity) * 100.0;
      return (ddPct >= m_maxDrawdownPct);
   }
};
