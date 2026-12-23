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
// Exact strategy identity, including a persisted formation tag for every new entry.
int PilotStrategyIndex(string comment)
{
   string tags[]={"STRAT_01_FVG","STRAT_02_BR","STRAT_03_BB"};
   for(int i=0;i<3;i++)
   {
      if(comment==tags[i]) return i;
      if(StringFind(comment,tags[i]+"@")==0)
      {
         string stamp=StringSubstr(comment,StringLen(tags[i])+1);
         if(IsGateDecimal(stamp) && StringToInteger(stamp)>0) return i;
      }
   }
   return -1;
}

bool PilotSymbolApproved(string sym)
{
   return sym=="XAUUSDm" || sym=="BTCUSDm" || sym=="EURUSDm" || sym=="USTECm";
}

// Account equity includes floating P/L: reserve the additional loss from
// current mark to stop, not just entry to stop. No unknown/manual exposures.
bool PilotPortfolioExposure(ulong magic,double &total,double &reserved[])
{
   total=0; ArrayResize(reserved,3); ArrayInitialize(reserved,0.0);
   int count=PositionsTotal();
   if(OrdersTotal()!=0) return false;
   for(int i=0;i<count;i++)
   {
      if(PositionGetTicket(i)==0) return false;
      string sym=PositionGetString(POSITION_SYMBOL);
      int index=PilotStrategyIndex(PositionGetString(POSITION_COMMENT));
      long side=PositionGetInteger(POSITION_TYPE);
      if(!PilotSymbolApproved(sym) || (ulong)PositionGetInteger(POSITION_MAGIC)!=magic || index<0 ||
         (side!=POSITION_TYPE_BUY && side!=POSITION_TYPE_SELL)) return false;
      double mark=PositionGetDouble(POSITION_PRICE_CURRENT), entry=PositionGetDouble(POSITION_PRICE_OPEN),
         sl=PositionGetDouble(POSITION_SL), tp=PositionGetDouble(POSITION_TP), lots=PositionGetDouble(POSITION_VOLUME);
      if(!MathIsValidNumber(mark) || !MathIsValidNumber(entry) || !MathIsValidNumber(sl) ||
         !MathIsValidNumber(tp) || !MathIsValidNumber(lots) || mark<=0 || entry<=0 || sl<=0 || tp<=0 || lots<=0 ||
         (side==POSITION_TYPE_BUY?sl>=mark:sl<=mark)) return false;
      ENUM_ORDER_TYPE type=side==POSITION_TYPE_BUY?ORDER_TYPE_BUY:ORDER_TYPE_SELL;
      double atMark=0, atEntry=0;
      if(!OrderCalcProfit(type,sym,lots,mark,sl,atMark) || !OrderCalcProfit(type,sym,lots,entry,sl,atEntry) ||
         !MathIsValidNumber(atMark) || !MathIsValidNumber(atEntry)) return false;
      total+=MathMax(0.0,-atMark);
      reserved[index]+=MathMax(MathMax(0.0,-atMark),-atEntry);
   }
   return MathIsValidNumber(total) && PositionsTotal()==count && OrdersTotal()==0;
}

bool PilotSetupOpen(ulong magic,string symbol,string comment)
{
   for(int i=0;i<PositionsTotal();i++)
      if(PositionGetTicket(i)>0 && PositionGetString(POSITION_SYMBOL)==symbol &&
         (ulong)PositionGetInteger(POSITION_MAGIC)==magic && PositionGetString(POSITION_COMMENT)==comment) return true;
   return false;
}

bool PilotLossToday(ulong magic,datetime utcNow,datetime serverNow,double &losses[])
{
   ArrayResize(losses,3);
   ArrayInitialize(losses,0.0);
   long offset=(long)serverNow-(long)utcNow;
   if(utcNow<=0 || serverNow<=0 || MathAbs(offset)>15*3600 || OrdersTotal()!=0) return false;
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
      double liveVolume=0;
      for(int k=0;k<PositionsTotal();k++)
      {
         if(PositionGetTicket(k)==0) return false;
         if((ulong)PositionGetInteger(POSITION_IDENTIFIER)==positions[i])
         {
            if((ulong)PositionGetInteger(POSITION_MAGIC)!=magic ||
               PilotStrategyIndex(PositionGetString(POSITION_COMMENT))!=strategy) return false;
            liveVolume+=PositionGetDouble(POSITION_VOLUME);
         }
      }
      if(strategy<0 || volumeIn<=0 || MathAbs(volumeIn-volumeOut-liveVolume)>1e-7 || !MathIsValidNumber(pnl)) return false;
      // Gross losing-position cash P/L; winning positions do not refill a strategy's daily allocation.
      losses[strategy]+=MathMax(0.0,-pnl);
      if(!MathIsValidNumber(losses[strategy])) return false;
   }
   return OrdersTotal()==0;
}

double PilotStrategyRemaining(DemoPilotRisk &p,int strategy,const double &losses[])
{
   int i=strategy-1;
   if(i<0 || i>=3 || ArraySize(losses)!=3 || !MathIsValidNumber(losses[i])) return 0.0;
   return MathMax(0.0,p.dailyReference*p.strategyDailyPct[i]/100.0-losses[i]);
}
// Per-trade risk is a ceiling; existing positions reserve shared capacity.
double PilotPortfolioBudget(DemoPilotRisk &p,double equity,int strategy,const double &losses[],double openRisk,const double &reserved[])
{
   int i=strategy-1;
   if(i<0 || i>=3 || ArraySize(reserved)!=3 || !MathIsValidNumber(openRisk) || openRisk<0 ||
      !MathIsValidNumber(reserved[i]) || reserved[i]<0 || !MathIsValidNumber(equity) || equity<=0) return 0;
   return MathMax(0.0,MathMin(equity*MathMin(1.0,p.riskPct[i])/100.0,
      MathMin(PilotRemainingLoss(p,equity)-openRisk,PilotStrategyRemaining(p,strategy,losses)-reserved[i])));
}

string ReadPilotHalt(long login,string server,string profile)
{
   int h=FileOpen("aureon_demo_halt_v266.txt",FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
   if(h==INVALID_HANDLE) return "";
   if(FileSize(h)>1000) { FileClose(h); return ""; }
   string raw=FileReadString(h); bool extra=!FileIsEnding(h); FileClose(h);
   string f[]; long now=(long)TimeGMT();
   if(extra || StringSplit(raw,StringGetCharacter("|",0),f)!=7 || f[0]!="AUREON_HALT_V266" ||
      !IsGateDecimal(f[1]) || !IsGateDecimal(f[2]) || !IsGateDecimal(f[5]) ||
      now-StringToInteger(f[1])<0 || now-StringToInteger(f[1])>30 || StringToInteger(f[2])!=login ||
      f[3]!=server || f[4]!=profile || StringToInteger(f[5])!=now/86400) return "";
   return f[6]=="MAX_DD_HALT" || f[6]=="DAILY_LOSS_HALT"?f[6]:"";
}
#endif
