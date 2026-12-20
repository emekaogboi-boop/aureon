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
   bool   m_bridgeEntryBlocked;
   bool   m_bridgeShouldFlatten;

   void RefreshBridgeNewsState()
   {
      int h = FileOpen("aureon_gate_state.json", FILE_READ | FILE_TXT | FILE_ANSI | FILE_SHARE_READ | FILE_SHARE_WRITE);
      if(h == INVALID_HANDLE) return;
      string raw = "";
      while(!FileIsEnding(h)) raw += FileReadString(h);
      FileClose(h);
      if(StringFind(raw, "\"news_entry_blocked\":true") >= 0) m_bridgeEntryBlocked = true;
      else if(StringFind(raw, "\"news_entry_blocked\":false") >= 0) m_bridgeEntryBlocked = false;
      if(StringFind(raw, "\"news_should_flatten\":true") >= 0) m_bridgeShouldFlatten = true;
      else if(StringFind(raw, "\"news_should_flatten\":false") >= 0) m_bridgeShouldFlatten = false;
   }

   bool IsCurrencyRelevant(string ccy)
   {
      if(ccy == "USD") return true;
      string u = m_symbol;
      StringToUpper(u);
      if(ccy == "EUR" && StringFind(u, "EUR") >= 0) return true;
      return false;
   }

   bool IsNativeCalendarBlackout(datetime srvNow)
   {
      MqlCalendarValue values[];
      datetime fromDt = srvNow - m_postSec - 60;
      datetime toDt   = srvNow + m_preSec + 60;
      int total = CalendarValueHistory(values, fromDt, toDt, NULL, NULL);
      for(int i = 0; i < total; i++)
      {
         MqlCalendarEvent ev;
         MqlCalendarCountry ctry;
         if(!CalendarEventById(values[i].event_id, ev)) continue;
         if(ev.importance != CALENDAR_IMPORTANCE_HIGH) continue;
         if(CalendarCountryById(ev.country_id, ctry) && IsCurrencyRelevant(ctry.currency))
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
      m_bridgeEntryBlocked = false;
      m_bridgeShouldFlatten = false;
   }

   bool ShouldFlattenOpen(datetime srvNow)
   {
      RefreshBridgeNewsState();
      return (IsNativeCalendarBlackout(srvNow) || m_bridgeShouldFlatten);
   }

   bool IsEntryBlocked(datetime srvNow)
   {
      RefreshBridgeNewsState();
      return (IsNativeCalendarBlackout(srvNow) || m_bridgeEntryBlocked);
   }
};
