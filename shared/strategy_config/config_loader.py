import os, json
from typing import Literal
from pydantic import BaseModel, Field, model_validator

class StrategyConfig(BaseModel):
    platform_name: str = "Aureon"
    execution_mode: Literal["BACKTEST", "DEMO", "LIVE"] = "DEMO"
    account_profile: Literal["PERSONAL_LIVE", "PROP_FIRM"] = "PERSONAL_LIVE"
    allow_live_trading: bool = False
    symbol: str = "XAUUSD"
    bias_tf: str = "M15"
    setup_tf: str = "M5"
    refinement_tf: str = "M1"
    risk_per_trade_pct: float = Field(default=1.00, ge=0.0, le=100.0)
    daily_loss_limit_pct: float = Field(default=10.0, ge=0.0, le=100.0)
    max_drawdown_pct: float = Field(default=5.0, ge=0.0, le=100.0)
    enforce_max_drawdown: bool = False
    max_open_positions: int = Field(default=3, ge=1)
    max_trades_per_day: int = Field(default=15, ge=1)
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
    def apply_profile_and_validate_gate(self) -> "StrategyConfig":
        if "account_profile" in self.model_fields_set:
            if self.account_profile == "PROP_FIRM":
                self.risk_per_trade_pct = 0.50 if "risk_per_trade_pct" not in self.model_fields_set else self.risk_per_trade_pct
                self.daily_loss_limit_pct = 1.5 if "daily_loss_limit_pct" not in self.model_fields_set else self.daily_loss_limit_pct
                self.max_drawdown_pct = 5.0 if "max_drawdown_pct" not in self.model_fields_set else self.max_drawdown_pct
                self.enforce_max_drawdown = True if "enforce_max_drawdown" not in self.model_fields_set else self.enforce_max_drawdown
            elif self.account_profile == "PERSONAL_LIVE":
                self.risk_per_trade_pct = 1.00 if "risk_per_trade_pct" not in self.model_fields_set else self.risk_per_trade_pct
                self.daily_loss_limit_pct = 10.0 if "daily_loss_limit_pct" not in self.model_fields_set else self.daily_loss_limit_pct
                self.enforce_max_drawdown = False if "enforce_max_drawdown" not in self.model_fields_set else self.enforce_max_drawdown
        if self.execution_mode == "LIVE":
            if not self.allow_live_trading:
                raise ValueError("Safety Gate Violation: allow_live_trading is false.")
            if os.getenv("AUREON_CONFIRM_LIVE", "") != "I_ACCEPT_LIVE_RISK":
                raise ValueError("Two-Key Safety Gate Violation: AUREON_CONFIRM_LIVE != 'I_ACCEPT_LIVE_RISK'.")
        return self

def load_config(config_path: str | None = None) -> StrategyConfig:
    if config_path is None:
        config_path = os.path.join(os.path.dirname(__file__), "default_config.json")
    data = json.load(open(config_path, "r", encoding="utf-8")) if os.path.exists(config_path) else {}
    for env_k, cfg_k in [("AUREON_PLATFORM_NAME", "platform_name"), ("AUREON_EXECUTION_MODE", "execution_mode"), ("AUREON_ACCOUNT_PROFILE", "account_profile"), ("AUREON_SYMBOL", "symbol")]:
        if os.getenv(env_k):
            data[cfg_k] = os.getenv(env_k)
    if os.getenv("AUREON_ALLOW_LIVE_TRADING"):
        data["allow_live_trading"] = os.getenv("AUREON_ALLOW_LIVE_TRADING").lower() in ("true", "1", "yes")
    return StrategyConfig(**data)
