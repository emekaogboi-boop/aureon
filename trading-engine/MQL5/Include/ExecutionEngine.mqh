//|                                             ExecutionEngine.mqh  |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                 CTrade Wrapper & Magic Number    |
#property copyright "Aureon"
#property link      "https://github.com"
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
      m_trade.SetAsyncMode(false);
   }

   bool Buy(string symbol, double volume, double price, double sl, double tp, string comment = "Aureon BUY")
   {
      if(volume<=0 || !m_trade.SetTypeFillingBySymbol(symbol)) return false;
      bool submitted=m_trade.Buy(volume, symbol, price, sl, tp, comment);
      return submitted && m_trade.ResultRetcode()==TRADE_RETCODE_DONE && m_trade.ResultDeal()>0;
   }

   bool Sell(string symbol, double volume, double price, double sl, double tp, string comment = "Aureon SELL")
   {
      if(volume<=0 || !m_trade.SetTypeFillingBySymbol(symbol)) return false;
      bool submitted=m_trade.Sell(volume, symbol, price, sl, tp, comment);
      return submitted && m_trade.ResultRetcode()==TRADE_RETCODE_DONE && m_trade.ResultDeal()>0;
   }

   int CloseAllForSymbol(string symbol, int maxRetries = 3)
   {
      int closed = 0;
      if(!m_trade.SetTypeFillingBySymbol(symbol)) return 0;
      for(int i = PositionsTotal() - 1; i >= 0; i--)
      {
         string pSym = PositionGetSymbol(i);
         if(pSym != symbol || (ulong)PositionGetInteger(POSITION_MAGIC) != m_magicNumber)
            continue;
         ulong ticket = (ulong)PositionGetInteger(POSITION_TICKET);
         if(m_trade.PositionClose(ticket, m_deviation) &&
            m_trade.ResultRetcode()==TRADE_RETCODE_DONE && !PositionSelectByTicket(ticket))
            closed++;
      }
      return closed;
   }

   int CancelPendingForSymbol(string symbol, int maxRetries = 3)
   {
      int cancelled = 0;
      for(int i = OrdersTotal() - 1; i >= 0; i--)
      {
         ulong ticket = OrderGetTicket(i);
         if(ticket == 0)
            continue;
         if(OrderGetString(ORDER_SYMBOL) != symbol || (ulong)OrderGetInteger(ORDER_MAGIC) != m_magicNumber)
            continue;
         if(m_trade.OrderDelete(ticket) &&
            m_trade.ResultRetcode()==TRADE_RETCODE_DONE && !OrderSelect(ticket))
            cancelled++;
      }
      return cancelled;
   }

   ulong GetResultDeal() { return m_trade.ResultDeal(); }
   uint GetResultRetcode() { return m_trade.ResultRetcode(); }
   string GetResultRetcodeDescription() { return m_trade.ResultRetcodeDescription(); }
};
