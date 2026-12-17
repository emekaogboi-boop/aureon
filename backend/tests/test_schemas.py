import pytest
from datetime import datetime, timezone, timedelta
from shared.schemas.events import (
    Candle,
    Tick,
    FairValueGap,
    AutopsyEvent,
    TradeRecord,
    PriceSide,
    FVGState,
)


def test_naive_datetime_rejection():
    naive_dt = datetime(2026, 6, 1, 12, 0, 0)

    with pytest.raises(ValueError, match="timezone-aware"):
        Candle(
            timestamp_utc=naive_dt,
            open=2300.0,
            high=2305.0,
            low=2298.0,
            close=2302.0,
            tick_volume=150,
        )

    with pytest.raises(ValueError, match="timezone-aware"):
        Tick(
            timestamp_utc=naive_dt,
            bid=2300.10,
            ask=2300.30,
            spread_points=20,
        )

    with pytest.raises(ValueError, match="timezone-aware"):
        FairValueGap(
            direction="BULLISH",
            top=2310.0,
            bottom=2305.0,
            midpoint=2307.5,
            created_at_utc=naive_dt,
        )

    with pytest.raises(ValueError, match="timezone-aware"):
        AutopsyEvent(
            event_id="evt_001",
            timestamp_utc=naive_dt,
            event_type="FVG_TOUCH",
            spread_points=15,
            m15_bias="BULLISH",
            reason="Tested zone",
        )

    with pytest.raises(ValueError, match="timezone-aware"):
        TradeRecord(
            trade_id="trd_001",
            execution_mode="DEMO",
            direction="BUY",
            entry_time_utc=naive_dt,
            entry_price=2300.0,
            stop_loss=2290.0,
            take_profit=2320.0,
            spread_at_entry=20,
        )


def test_utc_datetime_acceptance():
    utc_dt = datetime.now(timezone.utc)

    candle = Candle(
        timestamp_utc=utc_dt,
        open=2300.0,
        high=2305.0,
        low=2298.0,
        close=2302.0,
        tick_volume=150,
    )
    assert candle.timestamp_utc.tzinfo is not None

    tick = Tick(
        timestamp_utc=utc_dt,
        bid=2300.10,
        ask=2300.30,
        spread_points=20,
    )
    assert tick.bid <= tick.ask


def test_fvg_boundary_and_midpoint_math():
    utc_dt = datetime.now(timezone.utc)

    # Valid FVG
    fvg = FairValueGap(
        direction="BULLISH",
        top=2310.0,
        bottom=2300.0,
        midpoint=2305.0,
        created_at_utc=utc_dt,
        state=FVGState.ACTIVE,
    )
    assert fvg.midpoint == 2305.0

    # Invalid top <= bottom
    with pytest.raises(ValueError, match="must be strictly greater"):
        FairValueGap(
            direction="BULLISH",
            top=2300.0,
            bottom=2300.0,
            midpoint=2300.0,
            created_at_utc=utc_dt,
        )

    # Invalid midpoint math
    with pytest.raises(ValueError, match="does not match expected midpoint"):
        FairValueGap(
            direction="BULLISH",
            top=2310.0,
            bottom=2300.0,
            midpoint=2309.0,
            created_at_utc=utc_dt,
        )


def test_spread_gate_and_tick_validation():
    utc_dt = datetime.now(timezone.utc)

    # Ask < Bid violation
    with pytest.raises(ValueError, match="Ask.*cannot be less than Bid"):
        Tick(
            timestamp_utc=utc_dt,
            bid=2305.0,
            ask=2304.0,
            spread_points=10,
        )
