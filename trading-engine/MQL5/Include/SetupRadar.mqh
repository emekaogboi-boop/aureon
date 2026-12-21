//+------------------------------------------------------------------+
//|                                                   SetupRadar.mqh |
//|                         Aureon Automated XAUUSD Execution Engine |
//|               Live Setup Radar HUD, Chart Overlays & JSON Export |
//+------------------------------------------------------------------+
#property strict

struct SetupRadarSnapshot
{
   string   symbol;
   string   profileId;
   long     accountLogin;
   string   accountServer;
   datetime timestampUtc;
   string   m15Bias;
   string   h1Bias;
   string   h4Bias;
   bool     sessionOk;
   bool     spreadOk;
   bool     newsOk;
   bool     s1Enabled;
   bool     s1FvgPresent;
   string   s1FvgDir;
   double   s1ZoneLow;
   double   s1ZoneHigh;
   bool     s2Enabled;
   bool     s2Active;
   int      s2Dir;
   double   s2Level;
   bool     s2RetestTouched;
   bool     s3Enabled;
   bool     s3Active;
   int      s3Dir;
   double   s3Low;
   double   s3High;
   double   s3Mid;
   bool     s3M15Reacted;
};

class CSetupRadar
{
private:
   string m_symbol;
   string m_prefix;
   string BoolJson(bool v) { return v ? "true" : "false"; }

   void DrawZone(string suffix, datetime t1, datetime t2, double low, double high, double mid, color clr)
   {
      string zName = m_prefix + suffix + "_ZONE";
      string mName = m_prefix + suffix + "_MID";
      if(ObjectFind(0, zName) < 0) ObjectCreate(0, zName, OBJ_RECTANGLE, 0, t1, high, t2, low);
      ObjectSetInteger(0, zName, OBJPROP_TIME, 0, t1);
      ObjectSetInteger(0, zName, OBJPROP_TIME, 1, t2);
      ObjectSetDouble(0, zName, OBJPROP_PRICE, 0, high);
      ObjectSetDouble(0, zName, OBJPROP_PRICE, 1, low);
      ObjectSetInteger(0, zName, OBJPROP_COLOR, clr);
      ObjectSetInteger(0, zName, OBJPROP_FILL, true);
      ObjectSetInteger(0, zName, OBJPROP_BACK, true);

      if(ObjectFind(0, mName) < 0) ObjectCreate(0, mName, OBJ_TREND, 0, t1, mid, t2, mid);
      ObjectSetInteger(0, mName, OBJPROP_TIME, 0, t1);
      ObjectSetInteger(0, mName, OBJPROP_TIME, 1, t2);
      ObjectSetDouble(0, mName, OBJPROP_PRICE, 0, mid);
      ObjectSetDouble(0, mName, OBJPROP_PRICE, 1, mid);
      ObjectSetInteger(0, mName, OBJPROP_COLOR, clr);
      ObjectSetInteger(0, mName, OBJPROP_STYLE, STYLE_DOT);
   }

   void DrawBiasBadge(string suffix, int xDist, int yDist, string text, color clr)
   {
      string name = m_prefix + suffix;
      if(ObjectFind(0, name) < 0) ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, name, OBJPROP_XDISTANCE, xDist);
      ObjectSetInteger(0, name, OBJPROP_YDISTANCE, yDist);
      ObjectSetString(0, name, OBJPROP_TEXT, text);
      ObjectSetString(0, name, OBJPROP_FONT, "Consolas");
      ObjectSetInteger(0, name, OBJPROP_FONTSIZE, 9);
      ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   }

   color BiasColor(string b) { return (b == "BULLISH") ? clrLimeGreen : ((b == "BEARISH") ? clrCrimson : clrSilver); }
   color DirColor(int d) { return (d == 1) ? clrLimeGreen : ((d == -1) ? clrCrimson : clrSilver); }

