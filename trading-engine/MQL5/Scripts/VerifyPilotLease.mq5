// Offline fixture: no terminal state writes, broker orders or network calls.
#property strict
#include "../Include/TradeLedger.mqh"
#include "../Include/DemoGate.mqh"
#include "../Include/DemoPilotRisk.mqh"

int checks=0, failures=0;
void Check(bool ok,string name)
{
   checks++;
   if(!ok) failures++;
   Print(ok?"PASS: ":"FAIL: ",name);
}

bool Gate(string raw,long now,long login=1234,string server="Fixture-Demo",string profile="fixture")
{
   bool master=false,s1=false,s2=false,s3=false,blocked=true,flatten=false;
   return ParseDemoGate(raw,now,login,server,profile,master,s1,s2,s3,blocked,flatten) && master && s1 && !s2 && s3 && !blocked && !flatten;
}
void OnStart()
{
   long now=1800000000;
   string epoch=IntegerToString(now);
   string gate="AUREON_GATE_V1|"+epoch+"|1234|Fixture-Demo|fixture|1|1|0|1|0|0";
   Check(Gate(gate,now),"Fresh identity-bound gate");
   Check(Gate(gate,now+30),"Gate valid at TTL");
   Check(!Gate(gate,now+31),"Expired gate rejected");
   Check(!Gate(gate,now-1),"Future gate rejected");
   Check(!Gate(gate,now,1235),"Wrong login rejected");
   Check(!Gate(gate,now,1234,"Other"),"Wrong server rejected");
   Check(!Gate(gate,now,1234,"Fixture-Demo","other"),"Wrong profile rejected");
   Check(!Gate(gate+"|0",now),"Extra field rejected");
   Check(!Gate("AUREON_GATE_V1|"+epoch+"|1234|Fixture-Demo|fixture|1|1|0|1|1|1",now),"Blackout blocks entries");
   Check(!Gate("AUREON_GATE_V1|"+epoch+"|1234|Fixture-Demo|fixture|1|1|0|1|0|1",now),"Inconsistent flatten rejected");
   DemoPilotRisk risk;
   string base="AUREON_RISK_V263_CONFIG|"+epoch+"|1234|Fixture-Demo|fixture|"+IntegerToString(now/86400);
   string fields="|1000|1000|10|5|1|1|1|2|2|2|500|500|500|10|10|10";
   Check(ParseDemoPilotRisk(base+fields,now,1234,"Fixture-Demo","fixture",risk),"Valid risk lease");
   Check(MathAbs(PilotRemainingLoss(risk,1000)-50)<1e-8,"Stricter 5% drawdown wins");
   Check(!ParseDemoPilotRisk(base+fields,now+31,1234,"Fixture-Demo","fixture",risk),"Expired risk lease rejected");
   Check(!ParseDemoPilotRisk(base+fields,now-1,1234,"Fixture-Demo","fixture",risk),"Future risk lease rejected");
   Check(!ParseDemoPilotRisk(base+fields,now,1235,"Fixture-Demo","fixture",risk),"Risk identity mismatch rejected");
   Check(!ParseDemoPilotRisk(base+fields+"|1",now,1234,"Fixture-Demo","fixture",risk),"Risk extra field rejected");
   string bad=fields;
   StringReplace(bad,"|10|10|10","|11|10|10");
   Check(!ParseDemoPilotRisk(base+bad,now,1234,"Fixture-Demo","fixture",risk),"Strategy budget above shared cap rejected");
   bad=fields;
   StringReplace(bad,"|1000|1000","|nan|1000");
   Check(!ParseDemoPilotRisk(base+bad,now,1234,"Fixture-Demo","fixture",risk),"Malformed baseline rejected");
   PrintFormat("VERIFY PILOT LEASE: %d/%d passed; %d failed. Parser fixtures only; no broker orders.",checks-failures,checks,failures);
}
