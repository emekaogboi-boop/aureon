#ifndef AUREON_RADAR_TRACE_MQH
#define AUREON_RADAR_TRACE_MQH
#property strict

// Observability only. Never consulted by an entry, sizing or exit decision.
string RadarQuote(string value)
{
   StringReplace(value,"\\","\\\\");
   StringReplace(value,"\"","\\\"");
   StringReplace(value,"\r","\\r");
   StringReplace(value,"\n","\\n");
   StringReplace(value,"\t","\\t");
   return "\""+value+"\"";
}

class CRadarTrace
{
private:
   string m_rows, m_hud, m_stage;
   datetime m_epoch;
   int m_lineLength;
public:
   CRadarTrace() { Reset(0,"Not evaluated yet"); }
   void Reset(datetime epoch,string stage)
   {
      m_epoch=epoch; m_stage=stage; m_rows=""; m_hud=""; m_lineLength=0;
   }
   void Stage(string stage) { m_stage=stage; }
   void Add(string id,string label,string state,string detail)
   {
      if(m_rows!="") m_rows+=",";
      m_rows+="{\"id\":"+RadarQuote(id)+",\"label\":"+RadarQuote(label)+",\"state\":"+RadarQuote(state)+",\"detail\":"+RadarQuote(detail)+"}";
      string compact=label+": "+(state=="NOT_IMPLEMENTED"?"N/I":state=="NOT_EVALUATED"?"N/C":state);
      if(m_hud!="" && m_lineLength+StringLen(compact)>90) { m_hud+="\n"; m_lineLength=0; }
      else if(m_hud!="") { m_hud+=" | "; m_lineLength+=3; }
      m_hud+=compact; m_lineLength+=StringLen(compact);
   }
   void Check(string id,string label,bool pass,string yes,string no)
   {
      Add(id,label,pass?"PASS":"WAIT",pass?yes:no);
   }
   void Gate(string id,string label,bool pass,string yes,string no)
   {
      Add(id,label,pass?"PASS":"BLOCKED",pass?yes:no);
   }
   string Json()
   {
      return "{\"evaluated_epoch\":"+IntegerToString((long)m_epoch)+",\"stage\":"+RadarQuote(m_stage)+",\"criteria\":["+m_rows+"]}";
   }
   string Hud() { return m_stage; }
   string DecisionHud() { return (m_epoch>0?TimeToString(m_epoch,TIME_SECONDS)+" UTC: ":"")+m_stage; }
   string Checklist() { return m_hud; }
};
#endif
