#property copyright "Aureon"
#property link      "https://github.com"
#property version   "2.65"
#property strict

#include <Trade\Trade.mqh>
#include "..\Include\MarketData.mqh"
#include "..\Include\MarketStructure.mqh"
#include "..\Include\FVGDetector.mqh"
#include "..\Include\FVGManager.mqh"
#include "..\Include\RiskManager.mqh"
#include "..\Include\TradeLedger.mqh"
#include "..\Include\ExecutionEngine.mqh"
#include "..\Include\SafetyController.mqh"
#include "..\Include\DemoGate.mqh"
#include "..\Include\DemoPilotRisk.mqh"
#include "..\Include\BreakRetest.mqh"
#include "..\Include\BreakerBlock.mqh"
#include "..\Include\NewsGuard.mqh"
#include "..\Include\SetupRadar.mqh"
#include "..\Include\ShadowLog.mqh"

input group "=== Aureon Multi-Strategy Configuration ==="
input string   InpSymbol              = ""; // Blank = auto-bind to attached chart symbol (_Symbol)
input string   InpExecutionMode       = "DEMO";
input bool     InpAllowLiveTrading    = false;
enum ENUM_ACCOUNT_PROFILE
{
   PROFILE_PERSONAL_LIVE = 0, // Legacy enum value; only personal demo is permitted in this build
   PROFILE_PROP_FIRM     = 1  // Prop Firm (0.10% risk, 1.5% daily loss, 5.0% max DD cap)
};

input ENUM_ACCOUNT_PROFILE InpAccountProfile = PROFILE_PERSONAL_LIVE;
input string   InpConfirmLivePhrase  = "";
input group "=== Isolated Personal Demo Binding ==="
input bool     InpDemoOrdersEnabled  = false;
input bool     InpEnableDemoForwardTest = false; // All four approved demo symbols; default locked
input long     InpExpectedAccountLogin = 0;
input string   InpExpectedAccountServer = "";
input string   InpExpectedProfileId = "";
input bool     InpEnableShadowLog    = true; // Observation only; does not enable orders
input bool     InpEnableStrat01      = true;
input bool     InpEnableStrat02      = true;
input bool     InpEnableStrat03      = true;
input double   InpRiskPersonalPct    = 1.00;
input double   InpRiskPropFirmPct    = 0.10;
input double   InpDailyLossPersonal  = 20.0;
input double   InpDailyLossPropFirm  = 1.5;
input double   InpMaxDrawdownPropPct = 5.0;
input double   InpMaxOpenRiskPct     = 3.0;
input int      InpMaxTickAgeSec      = 30;
input int      InpMaxTradesPerDay    = 15;
input int      InpConsecutiveLoss    = 3;
input double   InpTargetRR           = 2.0;
input int      InpMaxSpreadPoints    = 500;
input double   maxSp23 = 0.300; // Legacy (unused); spread now uses symbol points
input int      InpMaxSpreadCryptoPts = 5000;
input double   InpMaxSpreadCryptoS23 = 50.00; // Legacy (unused)
input group "=== FVG validation parameters (unoptimized) ==="
input double   InpFvgMinGapAtr       = 0.05;
input double   InpFvgStopBufferAtr   = 0.10;
input double   InpFvgMidpointToleranceAtr = 0.05;
input int      InpFvgExpiryMinutes  = 60;
input int      InpFvgConfirmationMinutes = 5;
input int      InpSwingLeft          = 2;
input int      InpSwingRight         = 2;
input double   InpDisplacementMult   = 1.5;
input bool     InpEnableNewsGuard    = true;
input int      InpNewsPreMinutes     = 5;
input int      InpNewsPostMinutes    = 5;
input ulong    InpMagicNumber        = 20261218;

CMarketData *g_marketData=NULL; CMarketStructure *g_marketStructure=NULL; 
CFVGManager *g_fvgManager=NULL; CRiskManager *g_riskStrat01=NULL; CRiskManager *g_riskStrat02=NULL;
CRiskManager *g_riskStrat03=NULL; CExecutionEngine *g_executionEngine=NULL; CSafetyController *g_safetyController=NULL;
CBreakRetest *g_breakRetest=NULL; CBreakerBlock *g_breakerBlock=NULL; CNewsGuard *g_newsGuard=NULL; CSetupRadar *g_setupRadar=NULL; CTrade g_posModTrade;

datetime g_lastEvaluatedBarTime=0;
double g_peakEquity=0.0, g_dayStartEquity=0.0; int g_currentDay=-1;
bool g_bridgeAlgoEnabled=false, g_bridgeS1=false, g_bridgeS2=false, g_bridgeS3=false;
bool g_bridgeNewsBlocked=true, g_bridgeNewsFlatten=false, g_bridgeLeaseValid=false;
CRadarTrace g_trace1, g_trace2, g_trace3;
CShadowLog g_shadow;
datetime g_lastRadarPublished=0;
string g_activeSymbol="";
const bool AUREON_PHASE5_VALIDATION_LOCK=true; // Locked except explicit forward demo scope below.
bool ValidationLocked()
{
   return AUREON_PHASE5_VALIDATION_LOCK &&
      !(InpEnableDemoForwardTest && InpExpectedProfileId=="local-validation-261" &&
        (g_activeSymbol=="XAUUSDm" || g_activeSymbol=="BTCUSDm" || g_activeSymbol=="EURUSDm" || g_activeSymbol=="USTECm") && InpExecutionMode=="DEMO" &&
        InpAccountProfile==PROFILE_PERSONAL_LIVE && !InpAllowLiveTrading &&
        InpExpectedAccountLogin>0 && InpExpectedAccountServer!="" &&
        InpRiskPersonalPct>0 && InpRiskPersonalPct<=1.0 &&
        InpDailyLossPersonal>0 && InpDailyLossPersonal<=20.0 &&
        InpEnableNewsGuard && InpNewsPreMinutes>=5 && InpNewsPostMinutes>=5 &&
        InpMagicNumber==20261218 && !MQLInfoInteger(MQL_TESTER));
}
const int AUREON_DEVIATION_POINTS=20;
FvgSetup g_fvgSetup;
string g_fvgBias="NEUTRAL";
datetime g_fvgLastM1=0, g_fvgLastScan=0, g_fvgLastAttempt=0;
datetime g_invalidFvgFormations[];
bool g_executionUncertain=false;

// Persistent across charts and terminal restarts. An unconfirmed broker result
// must be reconciled by an operator; attaching another EA cannot clear it.
string PilotOrderLatchKey()
{
   return "AUREON_UNCERTAIN_"+IntegerToString(InpExpectedAccountLogin);
}
string PilotUncertaintyFile()
{
   return "aureon_forward_uncertain_v265_"+IntegerToString(InpExpectedAccountLogin)+".txt";
}
bool PilotOrderLatched()
{
   if(FileIsExist(PilotUncertaintyFile())) return true;
   string key=PilotOrderLatchKey();
   if(!GlobalVariableCheck(key)) return false;
   double value=0;
   return !GlobalVariableGet(key,value) || value!=0;
}
// Only called under the account entry lock. Persist before sending. A crash,
// rejection, unprotected fill or partial result requires operator reconciliation.
bool PersistPilotSubmission()
{
   if(PilotOrderLatched() || GlobalVariableSet(PilotOrderLatchKey(),1.0)==0) return false;
   GlobalVariablesFlush();
   int h=FileOpen(PilotUncertaintyFile(),FILE_WRITE|FILE_TXT|FILE_ANSI);
   if(h==INVALID_HANDLE) return false;
   string record=InpExpectedProfileId+"|"+g_activeSymbol+"|"+IntegerToString((long)TimeGMT());
   uint written=FileWriteString(h,record);
   FileFlush(h); FileClose(h);
   return written==(uint)StringLen(record) && FileIsExist(PilotUncertaintyFile());
}
bool ClearVerifiedSubmission()
{
   // A crash between deletion and clearing still leaves the terminal latch set.
   if(!FileDelete(PilotUncertaintyFile()) || FileIsExist(PilotUncertaintyFile())) return false;
   if(GlobalVariableSet(PilotOrderLatchKey(),0.0)==0) return false;
   GlobalVariablesFlush();
   return true;
}

