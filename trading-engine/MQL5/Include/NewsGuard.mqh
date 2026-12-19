#property copyright "Aureon"
#property link      "https://github.com"
#property strict

class CNewsGuard
{
private:
   int  m_preSec;
   int  m_postSec;
   bool m_bridgeEntryBlocked;
   bool m_bridgeShouldFlatten;

public:
   CNewsGuard(int preMin = 5, int postMin = 5)
   {
      m_preSec = preMin * 60;
      m_postSec = postMin * 60;
      m_bridgeEntryBlocked = false;
      m_bridgeShouldFlatten = false;
   }

   void RefreshBridgeNewsState()
   {
      int h = FileOpen("aureon_news_state.json", FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
      if(h == INVALID_HANDLE) return;
      string raw = "";
      while(!FileIsEnding(h)) raw += FileReadString(h);
      FileClose(h);
      if(StringFind(raw, "\"entry_blocked\":true") >= 0) m_bridgeEntryBlocked = true;
      else if(StringFind(raw, "\"entry_blocked\":false") >= 0) m_bridgeEntryBlocked = false;
      if(StringFind(raw, "\"should_flatten_open\":true") >= 0) m_bridgeShouldFlatten = true;
      else if(StringFind(raw, "\"should_flatten_open\":false") >= 0) m_bridgeShouldFlatten = false;
   }

   bool IsNativeCalendarBlackout(datetime srvNow)
   {
      MqlCalendarValue values[];
      datetime fromTime = srvNow - m_postSec;
      datetime toTime   = srvNow + m_preSec;
      if(!CalendarValueHistory(values, fromTime, toTime, NULL, "USD"))
         return false;
      for(int i = 0; i < ArraySize(values); i++)
      {
         MqlCalendarEvent ev;
         if(!CalendarEventById(values[i].event_id, ev)) continue;
         if(ev.importance == CALENDAR_IMPORTANCE_HIGH)
            return true;
      }
      return false;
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
