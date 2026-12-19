import os
import json
from typing import Literal
from pydantic import BaseModel, Field, model_validator


class StrategyConfig(BaseModel):
    platform_name: str = "Aureon"
    execution_mode: Literal["BACKTEST", "DEMO", "LIVE"] = "DEMO"
    allow_live_trading: bool = False
    symbol: str = "XAUUSD"
    bias_tf: str = "M15"
    setup_tf: str = "M5"
    refinement_tf: str = "M1"
    risk_per_trade_pct: float = Field(default=0.25, ge=0.0, le=100.0)
    daily_loss_limit_pct: float = Field(default=1.0, ge=0.0, le=100.0)
    max_drawdown_pct: float = Field(default=5.0, ge=0.0, le=100.0)
    max_open_positions: int = Field(default=1, ge=1)
    max_trades_per_day: int = Field(default=5, ge=1)
    consecutive_loss_pause: int = Field(default=3, ge=1)
    target_rr: float = Field(default=2.0, gt=0.0)
    max_spread_points: int = Field(default=35, ge=1)
    session_start_utc: str = "07:00"
    session_end_utc: str = "17:00"
    swing_left_bars: int = Field(default=3, ge=1)
    swing_right_bars: int = Field(default=3, ge=1)
    displacement_atr_mult: float = Field(default=1.5, gt=0.0)
    rr_target: float = Field(default=2.0, gt=0.0)

    @model_validator(mode="after")
    def validate_two_key_safety(self) -> "StrategyConfig":
        if self.execution_mode == "LIVE":
            if not self.allow_live_trading:
                raise ValueError(
                    "Safety Gate Violation: execution_mode is 'LIVE' but allow_live_trading is false."
                )
            confirm_env = os.getenv("AUREON_CONFIRM_LIVE", "")
            if confirm_env != "I_ACCEPT_LIVE_RISK":
                raise ValueError(
                    f"Two-Key Safety Gate Violation: execution_mode is 'LIVE' and allow_live_trading is true, "
                    f"but environment variable AUREON_CONFIRM_LIVE ('{confirm_env}') does not equal 'I_ACCEPT_LIVE_RISK'."
                )
        return self


def load_config(config_path: str | None = None) -> StrategyConfig:
    if config_path is None:
        config_path = os.path.join(
            os.path.dirname(__file__), "default_config.json"
        )
    
    if os.path.exists(config_path):
        with open(config_path, "r", encoding="utf-8") as f:
            data = json.load(f)
    else:
        data = {}

    # Override from environment variables if present
    if os.getenv("AUREON_PLATFORM_NAME"):
        data["platform_name"] = os.getenv("AUREON_PLATFORM_NAME")
    if os.getenv("AUREON_EXECUTION_MODE"):
        data["execution_mode"] = os.getenv("AUREON_EXECUTION_MODE")
    if os.getenv("AUREON_ALLOW_LIVE_TRADING"):
        val = os.getenv("AUREON_ALLOW_LIVE_TRADING").lower()
        data["allow_live_trading"] = val in ("true", "1", "yes")
    if os.getenv("AUREON_SYMBOL"):
        data["symbol"] = os.getenv("AUREON_SYMBOL")

    return StrategyConfig(**data)
