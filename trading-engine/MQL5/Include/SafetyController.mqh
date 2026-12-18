//+------------------------------------------------------------------+
//|                                             SafetyController.mqh |
//|                        Aureon Phase 5 - MetaTrader 5 Expert Advisor|
//|                               Two-Key Live Gate & Execution Mode |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property link      "https://github.com/aureon/aureon"
#property strict

class CSafetyController
{
private:
   string   m_executionMode;
   bool     m_allowLiveTrading;
   string   m_confirmLivePhrase;

public:
   CSafetyController(string executionMode, bool allowLiveTrading, string confirmLivePhrase)
   {
      m_executionMode = executionMode;
      m_allowLiveTrading = allowLiveTrading;
      m_confirmLivePhrase = confirmLivePhrase;
   }

   bool VerifyLiveGate()
   {
      if(m_executionMode != "LIVE")
      {
         return true; // Non-live modes (DEMO, BACKTEST) do not require live gate
      }

      // Enforce strict Two-Key Gate
      bool key1 = m_allowLiveTrading;
      bool key2 = (m_confirmLivePhrase == "I_ACCEPT_LIVE_RISK");

      if(!key1 || !key2)
      {
         Print("CRITICAL: LIVE trading requested but Two-Key Safety Gate failed! (allow_live_trading=", key1, ", confirm_phrase=", m_confirmLivePhrase, ")");
         return false;
      }

      // Verify MT5 account trade mode is actually live (ACCOUNT_TRADE_MODE_REAL)
      ENUM_ACCOUNT_TRADE_MODE tradeMode = (ENUM_ACCOUNT_TRADE_MODE)AccountInfoInteger(ACCOUNT_TRADE_MODE);
      if(tradeMode != ACCOUNT_TRADE_MODE_REAL)
      {
         Print("CRITICAL: LIVE execution mode configured, but MT5 account is DEMO or CONTEST!");
         return false;
      }

      return true;
   }

   bool CanExecuteOrder()
   {
      if(m_executionMode == "LIVE")
      {
         return VerifyLiveGate();
      }
      return true;
   }
};
