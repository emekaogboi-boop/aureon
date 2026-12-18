"""
Unit and integration tests for the Aureon Backtester engine, metrics, walk-forward, and autopsy.
"""

from datetime import datetime, timezone, timedelta
from decimal import Decimal
import polars as pl
import pytest

from backend.app.backtester.engine import BacktestEngine, ClosedTrade, EquitySnapshot
from backend.app.backtester.metrics import compute_metrics
from backend.app.backtester.autopsy_recorder import AutopsyRecorder
from backend.app.backtester.walk_forward import WalkForwardEngine


def create_mock_market_data(num_bars: int = 120):
    base_time = datetime(2025, 12, 17, 7, 0, 0, tzinfo=timezone.utc)
    timestamps = [base_time + timedelta(minutes=i) for i in range(num_bars)]
    prices = [1900.0 + i * 0.5 for i in range(num_bars)]

    bid_m1 = pl.DataFrame({
        "timestamp_utc": timestamps,
        "open": prices,
        "high": [p + 0.3 for p in prices],
        "low": [p - 0.3 for p in prices],
        "close": [p + 0.1 for p in prices],
        "tick_volume": [2.0] * num_bars,
    })
    ask_m1 = pl.DataFrame({
        "timestamp_utc": timestamps,
        "open": [p + 0.2 for p in prices],
        "high": [p + 0.5 for p in prices],
        "low": [p - 0.1 for p in prices],
        "close": [p + 0.3 for p in prices],
        "tick_volume": [2.0] * num_bars,
    })

    bid_m5 = bid_m1.filter(pl.col("timestamp_utc").dt.minute() % 5 == 0)
    ask_m5 = ask_m1.filter(pl.col("timestamp_utc").dt.minute() % 5 == 0)
    bid_m15 = bid_m1.filter(pl.col("timestamp_utc").dt.minute() % 15 == 0)
    ask_m15 = ask_m1.filter(pl.col("timestamp_utc").dt.minute() % 15 == 0)

    return bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15


def test_backtest_engine_initialization():
    bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15 = create_mock_market_data()
    engine = BacktestEngine(bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15)
    assert engine.initial_equity == Decimal("100000")


def test_metrics_computation():
    trades = [
        ClosedTrade(
            direction="long",
            entry_price=Decimal("1900.0"),
            entry_time=datetime(2025, 12, 17, 8, 0, tzinfo=timezone.utc),
            exit_price=Decimal("1910.0"),
            exit_time=datetime(2025, 12, 17, 8, 30, tzinfo=timezone.utc),
            exit_reason="tp",
            pnl=Decimal("500.00"),
            pnl_r=Decimal("2.0"),
            risk_amount=Decimal("250.00"),
            position_size=Decimal("50.0"),
            fvg_midpoint=Decimal("1900.0"),
            spread_at_entry=Decimal("0.2"),
        ),
    ]
    equity_curve = [
        EquitySnapshot(timestamp=datetime(2025, 12, 17, 7, 0, tzinfo=timezone.utc), equity=Decimal("100000"), drawdown=Decimal("0"), daily_pnl=Decimal("0"), open_position=False),
        EquitySnapshot(timestamp=datetime(2025, 12, 17, 8, 30, tzinfo=timezone.utc), equity=Decimal("100500"), drawdown=Decimal("0"), daily_pnl=Decimal("500"), open_position=False),
    ]
    metrics = compute_metrics(trades, equity_curve)
    assert metrics.total_trades == 1
    assert metrics.winning_trades == 1
    assert metrics.net_pnl == Decimal("500.00")


def test_autopsy_recorder(tmp_path):
    bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15 = create_mock_market_data(num_bars=20)
    engine = BacktestEngine(bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15)
    result = engine.run()
    recorder = AutopsyRecorder(export_dir=tmp_path)
    run_id = recorder.persist(result, run_id="test_run_001")
    assert run_id == "test_run_001"
    assert (tmp_path / "test_run_001.json").exists()


def test_walk_forward_engine():
    bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15 = create_mock_market_data(num_bars=120)
    wf_engine = WalkForwardEngine(bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15)
    param_grid = {"rr_target": [1.5, 2.0]}
    result = wf_engine.optimize(param_grid=param_grid, train_days=1, test_days=1, step_days=1)
    assert isinstance(result.aggregate_test_metrics, object)

