from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal, Optional, Sequence
import polars as pl

from backend.app.backtester.engine import (
    AutopsyEvent, BacktestEngine, BacktestResult, ClosedTrade, EquitySnapshot, Position, SESSION_END, SESSION_START
)
from backend.app.strategy.break_retest import BreakRetestConfig, generate_break_retest_signals
from backend.app.strategy.breaker_block import BreakerBlockConfig, generate_breaker_block_signals
from backend.app.strategy.indicators import Bar, resample_closed_bars
from shared.strategy_config.config_loader import StrategyConfig

StrategyId = Literal[
    "STRAT_01_LIQUIDITY_CHOCH_FVG",
    "STRAT_02_BREAK_RETEST",
    "STRAT_03_BREAKER_BLOCK",
    "PORTFOLIO_ALL",
]

PRIORITY_ORDER = {
    "STRAT_01_LIQUIDITY_CHOCH_FVG": 1,
    "STRAT_02_BREAK_RETEST": 2,
    "STRAT_03_BREAKER_BLOCK": 3,
}

def _df_to_bars(df: pl.DataFrame) -> list[Bar]:
    return [
        Bar(
            timestamp_utc=r["timestamp_utc"] if r["timestamp_utc"].tzinfo else r["timestamp_utc"].replace(tzinfo=timezone.utc),
            open=float(r["open"]),
            high=float(r["high"]),
            low=float(r["low"]),
            close=float(r["close"]),
            tick_volume=float(r.get("tick_volume", 0.0)),
        )
        for r in df.iter_rows(named=True)
    ]

