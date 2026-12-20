#!/usr/bin/env python3
"""
Aureon 5-Year Multi-Strategy Backtest Runner
Runs standalone (STRAT_01, STRAT_02, STRAT_03) and portfolio (PORTFOLIO_ALL)
benchmarks on XAUUSD 2021-12-18 -> 2026-12-18 BID/ASK Parquet datasets.
"""

import json
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.app.backtester.engine import load_parquet_data
from backend.app.backtester.metrics import compute_metrics
from backend.app.backtester.multi_strategy import StrategyId, run_strategy_backtest
from shared.strategy_config.config_loader import load_config


def main() -> int:
    start_dt = datetime(2021, 12, 18, 0, 0, tzinfo=timezone.utc)
    end_dt = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
    initial_equity = Decimal("100000")
    symbol = sys.argv[1].upper() if len(sys.argv) > 1 else "XAUUSD"
    data_dir = Path("data")

    bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15 = load_parquet_data(data_dir, symbol)
    if len(bid_m5) < 1000:
        print(f"Dataset only has {len(bid_m5)} M5 bars; wait for run_pipeline.py [4/4] to complete.")
        return 1

    config = load_config()
    strategies: list[StrategyId] = [
        "STRAT_01_LIQUIDITY_CHOCH_FVG",
        "STRAT_02_BREAK_RETEST",
        "STRAT_03_BREAKER_BLOCK",
        "PORTFOLIO_ALL",
    ]

    summary: dict[str, dict] = {}
    header = f"{'Strategy':<30} | {'Trades':>6} | {'WinRate':>7} | {'PF':>6} | {'Exp(R)':>7} | {'MaxDD':>7} | {'NetPnL':>12}"
    print("=" * len(header))
    print(header)
    print("-" * len(header))

    for sid in strategies:
        res = run_strategy_backtest(
            strategy_id=sid,
            bid_m1=bid_m1, ask_m1=ask_m1,
            bid_m5=bid_m5, ask_m5=ask_m5,
            bid_m15=bid_m15, ask_m15=ask_m15,
            config=config,
            initial_equity=initial_equity,
            start=start_dt,
            end=end_dt,
        )
        m = compute_metrics(res.trades, res.equity_curve, initial_equity)
        summary[sid] = {
            "total_trades": m.total_trades,
            "win_rate_pct": round(float(m.win_rate), 2),
            "profit_factor": round(float(m.profit_factor), 2),
            "expectancy_r": round(float(m.expectancy_r), 3),
            "max_drawdown_pct": round(float(m.max_drawdown_pct), 2),
            "net_pnl_usd": round(float(m.net_pnl), 2),
            "sharpe_ratio": round(float(m.sharpe_ratio), 2),
        }
        print(
            f"{sid:<30} | {m.total_trades:>6d} | {m.win_rate:>6.1f}% | {m.profit_factor:>5.2f}x | "
            f"{m.expectancy_r:>+6.2f}R | {m.max_drawdown_pct:>6.2f}% | ${float(m.net_pnl):>11,.2f}"
        )

    print("=" * len(header))
    out_path = Path("data/backtests/five_year_summary_{symbol}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"Saved summary report to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
