//+------------------------------------------------------------------+
//|                                                    NewsGuard.mqh |
//|                         Aureon Automated Multi-Asset Execution   |
//|      High-Impact USD/EUR News Blackout (+/-5m) & T-5m Flatten    |
//+------------------------------------------------------------------+
#property strict

class CNewsGuard
{
private:
   string m_symbol;
   int    m_preSec;
   int    m_postSec;
   bool IsCurrencyRelevant(string ccy)
   {
      if(ccy == "USD") return true;
      string u = m_symbol;
      StringToUpper(u);
      if(ccy == "EUR" && StringFind(u, "EUR") >= 0) return true;
      return false;
   }

   bool IsNativeCalendarBlackout(datetime srvNow, bool &available)
   {
      available=false;
      if(srvNow<=0) return false;
      MqlCalendarValue values[];
      datetime fromDt = srvNow - m_postSec;
      datetime toDt   = srvNow + m_preSec;
      int total = CalendarValueHistory(values, fromDt, toDt, NULL, NULL);
      if(total<0) return false;
      available=true;
      for(int i = 0; i < total; i++)
      {
         MqlCalendarEvent ev;
         MqlCalendarCountry ctry;
         if(!CalendarEventById(values[i].event_id, ev)) { available=false; continue; }
         if(ev.importance != CALENDAR_IMPORTANCE_HIGH) continue;
         if(!CalendarCountryById(ev.country_id, ctry)) { available=false; continue; }
         if(IsCurrencyRelevant(ctry.currency))
            return true;
      }
      return false;
   }

public:
   CNewsGuard(int preMinutes = 5, int postMinutes = 5, string symbol = "")
   {
      m_symbol = (symbol == "") ? _Symbol : symbol;
      m_preSec = preMinutes * 60;
      m_postSec = postMinutes * 60;
   }

   bool ShouldFlattenOpen(datetime srvNow)
   {
      bool available;
      return IsNativeCalendarBlackout(srvNow,available);
   }

   bool IsEntryBlocked(datetime srvNow)
   {
      bool available;
      bool blocked=IsNativeCalendarBlackout(srvNow,available);
      return blocked || !available;
   }
};