bool PilotDailyHalted(DemoPilotRisk &p,double equity)
{
   if(!MathIsValidNumber(equity) || equity<=0) return true;
   string ddKey="AUREON_STATIC_DD_HALT_"+IntegerToString(InpExpectedAccountLogin);
   if(equity<=p.drawdownReference*(1.0-p.drawdownPct/100.0))
   {
      GlobalVariableSet(ddKey,1.0);
      GlobalVariablesFlush();
      return true;
   }
   if(GlobalVariableCheck(ddKey)) return true;
   string key="AUREON_DAILY_HALT_"+IntegerToString(InpExpectedAccountLogin);
   long day=(long)TimeGMT()/86400;
   if(equity<=p.dailyReference*(1.0-p.dailyPct/100.0))
   {
      GlobalVariableSet(key,(double)day);
      GlobalVariablesFlush();
      return true;
   }
   if(!GlobalVariableCheck(key)) return false;
   double stored=0;
   return !GlobalVariableGet(key,stored) || stored>=(double)day;
}


double GetActiveRiskPct() { return (InpAccountProfile==PROFILE_PROP_FIRM) ? InpRiskPropFirmPct : InpRiskPersonalPct; }
double GetActiveDailyLossPct() { return (InpAccountProfile==PROFILE_PROP_FIRM) ? InpDailyLossPropFirm : InpDailyLossPersonal; }

void RefreshBridgeGateState()
{
   g_bridgeAlgoEnabled=false; g_bridgeS1=false; g_bridgeS2=false; g_bridgeS3=false;
   g_bridgeNewsBlocked=true; g_bridgeNewsFlatten=false; g_bridgeLeaseValid=false;
   if(g_safetyController==NULL || !g_safetyController.IsBoundDemo()) return;
   g_bridgeLeaseValid=ReadDemoGate(InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId,
                g_bridgeAlgoEnabled,g_bridgeS1,g_bridgeS2,g_bridgeS3,g_bridgeNewsBlocked,g_bridgeNewsFlatten,"aureon_demo_forward_gate_v265.txt");
   if(!g_safetyController.CanExecuteOrder())
   {
      g_bridgeAlgoEnabled=false; g_bridgeS1=false; g_bridgeS2=false; g_bridgeS3=false;
   }
}

// Check again directly before every new order, not just at initialization.
bool CanSubmitStrategy(int strategy)
{
   RefreshBridgeGateState();
   if(ValidationLocked() || g_executionUncertain || PilotOrderLatched() || !g_bridgeAlgoEnabled || g_bridgeNewsBlocked || !g_safetyController.CanExecuteOrder()) return false;
   if(!InpEnableNewsGuard || g_newsGuard==NULL || g_newsGuard.IsEntryBlocked(TimeTradeServer())) return false;
   MqlTick tick;
   if(!SymbolInfoTick(g_activeSymbol,tick) || tick.bid<=0 || tick.ask<=0) return false;
   long age=(long)TimeTradeServer()-(long)tick.time;
   if(age<0 || age>InpMaxTickAgeSec) return false;
   if(strategy==1) return InpEnableStrat01 && g_bridgeS1;
   if(strategy==2) return InpEnableStrat02 && g_bridgeS2;
   if(strategy==3) return InpEnableStrat03 && g_bridgeS3;
   return false;
}

// Returns an over-cap sentinel if any managed exposure cannot be priced.
double GetGlobalOpenRiskPct(string sym, double equity)
{
   if(!MathIsValidNumber(equity) || equity<=0.0) return 100.0;
   double risk=0.0;
   for(int i=PositionsTotal()-1; i>=0; i--)
   {
      string pSym=PositionGetSymbol(i); if(pSym=="") return 100.0;
      if((ulong)PositionGetInteger(POSITION_MAGIC)!=InpMagicNumber) continue;
      double sl=PositionGetDouble(POSITION_SL), entry=PositionGetDouble(POSITION_PRICE_OPEN), lots=PositionGetDouble(POSITION_VOLUME);
      ENUM_ORDER_TYPE type=(PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY)?ORDER_TYPE_BUY:ORDER_TYPE_SELL;
      double pnl=0;
      if(sl<=0 || entry<=0 || lots<=0 || !OrderCalcProfit(type,pSym,lots,entry,sl,pnl) || !MathIsValidNumber(pnl)) return 100.0;
      risk+=MathMax(0.0,-pnl);
   }
   // This engine has no new pending-entry path. Unknown pending risk blocks.
   for(int i=OrdersTotal()-1;i>=0;i--)
   {
      if(OrderGetTicket(i)==0) return 100.0;
      if((ulong)OrderGetInteger(ORDER_MAGIC)==InpMagicNumber) return 100.0;
   }
   return 100.0*risk/equity;
}
bool IsUSIndexName(string s)
{
   string u=s; StringToUpper(u);
   return (StringFind(u,"USTEC")>=0 || StringFind(u,"NAS100")>=0 || StringFind(u,"US100")>=0 || StringFind(u,"US500")>=0 || StringFind(u,"US30")>=0);
}

bool IsUSIndexBlockedByCorrelation(string activeSym)
{
   if(!IsUSIndexName(activeSym)) return false;
   for(int i=PositionsTotal()-1; i>=0; i--)
   {
      string pSym=PositionGetSymbol(i);
      if(pSym!="" && (ulong)PositionGetInteger(POSITION_MAGIC)==InpMagicNumber && IsUSIndexName(pSym)) return true;
   }
   return false;
}

bool HasStrategyExposure(string sym, string tag)
{
   for(int i=PositionsTotal()-1; i>=0; i--)
      if(PositionGetSymbol(i)==sym && (ulong)PositionGetInteger(POSITION_MAGIC)==InpMagicNumber && StringFind(PositionGetString(POSITION_COMMENT),tag)>=0) return true;
   for(int i=OrdersTotal()-1; i>=0; i--)
      if(OrderGetTicket(i)>0 && OrderGetString(ORDER_SYMBOL)==sym && (ulong)OrderGetInteger(ORDER_MAGIC)==InpMagicNumber && StringFind(OrderGetString(ORDER_COMMENT),tag)>=0) return true;
   return false;
}

// On netting accounts strategy/magic identity can merge. No entry may be
// added to a symbol with any existing position or order, including manual.
bool HasNettingConflict(string sym)
{
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE)==ACCOUNT_MARGIN_MODE_RETAIL_HEDGING) return false;
   if(PositionSelect(sym)) return true;
   for(int i=OrdersTotal()-1;i>=0;i--)
      if(OrderGetTicket(i)==0 || OrderGetString(ORDER_SYMBOL)==sym) return true;
   return false;
}

