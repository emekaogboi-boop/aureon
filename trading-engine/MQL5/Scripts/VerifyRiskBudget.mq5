#property strict
#property script_show_inputs
#include "..\Include\TradeLedger.mqh"
#include "..\Include\DemoGate.mqh"
#include "..\Include\DemoPilotRisk.mqh"

void OnStart()
{
   DemoPilotRisk p;
   ZeroMemory(p);
   p.dailyReference=1000; p.drawdownReference=1000;
   p.dailyPct=10; p.drawdownPct=20; // isolate daily cap in fixture, not a real account setting
   p.riskPct[0]=1; p.riskPct[1]=1; p.riskPct[2]=1;
   p.strategyDailyPct[0]=4; p.strategyDailyPct[1]=3; p.strategyDailyPct[2]=10;
   double losses[3]={35,10,0};
   bool ok=(MathAbs(PilotRemainingLoss(p,1000)-100)<1e-8 &&
      MathAbs(PilotRemainingLoss(p,905)-5)<1e-8 &&
      PilotRemainingLoss(p,900)<1e-8 &&
      PilotRemainingLoss(p,899)==0 &&
      MathAbs(PilotStrategyRemaining(p,1,losses)-5)<1e-8 &&
      MathAbs(PilotStrategyRemaining(p,2,losses)-20)<1e-8 &&
      MathAbs(PilotStrategyRemaining(p,3,losses)-100)<1e-8);
   p.drawdownPct=5;
   ok=ok && MathAbs(PilotRemainingLoss(p,1000)-50)<1e-8 &&
      PilotRemainingLoss(p,950)<1e-8 &&
      PilotStrategyIndex("STRAT_01_FVG@1760000000")==0 &&
      PilotStrategyIndex("STRAT_02_BR")==1 &&
      PilotStrategyIndex("STRAT_03_BB")==2 && PilotStrategyIndex("manual")==-1;
   Print(ok?"VerifyRiskBudget PASS (arithmetic only; no broker orders)":"VerifyRiskBudget FAIL");
}
