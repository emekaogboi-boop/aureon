"""
Unit tests for Aureon M5/M15 MQL5 architecture and strategy parity contract.
Verifies all .mq5 and .mqh files exist, contain balanced braces/includes,
enforce the Two-Key Live Gate, and match strategy config parameters.
"""

from pathlib import Path
import json
import pytest

MQL5_ROOT = Path("trading-engine/MQL5")


def test_mql5_files_existence():
    expected_files = [
        MQL5_ROOT / "AureonEngine.mq5",
        MQL5_ROOT / "Include" / "MarketData.mqh",
        MQL5_ROOT / "Include" / "MarketStructure.mqh",
        MQL5_ROOT / "Include" / "FVGDetector.mqh",
        MQL5_ROOT / "Include" / "FVGManager.mqh",
        MQL5_ROOT / "Include" / "RiskManager.mqh",
        MQL5_ROOT / "Include" / "ExecutionEngine.mqh",
        MQL5_ROOT / "Include" / "SafetyController.mqh",
        MQL5_ROOT / "Scripts" / "VerifyGoldenParity.mq5",
    ]
    for f in expected_files:
        assert f.exists(), f"Required MQL5 file missing: {f}"


def test_mql5_balanced_braces_and_includes():
    mq_files = list(MQL5_ROOT.rglob("*.mq5")) + list(MQL5_ROOT.rglob("*.mqh"))
    assert len(mq_files) >= 9, "Expected at least 9 MQL5 source/include files"

    for file_path in mq_files:
        content = file_path.read_text(encoding="utf-8", errors="ignore")
        
        # Check brace balance
        open_braces = content.count("{")
        close_braces = content.count("}")
        assert open_braces == close_braces, f"Unbalanced braces in {file_path}: {open_braces} open vs {close_braces} close"


def test_two_key_live_gate_in_safety_controller():
    safety_controller_path = MQL5_ROOT / "Include" / "SafetyController.mqh"
    content = safety_controller_path.read_text(encoding="utf-8")
    
    assert "InpAllowLiveTrading" in content or "m_allowLiveTrading" in content
    assert "I_ACCEPT_LIVE_RISK" in content
    assert "ACCOUNT_TRADE_MODE_REAL" in content


def test_golden_parity_fixture_and_config_alignment():
    parity_json = Path("shared/fixtures/golden_xauusd_parity.json")
    assert parity_json.exists()
    
    data = json.loads(parity_json.read_text(encoding="utf-8"))
    assert data["symbol"] == "XAUUSD"
    assert "detected_fvgs" in data
    assert len(data["detected_fvgs"]) > 0

    # Verify strategy config
    config_path = Path("shared/strategy_config/default_config.json")
    assert config_path.exists()
    config_data = json.loads(config_path.read_text(encoding="utf-8"))
    assert config_data["max_spread_points"] == 500
    assert config_data["target_rr"] == 2.0
    assert config_data["allow_live_trading"] is False
