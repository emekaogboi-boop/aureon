#ifndef AUREON_RISK_MANAGER_MQH
#define AUREON_RISK_MANAGER_MQH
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

   // Broker-aware risk in account currency. No guessed tick values or contract sizes.
   bool EstimateLoss(ENUM_ORDER_TYPE type,double volume,double price,double stop,double &loss)
   {
      loss=0.0;
      if(!MathIsValidNumber(volume) || !MathIsValidNumber(price) || !MathIsValidNumber(stop) || volume<=0 || price<=0 || stop<=0) return false;
      double profit=0.0;
      if(!OrderCalcProfit(type,m_symbol,volume,price,stop,profit) || !MathIsValidNumber(profit)) return false;
      loss=MathMax(0.0,-profit);
      return true;
   }

   // Outward-rounded SL and TP, with broker stop-level and valid tick size.
   // Sizing is recomputed using a bounded adverse fill allowance.
   bool NormalizeLevels(int direction,const MqlTick &quote,double &entry,double &stop,double &target,double rr)
   {
      double tick=SymbolInfoDouble(m_symbol,SYMBOL_TRADE_TICK_SIZE), point=SymbolInfoDouble(m_symbol,SYMBOL_POINT);
      int digits=(int)SymbolInfoInteger(m_symbol,SYMBOL_DIGITS);
      if((direction!=1 && direction!=-1) || !MathIsValidNumber(stop) || stop<=0 || rr<=0 || tick<=0 || point<=0 || digits<0 || digits>8 || quote.bid<=0 || quote.ask<quote.bid) return false;
      double minDist=(double)SymbolInfoInteger(m_symbol,SYMBOL_TRADE_STOPS_LEVEL)*point;
      entry=direction>0?quote.ask:quote.bid;
      stop=NormalizeDouble((direction>0?MathFloor(stop/tick):MathCeil(stop/tick))*tick,digits);
      double distance=direction*(entry-stop);
      if(stop<=0 || distance<=0 || (direction>0?quote.bid-stop:stop-quote.ask)<MathMax(minDist,tick)) return false;
      double rawTarget=entry+direction*rr*distance;
      target=NormalizeDouble((direction>0?MathCeil(rawTarget/tick):MathFloor(rawTarget/tick))*tick,digits);
      return target>0 && direction*(target-entry)>0 && (direction>0?target-quote.bid:quote.ask-target)>=MathMax(tick,minDist);
   }

   double CalculateLotSize(double accountEquity,double entryPrice,double stopLossPrice,int direction,int deviationPoints,double maxRiskAmount,double &projectedLoss)
   {
      projectedLoss=0;
      double capBase=ResolveCapitalBase(accountEquity);
      double requested=(m_fixedRiskUsd>0.0)?m_fixedRiskUsd:capBase*(m_riskPerTradePct/100.0);
      double riskAmount=MathMin(requested,maxRiskAmount);
      double minVol=SymbolInfoDouble(m_symbol,SYMBOL_VOLUME_MIN), maxVol=SymbolInfoDouble(m_symbol,SYMBOL_VOLUME_MAX), stepVol=SymbolInfoDouble(m_symbol,SYMBOL_VOLUME_STEP);
      double point=SymbolInfoDouble(m_symbol,SYMBOL_POINT);
      if((direction!=1 && direction!=-1) || !MathIsValidNumber(riskAmount) || riskAmount<=0 || accountEquity<=0 ||
         minVol<=0 || maxVol<minVol || stepVol<=0 || point<=0 || deviationPoints<0 || direction*(entryPrice-stopLossPrice)<=0) return 0.0;
      ENUM_ORDER_TYPE type=direction>0?ORDER_TYPE_BUY:ORDER_TYPE_SELL;
      double worstPrice=entryPrice+direction*deviationPoints*point;
      double minLoss=0;
      if(!EstimateLoss(type,minVol,worstPrice,stopLossPrice,minLoss) || minLoss<=0 || minLoss>riskAmount) return 0.0;
      double rawLots=riskAmount/minLoss*minVol;
      double lots=NormalizeDouble(MathFloor(MathMin(rawLots,maxVol)/stepVol)*stepVol,8);
      if(lots<minVol || lots>maxVol || !EstimateLoss(type,lots,worstPrice,stopLossPrice,projectedLoss) || projectedLoss<=0 || projectedLoss>riskAmount) return 0.0;
      double margin=0;
      if(!OrderCalcMargin(type,m_symbol,lots,worstPrice,margin) || !MathIsValidNumber(margin) || margin<0 || margin>AccountInfoDouble(ACCOUNT_MARGIN_FREE)) return 0.0;
      return lots;
   }

   bool ValidateSpread(int spreadPoints) { return (spreadPoints >= 0 && m_maxSpreadPoints>0 && spreadPoints <= m_maxSpreadPoints); }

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

#endif
