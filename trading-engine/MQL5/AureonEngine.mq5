//+------------------------------------------------------------------+
//|                                                 AureonEngine.mq5 |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                                 Main EA Lifecycle & Autopsy Log  |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property version   "1.00"
#property strict

#include "Include\MarketData.mqh"
#include "Include\MarketStructure.mqh"
#include "Include\FVGDetector.mqh"
#include "Include\FVGManager.mqh"
#include "Include\RiskManager.mqh"
#include "Include\ExecutionEngine.mqh"
#include "Include\SafetyController.mqh"

input group "=== Aureon Strategy Configuration ==="
input string   InpSymbol              = "XAUUSD";
input string   InpExecutionMode       = "DEMO";
input bool     InpAllowLiveTrading    = false;
input string   InpConfirmLivePhrase   = "";
input double   InpRiskPerTradePct     = 0.25;
input double   InpDailyLossLimitPct   = 1.0;
input double   InpMaxDrawdownPct      = 5.0;
input int      InpMaxOpenPositions    = 1;
input int      InpMaxTradesPerDay     = 5;
input int      InpConsecutiveLoss     = 3;
input double   InpTargetRR            = 2.0;
input int      InpMaxSpreadPoints     = 35;
input int      InpSwingLeft           = 2;
input int      InpSwingRight          = 2;
input double   InpDisplacementMult    = 1.5;
input ulong    InpMagicNumber         = 20261218;

CMarketData        *g_marketData = NULL;
CMarketStructure   *g_marketStructure = NULL;
CFVGDetector       *g_fvgDetector = NULL;
CFVGManager        *g_fvgManager = NULL;
CRiskManager       *g_riskManager = NULL;
CExecutionEngine   *g_executionEngine = NULL;
CSafetyController  *g_safetyController = NULL;

int                g_autopsyFileHandle = INVALID_HANDLE;
datetime           g_lastEvaluatedBarTime = 0;

int OnInit()
{
   Print("Initializing Aureon Phase 5 EA for symbol: ", InpSymbol);
   g_marketData = new CMarketData(InpSymbol, PERIOD_M5);
   g_marketStructure = new CMarketStructure(InpSwingLeft, InpSwingRight, InpDisplacementMult);
   g_fvgDetector = new CFVGDetector(1.0);
   g_fvgManager = new CFVGManager(InpMaxSpreadPoints, InpMaxOpenPositions, InpMaxTradesPerDay, InpConsecutiveLoss, InpTargetRR);
   g_riskManager = new CRiskManager(InpSymbol, InpRiskPerTradePct, InpDailyLossLimitPct, InpMaxDrawdownPct, InpMaxSpreadPoints);
   g_executionEngine = new CExecutionEngine(InpMagicNumber, 20);
   g_safetyController = new CSafetyController(InpExecutionMode, InpAllowLiveTrading, InpConfirmLivePhrase);

   if(!g_safetyController->CanExecuteOrder())
   {
      Print("FATAL: Aureon Safety Controller rejected startup configuration.");
      return INIT_FAILED;
   }

   g_autopsyFileHandle = FileOpen("aureon_autopsy.jsonl", FILE_WRITE|FILE_TXT|FILE_ANSI);
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   if(g_autopsyFileHandle != INVALID_HANDLE) FileClose(g_autopsyFileHandle);
   delete g_marketData;
   delete g_marketStructure;
   delete g_fvgDetector;
   delete g_fvgManager;
   delete g_riskManager;
   delete g_executionEngine;
   delete g_safetyController;
}

void OnTick()
{
   datetime currentBarTime = iTime(InpSymbol, PERIOD_M5, 1);
   if(currentBarTime == g_lastEvaluatedBarTime) return;
   g_lastEvaluatedBarTime = currentBarTime;

   datetime utcNow = g_marketData->GetCurrentUTCTime();
   if(!g_marketData->IsWithinSession(utcNow)) return;

   int spreadPoints = g_marketData->GetSpreadPoints();
   if(!g_riskManager->ValidateSpread(spreadPoints)) return;

   MqlRates m15Rates[];
   ArraySetAsSeries(m15Rates, true);
   if(CopyRates(InpSymbol, PERIOD_M15, 1, 100, m15Rates) <= 0) return;
   string m15Bias = g_marketStructure->DetermineM15Bias(m15Rates);

   MqlRates m5Rates[];
   ArraySetAsSeries(m5Rates, true);
   if(CopyRates(InpSymbol, PERIOD_M5, 1, 20, m5Rates) <= 0) return;

   FairValueGapStruct bidFvgs[], askFvgs[];
   g_fvgDetector->DetectFVGs(m5Rates, "BID", "M5", bidFvgs);
   g_fvgDetector->DetectFVGs(m5Rates, "ASK", "M5", askFvgs);

   if(g_autopsyFileHandle != INVALID_HANDLE)
   {
      string jsonLog = StringFormat("{\"timestamp\": \"%s\", \"event\": \"tick_evaluated\", \"spread\": %d, \"bias\": \"%s\"}", 
                                    TimeToString(utcNow, TIME_DATE|TIME_SECONDS), spreadPoints, m15Bias);
      FileWriteString(g_autopsyFileHandle, jsonLog + "\n");
      FileFlush(g_autopsyFileHandle);
   }
}

void OnTimer() {}