void ManageBreakEven(string sym, double bid, double ask)
{
   if(ValidationLocked() || !g_safetyController.CanExecuteOrder()) return;
   double tick=SymbolInfoDouble(sym,SYMBOL_TRADE_TICK_SIZE), point=SymbolInfoDouble(sym,SYMBOL_POINT);
   if(tick<=0 || point<=0) return;
   double distance=MathMax(tick,MathMax((double)SymbolInfoInteger(sym,SYMBOL_TRADE_STOPS_LEVEL),(double)SymbolInfoInteger(sym,SYMBOL_TRADE_FREEZE_LEVEL))*point);
   int digits=(int)SymbolInfoInteger(sym,SYMBOL_DIGITS);
   for(int i=PositionsTotal()-1; i>=0; i--)
   {
      if(PositionGetSymbol(i)!=sym || (ulong)PositionGetInteger(POSITION_MAGIC)!=InpMagicNumber) continue;
      string cmt=PositionGetString(POSITION_COMMENT);
      if(StringFind(cmt,"STRAT_02")!=0 && StringFind(cmt,"STRAT_03")!=0) continue;
      ulong ticket=(ulong)PositionGetInteger(POSITION_TICKET); long pType=PositionGetInteger(POSITION_TYPE);
      double openP=PositionGetDouble(POSITION_PRICE_OPEN), sl=PositionGetDouble(POSITION_SL), tp=PositionGetDouble(POSITION_TP);
      int dir=pType==POSITION_TYPE_BUY?1:-1;
      double risk=dir*(openP-sl);
      if(sl<=0 || risk<=0) continue;
      double be=NormalizeDouble((dir>0?MathFloor(openP/tick):MathCeil(openP/tick))*tick,digits);
      double closeQuote=dir>0?bid:ask;
      if(dir*(closeQuote-openP)<risk || dir*(closeQuote-be)<distance || dir*(be-sl)<=0) continue;
      if(!g_safetyController.CanExecuteOrder()) return;
      g_posModTrade.PositionModify(ticket,be,tp);
   }
}

void LogAutopsy(datetime utcNow, string stratId, string ev, int spreadPts, string bias)
{
   if(g_safetyController==NULL || !g_safetyController.IsBoundDemo()) return;
   // Exclusive writer, short-lived handle. Never truncate prior diagnostic records at init.
   ResetLastError();
   int handle=FileOpen("aureon_autopsy.jsonl",FILE_READ|FILE_WRITE|FILE_TXT|FILE_ANSI|FILE_SHARE_READ);
   if(handle==INVALID_HANDLE) { PrintFormat("Aureon autopsy append unavailable: %d",GetLastError()); return; }
   if(!FileSeek(handle,0,SEEK_END)) { PrintFormat("Aureon autopsy seek failed: %d",GetLastError()); FileClose(handle); return; }
   uint written=FileWriteString(handle,StringFormat("{\"profile_id\":\"%s\",\"account_login\":%I64d,\"account_server\":\"%s\",\"symbol\":\"%s\",\"timestamp\":\"%s\",\"strategy\":\"%s\",\"event\":\"%s\",\"spread\":%d,\"bias\":\"%s\"}\n",InpExpectedProfileId,InpExpectedAccountLogin,InpExpectedAccountServer,g_activeSymbol,TimeToString(utcNow,TIME_DATE|TIME_SECONDS),stratId,ev,spreadPts,bias));
   if(written==0) PrintFormat("Aureon autopsy append failed: %d",GetLastError());
   FileFlush(handle); FileClose(handle);
}

string BiasIntToStr(int b) { return (b==1) ? "BULLISH" : ((b==-1) ? "BEARISH" : "NEUTRAL"); }

// Timer telemetry reads market state without advancing any strategy evaluator.
// M5 decisions and current gate observations are intentionally separate.
void ObserveFvg(const MqlTick &tick,datetime utcNow,datetime serverNow)
{
   datetime closedM1=iTime(g_activeSymbol,PERIOD_M1,1);
   if((closedM1!=g_fvgLastM1 || !g_fvgSetup.history) && serverNow!=g_fvgLastScan)
   {
      g_fvgLastScan=serverNow;
      MqlRates m15[], m5[], m1[];
      ArraySetAsSeries(m15,false); ArraySetAsSeries(m5,true); ArraySetAsSeries(m1,true);
      int a=CopyRates(g_activeSymbol,PERIOD_M15,1,100,m15);
      int b=CopyRates(g_activeSymbol,PERIOD_M5,1,80,m5);
      int c=CopyRates(g_activeSymbol,PERIOD_M1,1,100,m1);
      bool m15Fresh=a>=30 && m15[a-1].time+900<=serverNow && serverNow-m15[a-1].time-900<900;
      g_fvgBias=m15Fresh?g_marketStructure.DetermineM15Bias(m15):"NEUTRAL";
      g_fvgSetup=g_fvgManager.Scan(m5,m1,g_fvgBias,serverNow,SymbolInfoDouble(g_activeSymbol,SYMBOL_TRADE_TICK_SIZE));
      if(!m15Fresh || b<64 || c<90)
      {
         ZeroMemory(g_fvgSetup); g_fvgSetup.stage="Waiting for complete closed M15 / M5 / M1 history";
      }
      if(g_fvgSetup.history) g_fvgLastM1=closedM1;
   }
   if(closedM1<=0 || serverNow-closedM1-60>=60)
   { ZeroMemory(g_fvgSetup); g_fvgSetup.stage="Waiting for fresh closed M1 history"; }
   bool previouslyInvalid=false;
   for(int i=ArraySize(g_invalidFvgFormations)-1;i>=0;i--)
   {
      if(serverNow-g_invalidFvgFormations[i]>=3600) { ArrayRemove(g_invalidFvgFormations,i,1); continue; }
      if(g_fvgSetup.formed>0 && g_fvgSetup.formed==g_invalidFvgFormations[i]) previouslyInvalid=true;
   }
   if(previouslyInvalid)
   { g_fvgSetup.invalid=true; g_fvgSetup.stage="M5 zone previously invalidated by live quote"; }
   g_fvgManager.QuoteReady(g_fvgSetup,serverNow,tick.bid,tick.ask,g_fvgLastAttempt);
   if(g_fvgSetup.invalid && g_fvgSetup.formed>0 && !previouslyInvalid)
   { int n=ArraySize(g_invalidFvgFormations); ArrayResize(g_invalidFvgFormations,n+1); g_invalidFvgFormations[n]=g_fvgSetup.formed; }
   g_fvgManager.Trace(g_fvgSetup,utcNow,g_trace1);
}

string StrategyRadarAvailability(bool localEnabled,bool bridgeEnabled,bool exposed,string commonBlock,bool strategySpreadOk)
{
   if(!localEnabled) return "Disabled in EA settings";
   if(commonBlock!="") return commonBlock;
   if(!bridgeEnabled) return "Not enabled by bridge";
   if(exposed) return "Existing strategy exposure";
   if(!strategySpreadOk) return "FVG spread gate blocked";
   return "Observation only; final entry checks still required";
}

