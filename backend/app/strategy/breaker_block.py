from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Sequence
from .indicators import Bar, StructureBias, compute_atr14, detect_confirmed_pivots, evaluate_structure_bias

STRATEGY_ID = "STRAT_03_BREAKER_BLOCK"

@dataclass(frozen=True)
class BreakerBlockConfig:
    strategy_id: str = STRATEGY_ID
    risk_per_trade_pct: float = 0.0020
    reward_risk_ratio: float = 2.0
    breakeven_trigger_r: float = 1.0
    max_spread_price: float = 0.300
    max_trades_per_day: int = 2
    cooldown_minutes: int = 30
    session_start_hour_utc: int = 7
    session_end_hour_utc: int = 17
    pivot_left: int = 2
    pivot_right: int = 2
    ob_lookback_bars: int = 5
    breaker_ttl_h1_bars: int = 48
    m15_reaction_body_atr_mult: float = 0.50
    m15_retest_expiry_bars: int = 12
    m5_sl_buffer_atr_mult: float = 0.10

@dataclass
class OrderBlockCandidate:
    kind: str
    low: float
    high: float
    midpoint: float
    created_h1_idx: int

@dataclass
class ActiveBreaker:
    direction: str
    low: float
    high: float
    midpoint: float
    converted_time_utc: datetime
    h1_bars_elapsed: int = 0
    m15_reacted: bool = False
    m15_bars_since_conversion: int = 0

@dataclass(frozen=True)
class BreakerBlockSignal:
    strategy_id: str
    timestamp_utc: datetime
    direction: str
    entry_price: float
    stop_loss: float
    take_profit: float
    breakeven_trigger_price: float
    risk_per_trade_pct: float
    reward_risk_ratio: float
    breaker_low: float
    breaker_high: float
    atr14_m5: float
    spread_at_signal: float

def is_in_trading_session(ts_utc: datetime, cfg: BreakerBlockConfig) -> bool:
    if ts_utc.tzinfo is None:
        ts_utc = ts_utc.replace(tzinfo=timezone.utc)
    return ts_utc.weekday() < 5 and cfg.session_start_hour_utc <= ts_utc.hour < cfg.session_end_hour_utc

