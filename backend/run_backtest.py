#!/usr/bin/env python3
"""
Aureon Full Backtest Runner
Executes the 5-year deterministic XAUUSD backtest.
"""

import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from app.backtester.engine import BacktestEngine, load_parquet_data
from app.backtester.metrics import compute_metrics
from shared.strategy_config.config_loader import load_config


def run_full_backtest():
    """Execute comprehensive 5-year backtest."""
    
    print("=" * 100)
    print("Aureon Full Backtest: XAUUSD 2021-12-18 → 2026-12-18")
    print("=" * 100)
    print()
    
    start_dt = datetime(2021, 12, 18, 0, 0, tzinfo=timezone.utc)
    end_dt = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
    symbol = "XAUUSD"
    initial_equity = Decimal("100000")
    
    print(f"Configuration: {symbol} | {start_dt.date()} to {end_dt.date()} | ${float(initial_equity):,.2f}")
    print(f"Guardrails: 0.25% risk/trade | 1.0% daily loss | 5.0% max DD | 2.0R TP | 35pt spread limit")
    print()
    
    print(f"[1/2] Loading market data...")
    try:
        data_dir = Path("data")
        bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15 = load_parquet_data(data_dir, symbol)
        print(f"      M1: {len(bid_m1):,} rows | M5: {len(bid_m5):,} rows | M15: {len(bid_m15):,} rows")
    except FileNotFoundError as e:
        print(f"      ERROR: {e}")
        return False
    
    print()
    print(f"[2/2] Running backtest...")
    
    try:
        config = load_config()
        engine = BacktestEngine(
            bid_m1=bid_m1, ask_m1=ask_m1,
            bid_m5=bid_m5, ask_m5=ask_m5,
            bid_m15=bid_m15, ask_m15=ask_m15,
            config=config,
            initial_equity=initial_equity
        )
        
        result = engine.run(start=start_dt, end=end_dt)
        metrics = compute_metrics(result.trades, result.equity_curve, initial_equity)
        
        print(f"      Complete! | {metrics.total_trades} trades | {metrics.win_rate:.1f}% WR | {metrics.profit_factor:.2f}x PF")
        print()
        print(f"Results:")
        print(f"  Net P&L: ${float(metrics.net_pnl):,.2f}")
        print(f"  Return: {metrics.total_return_pct:.2f}%")
        print(f"  Trades: {metrics.total_trades} ({metrics.winning_trades}W / {metrics.losing_trades}L)")
        print(f"  Win Rate: {metrics.win_rate:.2f}%")
        print(f"  Profit Factor: {metrics.profit_factor:.2f}x")
        print(f"  Expectancy: {metrics.expectancy_r:.2f}R")
        print(f"  Max DD: {metrics.max_drawdown_pct:.2f}%")
        print(f"  Sharpe: {metrics.sharpe_ratio:.2f} | Sortino: {metrics.sortino_ratio:.2f}")
        print()
        
        print("=" * 100)
        print("✓ Backtest Complete!")
        print("=" * 100)
        return True
        
    except Exception as e:
        import traceback
        print(f"      ERROR: {e}")
        traceback.print_exc()
        return False


if __name__ == "__main__":
    success = run_full_backtest()
    sys.exit(0 if success else 1)
