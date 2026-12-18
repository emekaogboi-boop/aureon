from datetime import datetime, timezone
from typing import List, Dict, Any, Optional, Tuple
import math

from shared.schemas.events import Candle, PriceSide, FairValueGap, FVGState, AutopsyEvent, TradeRecord
from shared.strategy_config.config_loader import load_config, StrategyConfig


def calculate_atr(candles: List[Candle], period: int = 14) -> float:
    """
    Calculates Average True Range (ATR) over the given period using closed candles.
    Zero look-ahead bias: strictly uses historical bars.
    """
    if not candles or len(candles) < 2:
        return 1.0
    
    tr_list = []
    for i in range(1, len(candles)):
        current = candles[i]
        prev = candles[i - 1]
        hl = current.high - current.low
        hc = abs(current.high - prev.close)
        lc = abs(current.low - prev.close)
        tr = max(hl, hc, lc)
        tr_list.append(tr)
    
    if not tr_list:
        return 1.0
    
    recent_tr = tr_list[-period:] if len(tr_list) >= period else tr_list
    return sum(recent_tr) / len(recent_tr)

def detect_swing_points(candles: List[Candle], swing_left: int = 2, swing_right: int = 2) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Fractal swing high and low detector.
    A swing point at index `i - swing_right` is confirmed only after `swing_right` closed bars complete.
    Guarantees zero look-ahead bias: never evaluates unclosed bar (bar[0]).
    Returns lists of confirmed swing highs and swing lows.
    """
    swing_highs = []
    swing_lows = []
    
    n = len(candles)
    if n < (swing_left + swing_right + 1):
        return swing_highs, swing_lows
        
    for i in range(swing_left, n - swing_right):
        is_high = True
        is_low = True
        current_high = candles[i].high
        current_low = candles[i].low
        
        for l in range(1, swing_left + 1):
            if candles[i - l].high >= current_high:
                is_high = False
            if candles[i - l].low <= current_low:
                is_low = False
                
        for r in range(1, swing_right + 1):
            if candles[i + r].high >= current_high:
                is_high = False
            if candles[i + r].low <= current_low:
                is_low = False
                
        if is_high:
            swing_highs.append({
                "index": i,
                "timestamp_utc": candles[i].timestamp_utc,
                "price": current_high
            })
        if is_low:
            swing_lows.append({
                "index": i,
                "timestamp_utc": candles[i].timestamp_utc,
                "price": current_low
            })
            
    return swing_highs, swing_lows


def determine_m15_bias(m15_candles: List[Candle], swing_left: int = 2, swing_right: int = 2) -> str:
    """
    M15 Directional Bias engine (BULLISH, BEARISH, NEUTRAL) from closed M15 swing sequences.
    """
    if len(m15_candles) < 10:
        return "NEUTRAL"
        
    swing_highs, swing_lows = detect_swing_points(m15_candles, swing_left, swing_right)
    if not swing_highs or not swing_lows:
        return "NEUTRAL"
        
    swing_highs.sort(key=lambda x: x["index"])
    swing_lows.sort(key=lambda x: x["index"])
    
    last_high = swing_highs[-1]["price"]
    prev_high = swing_highs[-2]["price"] if len(swing_highs) >= 2 else last_high
    
    last_low = swing_lows[-1]["price"]
    prev_low = swing_lows[-2]["price"] if len(swing_lows) >= 2 else last_low
    
    if last_high > prev_high and last_low > prev_low:
        return "BULLISH"
    elif last_high < prev_high and last_low < prev_low:
        return "BEARISH"
    
    latest_close = m15_candles[-1].close
    if latest_close > last_high:
        return "BULLISH"
    elif latest_close < last_low:
        return "BEARISH"
        
    return "NEUTRAL"


def detect_liquidity_sweep(candles: List[Candle], swing_highs: List[Dict[str, Any]], swing_lows: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    LiquiditySweep detector: wick pierces a prior confirmed swing high/low and closes back inside the range.
    """
    if not candles or (not swing_highs and not swing_lows):
        return None
        
    latest = candles[-1]
    
    for sh in swing_highs:
        if sh["index"] < len(candles) - 1:
            if latest.high > sh["price"] and latest.close < sh["price"]:
                return {
                    "type": "BEARISH_SWEEP",
                    "level": sh["price"],
                    "timestamp_utc": latest.timestamp_utc,
                    "index": len(candles) - 1
                }
                
    for sl in swing_lows:
        if sl["index"] < len(candles) - 1:
            if latest.low < sl["price"] and latest.close > sl["price"]:
                return {
                    "type": "BULLISH_SWEEP",
                    "level": sl["price"],
                    "timestamp_utc": latest.timestamp_utc,
                    "index": len(candles) - 1
                }
                
    return None


def detect_choch_and_displacement(candles: List[Candle], sweep: Optional[Dict[str, Any]], atr_val: float, displacement_mult: float = 1.5) -> Optional[Dict[str, Any]]:
    """
    CHoCH & Displacement detector.
    """
    if not sweep or len(candles) < 3:
        return None
        
    latest = candles[-1]
    body_size = abs(latest.close - latest.open)
    total_range = latest.high - latest.low
    if total_range == 0:
        return None
        
    is_displacement = body_size >= (displacement_mult * atr_val)
    
    if sweep["type"] == "BULLISH_SWEEP" and latest.close > latest.open and is_displacement:
        return {
            "type": "BULLISH_CHOCH",
            "timestamp_utc": latest.timestamp_utc,
            "price": latest.close
        }
    elif sweep["type"] == "BEARISH_SWEEP" and latest.close < latest.open and is_displacement:
        return {
            "type": "BEARISH_CHOCH",
            "timestamp_utc": latest.timestamp_utc,
            "price": latest.close
        }
        
    return None

