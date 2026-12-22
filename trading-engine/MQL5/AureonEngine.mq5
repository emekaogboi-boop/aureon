#property copyright "Aureon"
#property link      "https://github.com"
#property version   "2.50"
#property strict

#include <Trade\Trade.mqh>
#include "..\Include\MarketData.mqh"
#include "..\Include\MarketStructure.mqh"
#include "..\Include\FVGDetector.mqh"
#include "..\Include\FVGManager.mqh"
#include "..\Include\RiskManager.mqh"
#include "..\Include\ExecutionEngine.mqh"
#include "..\Include\SafetyController.mqh"
#include "..\Include\DemoGate.mqh"
#include "..\Include\BreakRetest.mqh"
#include "..\Include\BreakerBlock.mqh"
#include "..\Include\NewsGuard.mqh"
#include "..\Include\SetupRadar.mqh"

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
input long     InpExpectedAccountLogin = 0;
input string   InpExpectedAccountServer = "";
input string   InpExpectedProfileId = "";
input bool     InpEnableStrat01      = true;
input bool     InpEnableStrat02      = true;
input bool     InpEnableStrat03      = true;
input double   InpRiskPersonalPct    = 1.00;
input double   InpRiskPropFirmPct    = 0.10;
input double   InpDailyLossPersonal  = 10.0;
input double   InpDailyLossPropFirm  = 1.5;
input double   InpMaxDrawdownPropPct = 5.0;
input double   InpMaxOpenRiskPct     = 3.0;
input int      InpMaxTickAgeSec      = 30;
input int      InpMaxTradesPerDay    = 15;
input int      InpConsecutiveLoss    = 3;
input double   InpTargetRR           = 2.0;
input int      InpMaxSpreadPoints    = 500;
input double   maxSp23 = 0.300;
input int      InpMaxSpreadCryptoPts = 5000;
input double   InpMaxSpreadCryptoS23 = 50.00;
input int      InpSwingLeft          = 2;
input int      InpSwingRight         = 2;
input double   InpDisplacementMult   = 1.5;
input bool     InpEnableNewsGuard    = true;
input int      InpNewsPreMinutes     = 5;
input int      InpNewsPostMinutes    = 5;
input ulong    InpMagicNumber        = 20261218;

CMarketData *g_marketData=NULL; CMarketStructure *g_marketStructure=NULL; CFVGDetector *g_fvgDetector=NULL;
CFVGManager *g_fvgManager=NULL; CRiskManager *g_riskStrat01=NULL; CRiskManager *g_riskStrat02=NULL;
CRiskManager *g_riskStrat03=NULL; CExecutionEngine *g_executionEngine=NULL; CSafetyController *g_safetyController=NULL;
CBreakRetest *g_breakRetest=NULL; CBreakerBlock *g_breakerBlock=NULL; CNewsGuard *g_newsGuard=NULL; CSetupRadar *g_setupRadar=NULL; CTrade g_posModTrade;

int g_autopsyFileHandle=INVALID_HANDLE; datetime g_lastEvaluatedBarTime=0;
double g_peakEquity=0.0, g_dayStartEquity=0.0, g_beTriggerStrat02=0.0, g_beTriggerStrat03=0.0;
bool g_beMovedStrat02=false, g_beMovedStrat03=false; int g_currentDay=-1;
bool g_bridgeAlgoEnabled=false, g_bridgeS1=false, g_bridgeS2=false, g_bridgeS3=false;
bool g_bridgeNewsBlocked=true, g_bridgeNewsFlatten=false, g_bridgeLeaseValid=false;
CRadarTrace g_trace1, g_trace2, g_trace3;
datetime g_lastRadarPublished=0;
string g_activeSymbol="";

double GetActiveRiskPct() { return (InpAccountProfile==PROFILE_PROP_FIRM) ? InpRiskPropFirmPct : InpRiskPersonalPct; }
double GetActiveDailyLossPct() { return (InpAccountProfile==PROFILE_PROP_FIRM) ? InpDailyLossPropFirm : InpDailyLossPersonal; }

