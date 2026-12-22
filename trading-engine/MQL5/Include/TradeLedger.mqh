#ifndef AUREON_TRADE_LEDGER_MQH
#define AUREON_TRADE_LEDGER_MQH
#property strict

struct StrategyHistory
{
   int entriesToday, lossStreak;
   datetime lastFillUtc, lastFvgFormation;
};

bool ContainsTicket(const ulong &values[],ulong value)
{
   for(int i=0;i<ArraySize(values);i++) if(values[i]==value) return true;
   return false;
}
bool PositionIdentifierOpen(ulong id)
{
   for(int i=PositionsTotal()-1;i>=0;i--)
      if(PositionGetTicket(i)>0 && (ulong)PositionGetInteger(POSITION_IDENTIFIER)==id) return true;
   return false;
}

// Orders rather than partial entry deals are counted. Closed-position net
// outcomes include all linked fills/commission/swap/fees. Unknown history
// fails closed. UTC day boundaries use the observed server clock offset.
bool ReadStrategyHistory(string symbol,ulong magic,string tag,datetime utcNow,datetime serverNow,StrategyHistory &out)
{
   ZeroMemory(out); out.entriesToday=-1; out.lossStreak=-1;
   if(utcNow<=0 || serverNow<=0 || MathAbs((long)serverNow-(long)utcNow)>15*3600) return false;
   long offset=(long)serverNow-(long)utcNow;
   datetime dayStartUtc=(datetime)(((long)utcNow/86400)*86400);
   datetime dayStart=(datetime)((long)dayStartUtc+offset);
   // Include previous hour for cooldown and FVG duplicate protection across midnight.
   if(!HistorySelect(dayStart-3600,serverNow)) return false;
   ulong orders[], closures[];
   long closureTime[];
   datetime latestFill=0, lastFormation=0;
   for(int i=0;i<HistoryDealsTotal();i++)
   {
      ulong d=HistoryDealGetTicket(i);
      if(d==0) return false;
      if(HistoryDealGetString(d,DEAL_SYMBOL)!=symbol) continue;
      long entry=HistoryDealGetInteger(d,DEAL_ENTRY);
      long time=HistoryDealGetInteger(d,DEAL_TIME);
      long type=HistoryDealGetInteger(d,DEAL_TYPE);
      if(type!=DEAL_TYPE_BUY && type!=DEAL_TYPE_SELL) continue;
      string comment=HistoryDealGetString(d,DEAL_COMMENT);
      bool ours=(ulong)HistoryDealGetInteger(d,DEAL_MAGIC)==magic && StringFind(comment,tag)==0;
      if(entry==DEAL_ENTRY_INOUT && (ulong)HistoryDealGetInteger(d,DEAL_MAGIC)==magic) return false;
      if(entry==DEAL_ENTRY_IN && (ulong)HistoryDealGetInteger(d,DEAL_MAGIC)==magic &&
         StringFind(comment,"STRAT_01_FVG")!=0 && StringFind(comment,"STRAT_02_BR")!=0 && StringFind(comment,"STRAT_03_BB")!=0) return false;
      if(entry==DEAL_ENTRY_IN && ours)
      {
         datetime fillUtc=(datetime)(time-offset);
         if(fillUtc>latestFill) latestFill=fillUtc;
         if(tag=="STRAT_01_FVG" && StringFind(comment,tag+"@")==0)
         {
            datetime formation=(datetime)StringToInteger(StringSubstr(comment,StringLen(tag)+1));
            if(formation>lastFormation) lastFormation=formation;
         }
         if(time>=dayStart)
         {
            ulong order=(ulong)HistoryDealGetInteger(d,DEAL_ORDER);
            if(order==0) return false;
            if(!ContainsTicket(orders,order)) { int n=ArraySize(orders); ArrayResize(orders,n+1); orders[n]=order; }
         }
      }
      if(time>=dayStart && (entry==DEAL_ENTRY_OUT || entry==DEAL_ENTRY_OUT_BY || entry==DEAL_ENTRY_INOUT))
      {
         ulong id=(ulong)HistoryDealGetInteger(d,DEAL_POSITION_ID);
         if(id==0) return false;
         int found=-1;
         for(int k=0;k<ArraySize(closures);k++) if(closures[k]==id) { found=k; break; }
         if(found<0) { found=ArraySize(closures); ArrayResize(closures,found+1); ArrayResize(closureTime,found+1); closures[found]=id; closureTime[found]=time; }
         else if(time>closureTime[found]) closureTime[found]=time;
      }
   }
   // Latest closure first; other strategies/manual positions are ignored, fully
   // closed FVG positions are classified from the opening deal, not close comment.
   for(int i=0;i<ArraySize(closures);i++)
      for(int j=i+1;j<ArraySize(closures);j++)
         if(closureTime[j]>closureTime[i])
         { long t=closureTime[i]; closureTime[i]=closureTime[j]; closureTime[j]=t; ulong id=closures[i]; closures[i]=closures[j]; closures[j]=id; }
   int streak=0;
   if(tag=="STRAT_01_FVG")
   {
      for(int i=0;i<ArraySize(closures);i++)
      {
         if(PositionIdentifierOpen(closures[i])) continue;
         if(!HistorySelectByPosition(closures[i]) || HistoryDealsTotal()==0) return false;
         bool owned=false, other=false, closed=false, reversed=false;
         double pnl=0, volumeIn=0, volumeOut=0;
         for(int j=0;j<HistoryDealsTotal();j++)
         {
            ulong d=HistoryDealGetTicket(j); if(d==0) return false;
            pnl+=HistoryDealGetDouble(d,DEAL_PROFIT)+HistoryDealGetDouble(d,DEAL_COMMISSION)+HistoryDealGetDouble(d,DEAL_SWAP)+HistoryDealGetDouble(d,DEAL_FEE);
            long entry=HistoryDealGetInteger(d,DEAL_ENTRY), type=HistoryDealGetInteger(d,DEAL_TYPE);
            if(type!=DEAL_TYPE_BUY && type!=DEAL_TYPE_SELL) continue;
            if(entry==DEAL_ENTRY_IN)
            {
               volumeIn+=HistoryDealGetDouble(d,DEAL_VOLUME);
               if((ulong)HistoryDealGetInteger(d,DEAL_MAGIC)==magic && StringFind(HistoryDealGetString(d,DEAL_COMMENT),tag)==0) owned=true;
               else other=true;
            }
            else if(entry==DEAL_ENTRY_INOUT) reversed=true;
            else if(entry==DEAL_ENTRY_OUT || entry==DEAL_ENTRY_OUT_BY) { closed=true; volumeOut+=HistoryDealGetDouble(d,DEAL_VOLUME); }
         }
         if(!owned) continue;
         if(other || !closed || reversed || volumeIn<=0 || MathAbs(volumeIn-volumeOut)>1e-7 || !MathIsValidNumber(pnl)) return false;
         if(pnl<0) streak++; else break;
      }
   }
   out.entriesToday=ArraySize(orders); out.lossStreak=streak;
   out.lastFillUtc=latestFill; out.lastFvgFormation=lastFormation;
   return true;
}
#endif
