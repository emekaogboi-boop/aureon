import json
from pathlib import Path
from shared.strategy_config.instruments import instruments_affected_by_currency
from backend.scripts.demo_gate import verify_demo_account


def test_currency_instrument_mapping():
    usd_insts = instruments_affected_by_currency("USD")
    eur_insts = instruments_affected_by_currency("EUR")
    assert "XAUUSD" in usd_insts and "BTCUSD" in usd_insts and "EURUSD" in usd_insts and "NASDAQ100" in usd_insts
    assert "EURUSD" in eur_insts
    assert "XAUUSD" not in eur_insts


def test_account_verification_and_disarm_on_mismatch():
    controls = [{
        "strategy_id": "ACCOUNT_MANAGER_STATE",
        "display_name": json.dumps({
            "active_profile_id": "demo-a",
            "profiles": [{
                "id": "demo-a",
                "category": "PERSONAL_DEMO",
                "mt5_login": 12345,
                "mt5_server": "Broker-Demo",
            }],
        }),
    }]
    def verify(login, server):
        return verify_demo_account(controls, login, server, 0, "demo-a", 12345, "Broker-Demo")

    assert verify(12345, "Broker-Demo")["verified"] is True
    assert verify(99999, "Broker-Demo")["verified"] is False
    assert verify(12345, "OtherBroker-Live")["verified"] is False


def test_demo_safety_gate_in_mql5():
    ea = Path("trading-engine/MQL5/AureonEngine.mq5").read_text(encoding="utf-8")
    assert 'InpExecutionMode       = "DEMO"' in ea
    assert 'InpAllowLiveTrading    = false' in ea
    assert '#property version   "2.60"' in ea
