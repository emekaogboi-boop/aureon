import json
from pathlib import Path
from shared.strategy_config.instruments import instruments_affected_by_currency
from backend.scripts.mt5_supabase_sync import evaluate_account_verification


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
            "active_profile_id": "exness_demo_primary",
            "profiles": [{
                "id": "exness_demo_primary",
                "mt5_login": 486499678,
                "mt5_server": "Exness-MT5Trial10",
            }],
        }),
    }]
    ok_res = evaluate_account_verification(controls, 486499678, "Exness-MT5Trial10")
    assert ok_res["verified"] is True

    bad_login = evaluate_account_verification(controls, 999999999, "Exness-MT5Trial10")
    assert bad_login["verified"] is False

    bad_server = evaluate_account_verification(controls, 486499678, "OtherBroker-Live")
    assert bad_server["verified"] is False


def test_demo_safety_gate_in_mql5():
    ea = Path("trading-engine/MQL5/AureonEngine.mq5").read_text(encoding="utf-8")
    assert 'InpExecutionMode       = "DEMO"' in ea
    assert 'InpAllowLiveTrading    = false' in ea
    assert '#property version   "2.50"' in ea
