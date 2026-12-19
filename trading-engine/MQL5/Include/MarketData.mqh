//+------------------------------------------------------------------+
//|                                                 MarketData.mqh   |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                    Zero Look-Ahead & UTC Strict    |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

class CMarketData
{
private:
   string   m_symbol;
   ENUM_TIMEFRAMES m_timeframe;

public:
   CMarketData(string symbol = "XAUUSD", ENUM_TIMEFRAMES tf = PERIOD_M5)
   {
      m_symbol = symbol;
      m_timeframe = tf;
   }

   // Strict UTC time retrieval using TimeGMT()
   datetime GetCurrentUTCTime()
   {
      return TimeGMT();
   }

   // Session window filter (07:00 - 17:00 UTC)
   bool IsWithinSession(datetime utcTime)
   {
      MqlDateTime dt;
      TimeToStruct(utcTime, dt);
      // Construct total minutes from midnight UTC
      int totalMinutes = dt.hour * 60 + dt.min;
      int startMinutes = 7 * 60;   // 07:00 UTC
      int endMinutes = 17 * 60;     // 17:00 UTC
      return (totalMinutes >= startMinutes && totalMinutes < endMinutes);
   }

   // Spread calculation in points (using separate BID and ASK)
   int GetSpreadPoints()
   {
      double ask = SymbolInfoDouble(m_symbol, SYMBOL_ASK);
      double bid = SymbolInfoDouble(m_symbol, SYMBOL_BID);
      double point = SymbolInfoDouble(m_symbol, SYMBOL_POINT);
      if(point == 0.0) return 0;
      return (int)MathRound((ask - bid) / point);
   }

   double GetBid(int shift)
   {
      MqlRates rates[];
      ArraySetAsSeries(rates, true);
      if(CopyRates(m_symbol, m_timeframe, shift, 1, rates) <= 0) return 0.0;
      return rates[0].close; // or open/high/low as needed
   }

   double GetAsk(int shift)
   {
      // Calculate Ask = Bid + Spread using GetSpreadPoints()
      double bid = GetBid(shift);
      int spreadPoints = GetSpreadPoints();
      double point = SymbolInfoDouble(m_symbol, SYMBOL_POINT);
      if(point == 0.0) return bid;
      return bid + (spreadPoints * point);
   }
};