def run_strategy_backtest(
    strategy_id: StrategyId,
    bid_m1: pl.DataFrame, ask_m1: pl.DataFrame,
    bid_m5: pl.DataFrame, ask_m5: pl.DataFrame,
    bid_m15: pl.DataFrame, ask_m15: pl.DataFrame,
    config: StrategyConfig,
    initial_equity: Decimal = Decimal("100000"),
    start: Optional[datetime] = None,
    end: Optional[datetime] = None,
) -> BacktestResult:
    if strategy_id == "STRAT_01_LIQUIDITY_CHOCH_FVG":
        engine = BacktestEngine(bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15, config=config, initial_equity=initial_equity)
        return engine.run(start=start, end=end)

    start_dt = start or bid_m1["timestamp_utc"][0]
    end_dt = end or bid_m1["timestamp_utc"][-1]
    m5_bid_bars = _df_to_bars(bid_m5.filter((bid_m5["timestamp_utc"] >= start_dt) & (bid_m5["timestamp_utc"] <= end_dt)))
    m5_ask_bars = _df_to_bars(ask_m5.filter((ask_m5["timestamp_utc"] >= start_dt) & (ask_m5["timestamp_utc"] <= end_dt)))
    m15_bid_bars = _df_to_bars(bid_m15.filter((bid_m15["timestamp_utc"] >= start_dt) & (bid_m15["timestamp_utc"] <= end_dt)))
    h1_bid_bars = resample_closed_bars(m15_bid_bars, 60)
    h4_bid_bars = resample_closed_bars(m15_bid_bars, 240)

    candidates: list[dict] = []
    if strategy_id == "PORTFOLIO_ALL":
        s1_res = BacktestEngine(bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15, config=config, initial_equity=initial_equity).run(start=start_dt, end=end_dt)
        for tr in s1_res.trades:
            candidates.append({
                "strategy_id": "STRAT_01_LIQUIDITY_CHOCH_FVG", "timestamp_utc": tr.entry_time,
                "direction": tr.direction, "entry_price": tr.entry_price, "stop_loss": tr.stop_loss if hasattr(tr, "stop_loss") else (tr.entry_price - tr.risk_amount / tr.position_size if tr.direction == "long" else tr.entry_price + tr.risk_amount / tr.position_size),
                "take_profit": tr.exit_price if tr.exit_reason == "tp" else (tr.entry_price + Decimal("2") * (tr.risk_amount / tr.position_size) if tr.direction == "long" else tr.entry_price - Decimal("2") * (tr.risk_amount / tr.position_size)),
                "be_trigger": None, "risk_pct": Decimal(str(config.risk_per_trade_pct / 100.0)), "spread": tr.spread_at_entry,
            })

    if strategy_id in ("STRAT_02_BREAK_RETEST", "PORTFOLIO_ALL"):
        for sig in generate_break_retest_signals(m5_bid_bars, m5_ask_bars, m15_bid_bars, h1_bid_bars, BreakRetestConfig()):
            candidates.append({
                "strategy_id": sig.strategy_id, "timestamp_utc": sig.timestamp_utc,
                "direction": "long" if sig.direction == "LONG" else "short",
                "entry_price": Decimal(str(sig.entry_price)), "stop_loss": Decimal(str(sig.stop_loss)),
                "take_profit": Decimal(str(sig.take_profit)), "be_trigger": Decimal(str(sig.breakeven_trigger_price)),
                "risk_pct": Decimal(str(sig.risk_per_trade_pct)), "spread": Decimal(str(sig.spread_at_signal)),
            })

    if strategy_id in ("STRAT_03_BREAKER_BLOCK", "PORTFOLIO_ALL"):
        for sig in generate_breaker_block_signals(m5_bid_bars, m5_ask_bars, m15_bid_bars, h1_bid_bars, h4_bid_bars, BreakerBlockConfig()):
            candidates.append({
                "strategy_id": sig.strategy_id, "timestamp_utc": sig.timestamp_utc,
                "direction": "long" if sig.direction == "LONG" else "short",
                "entry_price": Decimal(str(sig.entry_price)), "stop_loss": Decimal(str(sig.stop_loss)),
                "take_profit": Decimal(str(sig.take_profit)), "be_trigger": Decimal(str(sig.breakeven_trigger_price)),
                "risk_pct": Decimal(str(sig.risk_per_trade_pct)), "spread": Decimal(str(sig.spread_at_signal)),
            })

    candidates.sort(key=lambda c: (c["timestamp_utc"], PRIORITY_ORDER[c["strategy_id"]]))
    sig_by_time: dict[datetime, dict] = {}
    for c in candidates:
        sig_by_time.setdefault(c["timestamp_utc"], c)

    m5_mask = (bid_m5["timestamp_utc"] >= start_dt) & (bid_m5["timestamp_utc"] <= end_dt)
    b_m5_rows = list(bid_m5.filter(m5_mask).iter_rows(named=True))
    a_m5_rows = list(ask_m5.filter(m5_mask).iter_rows(named=True))

    equity, peak, dd, daily_pnl, cur_day = initial_equity, initial_equity, Decimal("0"), Decimal("0"), None
    open_pos: Optional[dict] = None
    trades: list[ClosedTrade] = []
    curve: list[EquitySnapshot] = []
    autopsy: list[AutopsyEvent] = []

    for b_row, a_row in zip(b_m5_rows, a_m5_rows):
        ts = b_row["timestamp_utc"] if b_row["timestamp_utc"].tzinfo else b_row["timestamp_utc"].replace(tzinfo=timezone.utc)
        close_ts = ts + timedelta(minutes=5)
        if cur_day != ts.date():
            cur_day, daily_pnl = ts.date(), Decimal("0")

        if open_pos is not None:
            b_hi, b_lo = Decimal(str(b_row["high"])), Decimal(str(b_row["low"]))
            a_hi, a_lo = Decimal(str(a_row["high"])), Decimal(str(a_row["low"]))
            exit_px, reason = None, None
            if open_pos["direction"] == "long":
                if open_pos["be_trigger"] and not open_pos["be_moved"] and b_hi >= open_pos["be_trigger"]:
                    open_pos["sl_price"] = open_pos["entry_price"]
                    open_pos["be_moved"] = True
                if b_lo <= open_pos["sl_price"]:
                    exit_px, reason = open_pos["sl_price"], "sl"
                elif b_hi >= open_pos["tp_price"]:
                    exit_px, reason = open_pos["tp_price"], "tp"
                elif not (SESSION_START <= close_ts.timetz() < SESSION_END):
                    exit_px, reason = Decimal(str(b_row["close"])), "eod"
            else:
                if open_pos["be_trigger"] and not open_pos["be_moved"] and a_lo <= open_pos["be_trigger"]:
                    open_pos["sl_price"] = open_pos["entry_price"]
                    open_pos["be_moved"] = True
                if a_hi >= open_pos["sl_price"]:
                    exit_px, reason = open_pos["sl_price"], "sl"
                elif a_lo <= open_pos["tp_price"]:
                    exit_px, reason = open_pos["tp_price"], "tp"
                elif not (SESSION_START <= close_ts.timetz() < SESSION_END):
                    exit_px, reason = Decimal(str(a_row["close"])), "eod"

            if exit_px is not None and reason is not None:
                pnl = ((exit_px - open_pos["entry_price"]) if open_pos["direction"] == "long" else (open_pos["entry_price"] - exit_px)) * open_pos["size"]
                pnl_r = (pnl / open_pos["risk_amount"]).quantize(Decimal("0.01"), ROUND_HALF_UP) if open_pos["risk_amount"] > 0 else Decimal("0")
                equity += pnl
                daily_pnl += pnl
                peak = max(peak, equity)
                dd = (peak - equity) / peak
                trades.append(ClosedTrade(open_pos["direction"], open_pos["entry_price"], open_pos["entry_time"], exit_px, close_ts, reason, pnl.quantize(Decimal("0.01"), ROUND_HALF_UP), pnl_r, open_pos["risk_amount"], open_pos["size"], open_pos["entry_price"], open_pos["spread"]))
                autopsy.append(AutopsyEvent(close_ts, f"{reason}_close", {"strategy_id": open_pos["strategy_id"], "pnl": float(pnl), "pnl_r": float(pnl_r)}))
                open_pos = None

        sig = sig_by_time.get(close_ts)
        if sig and open_pos is None and dd < Decimal(str(config.max_drawdown_pct / 100.0)) and daily_pnl > -(initial_equity * Decimal(str(config.daily_loss_limit_pct / 100.0))):
            risk_unit = abs(sig["entry_price"] - sig["stop_loss"])
            if risk_unit > 0:
                risk_amt = equity * sig["risk_pct"]
                size = (risk_amt / risk_unit).quantize(Decimal("0.01"), ROUND_HALF_UP)
                if size > 0:
                    open_pos = {**sig, "entry_time": close_ts, "sl_price": sig["stop_loss"], "tp_price": sig["take_profit"], "risk_amount": risk_amt, "size": size, "be_moved": False}
                    autopsy.append(AutopsyEvent(close_ts, "entry_filled", {"strategy_id": sig["strategy_id"], "direction": sig["direction"], "entry_price": float(sig["entry_price"])}))

        curve.append(EquitySnapshot(close_ts, equity, dd, daily_pnl, open_pos is not None))

    return BacktestResult(trades=trades, equity_curve=curve, autopsy_log=autopsy, config=config, start_time=start_dt, end_time=end_dt, initial_equity=initial_equity, final_equity=equity)