void PublishRadarSnapshot()
{
   if(g_setupRadar==NULL || g_safetyController==NULL) return;
   if(!g_safetyController.IsBoundDemo())
   {
      ZeroMemory(g_fvgSetup); g_fvgSetup.stage="Waiting for verified demo account"; g_fvgBias="NEUTRAL"; g_fvgLastM1=0;
      g_setupRadar.ClearObjects();
      Comment("AUREON | Radar unavailable: verified connected demo account required.");
      return;
   }
   datetime utcNow=TimeGMT();
   if(g_lastRadarPublished>0 && utcNow>=g_lastRadarPublished && utcNow-g_lastRadarPublished<5) return;
   g_lastRadarPublished=utcNow;
   SetupRadarSnapshot snap;
   snap.profileId=InpExpectedProfileId; snap.accountLogin=InpExpectedAccountLogin; snap.accountServer=InpExpectedAccountServer;
   snap.symbol=g_activeSymbol; snap.timestampUtc=utcNow;
   bool historyOk=g_fvgSetup.history;
   snap.m15Bias=g_fvgBias;
   snap.s1FvgPresent=g_fvgSetup.gap && !g_fvgSetup.invalid;
   snap.s1FvgDir=snap.s1FvgPresent?(g_fvgSetup.direction>0?"BULLISH":"BEARISH"):"NONE";
   snap.s1ZoneLow=snap.s1FvgPresent?g_fvgSetup.low:0.0;
   snap.s1ZoneHigh=snap.s1FvgPresent?g_fvgSetup.high:0.0;
   snap.h1Bias=BiasIntToStr(g_breakRetest.GetH1Bias());
   snap.h4Bias=BiasIntToStr(g_breakerBlock.GetH4Bias());
   snap.s1Enabled=InpEnableStrat01 && g_bridgeS1;
   snap.s2Enabled=InpEnableStrat02 && g_bridgeS2; snap.s2Active=g_breakRetest.IsSetupActive();
   snap.s2Dir=g_breakRetest.GetSetupDir(); snap.s2Level=g_breakRetest.GetBreakoutLevel(); snap.s2RetestTouched=g_breakRetest.IsRetestTouched();
   snap.s3Enabled=InpEnableStrat03 && g_bridgeS3; snap.s3Active=g_breakerBlock.IsBreakerActive();
   snap.s3Dir=g_breakerBlock.GetBreakerDir(); snap.s3Low=g_breakerBlock.GetBreakerLow(); snap.s3High=g_breakerBlock.GetBreakerHigh(); snap.s3Mid=g_breakerBlock.GetBreakerMid(); snap.s3M15Reacted=g_breakerBlock.IsM15Reacted();

   MqlTick tick;
   bool tickRead=SymbolInfoTick(g_activeSymbol,tick) && tick.bid>0.0 && tick.ask>=tick.bid;
   long tickAge=tickRead?(long)TimeTradeServer()-(long)tick.time:-1;
   bool tickOk=tickRead && tickAge>=0 && tickAge<=InpMaxTickAgeSec;
   bool localOk=g_safetyController.CanExecuteOrder();
   snap.sessionOk=g_marketData.IsWithinSession(utcNow);
   snap.spreadOk=tickOk && g_riskStrat01.ValidateSpread(g_marketData.GetSpreadPoints());
   snap.newsOk=InpEnableNewsGuard && g_bridgeLeaseValid && !g_bridgeNewsBlocked && g_newsGuard!=NULL && !g_newsGuard.IsEntryBlocked(TimeTradeServer());
   double equity=AccountInfoDouble(ACCOUNT_EQUITY);
   MqlDateTime day; TimeToStruct(utcNow,day);
   bool dailyKnown=(g_currentDay==day.day_of_year && g_dayStartEquity>0.0 && equity>0.0);
   DemoPilotRisk pilot;
   bool pilotReady=ReadDemoPilotRisk(InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId,pilot);
   bool dailyOk=pilotReady && !PilotDailyHalted(pilot,equity) && PilotRemainingLoss(pilot,equity)>0 && dailyKnown &&
      !g_riskStrat01.CheckDailyLossLimit(g_dayStartEquity,equity-g_dayStartEquity);
   bool openRiskOk=equity>0.0 && GetGlobalOpenRiskPct(g_activeSymbol,equity)<InpMaxOpenRiskPct;
   bool correlationOk=!IsUSIndexBlockedByCorrelation(g_activeSymbol);
   string commonBlock="";
   if(ValidationLocked()) commonBlock="Demo pilot scope locked; observation only";
   else if(g_executionUncertain || PilotOrderLatched()) commonBlock="Unconfirmed execution; reconcile broker history";
   else if(!localOk) commonBlock="Local demo arm or trade permission locked";
   else if(!g_bridgeLeaseValid) commonBlock="Bridge lease missing, stale or invalid";
   else if(!snap.newsOk) commonBlock="News blackout or unavailable calendar";
   else if(!g_bridgeAlgoEnabled) commonBlock="Master entry gate paused";
   else if(!tickOk) commonBlock="Waiting for fresh market tick";
   else if(!historyOk) commonBlock="Waiting for M5 / M15 history";
   else if(!dailyKnown) commonBlock="Waiting for EA daily baseline";
   else if(!dailyOk) commonBlock="Daily loss limit reached";
   else if(PositionsTotal()!=0 || OrdersTotal()!=0) commonBlock="Account position slot occupied";
   else if(!openRiskOk) commonBlock="Maximum open risk reached";
   else if(!snap.sessionOk) commonBlock="Outside instrument session";
   else if(!correlationOk) commonBlock="US index correlation cap";
   CRadarTrace gates;
   gates.Reset(utcNow,commonBlock==""?"Observed common gates clear; EA rechecks before submission":commonBlock);
   gates.Add("validation","Demo forward-test scope",ValidationLocked()?"BLOCKED":"PASS",ValidationLocked()?"Observation only outside approved demo scope":"Approved personal demo instrument");
   gates.Add("account_slot","Account position slot",PositionsTotal()==0 && OrdersTotal()==0?"PASS":"BLOCKED",PositionsTotal()==0 && OrdersTotal()==0?"Flat account; one entry permitted at a time":"Waiting for the existing position or pending order");
   gates.Add("execution_latch","Broker execution latch",g_executionUncertain || PilotOrderLatched()?"BLOCKED":"PASS",g_executionUncertain || PilotOrderLatched()?"Manual broker reconciliation required":"No unresolved submission");
   gates.Add("local","Local demo permission",localOk?"PASS":"BLOCKED",localOk?"Demo account armed with terminal permissions":"Local arm or terminal permission locked");
   gates.Add("lease","Bridge lease",g_bridgeLeaseValid?"PASS":"BLOCKED",g_bridgeLeaseValid?"Account-bound lease valid":"Missing, stale or invalid");
   gates.Add("news","News blackout",snap.newsOk?"PASS":"BLOCKED",snap.newsOk?"Bridge and native calendar clear":"Blackout, guard disabled or unavailable feed");
   gates.Add("master","Master entry gate",g_bridgeAlgoEnabled?"PASS":"BLOCKED",g_bridgeAlgoEnabled?"Effective entry gate enabled":"Paused or safety locked");
   gates.Add("tick","Price tick",tickOk?"PASS":"BLOCKED",tickOk?"Fresh quote":"No fresh quote");
   gates.Add("fvg_spread","FVG spread only",!tickOk?"NOT_EVALUATED":snap.spreadOk?"PASS":"BLOCKED",!tickOk?"No fresh quote":snap.spreadOk?"Within FVG outer spread limit":"FVG outer spread limit exceeded");
   gates.Add("history","Rate history",historyOk?"PASS":"WAIT",historyOk?"M5 and M15 reads available":"Waiting for price history");
   gates.Add("session","Instrument session",snap.sessionOk?"PASS":"BLOCKED",snap.sessionOk?"Within session":"Outside instrument session");
   gates.Add("daily_loss","Daily loss",!pilotReady || !dailyKnown?"NOT_EVALUATED":dailyOk?"PASS":"BLOCKED",!pilotReady?"Durable demo baseline or risk lease unavailable":!dailyKnown?"EA daily baseline not reset yet":dailyOk?"Below current daily and drawdown boundaries":"Account loss limit reached");
   gates.Add("open_risk","Open risk",openRiskOk?"PASS":"BLOCKED",openRiskOk?"Below configured EA open-risk cap":"Open risk cap reached or equity unavailable");
   gates.Add("correlation","Index correlation",correlationOk?"PASS":"BLOCKED",correlationOk?"No index correlation block":"US index correlation cap");
   snap.availability1=StrategyRadarAvailability(InpEnableStrat01,g_bridgeS1,HasStrategyExposure(g_activeSymbol,"STRAT_01_FVG"),commonBlock,snap.spreadOk);
   snap.availability2=StrategyRadarAvailability(InpEnableStrat02,g_bridgeS2,HasStrategyExposure(g_activeSymbol,"STRAT_02_BR"),commonBlock,true);
   snap.availability3=StrategyRadarAvailability(InpEnableStrat03,g_bridgeS3,HasStrategyExposure(g_activeSymbol,"STRAT_03_BB"),commonBlock,true);
   snap.gateSummary=gates.Hud();
   snap.gateChecklist=gates.Checklist();
   snap.stage1=g_trace1.DecisionHud(); snap.stage2=g_trace2.DecisionHud(); snap.stage3=g_trace3.DecisionHud();
   snap.checklist1=g_trace1.Checklist(); snap.checklist2=g_trace2.Checklist(); snap.checklist3=g_trace3.Checklist();
   string location="Price location not evaluated";
   if(historyOk && !snap.s1FvgPresent) location=g_fvgSetup.invalid?"Previous gap invalidated":"No qualifying M5 gap";
   else if(snap.s1FvgPresent && tickOk)
   {
      double price=g_fvgSetup.direction>0?tick.ask:tick.bid;
      string side=g_fvgSetup.direction>0?"Ask":"Bid";
      location=side+(price>snap.s1ZoneHigh?" above zone":price<snap.s1ZoneLow?" below zone":" inside zone");
   }
   snap.fvgObservation=location;
   snap.evidenceJson="{\"gates\":"+gates.Json()+",\"fvg_observation\":"+RadarQuote(location)+",\"strat_01\":{\"availability\":"+RadarQuote(snap.availability1)+",\"decision\":"+g_trace1.Json()+"},\"strat_02\":{\"availability\":"+RadarQuote(snap.availability2)+",\"decision\":"+g_trace2.Json()+"},\"strat_03\":{\"availability\":"+RadarQuote(snap.availability3)+",\"decision\":"+g_trace3.Json()+"}}";
   g_setupRadar.Publish(snap);
}

