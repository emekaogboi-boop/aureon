from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Sequence
from .indicators import Bar, StructureBias, compute_atr14, detect_confirmed_pivots, evaluate_structure_bias

STRATEGY_ID = "STRAT_02_BREAK_RETEST"

@dataclass(frozen=True)
class BreakRetestConfig:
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
    m15_breakout_atr_mult: float = 1.0
    m5_retest_band_atr_mult: float = 0.10
    m5_rejection_body_atr_mult: float = 0.50
    m5_sl_buffer_atr_mult: float = 0.10
    retest_expiry_m5_bars: int = 12

@dataclass
class PendingBreakout:
    direction: str
    level: float
    breakout_time_utc: datetime
    m5_bars_elapsed: int = 0
    retest_extreme: Optional[float] = None

@dataclass(frozen=True)
class BreakRetestSignal:
    strategy_id: str
    timestamp_utc: datetime
    direction: str
    entry_price: float
    stop_loss: float
    take_profit: float
    breakeven_trigger_price: float
    risk_per_trade_pct: float
    reward_risk_ratio: float
    breakout_level: float
    atr14_m5: float
    spread_at_signal: float

def is_in_trading_session(ts_utc: datetime, cfg: BreakRetestConfig) -> bool:
    if ts_utc.tzinfo is None:
        ts_utc = ts_utc.replace(tzinfo=timezone.utc)
    return ts_utc.weekday() < 5 and cfg.session_start_hour_utc <= ts_utc.hour < cfg.session_end_hour_utc