def generate_breaker_block_signals(
    m5_bid: Sequence[Bar], m5_ask: Sequence[Bar], m15_bid: Sequence[Bar], h1_bid: Sequence[Bar], h4_bid: Sequence[Bar],
    config: Optional[BreakerBlockConfig] = None,
) -> List[BreakerBlockSignal]:
    cfg = config or BreakerBlockConfig()
    n_m5 = min(len(m5_bid), len(m5_ask))
    if n_m5 < 30 or len(m15_bid) < 20 or len(h1_bid) < 15 or len(h4_bid) < 10:
        return []

    atr14_m5 = compute_atr14(m5_bid[:n_m5], period=14)
    atr14_m15 = compute_atr14(m15_bid, period=14)
    h4_biases = evaluate_structure_bias(h4_bid, cfg.pivot_left, cfg.pivot_right, require_neutral_transition=True)
    h1_pivots = detect_confirmed_pivots(h1_bid, cfg.pivot_left, cfg.pivot_right, as_of_index=len(h1_bid) - 1)
    h4_close = [b.timestamp_utc + timedelta(hours=4) for b in h4_bid]
    h1_close = [b.timestamp_utc + timedelta(hours=1) for b in h1_bid]
    m15_close = [b.timestamp_utc + timedelta(minutes=15) for b in m15_bid]

    consumed: set[tuple[int, str]] = set()
    obs: List[OrderBlockCandidate] = []
    brk: Optional[ActiveBreaker] = None
    last_h1, last_m15, trades_day, cur_day, last_sig = -1, -1, 0, None, None
    signals: List[BreakerBlockSignal] = []
    h4_i, h1_i, m15_i = -1, -1, -1

    for i in range(n_m5):
        b_bid, b_ask = m5_bid[i], m5_ask[i]
        now = (b_bid.timestamp_utc + timedelta(minutes=5)).replace(tzinfo=timezone.utc)
        if cur_day != now.date():
            cur_day, trades_day = now.date(), 0

        while h4_i + 1 < len(h4_close) and h4_close[h4_i + 1] <= now: h4_i += 1
        while h1_i + 1 < len(h1_close) and h1_close[h1_i + 1] <= now: h1_i += 1
        while m15_i + 1 < len(m15_close) and m15_close[m15_i + 1] <= now: m15_i += 1
        if h4_i < 0 or h1_i < 6 or m15_i < 14: continue

        bias = h4_biases[h4_i]
        if h1_i > last_h1:
            last_h1 = h1_i
            h1_bar = h1_bid[h1_i]
            if brk is not None:
                brk.h1_bars_elapsed += 1
                if brk.h1_bars_elapsed > cfg.breaker_ttl_h1_bars: brk = None

            kept_obs: List[OrderBlockCandidate] = []
            for ob in obs:
                if h1_i - ob.created_h1_idx > cfg.breaker_ttl_h1_bars: continue
                if ob.kind == "BEARISH_OB" and h1_bar.close > ob.high:
                    if bias == StructureBias.BULLISH: brk = ActiveBreaker("LONG", ob.low, ob.high, ob.midpoint, h1_close[h1_i])
                elif ob.kind == "BULLISH_OB" and h1_bar.close < ob.low:
                    if bias == StructureBias.BEARISH: brk = ActiveBreaker("SHORT", ob.low, ob.high, ob.midpoint, h1_close[h1_i])
                else:
                    kept_obs.append(ob)
            obs = kept_obs

            highs = [p for p in h1_pivots if p.kind == "HIGH" and p.confirmed_at_index < h1_i and (p.index, p.kind) not in consumed]
            lows = [p for p in h1_pivots if p.kind == "LOW" and p.confirmed_at_index < h1_i and (p.index, p.kind) not in consumed]
            if highs and h1_bar.close > highs[-1].price:
                consumed.add((highs[-1].index, "HIGH"))
                for k in range(h1_i - 1, max(-1, h1_i - 1 - cfg.ob_lookback_bars), -1):
                    if h1_bid[k].is_bearish:
                        obs.append(OrderBlockCandidate("BULLISH_OB", h1_bid[k].low, h1_bid[k].high, 0.5 * (h1_bid[k].low + h1_bid[k].high), h1_i))
                        break
            elif lows and h1_bar.close < lows[-1].price:
                consumed.add((lows[-1].index, "LOW"))
                for k in range(h1_i - 1, max(-1, h1_i - 1 - cfg.ob_lookback_bars), -1):
                    if h1_bid[k].is_bullish:
                        obs.append(OrderBlockCandidate("BEARISH_OB", h1_bid[k].low, h1_bid[k].high, 0.5 * (h1_bid[k].low + h1_bid[k].high), h1_i))
                        break

        if brk is None: continue
        if (brk.direction == "LONG" and bias != StructureBias.BULLISH) or (brk.direction == "SHORT" and bias != StructureBias.BEARISH):
            brk = None
            continue

        if m15_i > last_m15 and m15_close[m15_i] > brk.converted_time_utc:
            last_m15 = m15_i
            brk.m15_bars_since_conversion += 1
            if brk.m15_bars_since_conversion > cfg.m15_retest_expiry_bars and not brk.m15_reacted:
                brk = None
                continue
            m15_bar, m15_atr = m15_bid[m15_i], atr14_m15[m15_i]
            if m15_atr and m15_atr > 0.0 and not brk.m15_reacted:
                if m15_bar.low <= brk.high and m15_bar.high >= brk.low and m15_bar.body_size >= cfg.m15_reaction_body_atr_mult * m15_atr:
                    if (brk.direction == "LONG" and m15_bar.is_bullish and m15_bar.close > brk.midpoint) or (brk.direction == "SHORT" and m15_bar.is_bearish and m15_bar.close < brk.midpoint):
                        brk.m15_reacted = True

        m5_atr = atr14_m5[i]
        if brk is None or not brk.m15_reacted or now <= brk.converted_time_utc or not m5_atr or m5_atr <= 0.0: continue

        sl_buf = cfg.m5_sl_buffer_atr_mult * m5_atr
        spread = max(0.0, b_ask.close - b_bid.close)
        can_trade = is_in_trading_session(now, cfg) and trades_day < cfg.max_trades_per_day and spread <= cfg.max_spread_price and (last_sig is None or (now - last_sig) >= timedelta(minutes=cfg.cooldown_minutes))

        if can_trade and brk.direction == "LONG" and b_bid.is_bullish and b_bid.close > brk.midpoint:
            entry, sl = b_ask.close, brk.low - sl_buf
            risk = entry - sl
            if risk > 0.0:
                signals.append(BreakerBlockSignal(cfg.strategy_id, now, "LONG", round(entry, 3), round(sl, 3), round(entry + cfg.reward_risk_ratio * risk, 3), round(entry + cfg.breakeven_trigger_r * risk, 3), cfg.risk_per_trade_pct, cfg.reward_risk_ratio, round(brk.low, 3), round(brk.high, 3), round(m5_atr, 4), round(spread, 3)))
                trades_day += 1
                last_sig, brk = now, None
        elif can_trade and brk.direction == "SHORT" and b_bid.is_bearish and b_bid.close < brk.midpoint:
            entry, sl = b_bid.close, brk.high + sl_buf
            risk = sl - entry
            if risk > 0.0:
                signals.append(BreakerBlockSignal(cfg.strategy_id, now, "SHORT", round(entry, 3), round(sl, 3), round(entry - cfg.reward_risk_ratio * risk, 3), round(entry - cfg.breakeven_trigger_r * risk, 3), cfg.risk_per_trade_pct, cfg.reward_risk_ratio, round(brk.low, 3), round(brk.high, 3), round(m5_atr, 4), round(spread, 3)))
                trades_day += 1
                last_sig, brk = now, None

    return signals
