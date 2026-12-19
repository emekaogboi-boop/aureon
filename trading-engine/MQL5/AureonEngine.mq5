#property copyright "Aureon"
#property link      "https://github.com"
#property version   "2.00"
#property strict

#include <Trade\Trade.mqh>
#include "..\Include\MarketData.mqh"
#include "..\Include\MarketStructure.mqh"
#include "..\Include\FVGDetector.mqh"
#include "..\Include\FVGManager.mqh"
#include "..\Include\RiskManager.mqh"
#include "..\Include\ExecutionEngine.mqh"
#include "..\Include\SafetyController.mqh"
#include "..\Include\BreakRetest.mqh"
#include "..\Include\BreakerBlock.mqh"

input group "=== Aureon Multi-Strategy Configuration ==="
input string   InpSymbol              = "XAUUSDm";
input string   InpExecutionMode       = "DEMO";
input bool     InpAllowLiveTrading    = false;
input string   InpConfirmLivePhrase   = "";
input bool     InpEnableStrat01       = true;
input bool     InpEnableStrat02       = true;
input bool     InpEnableStrat03       = true;
input double   InpRiskStrat01Pct      = 0.25;
input double   InpRiskStrat02Pct      = 0.20;
input double   InpRiskStrat03Pct      = 0.20;
input double   InpDailyLossLimitPct   = 1.0;
input double   InpMaxDrawdownPct      = 5.0;
input int      InpMaxTradesPerDay     = 5;
input int      InpConsecutiveLoss     = 3;
input double   InpTargetRR            = 2.0;
input int      InpMaxSpreadPoints     = 500;
input double   InpMaxSpreadS2S3Price  = 0.300;
input int      InpSwingLeft           = 2;
input int      InpSwingRight          = 2;
input double   InpDisplacementMult    = 1.5;
input ulong    InpMagicNumber         = 20261218;

CMarketData *g_marketData=NULL; CMarketStructure *g_marketStructure=NULL; CFVGDetector *g_fvgDetector=NULL;
CFVGManager *g_fvgManager=NULL; CRiskManager *g_riskStrat01=NULL; CRiskManager *g_riskStrat02=NULL;
CRiskManager *g_riskStrat03=NULL; CExecutionEngine *g_executionEngine=NULL; CSafetyController *g_safetyController=NULL;
CBreakRetest *g_breakRetest=NULL; CBreakerBlock *g_breakerBlock=NULL; CTrade g_posModTrade;

int g_autopsyFileHandle=INVALID_HANDLE; datetime g_lastEvaluatedBarTime=0;
double g_peakEquity=0.0, g_dayStartEquity=0.0, g_activeBeTrigger=0.0;
int g_currentDay=-1; bool g_beMovedForActivePos=false;

bool HasActiveSymbolExposure(string sym)
{
   for(int i=PositionsTotal()-1; i>=0; i--) if(PositionGetSymbol(i)==sym) return true;
   for(int i=OrdersTotal()-1; i>=0; i--) if(OrderGetTicket(i)>0 && OrderGetString(ORDER_SYMBOL)==sym) return true;
   return false;
}

void ManageBreakEven(string sym, double bid, double ask)
{
   if(g_beMovedForActivePos || g_activeBeTrigger<=0.0) return;
   for(int i=PositionsTotal()-1; i>=0; i--)
   {
      if(PositionGetSymbol(i)!=sym || (ulong)PositionGetInteger(POSITION_MAGIC)!=InpMagicNumber) continue;
      string cmt=PositionGetString(POSITION_COMMENT);
      if(StringFind(cmt,"STRAT_02")<0 && StringFind(cmt,"STRAT_03")<0) continue;
      ulong ticket=(ulong)PositionGetInteger(POSITION_TICKET);
      long pType=PositionGetInteger(POSITION_TYPE);
      double openPrice=NormalizeDouble(PositionGetDouble(POSITION_PRICE_OPEN),_Digits);
      double curSL=PositionGetDouble(POSITION_SL), curTP=PositionGetDouble(POSITION_TP);
      if(pType==POSITION_TYPE_BUY && bid>=g_activeBeTrigger && curSL<openPrice)
         if(g_posModTrade.PositionModify(ticket,openPrice,curTP)) g_beMovedForActivePos=true;
      else if(pType==POSITION_TYPE_SELL && ask<=g_activeBeTrigger && (curSL>openPrice || curSL==0.0))
         if(g_posModTrade.PositionModify(ticket,openPrice,curTP)) g_beMovedForActivePos=true;
   }
}

