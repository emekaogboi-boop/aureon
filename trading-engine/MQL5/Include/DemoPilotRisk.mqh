#ifndef AUREON_DEMO_PILOT_RISK_MQH
#define AUREON_DEMO_PILOT_RISK_MQH
#property strict

struct DemoPilotRisk
{
   double dailyReference, drawdownReference, dailyPct, drawdownPct;
   double riskPct[3], strategyDailyPct[3];
   int maxEntries[3], maxSpread[3];
};

bool PilotPositiveNumber(string raw,double &out)
{
   int n=StringLen(raw), dots=0, digits=0;
   if(n<1 || n>32) return false;
   for(int i=0;i<n;i++)
   {
      ushort c=StringGetCharacter(raw,i);
      if(c==46) { if(++dots>1) return false; }
      else if(c>=48 && c<=57) digits++;
      else return false;
   }
   out=StringToDouble(raw);
   return digits>0 && MathIsValidNumber(out) && out>0;
}

// A matching, fresh risk lease is necessary but never sufficient to allow orders.
bool ParseDemoPilotRisk(string raw,long now,long login,string server,string profile,DemoPilotRisk &out)
{
   ZeroMemory(out);
   string f[];
   if(StringSplit(raw,StringGetCharacter("|",0),f)!=22 || f[0]!="AUREON_RISK_V263_CONFIG") return false;
   if(!IsGateDecimal(f[1]) || !IsGateDecimal(f[2]) || !IsGateDecimal(f[5])) return false;
   long age=now-StringToInteger(f[1]);
   if(age<0 || age>30 || StringToInteger(f[2])!=login || f[3]!=server || f[4]!=profile || StringToInteger(f[5])!=now/86400) return false;
   if(!PilotPositiveNumber(f[6],out.dailyReference) || !PilotPositiveNumber(f[7],out.drawdownReference) ||
      !PilotPositiveNumber(f[8],out.dailyPct) || out.dailyPct>100 ||
      !PilotPositiveNumber(f[9],out.drawdownPct) || out.drawdownPct>100) return false;
   for(int i=0;i<3;i++)
   {
      if(!PilotPositiveNumber(f[10+i],out.riskPct[i]) || out.riskPct[i]>100 ||
         !IsGateDecimal(f[13+i]) || !IsGateDecimal(f[16+i]) ||
         !PilotPositiveNumber(f[19+i],out.strategyDailyPct[i]) || out.strategyDailyPct[i]>out.dailyPct) return false;
      long count=StringToInteger(f[13+i]), spread=StringToInteger(f[16+i]);
      if(count<1 || count>100000 || spread<1 || spread>1000000) return false;
      out.maxEntries[i]=(int)count; out.maxSpread[i]=(int)spread;
   }
   return true;
}

