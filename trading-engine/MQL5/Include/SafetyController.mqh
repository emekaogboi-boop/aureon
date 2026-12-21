#property copyright "Aureon"
#property strict

// Development release: no LIVE, PROP, contest or unbound account actions.
class CSafetyController
{
private:
   string m_mode;
   bool m_personalDemo, m_localArm;
   long m_login;
   string m_server, m_profile;

public:
   CSafetyController(string mode, bool personalDemo, bool localArm, long login, string server, string profile)
   {
      m_mode=mode; m_personalDemo=personalDemo; m_localArm=localArm;
      m_login=login; m_server=server; m_profile=profile;
   }

   bool IsBoundDemo()
   {
      return m_mode=="DEMO" && m_personalDemo && m_login>0 && m_server!="" && m_profile!=""
         && AccountInfoInteger(ACCOUNT_TRADE_MODE)==ACCOUNT_TRADE_MODE_DEMO
         && AccountInfoInteger(ACCOUNT_LOGIN)==m_login
         && AccountInfoString(ACCOUNT_SERVER)==m_server
         && TerminalInfoInteger(TERMINAL_CONNECTED) && !MQLInfoInteger(MQL_TESTER);
   }

   bool CanExecuteOrder()
   {
      return m_localArm && IsBoundDemo() && AccountInfoInteger(ACCOUNT_TRADE_ALLOWED)
         && AccountInfoInteger(ACCOUNT_TRADE_EXPERT) && TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)
         && MQLInfoInteger(MQL_TRADE_ALLOWED);
   }
};