void LogAutopsy(datetime utcNow, string stratId, string ev, int spreadPts, string bias)
{
   if(g_autopsyFileHandle==INVALID_HANDLE) return;
   FileWriteString(g_autopsyFileHandle,StringFormat("{\"timestamp\":\"%s\",\"strategy\":\"%s\",\"event\":\"%s\",\"spread\":%d,\"bias\":\"%s\"}\n",TimeToString(utcNow,TIME_DATE|TIME_SECONDS),stratId,ev,spreadPts,bias));
   FileFlush(g_autopsyFileHandle);
}

int OnInit()
{
   g_marketData=new CMarketData(InpSymbol,PERIOD_M5);
   g_marketStructure=new CMarketStructure(InpSwingLeft,InpSwingRight,InpDisplacementMult);
   g_fvgDetector=new CFVGDetector(0.30);
   g_fvgManager=new CFVGManager(InpMaxSpreadPoints,1,InpMaxTradesPerDay,InpConsecutiveLoss,InpTargetRR);
   g_riskStrat01=new CRiskManager(InpSymbol,InpRiskStrat01Pct,InpDailyLossLimitPct,InpMaxDrawdownPct,InpMaxSpreadPoints);
   g_riskStrat02=new CRiskManager(InpSymbol,InpRiskStrat02Pct,InpDailyLossLimitPct,InpMaxDrawdownPct,InpMaxSpreadPoints);
   g_riskStrat03=new CRiskManager(InpSymbol,InpRiskStrat03Pct,InpDailyLossLimitPct,InpMaxDrawdownPct,InpMaxSpreadPoints);
   g_executionEngine=new CExecutionEngine(InpMagicNumber,20);
   g_safetyController=new CSafetyController(InpExecutionMode,InpAllowLiveTrading,InpConfirmLivePhrase);
   g_breakRetest=new CBreakRetest(InpSymbol,InpRiskStrat02Pct,InpTargetRR,InpMaxSpreadS2S3Price,2,30);
   g_breakerBlock=new CBreakerBlock(InpSymbol,InpRiskStrat03Pct,InpTargetRR,InpMaxSpreadS2S3Price,2,30);
   g_posModTrade.SetExpertMagicNumber(InpMagicNumber);
   if(!g_safetyController.CanExecuteOrder()) return INIT_FAILED;
   g_peakEquity=AccountInfoDouble(ACCOUNT_EQUITY); g_dayStartEquity=g_peakEquity;
   g_autopsyFileHandle=FileOpen("aureon_autopsy.jsonl",FILE_WRITE|FILE_TXT|FILE_ANSI);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   if(g_autopsyFileHandle!=INVALID_HANDLE) FileClose(g_autopsyFileHandle);
   delete g_marketData; delete g_marketStructure; delete g_fvgDetector; delete g_fvgManager;
   delete g_riskStrat01; delete g_riskStrat02; delete g_riskStrat03;
   delete g_executionEngine; delete g_safetyController; delete g_breakRetest; delete g_breakerBlock;
}