public:
   CSetupRadar(string symbol) { m_symbol = symbol; m_prefix = "AUREON_RADAR_" + symbol + "_"; }

   void ClearObjects()
   {
      ObjectsDeleteAll(0, m_prefix);
      Comment("");
   }

   void Publish(const SetupRadarSnapshot &snap)
   {
      datetime nowBar = iTime(m_symbol, PERIOD_M5, 0);
      datetime tStart = nowBar - 3600 * 4;
      datetime tEnd = nowBar + 3600 * 2;

      color s1Clr = (snap.s1FvgDir == "BULLISH") ? clrLimeGreen : ((snap.s1FvgDir == "BEARISH") ? clrCrimson : clrDodgerBlue);
      if(snap.s1FvgPresent && snap.s1ZoneHigh > snap.s1ZoneLow)
         DrawZone("S1_FVG", tStart, tEnd, snap.s1ZoneLow, snap.s1ZoneHigh, 0.5 * (snap.s1ZoneLow + snap.s1ZoneHigh), s1Clr);
      else { ObjectDelete(0, m_prefix + "S1_FVG_ZONE"); ObjectDelete(0, m_prefix + "S1_FVG_MID"); }

      color s3Clr = DirColor(snap.s3Dir);
      if(snap.s3Active && snap.s3High > snap.s3Low)
         DrawZone("S3_BB", tStart, tEnd, snap.s3Low, snap.s3High, snap.s3Mid, s3Clr);
      else { ObjectDelete(0, m_prefix + "S3_BB_ZONE"); ObjectDelete(0, m_prefix + "S3_BB_MID"); }

      DrawBiasBadge("LBL_M15", 14, 108, "BIAS M15: " + snap.m15Bias, BiasColor(snap.m15Bias));
      DrawBiasBadge("LBL_H1",  175, 108, "H1: " + snap.h1Bias, BiasColor(snap.h1Bias));
      DrawBiasBadge("LBL_H4",  305, 108, "H4: " + snap.h4Bias, BiasColor(snap.h4Bias));

      string hud = StringFormat(
         "AUREON LIVE SETUP RADAR [%s] | UTC %s\n"
         "Gates: Session=%s | Spread=%s | News=%s\n"
         "STRAT_01 (FVG): %s | M15=%s | Zone=%s\n"
         "STRAT_02 (Break/Retest): %s | H1=%s | Active=%s | Retest=%s\n"
         "STRAT_03 (Breaker): %s | H4=%s | Active=%s | M15React=%s",
         snap.symbol, TimeToString(snap.timestampUtc, TIME_DATE | TIME_SECONDS),
         snap.sessionOk ? "OK" : "WAIT", snap.spreadOk ? "OK" : "WIDE", snap.newsOk ? "OK" : "BLOCK",
         snap.s1Enabled ? "ON" : "OFF", snap.m15Bias, snap.s1FvgPresent ? snap.s1FvgDir : "SCANNING",
         snap.s2Enabled ? "ON" : "OFF", snap.h1Bias, snap.s2Active ? "YES" : "NO", snap.s2RetestTouched ? "YES" : "NO",
         snap.s3Enabled ? "ON" : "OFF", snap.h4Bias, snap.s3Active ? "YES" : "NO", snap.s3M15Reacted ? "YES" : "NO"
      );
      Comment(hud);

      string jHead = StringFormat(
         "{\"profile_id\":\"%s\",\"account_login\":%I64d,\"account_server\":\"%s\",\"observed_epoch\":%I64d,\"symbol\":\"%s\",\"timestamp_utc\":\"%s\",\"m15_bias\":\"%s\",\"h1_bias\":\"%s\",\"h4_bias\":\"%s\",",
         snap.profileId, snap.accountLogin, snap.accountServer, (long)TimeGMT(), snap.symbol, TimeToString(snap.timestampUtc, TIME_DATE | TIME_SECONDS), snap.m15Bias, snap.h1Bias, snap.h4Bias
      );
      string jGates = StringFormat(
         "\"gates\":{\"session_ok\":%s,\"spread_ok\":%s,\"news_ok\":%s},",
         BoolJson(snap.sessionOk), BoolJson(snap.spreadOk), BoolJson(snap.newsOk)
      );
      string jS1 = StringFormat(
         "\"strat_01\":{\"enabled\":%s,\"fvg_present\":%s,\"direction\":\"%s\",\"zone_low\":%.5f,\"zone_high\":%.5f},",
         BoolJson(snap.s1Enabled), BoolJson(snap.s1FvgPresent), snap.s1FvgDir, snap.s1ZoneLow, snap.s1ZoneHigh
      );
      string jS2 = StringFormat(
         "\"strat_02\":{\"enabled\":%s,\"active\":%s,\"direction\":%d,\"breakout_level\":%.5f,\"retest_touched\":%s},",
         BoolJson(snap.s2Enabled), BoolJson(snap.s2Active), snap.s2Dir, snap.s2Level, BoolJson(snap.s2RetestTouched)
      );
      string jS3 = StringFormat(
         "\"strat_03\":{\"enabled\":%s,\"active\":%s,\"direction\":%d,\"zone_low\":%.5f,\"zone_high\":%.5f,\"zone_mid\":%.5f,\"m15_reacted\":%s}",
         BoolJson(snap.s3Enabled), BoolJson(snap.s3Active), snap.s3Dir, snap.s3Low, snap.s3High, snap.s3Mid, BoolJson(snap.s3M15Reacted)
      );

      int fh = FileOpen("aureon_setup_radar_" + m_symbol + ".json", FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_SHARE_READ);
      if(fh != INVALID_HANDLE) { FileWriteString(fh, jHead); FileWriteString(fh, jGates); FileWriteString(fh, jS1); FileWriteString(fh, jS2); FileWriteString(fh, jS3); FileWriteString(fh, "}\n"); FileClose(fh); }
   }
};