int OnInit()
{
   g_activeSymbol=(InpSymbol=="" || InpSymbol=="AUTO")?_Symbol:InpSymbol;
   if(g_activeSymbol!=_Symbol || InpSwingLeft<1 || InpSwingLeft>5 || InpSwingRight<1 || InpSwingRight>5 ||
      InpDisplacementMult<=0 || InpFvgMinGapAtr<=0 || InpFvgStopBufferAtr<=0 || InpFvgMidpointToleranceAtr<=0 ||
      InpFvgExpiryMinutes<5 || InpFvgExpiryMinutes>60 || InpFvgConfirmationMinutes<1 || InpFvgConfirmationMinutes>10 ||
      InpTargetRR<=0 || InpMaxOpenRiskPct<=0 || InpMaxOpenRiskPct>100 || InpMaxTradesPerDay<1 ||
      InpConsecutiveLoss<1 || InpMaxTickAgeSec<=0 || GetActiveRiskPct()<=0 || GetActiveRiskPct()>InpMaxOpenRiskPct ||
      GetActiveDailyLossPct()<=0 || GetActiveDailyLossPct()>100) return INIT_PARAMETERS_INCORRECT;
   PrintFormat("Initializing Aureon v2.65 continuous demo forward test for instrument: %s (chart=%s)", g_activeSymbol, _Symbol);
   double r=GetActiveRiskPct(), dl=GetActiveDailyLossPct(), dd=(InpAccountProfile==PROFILE_PROP_FIRM) ? InpMaxDrawdownPropPct : 100.0;
   g_marketData=new CMarketData(g_activeSymbol,PERIOD_M5);
   int maxSp=g_marketData.IsCryptoSymbol() ? InpMaxSpreadCryptoPts : InpMaxSpreadPoints;
   double activeMaxSp23=maxSp*SymbolInfoDouble(g_activeSymbol,SYMBOL_POINT); g_marketStructure=new CMarketStructure(InpSwingLeft,InpSwingRight,InpDisplacementMult);
   g_fvgManager=new CFVGManager(InpSwingLeft,InpSwingRight,InpDisplacementMult,InpFvgMinGapAtr,InpFvgStopBufferAtr,InpFvgMidpointToleranceAtr,InpFvgExpiryMinutes,InpFvgConfirmationMinutes);
   g_riskStrat01=new CRiskManager(g_activeSymbol,r,dl,dd,maxSp); g_riskStrat02=new CRiskManager(g_activeSymbol,r,dl,dd,maxSp); g_riskStrat03=new CRiskManager(g_activeSymbol,r,dl,dd,maxSp);
   g_executionEngine=new CExecutionEngine(InpMagicNumber,AUREON_DEVIATION_POINTS); g_safetyController=new CSafetyController(InpExecutionMode,InpAccountProfile==PROFILE_PERSONAL_LIVE,InpDemoOrdersEnabled && !InpAllowLiveTrading && !ValidationLocked(),InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId);
   g_breakRetest=new CBreakRetest(g_activeSymbol,r,InpTargetRR,activeMaxSp23,2,30); g_breakerBlock=new CBreakerBlock(g_activeSymbol,r,InpTargetRR,activeMaxSp23,2,30);
   g_newsGuard=new CNewsGuard(InpNewsPreMinutes,InpNewsPostMinutes,g_activeSymbol);
   g_setupRadar=new CSetupRadar(g_activeSymbol);
   g_posModTrade.SetExpertMagicNumber(InpMagicNumber);
   if(!g_safetyController.CanExecuteOrder()) Print("Aureon demo safety lock: order actions disabled.");
   RefreshBridgeGateState();
   EventSetTimer(1);
   g_peakEquity=AccountInfoDouble(ACCOUNT_EQUITY); g_dayStartEquity=g_peakEquity;
   ZeroMemory(g_fvgSetup); g_fvgSetup.stage="Waiting for first fresh quote and closed bars";
   g_fvgManager.Trace(g_fvgSetup,TimeGMT(),g_trace1);
   g_trace2.Reset(0,"Waiting for first closed M5 cycle"); g_trace3.Reset(0,"Waiting for first closed M5 cycle");
   g_lastRadarPublished=0;
   PublishRadarSnapshot();
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   g_shadow.Interrupt();
   delete g_marketData; delete g_marketStructure; delete g_fvgManager;
   delete g_riskStrat01; delete g_riskStrat02; delete g_riskStrat03;
   if(g_setupRadar!=NULL) { g_setupRadar.ClearObjects(); delete g_setupRadar; g_setupRadar=NULL; }
   delete g_executionEngine; delete g_safetyController; delete g_breakRetest; delete g_breakerBlock; delete g_newsGuard;
}

// Per-terminal entry serialization. A stuck lock fails closed until terminal
// restart/operator investigation; it is never cleared by a timed expiry.
class CEntryLock
{
private:
   string m_name;
   bool m_held;
public:
   CEntryLock() { m_name="AUREON_ENTRY_"+IntegerToString(InpExpectedAccountLogin); m_held=false; }
   bool Acquire()
   {
      if(!GlobalVariableCheck(m_name)) GlobalVariableTemp(m_name);
      m_held=GlobalVariableSetOnCondition(m_name,1.0,0.0);
      return m_held;
   }
   ~CEntryLock() { if(m_held) GlobalVariableSetOnCondition(m_name,0.0,1.0); }
};

