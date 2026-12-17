from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator


class PriceSide(str, Enum):
    BID = "BID"
    ASK = "ASK"


class FVGState(str, Enum):
    DETECTED = "DETECTED"
    CONFIRMED = "CONFIRMED"
    ACTIVE = "ACTIVE"
    APPROACHING = "APPROACHING"
    TOUCHED = "TOUCHED"
    MITIGATED = "MITIGATED"
    INVALIDATED = "INVALIDATED"
    EXPIRED = "EXPIRED"
    TRADED = "TRADED"


def ensure_utc(v: datetime) -> datetime:
    if v is None:
        raise ValueError("Datetime cannot be None")
    if v.tzinfo is None or v.tzinfo.utcoffset(v) is None:
        raise ValueError(f"Datetime must be timezone-aware (UTC), got naive datetime: {v}")
    # Normalize to UTC representation
    return v.astimezone(timezone.utc)


class Candle(BaseModel):
    timestamp_utc: datetime
    open: float
    high: float
    low: float
    close: float
    tick_volume: int = Field(ge=0)
    side: PriceSide = PriceSide.BID

    @field_validator("timestamp_utc", mode="after")
    @classmethod
    def validate_utc(cls, v: datetime) -> datetime:
        return ensure_utc(v)


class Tick(BaseModel):
    timestamp_utc: datetime
    bid: float = Field(gt=0.0)
    ask: float = Field(gt=0.0)
    spread_points: int = Field(ge=0)

    @field_validator("timestamp_utc", mode="after")
    @classmethod
    def validate_utc(cls, v: datetime) -> datetime:
        return ensure_utc(v)

    @model_validator(mode="after")
    def validate_bid_ask(self) -> "Tick":
        if self.ask < self.bid:
            raise ValueError(f"Ask ({self.ask}) cannot be less than Bid ({self.bid})")
        return self


class FairValueGap(BaseModel):
    direction: Literal["BULLISH", "BEARISH"]
    top: float
    bottom: float
    midpoint: float
    created_at_utc: datetime
    state: FVGState = FVGState.DETECTED
    timeframe: str = "M5"

    @field_validator("created_at_utc", mode="after")
    @classmethod
    def validate_utc(cls, v: datetime) -> datetime:
        return ensure_utc(v)

    @model_validator(mode="after")
    def validate_boundaries_and_midpoint(self) -> "FairValueGap":
        if self.top <= self.bottom:
            raise ValueError(f"FVG top ({self.top}) must be strictly greater than bottom ({self.bottom})")
        expected_midpoint = (self.top + self.bottom) / 2.0
        if abs(self.midpoint - expected_midpoint) > 1e-5:
            raise ValueError(
                f"FVG midpoint ({self.midpoint}) does not match expected midpoint ({expected_midpoint}) "
                f"derived from top ({self.top}) and bottom ({self.bottom})"
            )
        return self


class AutopsyEvent(BaseModel):
    event_id: str
    timestamp_utc: datetime
    event_type: str
    fvg_id: Optional[str] = None
    spread_points: int = Field(ge=0)
    m15_bias: Literal["BULLISH", "BEARISH", "NEUTRAL"]
    reason: str
    metadata: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("timestamp_utc", mode="after")
    @classmethod
    def validate_utc(cls, v: datetime) -> datetime:
        return ensure_utc(v)


class TradeRecord(BaseModel):
    trade_id: str
    execution_mode: Literal["BACKTEST", "DEMO", "LIVE"]
    direction: Literal["BUY", "SELL"]
    entry_time_utc: datetime
    exit_time_utc: Optional[datetime] = None
    entry_price: float = Field(gt=0.0)
    stop_loss: float = Field(gt=0.0)
    take_profit: float = Field(gt=0.0)
    exit_price: Optional[float] = None
    pnl_r: Optional[float] = None
    spread_at_entry: int = Field(ge=0)

    @field_validator("entry_time_utc", "exit_time_utc", mode="after")
    @classmethod
    def validate_utc(cls, v: Optional[datetime]) -> Optional[datetime]:
        if v is None:
            return None
        return ensure_utc(v)
