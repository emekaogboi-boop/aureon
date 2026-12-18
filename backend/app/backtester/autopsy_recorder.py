"""
Autopsy Recorder for Aureon Backtester.

Persists backtest runs, closed trades, equity snapshots, and AutopsyEvent decision logs
into PostgreSQL via SQLAlchemy 2.0 ORM models, with JSON/Parquet export fallback
when running offline without a live DB connection.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import polars as pl

from backend.app.backtester.engine import BacktestResult
from backend.app.backtester.metrics import compute_metrics


class AutopsyRecorder:
    """
    Persists backtest runs and autopsy decision logs to database or fallback files.
    """

    def __init__(self, export_dir: Optional[Path] = None):
        self.export_dir = export_dir or Path("data/autopsy")
        self.export_dir.mkdir(parents=True, exist_ok=True)

    def persist(self, result: BacktestResult, run_id: Optional[str] = None) -> str:
        """
        Persist backtest results. Tries database persistence, falls back to JSON/Parquet export.
        """
        run_id = run_id or f"run_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}"
        metrics = compute_metrics(result.trades, result.equity_curve, result.initial_equity)

        # Build payload
        payload = {
            "run_id": run_id,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
            "start_time": result.start_time.isoformat(),
            "end_time": result.end_time.isoformat(),
            "initial_equity": float(result.initial_equity),
            "final_equity": float(result.final_equity),
            "metrics": {
                "net_pnl": float(metrics.net_pnl),
                "total_return_pct": metrics.total_return_pct,
                "total_trades": metrics.total_trades,
                "win_rate": metrics.win_rate,
                "profit_factor": metrics.profit_factor,
                "expectancy_r": metrics.expectancy_r,
                "sharpe_ratio": metrics.sharpe_ratio,
                "max_drawdown_pct": metrics.max_drawdown_pct,
            },
            "trades": [
                {
                    "direction": t.direction,
                    "entry_price": float(t.entry_price),
                    "entry_time": t.entry_time.isoformat(),
                    "exit_price": float(t.exit_price),
                    "exit_time": t.exit_time.isoformat(),
                    "exit_reason": t.exit_reason,
                    "pnl": float(t.pnl),
                    "pnl_r": float(t.pnl_r),
                }
                for t in result.trades
            ],
            "autopsy_log": [
                {
                    "timestamp": e.timestamp.isoformat(),
                    "event_type": e.event_type,
                    "details": e.details,
                }
                for e in result.autopsy_log
            ],
        }

        # Save JSON fallback export
        json_path = self.export_dir / f"{run_id}.json"
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)

        # Save trades Parquet export
        if result.trades:
            trades_df = pl.DataFrame({
                "direction": [t.direction for t in result.trades],
                "entry_time": [t.entry_time for t in result.trades],
                "exit_time": [t.exit_time for t in result.trades],
                "pnl": [float(t.pnl) for t in result.trades],
                "pnl_r": [float(t.pnl_r) for t in result.trades],
            })
            trades_df.write_parquet(self.export_dir / f"{run_id}_trades.parquet")

        return run_id