// Evidence only: the broker deal is the join key; no fuzzy matching or order action.
void CaptureJournalFill(int strategy,int direction,double stop,double tp,CRadarTrace &trace)
{
   if(g_safetyController==NULL || !g_safetyController.IsBoundDemo()) return;
   ulong deal=g_executionEngine.GetResultDeal();
   if(deal==0 || !HistoryDealSelect(deal)) return;
   if(HistoryDealGetInteger(deal,DEAL_ENTRY)!=DEAL_ENTRY_IN ||
      HistoryDealGetInteger(deal,DEAL_MAGIC)!=InpMagicNumber ||
      HistoryDealGetString(deal,DEAL_SYMBOL)!=g_activeSymbol ||
      HistoryDealGetInteger(deal,DEAL_TYPE)!=(direction>0?DEAL_TYPE_BUY:DEAL_TYPE_SELL)) return;
   ulong position=(ulong)HistoryDealGetInteger(deal,DEAL_POSITION_ID);
   ulong order=(ulong)HistoryDealGetInteger(deal,DEAL_ORDER);
   double price=HistoryDealGetDouble(deal,DEAL_PRICE), volume=HistoryDealGetDouble(deal,DEAL_VOLUME), loss=0;
   if(position==0 || order==0 || price<=0 || volume<=0 ||
      !OrderCalcProfit(direction>0?ORDER_TYPE_BUY:ORDER_TYPE_SELL,g_activeSymbol,volume,price,stop,loss) || loss>=0) return;
   string id=StringFormat("%I64u",deal);
   string strat=strategy==1?"STRAT_01_LIQUIDITY_CHOCH_FVG":strategy==2?"STRAT_02_BREAK_RETEST":"STRAT_03_BREAKER_BLOCK";
   string revision=strategy==1?"FVG_V3":strategy==2?"BREAK_RETEST_V2":"BREAKER_BLOCK_V2";
   string doc="{\"profile_id\":"+RadarQuote(InpExpectedProfileId)+",\"account_login\":"+IntegerToString(InpExpectedAccountLogin)+
      ",\"account_server\":"+RadarQuote(InpExpectedAccountServer)+",\"position_id\":"+RadarQuote(StringFormat("%I64u",position))+
      ",\"deal_id\":"+RadarQuote(id)+",\"order_id\":"+RadarQuote(StringFormat("%I64u",order))+
      ",\"symbol\":"+RadarQuote(g_activeSymbol)+",\"strategy_id\":"+RadarQuote(strat)+",\"revision\":"+RadarQuote(revision)+
      ",\"direction\":"+RadarQuote(direction>0?"LONG":"SHORT")+",\"currency\":"+RadarQuote(AccountInfoString(ACCOUNT_CURRENCY))+
      ",\"filled_price\":"+DoubleToString(price,(int)SymbolInfoInteger(g_activeSymbol,SYMBOL_DIGITS))+",\"filled_volume\":"+DoubleToString(volume,8)+
      ",\"stop\":"+DoubleToString(stop,16)+",\"take_profit\":"+DoubleToString(tp,16)+",\"initial_risk\":"+DoubleToString(-loss,8)+
      ",\"captured_epoch\":"+IntegerToString((long)TimeGMT())+",\"trace\":"+trace.Json();
   if(strategy==1)
      doc+=",\"fvg\":{\"low\":"+DoubleToString(g_fvgSetup.low,16)+",\"high\":"+DoubleToString(g_fvgSetup.high,16)+
           ",\"midpoint\":"+DoubleToString(g_fvgSetup.midpoint,16)+",\"atr\":"+DoubleToString(g_fvgSetup.atr,16)+
           ",\"formation_server_epoch\":"+IntegerToString((long)g_fvgSetup.formed)+"}";
   doc+="}";
   // Distinct file per broker deal; bridge acknowledges only after immutable upload.
   string file="aureon_entry_"+InpExpectedProfileId+"_"+id+".json";
   int h=FileOpen(file,FILE_WRITE|FILE_TXT|FILE_ANSI|FILE_SHARE_READ,0,CP_UTF8);
   if(h==INVALID_HANDLE) { Print("Journal fill evidence file unavailable"); return; }
   FileWriteString(h,doc); FileFlush(h); FileClose(h);
}