void RefreshBridgeGateState()
{
   g_bridgeAlgoEnabled=false; g_bridgeS1=false; g_bridgeS2=false; g_bridgeS3=false;
   g_bridgeNewsBlocked=true; g_bridgeNewsFlatten=false; g_bridgeLeaseValid=false;
   if(g_safetyController==NULL || !g_safetyController.IsBoundDemo()) return;
   g_bridgeLeaseValid=ReadDemoGate(InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId,
                g_bridgeAlgoEnabled,g_bridgeS1,g_bridgeS2,g_bridgeS3,g_bridgeNewsBlocked,g_bridgeNewsFlatten);
   if(!g_safetyController.CanExecuteOrder())
   {
      g_bridgeAlgoEnabled=false; g_bridgeS1=false; g_bridgeS2=false; g_bridgeS3=false;
   }
}

// Check again directly before every new order, not just at initialization.
bool CanSubmitStrategy(int strategy)
{
   RefreshBridgeGateState();
   if(!g_bridgeAlgoEnabled || g_bridgeNewsBlocked || !g_safetyController.CanExecuteOrder()) return false;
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

double GetGlobalOpenRiskPct(string sym, double equity)
{
   if(equity<=0.0) return 100.0;
   double riskUsd=0.0;
   for(int i=PositionsTotal()-1; i>=0; i--)
   {
      string pSym=PositionGetSymbol(i); if(pSym=="" || (ulong)PositionGetInteger(POSITION_MAGIC)!=InpMagicNumber) continue;
      double tickVal=SymbolInfoDouble(pSym,SYMBOL_TRADE_TICK_VALUE), tickSize=SymbolInfoDouble(pSym,SYMBOL_TRADE_TICK_SIZE);
      double sl=PositionGetDouble(POSITION_SL), entry=PositionGetDouble(POSITION_PRICE_OPEN), lots=PositionGetDouble(POSITION_VOLUME);
      if(sl<=0.0) riskUsd+=equity*(GetActiveRiskPct()/100.0);
      else if(tickVal>0.0 && tickSize>0.0) riskUsd+=(MathAbs(entry-sl)/tickSize)*tickVal*lots;
   }
   return (riskUsd/equity)*100.0;
}
bool IsUSIndexName(string s)
{
   string u=s; StringToUpper(u);
   return (StringFind(u,"USTEC")>=0 || StringFind(u,"NAS100")>=0 || StringFind(u,"US500")>=0 || StringFind(u,"US30")>=0);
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

void ManageBreakEven(string sym, double bid, double ask)
{
   for(int i=PositionsTotal()-1; i>=0; i--)
   {
      if(PositionGetSymbol(i)!=sym || (ulong)PositionGetInteger(POSITION_MAGIC)!=InpMagicNumber) continue;
      string cmt=PositionGetString(POSITION_COMMENT); double beTrig=0.0; bool moved=true; int idx=0;
      if(StringFind(cmt,"STRAT_02")>=0) { beTrig=g_beTriggerStrat02; moved=g_beMovedStrat02; idx=2; }
      else if(StringFind(cmt,"STRAT_03")>=0) { beTrig=g_beTriggerStrat03; moved=g_beMovedStrat03; idx=3; }
      else continue;
      if(moved || beTrig<=0.0) continue;
      ulong ticket=(ulong)PositionGetInteger(POSITION_TICKET); long pType=PositionGetInteger(POSITION_TYPE);
      double openP=NormalizeDouble(PositionGetDouble(POSITION_PRICE_OPEN),_Digits), sl=PositionGetDouble(POSITION_SL), tp=PositionGetDouble(POSITION_TP);
      if(!g_safetyController.CanExecuteOrder()) return;
      bool ok=(pType==POSITION_TYPE_BUY && bid>=beTrig && sl<openP) ? g_posModTrade.PositionModify(ticket,openP,tp)
            : (pType==POSITION_TYPE_SELL && ask<=beTrig && (sl>openP || sl==0.0)) ? g_posModTrade.PositionModify(ticket,openP,tp) : false;
      if(ok && g_posModTrade.ResultRetcode()==TRADE_RETCODE_DONE) { if(idx==2) g_beMovedStrat02=true; if(idx==3) g_beMovedStrat03=true; }
   }
}

void LogAutopsy(datetime utcNow, string stratId, string ev, int spreadPts, string bias)
{
   if(g_autopsyFileHandle==INVALID_HANDLE || g_safetyController==NULL || !g_safetyController.IsBoundDemo()) return;
   FileWriteString(g_autopsyFileHandle,StringFormat("{\"profile_id\":\"%s\",\"account_login\":%I64d,\"account_server\":\"%s\",\"symbol\":\"%s\",\"timestamp\":\"%s\",\"strategy\":\"%s\",\"event\":\"%s\",\"spread\":%d,\"bias\":\"%s\"}\n",InpExpectedProfileId,InpExpectedAccountLogin,InpExpectedAccountServer,g_activeSymbol,TimeToString(utcNow,TIME_DATE|TIME_SECONDS),stratId,ev,spreadPts,bias));
   FileFlush(g_autopsyFileHandle);
}

string BiasIntToStr(int b) { return (b==1) ? "BULLISH" : ((b==-1) ? "BEARISH" : "NEUTRAL"); }

// Timer telemetry reads market state without advancing any strategy evaluator.
// M5 decisions and current gate observations are intentionally separate.
void AddFvgCoverage(CRadarTrace &trace)
{
   trace.Add("liquidity_sweep","Liquidity sweep","NOT_IMPLEMENTED","Not required by the current entry path");
   trace.Add("choch","CHOCH","NOT_IMPLEMENTED","Not required by the current entry path");
   trace.Add("displacement","Displacement","NOT_IMPLEMENTED","Not required by the current entry path");
   trace.Add("midpoint_retrace","M5 midpoint retrace","NOT_IMPLEMENTED","Current code submits at market; no retracement gate");
   trace.Add("m1_confirmation","M1 confirmation","NOT_IMPLEMENTED","M1 refinement is not called by the entry path");
}

string StrategyRadarAvailability(bool localEnabled,bool bridgeEnabled,bool exposed,string commonBlock,bool strategySpreadOk)
{
   if(!localEnabled) return "Disabled in EA settings";
   if(commonBlock!="") return commonBlock;
   if(!bridgeEnabled) return "Not enabled by bridge";
   if(exposed) return "Existing strategy exposure";
   if(!strategySpreadOk) return "FVG spread gate blocked";
   return "Eligible for next closed M5 evaluation; not an order authorization";
}

void PublishRadarSnapshot()
{
   if(g_setupRadar==NULL || g_safetyController==NULL) return;
   if(!g_safetyController.IsBoundDemo())
   {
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
   MqlRates m15[], m5[]; ArraySetAsSeries(m15,true); ArraySetAsSeries(m5,true);
   bool historyOk=(CopyRates(g_activeSymbol,PERIOD_M15,1,100,m15)>0 && CopyRates(g_activeSymbol,PERIOD_M5,1,20,m5)>=3);
   snap.m15Bias=historyOk?g_marketStructure.DetermineM15Bias(m15):"NEUTRAL";
   FairValueGapStruct bFvg[];
   if(historyOk) g_fvgDetector.DetectFVGs(m5,"BID","M5",bFvg);
   snap.s1FvgPresent=ArraySize(bFvg)>0;
   snap.s1FvgDir=snap.s1FvgPresent?bFvg[0].direction:"NONE";
   snap.s1ZoneLow=snap.s1FvgPresent?bFvg[0].bottom:0.0;
   snap.s1ZoneHigh=snap.s1FvgPresent?bFvg[0].top:0.0;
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
   bool dailyOk=dailyKnown && !g_riskStrat01.CheckDailyLossLimit(g_dayStartEquity,equity-g_dayStartEquity);
   bool openRiskOk=equity>0.0 && GetGlobalOpenRiskPct(g_activeSymbol,equity)<InpMaxOpenRiskPct;
   bool correlationOk=!IsUSIndexBlockedByCorrelation(g_activeSymbol);
   string commonBlock="";
   if(!localOk) commonBlock="Local demo arm or trade permission locked";
   else if(!g_bridgeLeaseValid) commonBlock="Bridge lease missing, stale or invalid";
   else if(!snap.newsOk) commonBlock="News blackout or unavailable calendar";
   else if(!g_bridgeAlgoEnabled) commonBlock="Master entry gate paused";
   else if(!tickOk) commonBlock="Waiting for fresh market tick";
   else if(!historyOk) commonBlock="Waiting for M5 / M15 history";
   else if(!dailyKnown) commonBlock="Waiting for EA daily baseline";
   else if(!dailyOk) commonBlock="Daily loss limit reached";
   else if(!openRiskOk) commonBlock="Maximum open risk reached";
   else if(!snap.sessionOk) commonBlock="Outside instrument session";
   else if(!correlationOk) commonBlock="US index correlation cap";
   CRadarTrace gates;
   gates.Reset(utcNow,commonBlock==""?"Observed common gates clear; EA rechecks before submission":commonBlock);
   gates.Add("local","Local demo permission",localOk?"PASS":"BLOCKED",localOk?"Demo account armed with terminal permissions":"Local arm or terminal permission locked");
   gates.Add("lease","Bridge lease",g_bridgeLeaseValid?"PASS":"BLOCKED",g_bridgeLeaseValid?"Account-bound lease valid":"Missing, stale or invalid");
   gates.Add("news","News blackout",snap.newsOk?"PASS":"BLOCKED",snap.newsOk?"Bridge and native calendar clear":"Blackout, guard disabled or unavailable feed");
   gates.Add("master","Master entry gate",g_bridgeAlgoEnabled?"PASS":"BLOCKED",g_bridgeAlgoEnabled?"Effective entry gate enabled":"Paused or safety locked");
   gates.Add("tick","Price tick",tickOk?"PASS":"BLOCKED",tickOk?"Fresh quote":"No fresh quote");
   gates.Add("fvg_spread","FVG spread only",!tickOk?"NOT_EVALUATED":snap.spreadOk?"PASS":"BLOCKED",!tickOk?"No fresh quote":snap.spreadOk?"Within FVG outer spread limit":"FVG outer spread limit exceeded");
   gates.Add("history","Rate history",historyOk?"PASS":"WAIT",historyOk?"M5 and M15 reads available":"Waiting for price history");
   gates.Add("session","Instrument session",snap.sessionOk?"PASS":"BLOCKED",snap.sessionOk?"Within session":"Outside instrument session");
   gates.Add("daily_loss","Daily loss",!dailyKnown?"NOT_EVALUATED":dailyOk?"PASS":"BLOCKED",!dailyKnown?"EA daily baseline not reset yet":dailyOk?"Below current daily loss threshold":"Daily loss limit reached");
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
   if(historyOk && !snap.s1FvgPresent) location="No BID-side gap detected by existing scanner";
   else if(snap.s1FvgPresent && tickOk)
      location=tick.ask>snap.s1ZoneHigh?"Ask above zone":tick.ask<snap.s1ZoneLow?"Ask below zone":"Ask inside zone";
   snap.fvgObservation=location;
   snap.evidenceJson="{\"gates\":"+gates.Json()+",\"fvg_observation\":"+RadarQuote(location)+",\"strat_01\":{\"availability\":"+RadarQuote(snap.availability1)+",\"decision\":"+g_trace1.Json()+"},\"strat_02\":{\"availability\":"+RadarQuote(snap.availability2)+",\"decision\":"+g_trace2.Json()+"},\"strat_03\":{\"availability\":"+RadarQuote(snap.availability3)+",\"decision\":"+g_trace3.Json()+"}}";
   g_setupRadar.Publish(snap);
}

int OnInit()
{
   g_activeSymbol = (g_activeSymbol == "" || g_activeSymbol == "AUTO") ? _Symbol : g_activeSymbol;
   PrintFormat("Initializing Aureon v2.50 execution engine for instrument: %s (chart=%s)", g_activeSymbol, _Symbol);
   double r=GetActiveRiskPct(), dl=GetActiveDailyLossPct(), dd=(InpAccountProfile==PROFILE_PROP_FIRM) ? InpMaxDrawdownPropPct : 100.0;
   g_marketData=new CMarketData(g_activeSymbol,PERIOD_M5);
   int maxSp=g_marketData.IsCryptoSymbol() ? InpMaxSpreadCryptoPts : InpMaxSpreadPoints;
   double activeMaxSp23=g_marketData.IsCryptoSymbol() ? InpMaxSpreadCryptoS23 : maxSp23; g_marketStructure=new CMarketStructure(InpSwingLeft,InpSwingRight,InpDisplacementMult);
   g_fvgDetector=new CFVGDetector(0.30); g_fvgManager=new CFVGManager(InpMaxSpreadPoints,1,InpMaxTradesPerDay,InpConsecutiveLoss,InpTargetRR);
   g_riskStrat01=new CRiskManager(g_activeSymbol,r,dl,dd,maxSp); g_riskStrat02=new CRiskManager(g_activeSymbol,r,dl,dd,maxSp); g_riskStrat03=new CRiskManager(g_activeSymbol,r,dl,dd,maxSp);
   g_executionEngine=new CExecutionEngine(InpMagicNumber,20); g_safetyController=new CSafetyController(InpExecutionMode,InpAccountProfile==PROFILE_PERSONAL_LIVE,InpDemoOrdersEnabled && !InpAllowLiveTrading,InpExpectedAccountLogin,InpExpectedAccountServer,InpExpectedProfileId);
   g_breakRetest=new CBreakRetest(g_activeSymbol,r,InpTargetRR,activeMaxSp23,2,30); g_breakerBlock=new CBreakerBlock(g_activeSymbol,r,InpTargetRR,activeMaxSp23,2,30);
   g_newsGuard=new CNewsGuard(InpNewsPreMinutes,InpNewsPostMinutes,g_activeSymbol);
   g_setupRadar=new CSetupRadar(g_activeSymbol);
   g_posModTrade.SetExpertMagicNumber(InpMagicNumber);
   if(!g_safetyController.CanExecuteOrder()) Print("Aureon demo safety lock: order actions disabled.");
   RefreshBridgeGateState();
   EventSetTimer(1);
   g_peakEquity=AccountInfoDouble(ACCOUNT_EQUITY); g_dayStartEquity=g_peakEquity;
   g_autopsyFileHandle=FileOpen("aureon_autopsy.jsonl",FILE_WRITE|FILE_TXT|FILE_ANSI|FILE_SHARE_READ);
   datetime initUtc=g_marketData.GetCurrentUTCTime();
   // Preserve the original history warm-up before strategy initialization.
   MqlRates iM15[], iM5[]; ArraySetAsSeries(iM15,true); ArraySetAsSeries(iM5,true);
   CopyRates(g_activeSymbol,PERIOD_M15,1,100,iM15);
   CopyRates(g_activeSymbol,PERIOD_M5,1,20,iM5);
   CRadarTrace initTrace;
   if(g_breakRetest!=NULL) g_breakRetest.Evaluate(initUtc,SymbolInfoDouble(g_activeSymbol,SYMBOL_BID),SymbolInfoDouble(g_activeSymbol,SYMBOL_ASK),initTrace);
   if(g_breakerBlock!=NULL) g_breakerBlock.Evaluate(initUtc,SymbolInfoDouble(g_activeSymbol,SYMBOL_BID),SymbolInfoDouble(g_activeSymbol,SYMBOL_ASK),initTrace);
   g_trace1.Reset(0,"Not evaluated yet"); AddFvgCoverage(g_trace1);
   g_trace2.Reset(0,"Not evaluated yet"); g_trace3.Reset(0,"Not evaluated yet");
   g_lastRadarPublished=0;
   PublishRadarSnapshot();
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   if(g_autopsyFileHandle!=INVALID_HANDLE) FileClose(g_autopsyFileHandle);
   delete g_marketData; delete g_marketStructure; delete g_fvgDetector; delete g_fvgManager;
   delete g_riskStrat01; delete g_riskStrat02; delete g_riskStrat03;
   if(g_setupRadar!=NULL) { g_setupRadar.ClearObjects(); delete g_setupRadar; g_setupRadar=NULL; }
   delete g_executionEngine; delete g_safetyController; delete g_breakRetest; delete g_breakerBlock; delete g_newsGuard;
}

void OnTick()
{
   MqlTick latestTick;
   if(!SymbolInfoTick(g_activeSymbol,latestTick) || latestTick.bid<=0.0 || latestTick.ask<=0.0) return;
   if((TimeCurrent()-latestTick.time)>InpMaxTickAgeSec) return;
   datetime srvNow=TimeTradeServer();
   RefreshBridgeGateState();
   bool canManage=g_safetyController.CanExecuteOrder();
   if(canManage && InpEnableNewsGuard && g_newsGuard!=NULL &&
      (g_bridgeNewsFlatten || g_newsGuard.ShouldFlattenOpen(srvNow)))
   {
      int closedCnt=g_executionEngine.CloseAllForSymbol(g_activeSymbol,3);
      int cancelCnt=g_executionEngine.CancelPendingForSymbol(g_activeSymbol,3);
      if(closedCnt>0) LogAutopsy(g_marketData.GetCurrentUTCTime(),"PORTFOLIO_ALL","CLOSED_BEFORE_HIGH_IMPACT_NEWS",g_marketData.GetSpreadPoints(),"NEUTRAL");
      if(cancelCnt>0) LogAutopsy(g_marketData.GetCurrentUTCTime(),"PORTFOLIO_ALL","CANCELLED_BEFORE_HIGH_IMPACT_NEWS",g_marketData.GetSpreadPoints(),"NEUTRAL");
      return;
   }
   if(canManage) ManageBreakEven(g_activeSymbol,latestTick.bid,latestTick.ask);
   datetime barTime=iTime(g_activeSymbol,PERIOD_M5,1);
   if(barTime==g_lastEvaluatedBarTime) return;
   g_lastEvaluatedBarTime=barTime;
   g_trace1.Reset(0,"Not evaluated on this M5 cycle"); AddFvgCoverage(g_trace1);
   g_trace2.Reset(0,"Not evaluated on this M5 cycle");
   g_trace3.Reset(0,"Not evaluated on this M5 cycle");


   RefreshBridgeGateState();
   datetime utcNow=g_marketData.GetCurrentUTCTime(); MqlDateTime mdt; TimeToStruct(utcNow,mdt);
   int spreadPts=g_marketData.GetSpreadPoints();
   bool newsOk=InpEnableNewsGuard && !g_bridgeNewsBlocked && g_newsGuard!=NULL && !g_newsGuard.IsEntryBlocked(srvNow);
   bool sessionOk=g_marketData.IsWithinSession(utcNow);
   bool spreadOk=g_riskStrat01.ValidateSpread(spreadPts);
   MqlRates m15[], m5[]; ArraySetAsSeries(m15,true); ArraySetAsSeries(m5,true);
   if(CopyRates(g_activeSymbol,PERIOD_M15,1,100,m15)<=0 || CopyRates(g_activeSymbol,PERIOD_M5,1,20,m5)<=0) return;
   string bias=g_marketStructure.DetermineM15Bias(m15);
   FairValueGapStruct bFvg[], aFvg[]; string sB="BID", sA="ASK", tf="M5";
   g_fvgDetector.DetectFVGs(m5,sB,tf,bFvg); g_fvgDetector.DetectFVGs(m5,sA,tf,aFvg);
   if(!g_bridgeAlgoEnabled) { LogAutopsy(utcNow,"PORTFOLIO_ALL","bridge_gate_halted",spreadPts,bias); return; }
   if(!newsOk) { LogAutopsy(utcNow,"PORTFOLIO_ALL","BLOCKED_BY_HIGH_IMPACT_NEWS",spreadPts,bias); return; }

   double equity=AccountInfoDouble(ACCOUNT_EQUITY);
   if(equity>g_peakEquity) g_peakEquity=equity;
   if(mdt.day_of_year!=g_currentDay) { g_currentDay=mdt.day_of_year; g_dayStartEquity=equity; }
   if(g_riskStrat01.CheckDailyLossLimit(g_dayStartEquity,equity-g_dayStartEquity)) { return; }
   if(InpAccountProfile==PROFILE_PROP_FIRM && g_riskStrat01.CheckMaxDrawdown(g_peakEquity,equity)) { return; }
   if(GetGlobalOpenRiskPct(g_activeSymbol,equity)>=InpMaxOpenRiskPct) { LogAutopsy(utcNow,"PORTFOLIO_ALL","max_open_risk_blocked",spreadPts,bias); return; }
   if(!sessionOk) { return; }
   if(IsUSIndexBlockedByCorrelation(g_activeSymbol)) { LogAutopsy(utcNow,"PORTFOLIO_ALL","us_index_correlation_cap",spreadPts,bias); return; }

   if(InpEnableStrat01 && g_bridgeS1 && !HasStrategyExposure(g_activeSymbol,"STRAT_01_FVG") && spreadOk)
   {
      g_trace1.Reset(utcNow,"Waiting for M5 BID-side gap"); AddFvgCoverage(g_trace1);
      g_trace1.Check("fvg","M5 BID-side gap",ArraySize(bFvg)>0,"Existing detector returned a bullish candidate","No candidate from current detector");
      for(int i=0; i<ArraySize(bFvg); i++)
      {
         double entry=0, sl=0, tp=0;
         if(g_fvgManager.EvaluateExecutionGate(bFvg[i],latestTick.ask,latestTick.bid,spreadPts,bias,utcNow,entry,sl,tp,g_trace1))
         {
            double lots=g_riskStrat01.CalculateLotSize(equity,entry,sl);
            g_trace1.Check("lot_size","Calculated lot size",lots>0.0,"Positive calculated volume","Non-positive calculated volume");
            if(!CanSubmitStrategy(1)) { g_trace1.Add("submission","Final entry gate","BLOCKED","Final safety gate rejected submission"); g_trace1.Stage("Final entry gate blocked"); return; }
            g_trace1.Add("submission","Final entry gate","PASS","Safety checks passed at submission time");
            bool ok=(bFvg[i].direction=="BULLISH") ? g_executionEngine.Buy(g_activeSymbol,lots,latestTick.ask,sl,tp,"STRAT_01_FVG") : g_executionEngine.Sell(g_activeSymbol,lots,latestTick.bid,sl,tp,"STRAT_01_FVG");
            g_trace1.Add("execution","Broker execution",ok?"PASS":"BLOCKED",ok?"Entry fill confirmed":"Entry not confirmed");
            g_trace1.Stage(ok?"Entry fill confirmed on last evaluation":"Entry not confirmed on last evaluation");
            if(ok) LogAutopsy(utcNow,"STRAT_01_LIQUIDITY_CHOCH_FVG","entry_filled",spreadPts,bias);
            else { LogAutopsy(utcNow,"STRAT_01_LIQUIDITY_CHOCH_FVG","entry_not_confirmed",spreadPts,bias); return; }
            break;
         }
      }
   }
   if(InpEnableStrat02 && g_bridgeS2 && !HasStrategyExposure(g_activeSymbol,"STRAT_02_BR"))
   {
      BreakRetestSignal s2=g_breakRetest.Evaluate(utcNow,latestTick.bid,latestTick.ask,g_trace2);
      if(s2.valid)
      {
         double lots=g_riskStrat02.CalculateLotSize(equity,s2.entryPrice,s2.stopLoss);
         g_trace2.Check("lot_size","Calculated lot size",lots>0.0,"Positive calculated volume","Non-positive calculated volume");
         if(!CanSubmitStrategy(2)) { g_trace2.Add("submission","Final entry gate","BLOCKED","Final safety gate rejected submission"); g_trace2.Stage("Final entry gate blocked"); return; }
         g_trace2.Add("submission","Final entry gate","PASS","Safety checks passed at submission time");
         bool ok=(s2.direction==1) ? g_executionEngine.Buy(g_activeSymbol,lots,s2.entryPrice,s2.stopLoss,s2.takeProfit,"STRAT_02_BR") : g_executionEngine.Sell(g_activeSymbol,lots,s2.entryPrice,s2.stopLoss,s2.takeProfit,"STRAT_02_BR");
         g_trace2.Add("execution","Broker execution",ok?"PASS":"BLOCKED",ok?"Entry fill confirmed":"Entry not confirmed");
         g_trace2.Stage(ok?"Entry fill confirmed on last evaluation":"Entry not confirmed on last evaluation");
         if(ok) { g_beTriggerStrat02=s2.beTriggerPrice; g_beMovedStrat02=false; LogAutopsy(utcNow,"STRAT_02_BREAK_RETEST","entry_filled",spreadPts,bias); }
         else { LogAutopsy(utcNow,"STRAT_02_BREAK_RETEST","entry_not_confirmed",spreadPts,bias); return; }
      }
   }
   if(InpEnableStrat03 && g_bridgeS3 && !HasStrategyExposure(g_activeSymbol,"STRAT_03_BB"))
   {
      BreakerSignal s3=g_breakerBlock.Evaluate(utcNow,latestTick.bid,latestTick.ask,g_trace3);
      if(s3.valid)
      {
         double lots=g_riskStrat03.CalculateLotSize(equity,s3.entryPrice,s3.stopLoss);
         g_trace3.Check("lot_size","Calculated lot size",lots>0.0,"Positive calculated volume","Non-positive calculated volume");
         if(!CanSubmitStrategy(3)) { g_trace3.Add("submission","Final entry gate","BLOCKED","Final safety gate rejected submission"); g_trace3.Stage("Final entry gate blocked"); return; }
         g_trace3.Add("submission","Final entry gate","PASS","Safety checks passed at submission time");
         bool ok=(s3.direction==1) ? g_executionEngine.Buy(g_activeSymbol,lots,s3.entryPrice,s3.stopLoss,s3.takeProfit,"STRAT_03_BB") : g_executionEngine.Sell(g_activeSymbol,lots,s3.entryPrice,s3.stopLoss,s3.takeProfit,"STRAT_03_BB");
         g_trace3.Add("execution","Broker execution",ok?"PASS":"BLOCKED",ok?"Entry fill confirmed":"Entry not confirmed");
         g_trace3.Stage(ok?"Entry fill confirmed on last evaluation":"Entry not confirmed on last evaluation");
         if(ok) { g_beTriggerStrat03=s3.beTriggerPrice; g_beMovedStrat03=false; LogAutopsy(utcNow,"STRAT_03_BREAKER_BLOCK","entry_filled",spreadPts,bias); }
         else { LogAutopsy(utcNow,"STRAT_03_BREAKER_BLOCK","entry_not_confirmed",spreadPts,bias); return; }
      }
   }
   LogAutopsy(utcNow,"PORTFOLIO_ALL","tick_evaluated",spreadPts,bias);
}
void OnTimer() { RefreshBridgeGateState(); PublishRadarSnapshot(); }
