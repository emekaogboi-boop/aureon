"""
Walk-Forward Optimization Engine for Aureon Backtester.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from typing import List, Dict, Any, Optional
import itertools
import copy

import polars as pl

from backend.app.backtester.engine import BacktestEngine, BacktestResult
from backend.app.backtester.metrics import PerformanceMetrics, compute_metrics
from shared.strategy_config.config_loader import StrategyConfig, load_config


@dataclass(slots=True)
class WalkForwardFoldResult:
    fold_index: int
    train_start: datetime
    train_end: datetime
    test_start: datetime
    test_end: datetime
    best_params: Dict[str, Any]
    train_metrics: PerformanceMetrics
    test_metrics: PerformanceMetrics


@dataclass(slots=True)
class WalkForwardResult:
    folds: List[WalkForwardFoldResult]
    combined_test_trades: List[Any]
    combined_test_equity: List[Any]
    aggregate_test_metrics: PerformanceMetrics


class WalkForwardEngine:
    def __init__(
        self,
        bid_m1: pl.DataFrame,
        ask_m1: pl.DataFrame,
        bid_m5: pl.DataFrame,
        ask_m5: pl.DataFrame,
        bid_m15: pl.DataFrame,
        ask_m15: pl.DataFrame,
        base_config: Optional[StrategyConfig] = None,
        initial_equity: Decimal = Decimal("100000"),
    ):
        self.bid_m1 = bid_m1.sort("timestamp_utc")
        self.ask_m1 = ask_m1.sort("timestamp_utc")
        self.bid_m5 = bid_m5.sort("timestamp_utc")
        self.ask_m5 = ask_m5.sort("timestamp_utc")
        self.bid_m15 = bid_m15.sort("timestamp_utc")
        self.ask_m15 = ask_m15.sort("timestamp_utc")
        self.base_config = base_config
        self.initial_equity = initial_equity

    def optimize(
        self,
        param_grid: Dict[str, List[Any]],
        train_days: int = 30,
        test_days: int = 10,
        step_days: int = 10,
    ) -> WalkForwardResult:
        start_time = self.bid_m1["timestamp_utc"][0]
        end_time = self.bid_m1["timestamp_utc"][-1]

        if start_time.tzinfo is None:
            start_time = start_time.replace(tzinfo=timezone.utc)
        if end_time.tzinfo is None:
            end_time = end_time.replace(tzinfo=timezone.utc)

        folds: List[WalkForwardFoldResult] = []
        combined_trades = []
        combined_equity = []

        current_train_start = start_time
        fold_idx = 0

        while True:
            train_end = current_train_start + timedelta(days=train_days)
            test_start = train_end
            test_end = test_start + timedelta(days=test_days)

            if test_end > end_time:
                break

            best_score = float("-inf")
            best_params = {}
            best_train_result: Optional[BacktestResult] = None

            keys = list(param_grid.keys())
            values = list(param_grid.values())

            for combination in itertools.product(*values):
                params = dict(zip(keys, combination))
                config = self._clone_config_with_params(self.base_config, params)

                engine = BacktestEngine(
                    self.bid_m1, self.ask_m1, self.bid_m5, self.ask_m5, self.bid_m15, self.ask_m15,
                    config=config, initial_equity=self.initial_equity,
                )
                try:
                    res = engine.run(start=current_train_start, end=train_end)
                    metrics = compute_metrics(res.trades, res.equity_curve, self.initial_equity)
                    score = metrics.profit_factor if metrics.total_trades > 0 else 0.0
                    if score > best_score:
                        best_score = score
                        best_params = params
                        best_train_result = res
                except Exception:
                    continue

            if not best_train_result:
                best_params = {k: v[0] for k, v in param_grid.items()}
                config = self._clone_config_with_params(self.base_config, best_params)
                engine = BacktestEngine(
                    self.bid_m1, self.ask_m1, self.bid_m5, self.ask_m5, self.bid_m15, self.ask_m15,
                    config=config, initial_equity=self.initial_equity,
                )
                best_train_result = engine.run(start=current_train_start, end=train_end)

            train_metrics = compute_metrics(
                best_train_result.trades, best_train_result.equity_curve, self.initial_equity
            )

            test_config = self._clone_config_with_params(self.base_config, best_params)
            test_engine = BacktestEngine(
                self.bid_m1, self.ask_m1, self.bid_m5, self.ask_m5, self.bid_m15, self.ask_m15,
                config=test_config, initial_equity=self.initial_equity,
            )
            test_result = test_engine.run(start=test_start, end=test_end)
            test_metrics = compute_metrics(
                test_result.trades, test_result.equity_curve, self.initial_equity
            )

            combined_trades.extend(test_result.trades)
            combined_equity.extend(test_result.equity_curve)

            folds.append(WalkForwardFoldResult(
                fold_index=fold_idx,
                train_start=current_train_start,
                train_end=train_end,
                test_start=test_start,
                test_end=test_end,
                best_params=best_params,
                train_metrics=train_metrics,
                test_metrics=test_metrics,
            ))

            fold_idx += 1
            current_train_start += timedelta(days=step_days)

        aggregate_metrics = compute_metrics(
            combined_trades, combined_equity, self.initial_equity
        )

        return WalkForwardResult(
            folds=folds,
            combined_test_trades=combined_trades,
            combined_test_equity=combined_equity,
            aggregate_test_metrics=aggregate_metrics,
        )

    def _clone_config_with_params(self, base_config: Optional[StrategyConfig], params: Dict[str, Any]) -> StrategyConfig:
        cfg = base_config or load_config()
        new_cfg = copy.deepcopy(cfg)
        for k, v in params.items():
            if hasattr(new_cfg, k):
                setattr(new_cfg, k, v)
        return new_cfg

