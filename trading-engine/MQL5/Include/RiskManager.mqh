//+------------------------------------------------------------------+
//|                                                  RiskManager.mqh |
//|                         Aureon Automated Multi-Asset Execution   |
//|         Account-Specific Risk & Prop Firm Compliance Engine      |
//+------------------------------------------------------------------+
#property strict

enum ENUM_RISK_BASIS { RISK_BASIS_EQUITY = 0, RISK_BASIS_BALANCE = 1, RISK_BASIS_INITIAL = 2, RISK_BASIS_NOMINAL = 3 };
enum ENUM_DD_MODE { DD_STATIC = 0, DD_TRAILING_HWM = 1, DD_EOD_TRAILING = 2 };

class CRiskManager
{
private:
   string          m_symbol;
   double          m_riskPerTradePct;
   double          m_dailyLossLimitPct;
   double          m_maxDrawdownPct;
   int             m_maxSpreadPoints;
   ENUM_RISK_BASIS m_riskBasis;
   ENUM_DD_MODE    m_ddMode;
   double          m_initialBalance;
   double          m_nominalCapital;
   double          m_fixedRiskUsd;
   double          m_safetyBufferPct;

public:
   CRiskManager(string symbol, double riskPct = 1.0, double dailyLossPct = 10.0, double maxDDPct = 5.0, int maxSpread = 500)
   {
      m_symbol = symbol; m_riskPerTradePct = riskPct; m_dailyLossLimitPct = dailyLossPct;
      m_maxDrawdownPct = maxDDPct; m_maxSpreadPoints = maxSpread;
      m_riskBasis = RISK_BASIS_EQUITY; m_ddMode = DD_TRAILING_HWM;
      m_initialBalance = 0.0; m_nominalCapital = 0.0; m_fixedRiskUsd = 0.0; m_safetyBufferPct = 0.15;
   }

   void ConfigureCompliance(ENUM_RISK_BASIS basis, ENUM_DD_MODE ddMode, double initialBal, double nominalCap = 0.0, double fixedUsd = 0.0, double bufferPct = 0.15)
   {
      m_riskBasis = basis; m_ddMode = ddMode; m_initialBalance = initialBal;
      m_nominalCapital = nominalCap; m_fixedRiskUsd = fixedUsd; m_safetyBufferPct = MathMax(0.0, bufferPct);
   }

   double ResolveCapitalBase(double accountEquity)
   {
      double bal = AccountInfoDouble(ACCOUNT_BALANCE);
      if(m_riskBasis == RISK_BASIS_BALANCE && bal > 0.0) return bal;
      if(m_riskBasis == RISK_BASIS_INITIAL && m_initialBalance > 0.0) return m_initialBalance;
      if(m_riskBasis == RISK_BASIS_NOMINAL && m_nominalCapital > 0.0) return m_nominalCapital;
      return accountEquity;
   }

   double CalculateLotSize(double accountEquity, double entryPrice, double stopLossPrice)
   {
      double capBase = ResolveCapitalBase(accountEquity);
      double riskAmount = (m_fixedRiskUsd > 0.0) ? m_fixedRiskUsd : (capBase * (m_riskPerTradePct / 100.0));
      double priceDist = MathAbs(entryPrice - stopLossPrice);
      if(riskAmount <= 0.0 || priceDist <= 0.0) return 0.0;

      double tickVal = SymbolInfoDouble(m_symbol, SYMBOL_TRADE_TICK_VALUE);
      double tickSize = SymbolInfoDouble(m_symbol, SYMBOL_TRADE_TICK_SIZE);
      double lossPerLot = 0.0;
      if(tickVal > 0.0 && tickSize > 0.0)
         lossPerLot = (priceDist / tickSize) * tickVal;
      else
      {
         double cSize = SymbolInfoDouble(m_symbol, SYMBOL_TRADE_CONTRACT_SIZE);
         if(cSize <= 0.0) cSize = 100.0;
         lossPerLot = priceDist * cSize;
      }
      if(lossPerLot <= 0.0) return 0.0;

      double rawLots = riskAmount / lossPerLot;
      double minVol = SymbolInfoDouble(m_symbol, SYMBOL_VOLUME_MIN);
      double maxVol = SymbolInfoDouble(m_symbol, SYMBOL_VOLUME_MAX);
      double stepVol = SymbolInfoDouble(m_symbol, SYMBOL_VOLUME_STEP);
      if(minVol <= 0.0) minVol = 0.01;
      if(maxVol <= 0.0) maxVol = 100.0;
      if(stepVol <= 0.0) stepVol = 0.01;

      double lots = MathFloor(rawLots / stepVol) * stepVol;
      if(lots < minVol) lots = minVol;
      if(lots > maxVol) lots = maxVol;
      return NormalizeDouble(lots, 2);
   }

   bool ValidateSpread(int spreadPoints) { return (spreadPoints <= m_maxSpreadPoints); }

   bool CheckDailyLossLimit(double initialEquity, double currentDailyPnL)
   {
      double effPct = MathMax(0.1, m_dailyLossLimitPct - m_safetyBufferPct);
      double maxLoss = initialEquity * (effPct / 100.0);
      return (currentDailyPnL <= -maxLoss);
   }

   bool CheckMaxDrawdown(double peakEquity, double currentEquity, double eodEquity = 0.0)
   {
      double refHigh = peakEquity;
      if(m_ddMode == DD_STATIC && m_initialBalance > 0.0) refHigh = m_initialBalance;
      else if(m_ddMode == DD_EOD_TRAILING && eodEquity > 0.0) refHigh = eodEquity;
      if(refHigh <= 0.0) return false;
      double ddPct = ((refHigh - currentEquity) / refHigh) * 100.0;
      double effLimit = MathMax(0.1, m_maxDrawdownPct - m_safetyBufferPct);
      return (ddPct >= effLimit);
   }
};