bool SubmitSignal(int strategy,int direction,double stop,CRiskManager *risk,CRadarTrace &trace,string &blockedReason,datetime formation=0)
{
   blockedReason="";
   // The development lock cannot be bypassed by dashboard/lease settings.
   if(!CanSubmitStrategy(strategy) || risk==NULL)
   { trace.Add("submission","Final entry gate","BLOCKED","Entry safety or validation lock"); blockedReason="Entry safety or validation lock"; return false; }
   CEntryLock lock;
   if(!lock.Acquire()) { trace.Stage("Account entry lock busy"); blockedReason="Account entry lock busy"; return false; }
   // Forward test allows a single account-wide position, no pending/manual exposure.
   // Read persistent baseline and configured caps under the same terminal entry lock.
   DemoPilotRisk pilot;
   if(!ReadDemoPilotRisk(InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId,pilot) ||
      pilot.dailyPct>10.0 || pilot.drawdownPct>5.0 || PilotOrderLatched() || PositionsTotal()!=0 || OrdersTotal()!=0)
   { trace.Stage("Pilot risk lease or account exposure blocked"); blockedReason="Pilot risk lease or account exposure blocked"; return false; }
   // Under the lock, read actual deal history and exposure again.
   string tag=strategy==1?"STRAT_01_FVG":strategy==2?"STRAT_02_BR":"STRAT_03_BB";
   datetime utcNow=TimeGMT(), srvNow=TimeTradeServer();
   StrategyHistory hist;
   bool history=ReadStrategyHistory(g_activeSymbol,InpMagicNumber,tag,utcNow,srvNow,hist);
   bool countOk=history && hist.entriesToday<(int)MathMin(strategy==1?InpMaxTradesPerDay:2,pilot.maxEntries[strategy-1]);
   bool streakOk=strategy!=1 || (history && hist.lossStreak<InpConsecutiveLoss);
   bool cooldownOk=strategy==1 || (history && (hist.lastFillUtc==0 || utcNow-hist.lastFillUtc>=30*60));
   bool unique=strategy!=1 || (formation>0 && formation>g_fvgLastAttempt && history && hist.lastFvgFormation<formation);
   trace.Gate("verified_history","Confirmed fill history",countOk && streakOk && cooldownOk && unique,"Deal limits, cooldown and setup uniqueness clear","Deal history unavailable, limit reached or setup already filled");
   if(!countOk || !streakOk || !cooldownOk || !unique) { trace.Stage("Broker history gate blocked"); blockedReason="Broker history gate blocked"; return false; }
   if(HasNettingConflict(g_activeSymbol) || HasStrategyExposure(g_activeSymbol,tag) || IsUSIndexBlockedByCorrelation(g_activeSymbol))
   { trace.Stage("Exposure or netting conflict"); blockedReason="Exposure or netting conflict"; return false; }
   double equity=AccountInfoDouble(ACCOUNT_EQUITY);
   MqlDateTime day; TimeToStruct(utcNow,day);
   if(g_currentDay!=day.day_of_year || g_dayStartEquity<=0 || risk.CheckDailyLossLimit(g_dayStartEquity,equity-g_dayStartEquity))
   { trace.Stage("Daily loss gate blocked"); blockedReason="Daily loss gate blocked"; return false; }
   if(!g_marketData.IsWithinSession(utcNow) || (strategy==1 && (day.hour<7 || day.hour>=17)))
   { trace.Stage("Outside instrument or FVG session"); blockedReason="Outside instrument or FVG session"; return false; }
   MqlTick tick;
   if(!SymbolInfoTick(g_activeSymbol,tick) || tick.bid<=0 || tick.ask<tick.bid || !risk.ValidateSpread(g_marketData.GetSpreadPoints()) || g_marketData.GetSpreadPoints()>pilot.maxSpread[strategy-1])
   { trace.Stage("Quote or spread gate blocked"); blockedReason="Quote or spread gate blocked"; return false; }
   if(strategy==1 && (!g_fvgManager.QuoteReady(g_fvgSetup,srvNow,tick.bid,tick.ask,g_fvgLastAttempt) || formation!=g_fvgSetup.formed))
   { trace.Stage("Midpoint quote no longer eligible"); blockedReason="Midpoint quote no longer eligible"; return false; }
   double entry=0,tp=0, loss=0;
   bool levels=risk.NormalizeLevels(direction,tick,entry,stop,tp,InpTargetRR);
   double losses[];
   if(PilotDailyHalted(pilot,equity) || !PilotLossToday(InpMagicNumber,TimeGMT(),TimeTradeServer(),losses))
   { trace.Stage("Account daily halt or strategy history unavailable"); blockedReason="Account daily halt or strategy history unavailable"; return false; }
   double strategyRemaining=PilotStrategyRemaining(pilot,strategy,losses);
   if(strategyRemaining<=0)
   { trace.Stage("Strategy daily loss limit reached across all instruments"); blockedReason="Strategy daily loss limit reached"; return false; }
   double remaining=equity*(InpMaxOpenRiskPct-GetGlobalOpenRiskPct(g_activeSymbol,equity))/100.0;
   remaining=MathMin(remaining,strategyRemaining);
   remaining=MathMin(remaining,MathMin(PilotRemainingLoss(pilot,equity),equity*pilot.riskPct[strategy-1]/100.0));
   double lots=levels?risk.CalculateLotSize(equity,entry,stop,direction,AUREON_DEVIATION_POINTS,remaining,loss):0.0;
   trace.Gate("risk_size","Broker-aware risk sizing",lots>0,"Volume fits residual risk and margin","Stop, volume, price calculation, margin or risk budget rejected");
   if(lots<=0) { trace.Stage("Risk sizing blocked"); blockedReason="Risk sizing blocked"; return false; }
   // Recheck the short-lived demo lease and native news gate immediately before the send.
   if(!CanSubmitStrategy(strategy)) { trace.Stage("Final safety gate changed"); blockedReason="Final safety gate changed"; return false; }
   DemoPilotRisk lastPilot;
   double finalEquity=AccountInfoDouble(ACCOUNT_EQUITY);
   MqlTick finalQuote;
   if(!ReadDemoPilotRisk(InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId,lastPilot) ||
      lastPilot.dailyPct>10.0 || lastPilot.drawdownPct>5.0 ||
      !MathIsValidNumber(finalEquity) || finalEquity<=0 || PilotDailyHalted(lastPilot,finalEquity) ||
      !PilotLossToday(InpMagicNumber,TimeGMT(),TimeTradeServer(),losses) ||
      loss>PilotStrategyRemaining(lastPilot,strategy,losses) ||
      loss>MathMin(PilotRemainingLoss(lastPilot,finalEquity),finalEquity*lastPilot.riskPct[strategy-1]/100.0) ||
      loss>finalEquity*GetActiveRiskPct()/100.0 || loss>finalEquity*InpMaxOpenRiskPct/100.0 ||
      hist.entriesToday>=lastPilot.maxEntries[strategy-1] ||
      g_marketData.GetSpreadPoints()>lastPilot.maxSpread[strategy-1] ||
      !SymbolInfoTick(g_activeSymbol,finalQuote) || finalQuote.bid!=tick.bid || finalQuote.ask!=tick.ask ||
      PositionsTotal()!=0 || OrdersTotal()!=0 || PilotOrderLatched())
   { trace.Stage("Final pilot risk or quote changed"); blockedReason="Final pilot risk or quote changed"; return false; }
   // Persist uncertainty before any broker request. Repeated entries are
   // allowed only after the previous full protected fill is verified.
   if(!PersistPilotSubmission())
   { g_executionUncertain=true; trace.Stage("Cannot persist submission latch"); blockedReason="Cannot persist submission latch"; return false; }
   trace.Add("submission","Final entry gate","PASS","Safety checks passed before submission");
   string comment=tag;
   if(strategy==1) { g_fvgLastAttempt=formation; comment=tag+"@"+IntegerToString((long)formation); }
   bool ok=direction>0?g_executionEngine.Buy(g_activeSymbol,lots,entry,stop,tp,comment):g_executionEngine.Sell(g_activeSymbol,lots,entry,stop,tp,comment);
   if(!ok) g_executionUncertain=true; // Persistent latch remains set on uncertain/rejected results.
   else
   {
      // Do not clear on a retcode alone. Verify the reported deal and broker-side
      // attached protection, including actual fill size and exact stop/target.
      ulong deal=g_executionEngine.GetResultDeal();
      bool protectedFill=false;
      if(deal>0 && HistoryDealSelect(deal) && HistoryDealGetInteger(deal,DEAL_ENTRY)==DEAL_ENTRY_IN &&
         HistoryDealGetInteger(deal,DEAL_MAGIC)==InpMagicNumber && HistoryDealGetString(deal,DEAL_SYMBOL)==g_activeSymbol &&
         HistoryDealGetInteger(deal,DEAL_TYPE)==(direction>0?DEAL_TYPE_BUY:DEAL_TYPE_SELL) &&
         MathAbs(HistoryDealGetDouble(deal,DEAL_VOLUME)-lots)<1e-8)
      {
         long id=HistoryDealGetInteger(deal,DEAL_POSITION_ID);
         double tickSize=SymbolInfoDouble(g_activeSymbol,SYMBOL_TRADE_TICK_SIZE);
         for(int i=PositionsTotal()-1;i>=0;i--)
         {
            if(PositionGetTicket(i)==0 || PositionGetInteger(POSITION_IDENTIFIER)!=id ||
               PositionGetString(POSITION_SYMBOL)!=g_activeSymbol || PositionGetInteger(POSITION_MAGIC)!=InpMagicNumber) continue;
            double actualLoss=0;
            protectedFill=tickSize>0 && PositionGetDouble(POSITION_SL)>0 && PositionGetDouble(POSITION_TP)>0 &&
               MathAbs(PositionGetDouble(POSITION_SL)-stop)<tickSize/2 &&
               MathAbs(PositionGetDouble(POSITION_TP)-tp)<tickSize/2 &&
               MathAbs(PositionGetDouble(POSITION_VOLUME)-lots)<1e-8 &&
               risk.EstimateLoss(direction>0?ORDER_TYPE_BUY:ORDER_TYPE_SELL,lots,PositionGetDouble(POSITION_PRICE_OPEN),stop,actualLoss) &&
               actualLoss>0 && actualLoss<=remaining && actualLoss<=loss;
         }
      }
      if(!protectedFill || !ClearVerifiedSubmission()) g_executionUncertain=true;
      GlobalVariablesFlush();
   }
   bool verified=ok && !g_executionUncertain;
   trace.Add("execution","Broker execution",verified?"PASS":"BLOCKED",verified?"Full fill and attached protection verified":"Fill or protection unconfirmed; reconcile broker history");
   trace.Stage(verified?"Broker entry and protection confirmed":"Execution or protection requires manual review");
   string strategyId=strategy==1?"STRAT_01_LIQUIDITY_CHOCH_FVG":strategy==2?"STRAT_02_BREAK_RETEST":"STRAT_03_BREAKER_BLOCK";
   if(verified) CaptureJournalFill(strategy,direction,stop,tp,trace);
   if(g_executionUncertain) LogAutopsy(utcNow,strategyId,"pilot_execution_latched",g_marketData.GetSpreadPoints(),g_fvgBias);
   LogAutopsy(utcNow,strategyId,verified?"entry_filled":"entry_not_confirmed",g_marketData.GetSpreadPoints(),g_fvgBias);
   return verified;
}


