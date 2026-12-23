#property strict

// The Python bridge issues this terminal-local account-bound lease.
// File contents are data, not an authority to unlock a real account.
bool IsGateDecimal(string raw)
{
   int n=StringLen(raw);
   if(n<1 || n>19) return false;
   for(int i=0;i<n;i++)
   {
      ushort c=StringGetCharacter(raw,i);
      if(c<48 || c>57) return false;
   }
   long value=StringToInteger(raw);
   return value>0 && IntegerToString(value)==raw;
}

// Pure parser for order-free native acceptance testing.
bool ParseDemoGate(string raw,long now,long login,string server,string profile,
                   bool &master,bool &s1,bool &s2,bool &s3,bool &blocked,bool &flatten)
{
   master=false; s1=false; s2=false; s3=false; blocked=true; flatten=false;
   if(login<=0 || server=="" || profile=="") return false;
   string f[];
   if(StringSplit(raw,StringGetCharacter("|",0),f)!=11) return false;
   if(f[0]!="AUREON_GATE_V1" || !IsGateDecimal(f[1]) || !IsGateDecimal(f[2])) return false;
   long age=now-StringToInteger(f[1]);
   if(age<0 || age>30 || StringToInteger(f[2])!=login || f[3]!=server || f[4]!=profile) return false;
   for(int i=5;i<11;i++) if(f[i]!="0" && f[i]!="1") return false;
   if(f[10]=="1" && f[9]!="1") return false;
   blocked=(f[9]=="1"); flatten=(f[10]=="1");
   master=(f[5]=="1" && !blocked);
   s1=master && f[6]=="1"; s2=master && f[7]=="1"; s3=master && f[8]=="1";
   return true;
}

bool ReadDemoGate(long login,string server,string profile,bool &master,bool &s1,
                  bool &s2,bool &s3,bool &blocked,bool &flatten,
                  string filename="aureon_demo_gate_v1.txt")
{
   master=false; s1=false; s2=false; s3=false; blocked=true; flatten=false;
   int h=FileOpen(filename,FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
   if(h==INVALID_HANDLE) return false;
   if(FileSize(h)>350) { FileClose(h); return false; }
   string raw=FileReadString(h);
   bool extra=!FileIsEnding(h);
   FileClose(h);
   return !extra && ParseDemoGate(raw,(long)TimeGMT(),login,server,profile,master,s1,s2,s3,blocked,flatten);
}
