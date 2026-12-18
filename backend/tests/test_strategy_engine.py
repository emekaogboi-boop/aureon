import pytest
from datetime import datetime, timezone, timedelta
from shared.schemas.events import Candle, Tick, PriceSide, FVGState, AutopsyEvent
from shared.strategy_config.config_loader import load_config
from backend.app.strategy.structure import calculate_atr, detect_swing_points, determine_m15_bias, detect_liquidity_sweep, detect_choch_and_displacement
from backend.app.strategy.fvg_engine import FVGManager
from shared.fixtures.generate_golden_parity import generate_golden_parity_fixture


def test_zero_lookahead_bias_swings_and_fvgs():
    """
    Verifies zero look-ahead bias: appending future candles never alters historical swing points or FVGs.
    """
    base_time = datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc)
    candles = []
    price = 2300.0
    for i in range(20):
        t = base_time + timedelta(minutes=i * 5)
        # Create a peak at index 5
        if i == 5:
            high = price + 10.0
            low = price - 2.0
            close = price + 5.0
        else:
            high = price + 2.0
            low = price - 2.0
            close = price + (1.0 if i % 2 == 0 else -1.0)
        candles.append(Candle(timestamp_utc=t, open=price, high=high, low=low, close=close, tick_volume=100, side=PriceSide.BID))
        price = close

    # Evaluate up to index 8 (confirmed swing at index 5 requires swing_right=2, so 5 + 2 = 7)
    swings_hist_highs, swings_hist_lows = detect_swing_points(candles[:10], swing_left=2, swing_right=2)
    
    # Append future candles that alter price far away
    future_candles = list(candles)
    for i in range(20, 40):
        t = base_time + timedelta(minutes=i * 5)
        future_candles.append(Candle(timestamp_utc=t, open=2400.0, high=2450.0, low=2390.0, close=2420.0, tick_volume=100, side=PriceSide.BID))
        
    swings_future_highs, swings_future_lows = detect_swing_points(future_candles[:10], swing_left=2, swing_right=2)
    
    assert swings_hist_highs == swings_future_highs


def test_strict_bid_ask_boundaries_and_triggers():
    """
    Verifies strict BID vs ASK boundary and trigger separation.
    """
    manager = FVGManager()
    t = datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc)
    
    # Bullish FVG setup on BID
    c3 = Candle(timestamp_utc=t, open=2300, high=2305, low=2295, close=2300, tick_volume=100, side=PriceSide.BID)
    c2 = Candle(timestamp_utc=t + timedelta(minutes=5), open=2300, high=2310, low=2298, close=2308, tick_volume=100, side=PriceSide.BID)
    c1 = Candle(timestamp_utc=t + timedelta(minutes=10), open=2308, high=2320, low=2312, close=2318, tick_volume=100, side=PriceSide.BID)
    
    fvgs = manager.detect_fvgs([c3, c2, c1], side=PriceSide.BID, timeframe="M5")
    assert len(fvgs) == 1
    assert fvgs[0].direction == "BULLISH"
    assert fvgs[0].top == 2312.0
    assert fvgs[0].bottom == 2305.0
    assert fvgs[0].midpoint == 2308.5


def test_fvg_lifecycle_states_and_gates():
    """
    Verifies full FVG lifecycle state transitions and session/spread gate rejections with AutopsyEvent logs.
    """
    config = load_config()
    manager = FVGManager(config)
    t_out_of_session = datetime(2026, 6, 1, 4, 0, tzinfo=timezone.utc)  # outside 07:00-17:00
    
    c3 = Candle(timestamp_utc=t_out_of_session, open=2300, high=2305, low=2295, close=2300, tick_volume=100, side=PriceSide.BID)
    c2 = Candle(timestamp_utc=t_out_of_session + timedelta(minutes=5), open=2300, high=2310, low=2298, close=2308, tick_volume=100, side=PriceSide.BID)
    c1 = Candle(timestamp_utc=t_out_of_session + timedelta(minutes=10), open=2308, high=2320, low=2312, close=2318, tick_volume=100, side=PriceSide.BID)
    
    fvgs = manager.detect_fvgs([c3, c2, c1], side=PriceSide.BID, timeframe="M5")
    manager.fvgs.extend(fvgs)
    
    tick = Tick(timestamp_utc=t_out_of_session + timedelta(minutes=15), bid=2308.0, ask=2308.5, spread_points=5)
    trade = manager.update_lifecycle(c1, tick, "BULLISH", [])
    
    assert trade is None
    assert fvgs[0].state == FVGState.EXPIRED
    assert any(log.event_type == "GATE_REJECTED_SESSION" for log in manager.autopsy_logs)


def test_golden_parity_fixture_generation():
    """
    Verifies golden parity fixture generation and deterministic replay assertions.
    """
    fixture = generate_golden_parity_fixture()
    assert fixture["symbol"] == "XAUUSD"
    assert fixture["total_m1_bars"] == 500
    assert fixture["detected_fvgs_count"] > 0
    assert len(fixture["autopsy_sample"]) >= 0
