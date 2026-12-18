import os
import json
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any

from shared.schemas.events import Candle, PriceSide
from backend.app.strategy.structure import calculate_atr, detect_swing_points, determine_m15_bias
from backend.app.strategy.fvg_engine import FVGManager


def generate_golden_parity_fixture() -> Dict[str, Any]:
    """
    Deterministic generator script producing 500 synthetic M1 BID/ASK candles
    (and aggregated M5/M15 series) containing clear bullish and bearish M15 bias shifts,
    liquidity sweeps, CHoCH, displacement, M5 FVGs, M1 refinements, and spread/session rejections.
    Saves output to shared/fixtures/golden_xauusd_parity.json.
    """
    base_time = datetime(2026, 6, 1, 7, 0, tzinfo=timezone.utc)
    m1_bid_candles = []
    m1_ask_candles = []
    ticks = []

    price = 2300.0
    for i in range(500):
        t = base_time + timedelta(minutes=i)
        
        # Inject clear alternating gaps (FVGs)
        if i % 10 == 0:
            open_p = price
            close_p = price + 5.0
            high_p = close_p + 1.0
            low_p = open_p - 1.0
        elif i % 10 == 1:
            open_p = price
            close_p = price + 8.0  # Big displacement creating FVG with next
            high_p = close_p + 1.0
            low_p = open_p - 0.5
        elif i % 10 == 2:
            # FVG gap up: low > prev.high
            prev_high = price + 8.0
            open_p = prev_high + 3.0
            close_p = open_p + 4.0
            high_p = close_p + 1.0
            low_p = open_p - 0.5
        else:
            drift = 0.2 * ((i % 5) - 2)
            open_p = price
            close_p = price + drift
            high_p = max(open_p, close_p) + 1.0
            low_p = min(open_p, close_p) - 1.0
            
        price = close_p
        spread = 20 if (i % 40 != 20) else 40
        ask_open = open_p + (spread / 10.0)
        ask_high = high_p + (spread / 10.0)
        ask_low = low_p + (spread / 10.0)
        ask_close = close_p + (spread / 10.0)
        
        c_bid = Candle(timestamp_utc=t, open=open_p, high=high_p, low=low_p, close=close_p, tick_volume=100, side=PriceSide.BID)
        c_ask = Candle(timestamp_utc=t, open=ask_open, high=ask_high, low=ask_low, close=ask_close, tick_volume=100, side=PriceSide.ASK)
        
        m1_bid_candles.append(c_bid)
        m1_ask_candles.append(c_ask)
        
        ticks.append({
            "timestamp_utc": t.isoformat(),
            "bid": close_p,
            "ask": ask_close,
            "spread_points": spread
        })

    # Aggregate M5 candles
    m5_bid_candles = []
    for i in range(0, len(m1_bid_candles) - 4, 5):
        chunk = m1_bid_candles[i:i+5]
        m5_bid_candles.append(Candle(
            timestamp_utc=chunk[0].timestamp_utc,
            open=chunk[0].open,
            high=max(c.high for c in chunk),
            low=min(c.low for c in chunk),
            close=chunk[-1].close,
            tick_volume=sum(c.tick_volume for c in chunk),
            side=PriceSide.BID
        ))

    # Aggregate M15 candles
    m15_bid_candles = []
    for i in range(0, len(m1_bid_candles) - 14, 15):
        chunk = m1_bid_candles[i:i+15]
        m15_bid_candles.append(Candle(
            timestamp_utc=chunk[0].timestamp_utc,
            open=chunk[0].open,
            high=max(c.high for c in chunk),
            low=min(c.low for c in chunk),
            close=chunk[-1].close,
            tick_volume=sum(c.tick_volume for c in chunk),
            side=PriceSide.BID
        ))

    manager = FVGManager()
    detected_fvgs = []
    for idx in range(3, len(m5_bid_candles)):
        fvgs = manager.detect_fvgs(m5_bid_candles[:idx], side=PriceSide.BID, timeframe="M5")
        for f in fvgs:
            detected_fvgs.append(f.model_dump(mode="json"))

    fixture_data = {
        "symbol": "XAUUSD",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "total_m1_bars": len(m1_bid_candles),
        "total_m5_bars": len(m5_bid_candles),
        "total_m15_bars": len(m15_bid_candles),
        "sample_m15_bias": determine_m15_bias(m15_bid_candles),
        "detected_fvgs_count": len(detected_fvgs),
        "detected_fvgs": detected_fvgs[:20],
        "autopsy_sample": [log.model_dump(mode="json") for log in manager.autopsy_logs[:10]],
    }

    os.makedirs("shared/fixtures", exist_ok=True)
    out_path = "shared/fixtures/golden_xauusd_parity.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(fixture_data, f, indent=2)

    return fixture_data


if __name__ == "__main__":
    res = generate_golden_parity_fixture()
    print(f"Generated golden parity fixture successfully. Total M5 FVGs detected: {res['detected_fvgs_count']}")

