import pytest
import os
from shared.strategy_config.config_loader import StrategyConfig, load_config


def test_default_config_loading():
    config = load_config()
    assert config.platform_name == "Aureon"
    assert config.execution_mode == "DEMO"
    assert config.allow_live_trading is False
    assert config.symbol == "XAUUSD"
    assert config.max_spread_points == 500


def test_safety_gate_live_blocked_without_flags():
    with pytest.raises(ValueError, match="Safety Gate Violation"):
        StrategyConfig(execution_mode="LIVE", allow_live_trading=False)


def test_safety_gate_live_blocked_without_env_confirm():
    if "AUREON_CONFIRM_LIVE" in os.environ:
        del os.environ["AUREON_CONFIRM_LIVE"]
    with pytest.raises(ValueError, match="Two-Key Safety Gate Violation"):
        StrategyConfig(execution_mode="LIVE", allow_live_trading=True)


def test_safety_gate_live_allowed_with_both_keys():
    os.environ["AUREON_CONFIRM_LIVE"] = "I_ACCEPT_LIVE_RISK"
    try:
        config = StrategyConfig(execution_mode="LIVE", allow_live_trading=True)
        assert config.execution_mode == "LIVE"
        assert config.allow_live_trading is True
    finally:
        del os.environ["AUREON_CONFIRM_LIVE"]
