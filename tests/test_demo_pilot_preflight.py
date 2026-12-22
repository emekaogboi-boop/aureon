import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import Mock
from backend.scripts.demo_pilot_preflight import report, probe_symbol

class PreflightTests(unittest.TestCase):
    def fake(self):
        return NS(ACCOUNT_TRADE_MODE_DEMO=0, ORDER_TYPE_BUY=0, ORDER_TYPE_SELL=1,
                  account_info=Mock(return_value=NS(login=1234,server="Demo",trade_mode=0,equity=1000)),
                  terminal_info=Mock(return_value=NS(connected=True,trade_allowed=False)),
                  positions_get=Mock(return_value=[]),orders_get=Mock(return_value=[]),
                  symbol_info=Mock(return_value=NS(point=.01,trade_tick_size=.01,volume_min=.01,
                      volume_max=10.,volume_step=.01,trade_stops_level=20,trade_freeze_level=0,trade_mode=4)),
                  symbol_info_tick=Mock(return_value=NS(bid=100.,ask=100.01,time=1000)),
                  order_calc_profit=Mock(return_value=-1.),order_calc_margin=Mock(return_value=2.),
                  order_send=Mock())
    def test_wrong_account_never_probes(self):
        m=self.fake()
        with tempfile.TemporaryDirectory() as d:
            r=report(m,999,"Demo","demo-a",Path(d),1000)
        self.assertFalse(r["verified_demo"])
        m.symbol_info.assert_not_called()
        m.order_send.assert_not_called()
    def test_fresh_broker_probe_and_no_order(self):
        m=self.fake()
        with tempfile.TemporaryDirectory() as d:
            r=report(m,1234,"Demo","demo-a",Path(d),1000)
        self.assertTrue(r["verified_demo"])
        self.assertEqual(r["positions"],0)
        self.assertEqual(len(r["symbols"]),4)
        self.assertTrue(all(x["fresh_quote"] for x in r["symbols"]))
        self.assertEqual(m.order_calc_profit.call_count,8)
        m.order_send.assert_not_called()
    def test_stale_quote_is_not_calculated(self):
        m=self.fake()
        r=probe_symbol(m,"XAUUSDm",1000,1031)
        self.assertFalse(r["fresh_quote"])
        m.order_calc_profit.assert_not_called()
        m.order_send.assert_not_called()