bool ReadDemoPilotRisk(long login,string server,string profile,DemoPilotRisk &out)
{
   ZeroMemory(out);
   int h=FileOpen("aureon_demo_risk_v263_config.txt",FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
   if(h==INVALID_HANDLE) return false;
   if(FileSize(h)>1000) { FileClose(h); return false; }
   string raw=FileReadString(h);
   bool extra=!FileIsEnding(h); FileClose(h);
   return !extra && ParseDemoPilotRisk(raw,(long)TimeGMT(),login,server,profile,out);
}

// Budget remaining before either durable account loss boundary, in account currency.
double PilotRemainingLoss(DemoPilotRisk &p,double equity)
{
   if(!MathIsValidNumber(equity) || equity<=0) return 0;
   return MathMax(0.0,MathMin(equity-p.dailyReference*(1.0-p.dailyPct/100.0),
                             equity-p.drawdownReference*(1.0-p.drawdownPct/100.0)));
}
// All symbols share these budgets. Only evaluate at flat account, using live
// broker history under the same terminal entry lock, not a cached chart counter.
int PilotStrategyIndex(string comment)
{
   if(comment=="STRAT_01_FVG" || StringFind(comment,"STRAT_01_FVG@")==0) return 0;
   if(comment=="STRAT_02_BR") return 1;
   if(comment=="STRAT_03_BB") return 2;
   return -1;
}

bool PilotLossToday(ulong magic,datetime utcNow,datetime serverNow,double &losses[])
{
   ArrayResize(losses,3);
   ArrayInitialize(losses,0.0);
   long offset=(long)serverNow-(long)utcNow;
   if(utcNow<=0 || serverNow<=0 || MathAbs(offset)>15*3600 || PositionsTotal()!=0 || OrdersTotal()!=0) return false;
   datetime start=(datetime)(((long)utcNow/86400)*86400+offset);
   if(!HistorySelect(start,serverNow)) return false;
   ulong positions[];
   for(int i=0;i<HistoryDealsTotal();i++)
   {
      ulong d=HistoryDealGetTicket(i);
      if(d==0) return false;
      long type=HistoryDealGetInteger(d,DEAL_TYPE);
      if(type!=DEAL_TYPE_BUY && type!=DEAL_TYPE_SELL)
      {
         // Unallocated cash flow or charges are not silently ignored.
         double pnl=HistoryDealGetDouble(d,DEAL_PROFIT)+HistoryDealGetDouble(d,DEAL_COMMISSION)
                   +HistoryDealGetDouble(d,DEAL_SWAP)+HistoryDealGetDouble(d,DEAL_FEE);
         if(!MathIsValidNumber(pnl) || pnl!=0.0) return false;
         continue;
      }
      ulong id=(ulong)HistoryDealGetInteger(d,DEAL_POSITION_ID);
      if(id==0) return false;
      if(!ContainsTicket(positions,id))
      {
         int n=ArraySize(positions);
         if(ArrayResize(positions,n+1)!=n+1) return false;
         positions[n]=id;
      }
   }
   for(int i=0;i<ArraySize(positions);i++)
   {
      if(!HistorySelectByPosition(positions[i]) || HistoryDealsTotal()==0) return false;
      int strategy=-1;
      double pnl=0, volumeIn=0, volumeOut=0;
      for(int j=0;j<HistoryDealsTotal();j++)
      {
         ulong d=HistoryDealGetTicket(j);
         if(d==0) return false;
         long type=HistoryDealGetInteger(d,DEAL_TYPE);
         long entry=HistoryDealGetInteger(d,DEAL_ENTRY);
         long timestamp=HistoryDealGetInteger(d,DEAL_TIME);
         double cash=HistoryDealGetDouble(d,DEAL_PROFIT)+HistoryDealGetDouble(d,DEAL_COMMISSION)
                    +HistoryDealGetDouble(d,DEAL_SWAP)+HistoryDealGetDouble(d,DEAL_FEE);
         if(!MathIsValidNumber(cash) || timestamp<=0 || timestamp>serverNow) return false;
         if(timestamp>=start) pnl+=cash;
         if(type!=DEAL_TYPE_BUY && type!=DEAL_TYPE_SELL) continue;
         double volume=HistoryDealGetDouble(d,DEAL_VOLUME);
         if(!MathIsValidNumber(volume) || volume<=0) return false;
         if(entry==DEAL_ENTRY_IN)
         {
            int index=PilotStrategyIndex(HistoryDealGetString(d,DEAL_COMMENT));
            if((ulong)HistoryDealGetInteger(d,DEAL_MAGIC)!=magic || index<0 || (strategy>=0 && strategy!=index)) return false;
            strategy=index; volumeIn+=volume;
         }
         else if(entry==DEAL_ENTRY_OUT || entry==DEAL_ENTRY_OUT_BY) volumeOut+=volume;
         else return false;
      }
      if(strategy<0 || volumeIn<=0 || MathAbs(volumeIn-volumeOut)>1e-7 || !MathIsValidNumber(pnl)) return false;
      // Gross losing-position cash P/L; winning positions do not refill a strategy's daily allocation.
      losses[strategy]+=MathMax(0.0,-pnl);
      if(!MathIsValidNumber(losses[strategy])) return false;
   }
   return PositionsTotal()==0 && OrdersTotal()==0;
}

double PilotStrategyRemaining(DemoPilotRisk &p,int strategy,const double &losses[])
{
   int i=strategy-1;
   if(i<0 || i>=3 || ArraySize(losses)!=3 || !MathIsValidNumber(losses[i])) return 0.0;
   return MathMax(0.0,p.dailyReference*p.strategyDailyPct[i]/100.0-losses[i]);
}
#endif