def generate_break_retest_signals(
    m5_bid: Sequence[Bar], m5_ask: Sequence[Bar], m15_bid: Sequence[Bar], h1_bid: Sequence[Bar],
    config: Optional[BreakRetestConfig] = None,
) -> List[BreakRetestSignal]:
    cfg = config or BreakRetestConfig()
    n_m5 = min(len(m5_bid), len(m5_ask))
    if n_m5 < 30 or len(m15_bid) < 20 or len(h1_bid) < 10:
        return []

    atr14_m5 = compute_atr14(m5_bid[:n_m5], period=14)
    atr14_m15 = compute_atr14(m15_bid, period=14)
    h1_biases = evaluate_structure_bias(h1_bid, cfg.pivot_left, cfg.pivot_right, require_neutral_transition=True)
    m15_pivots = detect_confirmed_pivots(m15_bid, cfg.pivot_left, cfg.pivot_right, as_of_index=len(m15_bid) - 1)
    h1_close_times = [b.timestamp_utc + timedelta(hours=1) for b in h1_bid]
    m15_close_times = [b.timestamp_utc + timedelta(minutes=15) for b in m15_bid]

    consumed: set[tuple[int, str]] = set()
    setup: Optional[PendingBreakout] = None
    last_m15_idx, trades_today, current_day, last_sig_time = -1, 0, None, None
    signals: List[BreakRetestSignal] = []
    h1_ptr, m15_ptr = -1, -1

    for i in range(n_m5):
        bar_bid, bar_ask = m5_bid[i], m5_ask[i]
        decision_time = (bar_bid.timestamp_utc + timedelta(minutes=5)).replace(tzinfo=timezone.utc)
        if current_day != decision_time.date():
            current_day, trades_today = decision_time.date(), 0

        while h1_ptr + 1 < len(h1_close_times) and h1_close_times[h1_ptr + 1] <= decision_time:
            h1_ptr += 1
        while m15_ptr + 1 < len(m15_close_times) and m15_close_times[m15_ptr + 1] <= decision_time:
            m15_ptr += 1
        if h1_ptr < 0 or m15_ptr < 14:
            continue

        bias = h1_biases[h1_ptr]
        if m15_ptr > last_m15_idx:
            last_m15_idx = m15_ptr
            m15_bar, m15_atr = m15_bid[m15_ptr], atr14_m15[m15_ptr]
            if m15_atr and m15_atr > 0.0:
                highs = [p for p in m15_pivots if p.kind == "HIGH" and p.confirmed_at_index < m15_ptr and (p.index, p.kind) not in consumed]
                lows = [p for p in m15_pivots if p.kind == "LOW" and p.confirmed_at_index < m15_ptr and (p.index, p.kind) not in consumed]
                if bias == StructureBias.BULLISH and m15_bar.is_bullish and m15_bar.body_size >= cfg.m15_breakout_atr_mult * m15_atr and highs:
                    piv = highs[-1]
                    if m15_bar.close > piv.price and m15_bar.open <= piv.price:
                        consumed.add((piv.index, piv.kind))
                        setup = PendingBreakout("LONG", piv.price, m15_close_times[m15_ptr])
                elif bias == StructureBias.BEARISH and m15_bar.is_bearish and m15_bar.body_size >= cfg.m15_breakout_atr_mult * m15_atr and lows:
                    piv = lows[-1]
                    if m15_bar.close < piv.price and m15_bar.open >= piv.price:
                        consumed.add((piv.index, piv.kind))
                        setup = PendingBreakout("SHORT", piv.price, m15_close_times[m15_ptr])

        if setup is None:
            continue
        if (setup.direction == "LONG" and bias != StructureBias.BULLISH) or (setup.direction == "SHORT" and bias != StructureBias.BEARISH):
            setup = None
            continue
        if decision_time <= setup.breakout_time_utc:
            continue

        setup.m5_bars_elapsed += 1
        m5_atr = atr14_m5[i]
        if setup.m5_bars_elapsed > cfg.retest_expiry_m5_bars or not m5_atr or m5_atr <= 0.0:
            if setup.m5_bars_elapsed > cfg.retest_expiry_m5_bars:
                setup = None
            continue

        band, sl_buf, min_body = cfg.m5_retest_band_atr_mult * m5_atr, cfg.m5_sl_buffer_atr_mult * m5_atr, cfg.m5_rejection_body_atr_mult * m5_atr
        spread = max(0.0, bar_ask.close - bar_bid.close)
        cooldown_ok = last_sig_time is None or (decision_time - last_sig_time) >= timedelta(minutes=cfg.cooldown_minutes)
        can_trade = is_in_trading_session(decision_time, cfg) and trades_today < cfg.max_trades_per_day and spread <= cfg.max_spread_price and cooldown_ok

        if setup.direction == "LONG":
            if bar_bid.low <= setup.level + band:
                setup.retest_extreme = bar_bid.low if setup.retest_extreme is None else min(setup.retest_extreme, bar_bid.low)
            if can_trade and setup.retest_extreme is not None and bar_bid.is_bullish and bar_bid.close > setup.level and bar_bid.body_size >= min_body:
                entry, sl = bar_ask.close, setup.retest_extreme - sl_buf
                risk = entry - sl
                if risk > 0.0:
                    signals.append(BreakRetestSignal(cfg.strategy_id, decision_time, "LONG", round(entry, 3), round(sl, 3), round(entry + cfg.reward_risk_ratio * risk, 3), round(entry + cfg.breakeven_trigger_r * risk, 3), cfg.risk_per_trade_pct, cfg.reward_risk_ratio, round(setup.level, 3), round(m5_atr, 4), round(spread, 3)))
                    trades_today += 1
                    last_sig_time, setup = decision_time, None
        else:
            if bar_ask.high >= setup.level - band:
                setup.retest_extreme = bar_ask.high if setup.retest_extreme is None else max(setup.retest_extreme, bar_ask.high)
            if can_trade and setup.retest_extreme is not None and bar_bid.is_bearish and bar_bid.close < setup.level and bar_bid.body_size >= min_body:
                entry, sl = bar_bid.close, setup.retest_extreme + sl_buf
                risk = sl - entry
                if risk > 0.0:
                    signals.append(BreakRetestSignal(cfg.strategy_id, decision_time, "SHORT", round(entry, 3), round(sl, 3), round(entry - cfg.reward_risk_ratio * risk, 3), round(entry - cfg.breakeven_trigger_r * risk, 3), cfg.risk_per_trade_pct, cfg.reward_risk_ratio, round(setup.level, 3), round(m5_atr, 4), round(spread, 3)))
                    trades_today += 1
                    last_sig_time, setup = decision_time, None

    return signals
