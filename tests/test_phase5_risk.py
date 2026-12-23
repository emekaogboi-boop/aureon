import unittest
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path
from backend.scripts import mt5_supabase_sync as bridge

ROOT=Path(__file__).resolve().parents[1]

class RiskTests(unittest.TestCase):
    def test_reported_risk_broker_account_currency_no_fallback(self):
        pos=SimpleNamespace(magic=bridge.MAGIC_NUMBER,type=0,symbol="EURUSDm",sl=1.1,price_open=1.11,price_current=1.11,volume=.1)
        fake=SimpleNamespace(POSITION_TYPE_BUY=0,POSITION_TYPE_SELL=1,ORDER_TYPE_BUY=0,ORDER_TYPE_SELL=1,order_calc_profit=lambda *a:-15)
        with patch.object(bridge,"mt5",fake):
            self.assertEqual(bridge.compute_open_risk_pct([pos],1000),1.5)
            fake.order_calc_profit=lambda *a:12
            self.assertEqual(bridge.compute_open_risk_pct([pos],1000),0)
            fake.order_calc_profit=lambda *a:None
            self.assertIsNone(bridge.compute_open_risk_pct([pos],1000))
            pos.sl=0
            self.assertIsNone(bridge.compute_open_risk_pct([pos],1000))
        self.assertEqual(bridge.compute_open_risk_pct([],1000),0)
        self.assertIsNone(bridge.compute_open_risk_pct([],0))

    def test_actual_entry_path_and_history_counting_source_contract(self):
        ea=(ROOT/"trading-engine/MQL5/AureonEngine.mq5").read_text()
        risk=(ROOT/"trading-engine/MQL5/Include/RiskManager.mqh").read_text()
        ledger=(ROOT/"trading-engine/MQL5/Include/TradeLedger.mqh").read_text()
        self.assertIn("OrderCalcProfit(",risk)
        self.assertIn("OrderCalcMargin(",risk)
        self.assertNotIn("SYMBOL_TRADE_CONTRACT_SIZE",risk)
        self.assertIn("MathFloor(MathMin(rawLots,maxVol)/stepVol)",risk)
        self.assertIn("projectedLoss>riskAmount",risk)
        self.assertIn("if(lots<=0)",ea)
        self.assertIn("GlobalVariableSetOnCondition",ea)
        self.assertIn("HasNettingConflict",ea)
        self.assertIn("HistorySelectByPosition",ledger)
        self.assertIn("DEAL_FEE",ledger)
        self.assertIn("!ContainsTicket(orders,order)",ledger)
        for name in ("BreakRetest","BreakerBlock"):
            source=(ROOT/f"trading-engine/MQL5/Include/{name}.mqh").read_text(encoding="utf-8-sig")
            self.assertNotIn("m_tradesToday++",source)
            self.assertIn("ConfirmFill()", source)
        self.assertTrue(bridge.PHASE5_VALIDATION_LOCK)

if __name__=="__main__": unittest.main()
