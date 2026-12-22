#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

class CMarketData
{
private:
   string          m_symbol;
   ENUM_TIMEFRAMES m_timeframe;
   int             m_startMinutes;
   int             m_endMinutes;

public:
   CMarketData(string symbol = "XAUUSDm", ENUM_TIMEFRAMES tf = PERIOD_M5, int startHour = 0, int endHour = 24)
   {
      m_symbol = symbol;
      m_timeframe = tf;
      m_startMinutes = startHour * 60;
      m_endMinutes = endHour * 60;
   }

   bool IsCryptoSymbol()
   {
      string u = m_symbol;
      StringToUpper(u);
      return (StringFind(u, "BTC") >= 0 || StringFind(u, "ETH") >= 0 || StringFind(u, "SOL") >= 0);
   }

   datetime GetCurrentUTCTime() { return TimeGMT(); }

   bool IsUSIndexSymbol()
   {
      string u = m_symbol;
      StringToUpper(u);
      return (StringFind(u, "USTEC") >= 0 || StringFind(u, "NAS100") >= 0 || StringFind(u, "US100") >= 0 || StringFind(u, "US500") >= 0 || StringFind(u, "US30") >= 0);
   }

   bool IsWithinSession(datetime utcTime)
   {
      MqlDateTime dt;
      TimeToStruct(utcTime, dt);
      if(!IsCryptoSymbol() && (dt.day_of_week == 0 || dt.day_of_week == 6)) return false;
      int totalMinutes = dt.hour * 60 + dt.min;
      if(IsUSIndexSymbol()) return (totalMinutes >= 13 * 60 + 30 && totalMinutes < 20 * 60);
      return (totalMinutes >= m_startMinutes && totalMinutes < m_endMinutes);
   }

   int GetSpreadPoints()
   {
      double ask = SymbolInfoDouble(m_symbol, SYMBOL_ASK);
      double bid = SymbolInfoDouble(m_symbol, SYMBOL_BID);
      double point = SymbolInfoDouble(m_symbol, SYMBOL_POINT);
      if(point <= 0.0 || bid<=0.0 || ask<bid) return -1;
      return (int)MathRound((ask - bid) / point);
   }

   double GetBid(int shift)
   {
      MqlRates rates[]; ArraySetAsSeries(rates, true);
      if(CopyRates(m_symbol, m_timeframe, shift, 1, rates) <= 0) return 0.0;
      return rates[0].close;
   }

   double GetAsk(int shift)
   {
      double bid = GetBid(shift);
      int spreadPoints = GetSpreadPoints();
      double point = SymbolInfoDouble(m_symbol, SYMBOL_POINT);
      return (point == 0.0) ? bid : bid + (spreadPoints * point);
   }
};
