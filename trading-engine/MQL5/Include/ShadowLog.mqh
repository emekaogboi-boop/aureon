#ifndef AUREON_SHADOW_LOG_MQH
#define AUREON_SHADOW_LOG_MQH
#include "RadarTrace.mqh"

// Observation only: no order, sizing, exposure or strategy state changes.
// One candidate per actual setup formation, plus one immutable terminal outcome.
struct ShadowCandidate
{
   string key;
   int direction;
   double stop, target;
   datetime started;
   long lastTick;
   string result;
   datetime ended;
   double exitQuote;
};

class CShadowLog
{
private:
   string m_prefix, m_identity;
   ShadowCandidate m_pending[];
   bool m_ready;

   bool SafeName(string value)
   {
      if(StringLen(value)<1 || StringLen(value)>64) return false;
      for(int i=0;i<StringLen(value);i++)
      {
         ushort c=StringGetCharacter(value,i);
         if(!((c>=48 && c<=57)||(c>=65 && c<=90)||(c>=97 && c<=122)||c==45||c==95||c==46)) return false;
      }
      return true;
   }
   bool WriteOnce(string path,string doc)
   {
      if(FileIsExist(path)) return true;
      string temp=path+"."+IntegerToString(ChartID())+".tmp";
      int h=FileOpen(temp,FILE_WRITE|FILE_TXT|FILE_ANSI,0,CP_UTF8);
      if(h==INVALID_HANDLE) { Print("Shadow log: cannot open temporary file"); return false; }
      uint written=FileWriteString(h,doc);
      FileFlush(h); FileClose(h);
      if(written==0 || !FileMove(temp,0,path,0))
      {
         FileDelete(temp);
         if(FileIsExist(path)) return true;
         Print("Shadow log: cannot publish record"); return false;
      }
      return true;
   }
   bool Finish(ShadowCandidate &p)
   {
      return WriteOnce(p.key+"_outcome.json","{"+m_identity+",\"key\":"+RadarQuote(p.key)+
         ",\"status\":"+RadarQuote(p.result)+",\"ended_epoch\":"+IntegerToString((long)p.ended)+
         ",\"exit_quote\":"+DoubleToString(p.exitQuote,16)+"}");
   }
   void Remove(int index)
   {
      int n=ArraySize(m_pending);
      if(index<n-1) m_pending[index]=m_pending[n-1];
      ArrayResize(m_pending,n-1);
   }
public:
   CShadowLog() { m_ready=false; }
   bool Init(string profile,long login,string server,string symbol)
   {
      if(m_ready) return true;
      if(login<=0 || !SafeName(profile) || !SafeName(server) || !SafeName(symbol)) return false;
      m_prefix="aureon_shadow_"+profile+"_"+IntegerToString(login)+"_"+server+"_"+symbol+"_";
      m_identity="\"profile_id\":"+RadarQuote(profile)+",\"account_login\":"+IntegerToString(login)+
         ",\"account_server\":"+RadarQuote(server)+",\"symbol\":"+RadarQuote(symbol);
      // Old candidates cannot be reconstructed without continuous quote observation.
      string file;
      long search=FileFindFirst(m_prefix+"*_open.json",file);
      if(search!=INVALID_HANDLE)
      {
         do
         {
            string key=StringSubstr(file,0,StringLen(file)-10);
            if(!FileIsExist(key+"_outcome.json"))
            {
               ShadowCandidate p; p.key=key; p.result="INTERRUPTED"; p.ended=TimeGMT(); p.exitQuote=0;
               if(!Finish(p)) { FileFindClose(search); return false; }
            }
         } while(FileFindNext(search,file));
         FileFindClose(search);
      }
      m_ready=true;
      Print("Shadow log ready for ",symbol," (observation only)");
      return true;
   }
   void Record(int strategy,datetime formation,int direction,const MqlTick &tick,double entry,double stop,double target,
               bool levelsOk,string reason,datetime utc,int spread)
   {
      if(!m_ready || formation<=0 || strategy<1 || strategy>3 || (direction!=1 && direction!=-1) ||
         !MathIsValidNumber(entry) || !MathIsValidNumber(stop) || !MathIsValidNumber(target) || entry<=0) return;
      string key=m_prefix+IntegerToString(strategy)+"_"+IntegerToString((long)formation)+"_"+(direction>0?"L":"S");
      if(FileIsExist(key+"_open.json")) return;
      ShadowCandidate p;
      p.key=key; p.direction=direction; p.stop=stop; p.target=target; p.started=utc;
      p.lastTick=tick.time_msc; p.result=""; p.ended=0; p.exitQuote=0;
      string strategyId=strategy==1?"STRAT_01_LIQUIDITY_CHOCH_FVG":strategy==2?"STRAT_02_BREAK_RETEST":"STRAT_03_BREAKER_BLOCK";
      string doc="{"+m_identity+",\"key\":"+RadarQuote(key)+",\"strategy_id\":"+RadarQuote(strategyId)+
         ",\"formation_server_epoch\":"+IntegerToString((long)formation)+",\"observed_epoch\":"+IntegerToString((long)utc)+
         ",\"direction\":"+RadarQuote(direction>0?"LONG":"SHORT")+",\"entry\":"+DoubleToString(entry,16)+
         ",\"stop\":"+DoubleToString(stop,16)+",\"target\":"+DoubleToString(target,16)+
         ",\"levels_valid\":"+(levelsOk?"true":"false")+",\"reason\":"+RadarQuote(reason)+
         ",\"spread_points\":"+IntegerToString(spread)+"}";
      if(!WriteOnce(key+"_open.json",doc)) return;
      if(!levelsOk || ArraySize(m_pending)>=128)
      {
         p.result=levelsOk?"CAPACITY_LIMIT":"UNTRACKABLE_LEVELS"; p.ended=utc;
         if(Finish(p)) return;
      }
      int n=ArraySize(m_pending);
      if(ArrayResize(m_pending,n+1)==n+1) m_pending[n]=p;
      else Print("Shadow log: candidate persisted but tracking memory unavailable");
   }
   void Tick(const MqlTick &tick,datetime utc,int maxGapSeconds)
   {
      if(!m_ready) return;
      for(int i=ArraySize(m_pending)-1;i>=0;i--)
      {
         if(m_pending[i].result=="")
         {
            double quote=m_pending[i].direction>0?tick.bid:tick.ask;
            long gap=tick.time_msc-m_pending[i].lastTick;
            if(gap<0 || gap>(long)maxGapSeconds*1000) m_pending[i].result="INTERRUPTED";
            else if(utc-m_pending[i].started>=86400) m_pending[i].result="EXPIRED";
            else if(gap>0 && (m_pending[i].direction>0?quote<=m_pending[i].stop:quote>=m_pending[i].stop))
               m_pending[i].result="STOP_TOUCHED";
            else if(gap>0 && (m_pending[i].direction>0?quote>=m_pending[i].target:quote<=m_pending[i].target))
               m_pending[i].result="TARGET_TOUCHED";
            m_pending[i].lastTick=tick.time_msc;
            if(m_pending[i].result!="")
            {
               m_pending[i].ended=utc;
               if(m_pending[i].result=="STOP_TOUCHED" || m_pending[i].result=="TARGET_TOUCHED") m_pending[i].exitQuote=quote;
            }
         }
         if(m_pending[i].result!="" && Finish(m_pending[i])) Remove(i);
      }
   }
   void Interrupt()
   {
      for(int i=ArraySize(m_pending)-1;i>=0;i--)
      {
         if(m_pending[i].result=="") { m_pending[i].result="INTERRUPTED"; m_pending[i].ended=TimeGMT(); }
         if(Finish(m_pending[i])) Remove(i);
      }
   }
};
#endif
