"""
Institutional Performance Analytics Calculator for Aureon Backtester.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Dict, Any

import math
import polars as pl

from backend.app.backtester.engine import ClosedTrade, EquitySnapshot


@dataclass(slots=True)
class PerformanceMetrics:
    initial_equity: Decimal
    final_equity: Decimal
    net_pnl: Decimal
    total_return_pct: float
    total_trades: int
    winning_trades: int
    losing_trades: int
    win_rate: float
    profit_factor: float
    expectancy_currency: Decimal
    expectancy_r: float
    avg_r_multiple: float
    max_drawdown_pct: float
    max_drawdown_duration_bars: int
    sharpe_ratio: float
    sortino_ratio: float
    max_consecutive_wins: int
    max_consecutive_losses: int
    day_of_week_breakdown: Dict[str, Dict[str, Any]]
    session_breakdown: Dict[str, Dict[str, Any]]


def compute_metrics(
    trades: List[ClosedTrade],
    equity_curve: List[EquitySnapshot],
    initial_equity: Decimal = Decimal("100000"),
    risk_free_rate: float = 0.0,
) -> PerformanceMetrics:
    final_equity = equity_curve[-1].equity if equity_curve else initial_equity
    net_pnl = final_equity - initial_equity
    total_return_pct = float((net_pnl / initial_equity) * Decimal("100")) if initial_equity > 0 else 0.0

    total_trades = len(trades)
    winning_trades = sum(1 for t in trades if t.pnl > 0)
    losing_trades = sum(1 for t in trades if t.pnl < 0)
    win_rate = (winning_trades / total_trades * 100.0) if total_trades > 0 else 0.0

    gross_profit = sum((t.pnl for t in trades if t.pnl > 0), Decimal("0"))
    gross_loss = abs(sum((t.pnl for t in trades if t.pnl < 0), Decimal("0")))
    profit_factor = float(gross_profit / gross_loss) if gross_loss > 0 else (float(gross_profit) if gross_profit > 0 else 0.0)

    expectancy_currency = (net_pnl / Decimal(str(total_trades))) if total_trades > 0 else Decimal("0")
    r_multiples = [float(t.pnl_r) for t in trades]
    expectancy_r = sum(r_multiples) / total_trades if total_trades > 0 else 0.0
    avg_r_multiple = expectancy_r

    max_dd_pct = 0.0
    max_dd_duration = 0
    current_dd_duration = 0
    peak = float(initial_equity)

    for snap in equity_curve:
        eq = float(snap.equity)
        if eq > peak:
            peak = eq
            current_dd_duration = 0
        else:
            dd = (peak - eq) / peak * 100.0
            if dd > max_dd_pct:
                max_dd_pct = dd
            current_dd_duration += 1
            if current_dd_duration > max_dd_duration:
                max_dd_duration = current_dd_duration

    sharpe_ratio = 0.0
    sortino_ratio = 0.0
    if len(equity_curve) > 1:
        equities = [float(s.equity) for s in equity_curve]
        returns = [(equities[i] - equities[i-1]) / equities[i-1] for i in range(1, len(equities))]
        if returns:
            mean_ret = sum(returns) / len(returns)
            variance = sum((r - mean_ret) ** 2 for r in returns) / len(returns)
            std_dev = math.sqrt(variance) if variance > 0 else 0.0
            if std_dev > 0:
                sharpe_ratio = (mean_ret - risk_free_rate) / std_dev * math.sqrt(252 * 390)

            downside_returns = [r for r in returns if r < 0]
            if downside_returns:
                downside_var = sum(r ** 2 for r in downside_returns) / len(downside_returns)
                downside_dev = math.sqrt(downside_var) if downside_var > 0 else 0.0
                if downside_dev > 0:
                    sortino_ratio = (mean_ret - risk_free_rate) / downside_dev * math.sqrt(252 * 390)

    max_wins = 0
    max_losses = 0
    cur_wins = 0
    cur_losses = 0
    for t in trades:
        if t.pnl > 0:
            cur_wins += 1
            cur_losses = 0
            if cur_wins > max_wins:
                max_wins = cur_wins
        elif t.pnl < 0:
            cur_losses += 1
            cur_wins = 0
            if cur_losses > max_losses:
                max_losses = cur_losses

    dow_breakdown: Dict[str, Dict[str, Any]] = {}
    session_breakdown: Dict[str, Dict[str, Any]] = {}

    for t in trades:
        dow = t.entry_time.strftime("%A")
        if dow not in dow_breakdown:
            dow_breakdown[dow] = {"trades": 0, "pnl": Decimal("0"), "wins": 0}
        dow_breakdown[dow]["trades"] += 1
        dow_breakdown[dow]["pnl"] += t.pnl
        if t.pnl > 0:
            dow_breakdown[dow]["wins"] += 1

        hour = t.entry_time.hour
        session_key = f"{hour:02d}:00-{hour+1:02d}:00 UTC"
        if session_key not in session_breakdown:
            session_breakdown[session_key] = {"trades": 0, "pnl": Decimal("0"), "wins": 0}
        session_breakdown[session_key]["trades"] += 1
        session_breakdown[session_key]["pnl"] += t.pnl
        if t.pnl > 0:
            session_breakdown[session_key]["wins"] += 1

    return PerformanceMetrics(
        initial_equity=initial_equity,
        final_equity=final_equity,
        net_pnl=net_pnl,
        total_return_pct=total_return_pct,
        total_trades=total_trades,
        winning_trades=winning_trades,
        losing_trades=losing_trades,
        win_rate=win_rate,
        profit_factor=profit_factor,
        expectancy_currency=expectancy_currency,
        expectancy_r=expectancy_r,
        avg_r_multiple=avg_r_multiple,
        max_drawdown_pct=max_dd_pct,
        max_drawdown_duration_bars=max_dd_duration,
        sharpe_ratio=sharpe_ratio,
        sortino_ratio=sortino_ratio,
        max_consecutive_wins=max_wins,
        max_consecutive_losses=max_losses,
        day_of_week_breakdown=dow_breakdown,
        session_breakdown=session_breakdown,
    )