string ShadowGateReason()
{
   if(ValidationLocked()) return "Demo forward-test scope locked";
   if(g_executionUncertain || PilotOrderLatched()) return "Uncertain broker execution";
   if(!g_safetyController.CanExecuteOrder()) return "Local demo permission locked";
   if(!g_bridgeLeaseValid) return "Bridge lease unavailable";
   if(g_bridgeNewsBlocked) return "News blackout or unavailable feed";
   if(!g_bridgeAlgoEnabled) return "Master entry gate paused";
   return "Remote strategy disabled";
}

// Preserve the existing submission path. Shadow recording runs only when no
// broker send was attempted, and never consumes or confirms a setup.
bool SubmitOrShadow(int strategy,int direction,double stop,CRiskManager *risk,CRadarTrace &trace,
                    datetime formation,const MqlTick &tick,datetime utc,bool bridgeEnabled)
{
   string reason="";
   bool filled=false;
   if(bridgeEnabled) filled=SubmitSignal(strategy,direction,stop,risk,trace,reason,strategy==1?formation:0);
   else reason=ShadowGateReason();
   if(InpEnableShadowLog && reason!="" && risk!=NULL && g_safetyController.IsBoundDemo())
   {
      double entry=direction>0?tick.ask:tick.bid;
      double target=entry+direction*InpTargetRR*MathAbs(entry-stop);
      double normalizedEntry=entry, normalizedStop=stop, normalizedTarget=target;
      bool valid=risk.NormalizeLevels(direction,tick,normalizedEntry,normalizedStop,normalizedTarget,InpTargetRR);
      g_shadow.Record(strategy,formation,direction,tick,valid?normalizedEntry:entry,
         valid?normalizedStop:stop,valid?normalizedTarget:target,valid,reason,utc,g_marketData.GetSpreadPoints());
   }
   return filled;
}

void OnTick()
{
   if(g_safetyController==NULL || !g_safetyController.IsBoundDemo()) { g_shadow.Interrupt(); return; }
   MqlTick latestTick;
   if(!SymbolInfoTick(g_activeSymbol,latestTick) || latestTick.bid<=0.0 || latestTick.ask<latestTick.bid) return;
   datetime srvNow=TimeTradeServer(), utcNow=TimeGMT();
   long age=(long)srvNow-(long)latestTick.time;
   if(age<0 || age>InpMaxTickAgeSec) return;
   RefreshBridgeGateState();
   MqlDateTime day; TimeToStruct(utcNow,day);
   double equity=AccountInfoDouble(ACCOUNT_EQUITY);
   // Observe the daily equity ceiling during open trades as well as before entries.
   // A hit remains latched for UTC day even if the quote later rebounds.
   DemoPilotRisk livePilot;
   if(ReadDemoPilotRisk(InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId,livePilot))
      PilotDailyHalted(livePilot,equity);
   if(equity>g_peakEquity) g_peakEquity=equity;
   if(g_currentDay!=day.day_of_year) { g_currentDay=day.day_of_year; g_dayStartEquity=equity; }

   if(InpEnableShadowLog && g_shadow.Init(InpExpectedProfileId,InpExpectedAccountLogin,InpExpectedAccountServer,g_activeSymbol))
      g_shadow.Tick(latestTick,utcNow,InpMaxTickAgeSec);

   // Pure observation continues when the demo order gates are paused.
   ObserveFvg(latestTick,utcNow,srvNow);
   bool canManage=!ValidationLocked() && g_safetyController.CanExecuteOrder();
   if(canManage && InpEnableNewsGuard && g_newsGuard!=NULL &&
      (g_bridgeNewsFlatten || g_newsGuard.ShouldFlattenOpen(srvNow)))
   {
      int closedCnt=g_executionEngine.CloseAllForSymbol(g_activeSymbol,3);
      int cancelCnt=g_executionEngine.CancelPendingForSymbol(g_activeSymbol,3);
      if(closedCnt>0) LogAutopsy(utcNow,"PORTFOLIO_ALL","CLOSED_BEFORE_HIGH_IMPACT_NEWS",g_marketData.GetSpreadPoints(),"NEUTRAL");
      if(cancelCnt>0) LogAutopsy(utcNow,"PORTFOLIO_ALL","CANCELLED_BEFORE_HIGH_IMPACT_NEWS",g_marketData.GetSpreadPoints(),"NEUTRAL");
      return;
   }
   if(canManage) ManageBreakEven(g_activeSymbol,latestTick.bid,latestTick.ask);

   if(g_fvgSetup.ready && InpEnableStrat01)
      SubmitOrShadow(1,g_fvgSetup.direction,g_fvgSetup.stop,g_riskStrat01,g_trace1,g_fvgSetup.formed,latestTick,utcNow,g_bridgeS1);

   datetime barTime=iTime(g_activeSymbol,PERIOD_M5,1);
   if(barTime<=0 || barTime==g_lastEvaluatedBarTime || barTime+300>srvNow || srvNow-barTime-300>=300) return;
   g_lastEvaluatedBarTime=barTime;
   StrategyHistory h2,h3;
   bool history2=ReadStrategyHistory(g_activeSymbol,InpMagicNumber,"STRAT_02_BR",utcNow,srvNow,h2);
   bool history3=ReadStrategyHistory(g_activeSymbol,InpMagicNumber,"STRAT_03_BB",utcNow,srvNow,h3);
   BreakRetestSignal s2=g_breakRetest.Evaluate(utcNow,latestTick.bid,latestTick.ask,history2?h2.entriesToday:-1,h2.lastFillUtc,g_trace2);
   BreakerSignal s3=g_breakerBlock.Evaluate(utcNow,latestTick.bid,latestTick.ask,history3?h3.entriesToday:-1,h3.lastFillUtc,g_trace3);
   if(s2.valid && InpEnableStrat02 && SubmitOrShadow(2,s2.direction,s2.stopLoss,g_riskStrat02,g_trace2,g_breakRetest.GetFormation(),latestTick,utcNow,g_bridgeS2))
      g_breakRetest.ConfirmFill();
   if(s3.valid && InpEnableStrat03 && SubmitOrShadow(3,s3.direction,s3.stopLoss,g_riskStrat03,g_trace3,g_breakerBlock.GetFormation(),latestTick,utcNow,g_bridgeS3))
      g_breakerBlock.ConfirmFill();
}
void OnTimer()
{
   if(g_safetyController!=NULL && !g_safetyController.IsBoundDemo()) g_shadow.Interrupt();
   RefreshBridgeGateState();
   // On a quiet quote stream continue checking scheduled news. Broker closure
   // can still fail when the market is closed; keep protection and retry.
   static datetime lastNewsCheck=0;
   datetime now=TimeGMT();
   if(g_safetyController!=NULL && !ValidationLocked() && g_safetyController.CanExecuteOrder() &&
      g_newsGuard!=NULL && PositionsTotal()>0 && (now-lastNewsCheck>=5 || now<lastNewsCheck))
   {
      lastNewsCheck=now;
      if(g_bridgeNewsFlatten || g_newsGuard.ShouldFlattenOpen(TimeTradeServer()))
      {
         int closed=g_executionEngine.CloseAllForSymbol(g_activeSymbol,3);
         if(closed>0) LogAutopsy(now,"PORTFOLIO_ALL","CLOSED_BEFORE_HIGH_IMPACT_NEWS",g_marketData.GetSpreadPoints(),"NEUTRAL");
      }
   }
   PublishRadarSnapshot();
}