void OnTick()
{
   double bid=SymbolInfoDouble(InpSymbol,SYMBOL_BID), ask=SymbolInfoDouble(InpSymbol,SYMBOL_ASK);
   if(bid<=0.0 || ask<=0.0) return;
   ManageBreakEven(InpSymbol,bid,ask);

   datetime currentBarTime=iTime(InpSymbol,PERIOD_M5,1);
   if(currentBarTime==g_lastEvaluatedBarTime) return;
   g_lastEvaluatedBarTime=currentBarTime;

   datetime utcNow=g_marketData.GetCurrentUTCTime(); MqlDateTime mdt; TimeToStruct(utcNow,mdt);
   double equity=AccountInfoDouble(ACCOUNT_EQUITY);
   if(equity>g_peakEquity) g_peakEquity=equity;
   if(mdt.day_of_year!=g_currentDay) { g_currentDay=mdt.day_of_year; g_dayStartEquity=equity; }
   if(g_riskStrat01.CheckDailyLossLimit(g_dayStartEquity,equity-g_dayStartEquity) || g_riskStrat01.CheckMaxDrawdown(g_peakEquity,equity)) return;
   if(!g_marketData.IsWithinSession(utcNow) || HasActiveSymbolExposure(InpSymbol)) return;

   int spreadPoints=g_marketData.GetSpreadPoints();
   MqlRates m15Rates[], m5Rates[]; ArraySetAsSeries(m15Rates,true); ArraySetAsSeries(m5Rates,true);
   if(CopyRates(InpSymbol,PERIOD_M15,1,100,m15Rates)<=0 || CopyRates(InpSymbol,PERIOD_M5,1,20,m5Rates)<=0) return;
   string m15Bias=g_marketStructure.DetermineM15Bias(m15Rates);

   if(InpEnableStrat01 && g_riskStrat01.ValidateSpread(spreadPoints))
   {
      FairValueGapStruct bidFvgs[], askFvgs[]; string sideBid="BID", sideAsk="ASK", tfM5="M5";
      g_fvgDetector.DetectFVGs(m5Rates,sideBid,tfM5,bidFvgs); g_fvgDetector.DetectFVGs(m5Rates,sideAsk,tfM5,askFvgs);
      for(int i=0; i<ArraySize(bidFvgs); i++)
      {
         double entry=0, sl=0, tp=0;
         if(g_fvgManager.EvaluateExecutionGate(bidFvgs[i],ask,bid,spreadPoints,m15Bias,utcNow,entry,sl,tp))
         {
            double lots=g_riskStrat01.CalculateLotSize(equity,entry,sl);
            bool ok=(bidFvgs[i].direction=="BULLISH") ? g_executionEngine.Buy(InpSymbol,lots,ask,sl,tp,"STRAT_01_FVG") : g_executionEngine.Sell(InpSymbol,lots,bid,sl,tp,"STRAT_01_FVG");
            if(ok) { g_activeBeTrigger=0.0; g_beMovedForActivePos=true; LogAutopsy(utcNow,"STRAT_01_LIQUIDITY_CHOCH_FVG","entry_filled",spreadPoints,m15Bias); return; }
         }
      }
   }
   if(InpEnableStrat02)
   {
      BreakRetestSignal s2=g_breakRetest.Evaluate(utcNow,bid,ask);
      if(s2.valid)
      {
         double lots=g_riskStrat02.CalculateLotSize(equity,s2.entryPrice,s2.stopLoss);
         bool ok=(s2.direction==1) ? g_executionEngine.Buy(InpSymbol,lots,s2.entryPrice,s2.stopLoss,s2.takeProfit,"STRAT_02_BR") : g_executionEngine.Sell(InpSymbol,lots,s2.entryPrice,s2.stopLoss,s2.takeProfit,"STRAT_02_BR");
         if(ok) { g_activeBeTrigger=s2.beTriggerPrice; g_beMovedForActivePos=false; LogAutopsy(utcNow,"STRAT_02_BREAK_RETEST","entry_filled",spreadPoints,m15Bias); return; }
      }
   }
   if(InpEnableStrat03)
   {
      BreakerSignal s3=g_breakerBlock.Evaluate(utcNow,bid,ask);
      if(s3.valid)
      {
         double lots=g_riskStrat03.CalculateLotSize(equity,s3.entryPrice,s3.stopLoss);
         bool ok=(s3.direction==1) ? g_executionEngine.Buy(InpSymbol,lots,s3.entryPrice,s3.stopLoss,s3.takeProfit,"STRAT_03_BB") : g_executionEngine.Sell(InpSymbol,lots,s3.entryPrice,s3.stopLoss,s3.takeProfit,"STRAT_03_BB");
         if(ok) { g_activeBeTrigger=s3.beTriggerPrice; g_beMovedForActivePos=false; LogAutopsy(utcNow,"STRAT_03_BREAKER_BLOCK","entry_filled",spreadPoints,m15Bias); return; }
      }
   }
   LogAutopsy(utcNow,"PORTFOLIO_ALL","tick_evaluated",spreadPoints,m15Bias);
}
void OnTimer() {}
