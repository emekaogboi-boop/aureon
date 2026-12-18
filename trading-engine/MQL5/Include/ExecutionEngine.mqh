//+------------------------------------------------------------------+
//|                                             ExecutionEngine.mqh  |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                 CTrade Wrapper & Magic Number    |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

#include <Trade\Trade.mqh>

class CExecutionEngine
{
private:
   CTrade   m_trade;
   ulong    m_magicNumber;
   int      m_deviation;

public:
   CExecutionEngine(ulong magicNumber = 20261218, int deviation = 20)
   {
      m_magicNumber = magicNumber;
      m_deviation = deviation;
      m_trade.SetExpertMagicNumber(m_magicNumber);
      m_trade.SetDeviationInPoints(m_deviation);
      m_trade.SetTypeFilling(ORDER_FILLING_FOK);
   }

   bool Buy(string symbol, double volume, double price, double sl, double tp, string comment = "Aureon BUY")
   {
      return m_trade.Buy(volume, symbol, price, sl, tp, comment);
   }

   bool Sell(string symbol, double volume, double price, double sl, double tp, string comment = "Aureon SELL")
   {
      return m_trade.Sell(volume, symbol, price, sl, tp, comment);
   }

   uint GetResultRetcode()
   {
      return m_trade.ResultRetcode();
   }

   string GetResultRetcodeDescription()
   {
      return m_trade.ResultRetcodeDescription();
   }
};
