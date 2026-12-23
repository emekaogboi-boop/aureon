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
   p.drawdownPct=10;
   p.strategyDailyPct[0]=10; p.strategyDailyPct[1]=10; p.strategyDailyPct[2]=10;
   double zeroLoss[3]={0,0,0}, reserves[3]={30,40,20};
   ok=ok && MathAbs(PilotPortfolioBudget(p,1000,1,zeroLoss,90,reserves)-10)<1e-8 &&
      PilotPortfolioBudget(p,1000,2,zeroLoss,100,reserves)==0 &&
      MathAbs(PilotPortfolioBudget(p,950,3,zeroLoss,45,reserves)-5)<1e-8 &&
      PilotPortfolioBudget(p,900,1,zeroLoss,0,reserves)==0;
   p.dailyReference=100; p.drawdownReference=100;
   double noReserves[3]={0,0,0};
   ok=ok && MathAbs(PilotRemainingLoss(p,100)-10)<1e-8 &&
      MathAbs(PilotPortfolioBudget(p,100,1,zeroLoss,0,noReserves)-1)<1e-8 &&
      MathAbs(PilotPortfolioBudget(p,100,2,zeroLoss,9.5,noReserves)-0.5)<1e-8 &&
      PilotRemainingLoss(p,90)<1e-8 &&
      PilotPortfolioBudget(p,100,3,zeroLoss,10,noReserves)==0 &&
      PilotStrategyIndex("STRAT_02_BR@1760000000")==1 &&
      PilotStrategyIndex("STRAT_03_BB@1760000000")==2 &&
      PilotStrategyIndex("STRAT_02_BR@bad")==-1;
   Print(ok?"VerifyRiskBudget PASS (arithmetic only; no broker orders)":"VerifyRiskBudget FAIL");
}
