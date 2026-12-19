"""
Deterministic backtesting engine for the Aureon trading system.

Chronological event-driven/vectorized Polars backtest runner loading BID/ASK
Parquet datasets or in-memory candle frames. Integrates structure.py and FVGManager
from backend.app.strategy/ without duplicating strategy rules.

Enforces strict UTC timestamps, zero look-ahead bias, and BID/ASK execution physics.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Literal, Optional

import polars as pl

from backend.app.strategy.structure import (
    calculate_atr,
    detect_swing_points,
    determine_m15_bias,
    detect_liquidity_sweep,
    detect_choch_and_displacement,
)
from backend.app.strategy.fvg_engine import FVGManager
from shared.schemas.events import Candle, PriceSide, FairValueGap
from shared.strategy_config.config_loader import load_config, StrategyConfig

SESSION_START = time(7, 0, tzinfo=timezone.utc)
SESSION_END = time(17, 0, tzinfo=timezone.utc)


@dataclass(slots=True)
class CandleFrame:
    """Container for synchronized BID/ASK candle data at a single timeframe."""
    bid: pl.DataFrame
    ask: pl.DataFrame


@dataclass(slots=True)
class Position:
    """Represents an open position during backtest."""
    direction: Literal["long", "short"]
    entry_price: Decimal
    entry_time: datetime
    sl_price: Decimal
    tp_price: Decimal
    risk_amount: Decimal
    position_size: Decimal
    fvg_midpoint: Decimal


@dataclass(slots=True)
class ClosedTrade:
    """Record of a completed trade."""
    direction: Literal["long", "short"]
    entry_price: Decimal
    entry_time: datetime
    exit_price: Decimal
    exit_time: datetime
    exit_reason: Literal["sl", "tp", "eod", "drawdown", "pause"]
    pnl: Decimal
    pnl_r: Decimal
    risk_amount: Decimal
    position_size: Decimal
    fvg_midpoint: Decimal
    spread_at_entry: Decimal


@dataclass(slots=True)
class EquitySnapshot:
    """Equity curve point."""
    timestamp: datetime
    equity: Decimal
    drawdown: Decimal
    daily_pnl: Decimal
    open_position: bool


@dataclass(slots=True)
class AutopsyEvent:
    """Decision log for trade autopsy."""
    timestamp: datetime
    event_type: Literal[
        "fvg_detected", "structure_break", "entry_signal", "entry_filled",
        "sl_hit", "tp_hit", "eod_close", "drawdown_close", "pause_triggered",
        "daily_limit_hit", "spread_filter", "session_filter"
    ]
    details: dict


@dataclass(slots=True)
class BacktestResult:
    """Complete backtest result container."""
    trades: list[ClosedTrade]
    equity_curve: list[EquitySnapshot]
    autopsy_log: list[AutopsyEvent]
    config: StrategyConfig
    start_time: datetime
    end_time: datetime
    initial_equity: Decimal
    final_equity: Decimal

class BacktestEngine:
    def __init__(
        self,
        bid_m1: pl.DataFrame,
        ask_m1: pl.DataFrame,
        bid_m5: pl.DataFrame,
        ask_m5: pl.DataFrame,
        bid_m15: pl.DataFrame,
        ask_m15: pl.DataFrame,
        config: Optional[StrategyConfig] = None,
        initial_equity: Decimal = Decimal("100000"),
    ):
        self.bid_m1 = bid_m1.sort("timestamp_utc")
        self.ask_m1 = ask_m1.sort("timestamp_utc")
        self.bid_m5 = bid_m5.sort("timestamp_utc")
        self.ask_m5 = ask_m5.sort("timestamp_utc")
        self.bid_m15 = bid_m15.sort("timestamp_utc")
        self.ask_m15 = ask_m15.sort("timestamp_utc")

        self.config = config or load_config()
        self.initial_equity = initial_equity

        self._validate_data_alignment()

        self.fvg_manager = FVGManager(config=self.config)

        self.current_equity = initial_equity
        self.peak_equity = initial_equity
        self.current_drawdown = Decimal("0")
        self.daily_pnl = Decimal("0")
        self.daily_trades = 0
        self.consecutive_losses = 0
        self.current_day: Optional[datetime.date] = None
        self.paused_until: Optional[datetime] = None
        self.open_position: Optional[Position] = None
        self.trades: list[ClosedTrade] = []
        self.equity_curve: list[EquitySnapshot] = []
        self.autopsy_log: list[AutopsyEvent] = []

        self.m15_swing_highs: list[dict] = []
        self.m15_swing_lows: list[dict] = []
        self.m5_swing_highs: list[dict] = []
        self.m5_swing_lows: list[dict] = []
        self.m15_bias = "NEUTRAL"
        self.last_m15_sweep: Optional[dict] = None
        self.last_m5_sweep: Optional[dict] = None
        
        # FVG persistence: track active/untraded FVGs
        self.active_fvgs: list[tuple[FairValueGap, datetime]] = []  # (fvg, detection_time)

    def _validate_data_alignment(self) -> None:
        for tf_name, bid_df, ask_df in [
            ("M1", self.bid_m1, self.ask_m1),
            ("M5", self.bid_m5, self.ask_m5),
            ("M15", self.bid_m15, self.ask_m15),
        ]:
            if len(bid_df) != len(ask_df):
                raise ValueError(f"{tf_name}: BID/ASK row count mismatch")
            if not bid_df["timestamp_utc"].equals(ask_df["timestamp_utc"]):
                raise ValueError(f"{tf_name}: BID/ASK timestamps not aligned")

    def run(
        self,
        start: Optional[datetime] = None,
        end: Optional[datetime] = None,
        strategy_id: str = "STRAT_01_LIQUIDITY_CHOCH_FVG",
    ) -> BacktestResult:
        if strategy_id != "STRAT_01_LIQUIDITY_CHOCH_FVG":
            from backend.app.backtester.multi_strategy import run_strategy_backtest
            return run_strategy_backtest(
                strategy_id=strategy_id,
                bid_m1=self.bid_m1,
                ask_m1=self.ask_m1,
                bid_m5=self.bid_m5,
                ask_m5=self.ask_m5,
                bid_m15=self.bid_m15,
                ask_m15=self.ask_m15,
                config=self.config,
                initial_equity=self.initial_equity,
                start=start,
                end=end,
            )
        if start is None:
            start = self.bid_m1["timestamp_utc"][0]
        if end is None:
            end = self.bid_m1["timestamp_utc"][-1]

        m1_mask = (self.bid_m1["timestamp_utc"] >= start) & (self.bid_m1["timestamp_utc"] <= end)
        bid_m1_range = self.bid_m1.filter(m1_mask)
        ask_m1_range = self.ask_m1.filter(m1_mask)

        m5_completion_times = set(self.bid_m5["timestamp_utc"].to_list())
        m15_completion_times = set(self.bid_m15["timestamp_utc"].to_list())

        bid_m15_window = self.bid_m15.filter(self.bid_m15["timestamp_utc"] <= start).tail(500)
        ask_m15_window = self.ask_m15.filter(self.ask_m15["timestamp_utc"] <= start).tail(500)
        bid_m5_window = self.bid_m5.filter(self.bid_m5["timestamp_utc"] <= start).tail(500)
        ask_m5_window = self.ask_m5.filter(self.ask_m5["timestamp_utc"] <= start).tail(500)

        for bid_row, ask_row in zip(bid_m1_range.iter_rows(named=True), ask_m1_range.iter_rows(named=True)):
            current_time = bid_row["timestamp_utc"]

            self._maybe_daily_reset(current_time)

            if self.paused_until and current_time < self.paused_until:
                self._record_equity_snapshot(current_time)
                continue

            if self.current_drawdown >= self.config.max_drawdown_pct:
                self._close_position_at(current_time, Decimal(str(bid_row["close"])), Decimal(str(ask_row["close"])), "drawdown")
                self._record_equity_snapshot(current_time)
                continue

            if self.daily_pnl <= -(self.initial_equity * Decimal(str(self.config.daily_loss_limit_pct / 100.0))):
                self._close_position_at(current_time, Decimal(str(bid_row["close"])), Decimal(str(ask_row["close"])), "drawdown")
                self._record_equity_snapshot(current_time)
                continue

            if self.daily_trades >= self.config.max_trades_per_day:
                self._record_equity_snapshot(current_time)
                continue

            if not self._in_session(current_time):
                if self.open_position:
                    self._close_position_at(current_time, Decimal(str(bid_row["close"])), Decimal(str(ask_row["close"])), "eod")
                self._record_equity_snapshot(current_time)
                continue

            bid_m15_window = self._update_window(bid_m15_window, self.bid_m15, current_time)
            ask_m15_window = self._update_window(ask_m15_window, self.ask_m15, current_time)
            bid_m5_window = self._update_window(bid_m5_window, self.bid_m5, current_time)
            ask_m5_window = self._update_window(ask_m5_window, self.ask_m5, current_time)

            if current_time in m5_completion_times:
                self._analyze_structure_m5(bid_m5_window, ask_m5_window, current_time)
                self._detect_m5_fvgs(bid_m5_window, ask_m5_window, current_time)

            if current_time in m15_completion_times:
                self._analyze_structure_m15(bid_m15_window, ask_m15_window, current_time)

            self._process_fvg_detection(bid_row, ask_row, current_time)

            if self.open_position:
                self._manage_position(bid_row, ask_row, current_time)

            self._record_equity_snapshot(current_time)

        if self.open_position:
            last_time = bid_m1_range["timestamp_utc"][-1]
            last_bid = bid_m1_range["close"][-1]
            last_ask = ask_m1_range["close"][-1]
            self._close_position_at(last_time, last_bid, last_ask, "eod")

        return BacktestResult(
            trades=self.trades,
            equity_curve=self.equity_curve,
            autopsy_log=self.autopsy_log,
            config=self.config,
            start_time=start,
            end_time=end,
            initial_equity=self.initial_equity,
            final_equity=self.current_equity,
        )

    def _update_window(self, window: pl.DataFrame, full_df: pl.DataFrame, current_time: datetime) -> pl.DataFrame:
        if len(window) > 0:
            last_ts = window["timestamp_utc"][-1]
        else:
            last_ts = None
        if last_ts is not None:
            new_bars = full_df.filter((full_df["timestamp_utc"] > last_ts) & (full_df["timestamp_utc"] <= current_time))
        else:
            new_bars = full_df.filter(full_df["timestamp_utc"] <= current_time)
        if len(new_bars) > 0:
            window = pl.concat([window, new_bars]).tail(500)
        return window

    def _analyze_structure_m15(self, bid_window: pl.DataFrame, ask_window: pl.DataFrame, current_time: datetime) -> None:
        candles = self._df_to_candles(bid_window)
        if len(candles) < 10:
            return

        swing_highs, swing_lows = detect_swing_points(candles, self.config.swing_left_bars, self.config.swing_right_bars)
        self.m15_swing_highs = swing_highs
        self.m15_swing_lows = swing_lows

        self.m15_bias = determine_m15_bias(candles, self.config.swing_left_bars, self.config.swing_right_bars)

        sweep = detect_liquidity_sweep(candles, swing_highs, swing_lows)
        if sweep:
            self.last_m15_sweep = sweep
            atr_val = calculate_atr(candles, 14)
            choch = detect_choch_and_displacement(candles, sweep, atr_val, self.config.displacement_atr_mult)
            if choch:
                self._log_autopsy(current_time, "structure_break", {
                    "timeframe": "M15", "choch": choch["type"], "price": choch["price"], "bias": self.m15_bias,
                })

        self._log_autopsy(current_time, "structure_break", {
            "timeframe": "M15", "swing_highs": len(swing_highs), "swing_lows": len(swing_lows),
            "bias": self.m15_bias, "last_sweep": sweep["type"] if sweep else None,
        })

    def _analyze_structure_m5(self, bid_window: pl.DataFrame, ask_window: pl.DataFrame, current_time: datetime) -> None:
        candles = self._df_to_candles(bid_window)
        if len(candles) < 10:
            return

        swing_highs, swing_lows = detect_swing_points(candles, self.config.swing_left_bars, self.config.swing_right_bars)
        self.m5_swing_highs = swing_highs
        self.m5_swing_lows = swing_lows

        sweep = detect_liquidity_sweep(candles, swing_highs, swing_lows)
        if sweep:
            self.last_m5_sweep = sweep

        self._log_autopsy(current_time, "structure_break", {
            "timeframe": "M5", "swing_highs": len(swing_highs), "swing_lows": len(swing_lows),
            "last_sweep": sweep["type"] if sweep else None,
        })

    def _detect_m5_fvgs(self, bid_m5_window: pl.DataFrame, ask_m5_window: pl.DataFrame, current_time: datetime) -> None:
        m5_bid = self._df_to_candles(bid_m5_window.tail(5))
        m5_ask = self._df_to_candles(ask_m5_window.tail(5))
        if len(m5_bid) < 3 or len(m5_ask) < 3:
            return
        fvgs_bid = self.fvg_manager.detect_fvgs(m5_bid, PriceSide.BID, "M5")
        fvgs_ask = self.fvg_manager.detect_fvgs(m5_ask, PriceSide.ASK, "M5")
        for fvg in fvgs_bid + fvgs_ask:
            if not any(abs(af.midpoint - fvg.midpoint) < 0.05 and af.direction == fvg.direction for af, _ in self.active_fvgs):
                self._log_autopsy(current_time, "fvg_detected", {"direction": fvg.direction, "midpoint": fvg.midpoint, "top": fvg.top, "bottom": fvg.bottom})
                self.active_fvgs.append((fvg, current_time))

    def _df_to_candles(self, df: pl.DataFrame) -> list[Candle]:
        return [Candle(timestamp_utc=r["timestamp_utc"], open=r["open"], high=r["high"], low=r["low"], close=r["close"], tick_volume=int(r["tick_volume"])) for r in df.iter_rows(named=True)]

    def _process_fvg_detection(self, bid_row: dict, ask_row: dict, current_time: datetime) -> None:
        if self.open_position:
            return
        if self.paused_until and current_time < self.paused_until:
            return

        spread = Decimal(str(ask_row["close"] - bid_row["close"]))
        # XAUUSD uses 3-decimal price precision (0.001): multiply by 1000 to convert to points
        spread_points = int(spread * Decimal("1000"))
        if spread_points > self.config.max_spread_points:
            self._log_autopsy(current_time, "spread_filter", {
                "spread_points": spread_points, "max_allowed": self.config.max_spread_points,
            })
            return

        # Check active FVGs first (from previous bars)
        self.active_fvgs = [
            (fvg, det_time) for fvg, det_time in self.active_fvgs
            if (current_time - det_time).total_seconds() < 3600  # Keep FVGs for up to 1 hour
        ]
        for fvg, det_time in self.active_fvgs:
            if self._check_entry(fvg, bid_row, ask_row, current_time):
                self.active_fvgs.remove((fvg, det_time))
                return

        return

        for fvg in fvgs_bid + fvgs_ask:
            # Avoid duplicate FVGs
            is_duplicate = any(
                (abs(active_fvg.midpoint - fvg.midpoint) < 0.01 and
                 active_fvg.direction == fvg.direction)
                for active_fvg, _ in self.active_fvgs
            )
            if not is_duplicate:
                self._log_autopsy(current_time, "fvg_detected", {
                    "direction": fvg.direction, "midpoint": fvg.midpoint, "top": fvg.top, "bottom": fvg.bottom,
                })
                self.active_fvgs.append((fvg, current_time))
                if self._check_entry(fvg, bid_row, ask_row, current_time):
                    self.active_fvgs.remove((fvg, current_time))
                    return

    def _get_recent_m1_candles(self, current_time: datetime, count: int) -> list[Candle]:
        mask = (self.bid_m1["timestamp_utc"] <= current_time)
        return self._df_to_candles(self.bid_m1.filter(mask).tail(count))

    def _check_entry(self, fvg: FairValueGap, bid_row: dict, ask_row: dict, current_time: datetime) -> bool:
        # Reject entries that contradict M15 bias (NEUTRAL bias allows both directions)
        if fvg.direction == "BULLISH" and self.m15_bias == "BEARISH":
            self._log_autopsy(current_time, "session_filter", {
                "reason": "FVG direction BULLISH conflicts with M15 bias BEARISH",
                "fvg_direction": fvg.direction, "m15_bias": self.m15_bias,
            })
            return False
        if fvg.direction == "BEARISH" and self.m15_bias == "BULLISH":
            self._log_autopsy(current_time, "session_filter", {
                "reason": "FVG direction BEARISH conflicts with M15 bias BULLISH",
                "fvg_direction": fvg.direction, "m15_bias": self.m15_bias,
            })
            return False

        bid_high = Decimal(str(bid_row["high"]))
        bid_low = Decimal(str(bid_row["low"]))
        ask_high = Decimal(str(ask_row["high"]))
        ask_low = Decimal(str(ask_row["low"]))
        midpoint = Decimal(str(fvg.midpoint))
        fvg_bottom = Decimal(str(fvg.bottom))
        fvg_top = Decimal(str(fvg.top))

        if fvg.direction == "BULLISH":
            # BULLISH FVG: Price moved up, creating a gap below (between candle 3's high and candle 1's low)
            # Entry triggers when ASK price touches or enters the FVG zone (ask_low <= any part of FVG)
            if ask_low <= midpoint:
                self._log_autopsy(current_time, "entry_signal", {
                    "direction": "long", "fvg_midpoint": float(midpoint), "fvg_bottom": float(fvg_bottom),
                    "m15_bias": self.m15_bias,
                })
                return self._open_long(midpoint, fvg_bottom - Decimal("2.0"), current_time)
        elif fvg.direction == "BEARISH":
            # BEARISH FVG: Price moved down, creating a gap above (between candle 3's low and candle 1's high)
            # Entry triggers when BID price touches or enters the FVG zone (bid_high >= any part of FVG)
            if bid_high >= midpoint:
                self._log_autopsy(current_time, "entry_signal", {
                    "direction": "short", "fvg_midpoint": float(midpoint), "fvg_top": float(fvg_top),
                    "m15_bias": self.m15_bias,
                })
                return self._open_short(midpoint, fvg_top + Decimal("2.0"), current_time)
        return False

    def _open_long(self, midpoint: Decimal, sl_price: Decimal, current_time: datetime) -> bool:
        entry_price = midpoint
        risk_per_unit = entry_price - sl_price
        if risk_per_unit <= 0:
            return False
        risk_amount = self.current_equity * Decimal(str(self.config.risk_per_trade_pct / 100.0))
        position_size = (risk_amount / risk_per_unit).quantize(Decimal("0.01"), ROUND_HALF_UP)
        if position_size <= 0:
            return False
        tp_price = entry_price + risk_per_unit * Decimal(str(self.config.rr_target))
        self.open_position = Position(
            direction="long", entry_price=entry_price, entry_time=current_time,
            sl_price=sl_price, tp_price=tp_price, risk_amount=risk_amount,
            position_size=position_size, fvg_midpoint=midpoint,
        )
        self._log_autopsy(current_time, "entry_filled", {
            "direction": "long", "entry_price": float(entry_price), "sl_price": float(sl_price),
            "tp_price": float(tp_price), "position_size": float(position_size),
            "risk_amount": float(risk_amount),
        })
        return True

    def _open_short(self, midpoint: Decimal, sl_price: Decimal, current_time: datetime) -> bool:
        entry_price = midpoint
        risk_per_unit = sl_price - entry_price
        if risk_per_unit <= 0:
            return False
        risk_amount = self.current_equity * Decimal(str(self.config.risk_per_trade_pct / 100.0))
        position_size = (risk_amount / risk_per_unit).quantize(Decimal("0.01"), ROUND_HALF_UP)
        if position_size <= 0:
            return False
        tp_price = entry_price - risk_per_unit * Decimal(str(self.config.rr_target))
        self.open_position = Position(
            direction="short", entry_price=entry_price, entry_time=current_time,
            sl_price=sl_price, tp_price=tp_price, risk_amount=risk_amount,
            position_size=position_size, fvg_midpoint=midpoint,
        )
        self._log_autopsy(current_time, "entry_filled", {
            "direction": "short", "entry_price": float(entry_price), "sl_price": float(sl_price),
            "tp_price": float(tp_price), "position_size": float(position_size),
            "risk_amount": float(risk_amount),
        })
        return True

    def _manage_position(self, bid_row: dict, ask_row: dict, current_time: datetime) -> None:
        pos = self.open_position
        if not pos:
            return
        bid_high = Decimal(str(bid_row["high"]))
        bid_low = Decimal(str(bid_row["low"]))
        ask_high = Decimal(str(ask_row["high"]))
        ask_low = Decimal(str(ask_row["low"]))

        if pos.direction == "long":
            sl_hit = bid_low <= pos.sl_price
            tp_hit = bid_high >= pos.tp_price
            if sl_hit and tp_hit:
                exit_price = pos.sl_price; exit_reason = "sl"
                self._log_autopsy(current_time, "sl_hit", {"note": "SL and TP both hit in same bar; conservative SL-first resolution",
                    "sl_price": float(pos.sl_price), "tp_price": float(pos.tp_price)})
            elif sl_hit:
                exit_price = pos.sl_price; exit_reason = "sl"; self._log_autopsy(current_time, "sl_hit", {"sl_price": float(pos.sl_price)})
            elif tp_hit:
                exit_price = pos.tp_price; exit_reason = "tp"; self._log_autopsy(current_time, "tp_hit", {"tp_price": float(pos.tp_price)})
            else:
                return
            self._close_position_at(current_time, exit_price, exit_price, exit_reason)
        else:
            sl_hit = ask_high >= pos.sl_price
            tp_hit = ask_low <= pos.tp_price
            if sl_hit and tp_hit:
                exit_price = pos.sl_price; exit_reason = "sl"; self._log_autopsy(current_time, "sl_hit", {"note": "SL and TP both hit in same bar; conservative SL-first resolution",
                    "sl_price": float(pos.sl_price), "tp_price": float(pos.tp_price)})
            elif sl_hit:
                exit_price = pos.sl_price; exit_reason = "sl"; self._log_autopsy(current_time, "sl_hit", {"sl_price": float(pos.sl_price)})
            elif tp_hit:
                exit_price = pos.tp_price; exit_reason = "tp"; self._log_autopsy(current_time, "tp_hit", {"tp_price": float(pos.tp_price)})
            else:
                return
            self._close_position_at(current_time, exit_price, exit_price, exit_reason)

    def _close_position_at(self, exit_time: datetime, exit_bid: Decimal, exit_ask: Decimal, reason: str) -> None:
        pos = self.open_position
        if not pos:
            return
        if pos.direction == "long":
            exit_price = exit_bid
        else:
            exit_price = exit_ask
        if pos.direction == "long":
            pnl = (exit_price - pos.entry_price) * pos.position_size
        else:
            pnl = (pos.entry_price - exit_price) * pos.position_size
        pnl_r = (pnl / pos.risk_amount).quantize(Decimal("0.01"), ROUND_HALF_UP) if pos.risk_amount > 0 else Decimal("0")
        self.current_equity += pnl
        self.daily_pnl += pnl
        self.daily_trades += 1
        if pnl < 0:
            self.consecutive_losses += 1
            if self.consecutive_losses >= self.config.consecutive_loss_pause:
                from datetime import timedelta
                self.paused_until = exit_time.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
                self._log_autopsy(exit_time, "pause_triggered", {
                    "consecutive_losses": self.consecutive_losses,
                    "paused_until": self.paused_until.isoformat(),
                })
        else:
            self.consecutive_losses = 0
            self.fvg_manager.consecutive_losses = 0
        if self.current_equity > self.peak_equity:
            self.peak_equity = self.current_equity
        self.current_drawdown = (self.peak_equity - self.current_equity) / self.peak_equity
        trade = ClosedTrade(
            direction=pos.direction, entry_price=pos.entry_price, entry_time=pos.entry_time,
            exit_price=exit_price, exit_time=exit_time, exit_reason=reason,
            pnl=pnl.quantize(Decimal("0.01"), ROUND_HALF_UP), pnl_r=pnl_r,
            risk_amount=pos.risk_amount, position_size=pos.position_size,
            fvg_midpoint=pos.fvg_midpoint, spread_at_entry=Decimal("0"),
        )
        self.trades.append(trade)
        self.open_position = None
        self.fvg_manager.open_positions_count = 0
        self.fvg_manager.consecutive_losses = self.consecutive_losses
        self._log_autopsy(exit_time, f"{reason}_close", {
            "direction": pos.direction, "exit_price": float(exit_price),
            "pnl": float(pnl), "pnl_r": float(pnl_r),
        })

    def _close_position_eod(self, current_time: datetime, reason: str) -> None:
        if not self.open_position:
            return
        self._close_position_at(current_time, Decimal("0"), Decimal("0"), reason)

    def _in_session(self, timestamp: datetime) -> bool:
        t = timestamp.timetz() if timestamp.tzinfo else timestamp.replace(tzinfo=timezone.utc).timetz()
        return SESSION_START <= t < SESSION_END

    def _maybe_daily_reset(self, current_time: datetime) -> None:
        current_date = current_time.date()
        if self.current_day is None:
            self.current_day = current_date
            return
        if current_date != self.current_day:
            self.current_day = current_date
            self.daily_pnl = Decimal("0")
            self.daily_trades = 0
            self.consecutive_losses = 0
            if self.paused_until and current_time >= self.paused_until:
                self.paused_until = None

    def _record_equity_snapshot(self, timestamp: datetime) -> None:
        self.equity_curve.append(EquitySnapshot(
            timestamp=timestamp, equity=self.current_equity, drawdown=self.current_drawdown,
            daily_pnl=self.daily_pnl, open_position=self.open_position is not None,
        ))

    def _log_autopsy(self, timestamp: datetime, event_type: str, details: dict) -> None:
        self.autopsy_log.append(AutopsyEvent(timestamp=timestamp, event_type=event_type, details=details))


def load_parquet_data(data_dir: Path, symbol: str = "XAUUSD") -> tuple[pl.DataFrame, pl.DataFrame, pl.DataFrame, pl.DataFrame, pl.DataFrame, pl.DataFrame]:
    base = data_dir / "parquet" / symbol
    bid_m1 = pl.read_parquet(base / "M1_BID" / "data.parquet")
    ask_m1 = pl.read_parquet(base / "M1_ASK" / "data.parquet")
    bid_m5 = pl.read_parquet(base / "M5_BID" / "data.parquet")
    ask_m5 = pl.read_parquet(base / "M5_ASK" / "data.parquet")
    bid_m15 = pl.read_parquet(base / "M15_BID" / "data.parquet")
    ask_m15 = pl.read_parquet(base / "M15_ASK" / "data.parquet")
    return bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15
