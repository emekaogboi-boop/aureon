from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal, Optional
import polars as pl

from backend.app.backtester.engine import (
    AutopsyEvent, BacktestEngine, BacktestResult, ClosedTrade, EquitySnapshot, SESSION_END, SESSION_START
)
from backend.app.strategy.break_retest import BreakRetestConfig, generate_break_retest_signals
from backend.app.strategy.breaker_block import BreakerBlockConfig, generate_breaker_block_signals
from backend.app.strategy.indicators import Bar, resample_closed_bars
from shared.strategy_config.config_loader import StrategyConfig

StrategyId = Literal["STRAT_01_LIQUIDITY_CHOCH_FVG", "STRAT_02_BREAK_RETEST", "STRAT_03_BREAKER_BLOCK", "PORTFOLIO_ALL"]
PRIORITY_ORDER = {"STRAT_01_LIQUIDITY_CHOCH_FVG": 1, "STRAT_02_BREAK_RETEST": 2, "STRAT_03_BREAKER_BLOCK": 3}

def _df_to_bars(df: pl.DataFrame) -> list[Bar]:
    return [
        Bar(
            timestamp_utc=r["timestamp_utc"] if r["timestamp_utc"].tzinfo else r["timestamp_utc"].replace(tzinfo=timezone.utc),
            open=float(r["open"]), high=float(r["high"]), low=float(r["low"]), close=float(r["close"]),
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
    strat01_res: Optional[BacktestResult] = None
    if strategy_id in ("STRAT_01_LIQUIDITY_CHOCH_FVG", "PORTFOLIO_ALL"):
        s1_engine = BacktestEngine(bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15, config=config, initial_equity=initial_equity)
        strat01_res = s1_engine.run(start=start, end=end, strategy_id="STRAT_01_LIQUIDITY_CHOCH_FVG")
        if strategy_id == "STRAT_01_LIQUIDITY_CHOCH_FVG":
            return strat01_res

    start_dt = start or bid_m1["timestamp_utc"][0]
    end_dt = end or bid_m1["timestamp_utc"][-1]
    m5_bid_bars = _df_to_bars(bid_m5.filter((bid_m5["timestamp_utc"] >= start_dt) & (bid_m5["timestamp_utc"] <= end_dt)))
    m5_ask_bars = _df_to_bars(ask_m5.filter((ask_m5["timestamp_utc"] >= start_dt) & (ask_m5["timestamp_utc"] <= end_dt)))
    m15_bid_bars = _df_to_bars(bid_m15.filter((bid_m15["timestamp_utc"] >= start_dt) & (bid_m15["timestamp_utc"] <= end_dt)))
    h1_bid_bars = resample_closed_bars(m15_bid_bars, 60)
    h4_bid_bars = resample_closed_bars(m15_bid_bars, 240)

    candidates: list[dict] = []
    if strategy_id == "PORTFOLIO_ALL" and strat01_res is not None:
        for t in strat01_res.trades:
            candidates.append({
                "strategy_id": "STRAT_01_LIQUIDITY_CHOCH_FVG", "timestamp_utc": t.entry_time,
                "direction": t.direction, "entry_price": float(t.entry_price),
                "stop_loss": float(t.exit_price), "take_profit": float(t.exit_price),
                "be_trigger": None, "risk_pct": float(config.risk_per_trade_pct) / 100.0,
                "native_trade": t,
            })

    if strategy_id in ("STRAT_02_BREAK_RETEST", "PORTFOLIO_ALL"):
        for s in generate_break_retest_signals(m5_bid_bars, m5_ask_bars, m15_bid_bars, h1_bid_bars, BreakRetestConfig()):
            candidates.append({
                "strategy_id": s.strategy_id, "timestamp_utc": s.timestamp_utc,
                "direction": "long" if s.direction == "LONG" else "short",
                "entry_price": s.entry_price, "stop_loss": s.stop_loss, "take_profit": s.take_profit,
                "be_trigger": s.breakeven_trigger_price, "risk_pct": s.risk_per_trade_pct,
                "native_trade": None,
            })

    if strategy_id in ("STRAT_03_BREAKER_BLOCK", "PORTFOLIO_ALL"):
        for s in generate_breaker_block_signals(m5_bid_bars, m5_ask_bars, m15_bid_bars, h1_bid_bars, h4_bid_bars, BreakerBlockConfig()):
            candidates.append({
                "strategy_id": s.strategy_id, "timestamp_utc": s.timestamp_utc,
                "direction": "long" if s.direction == "LONG" else "short",
                "entry_price": s.entry_price, "stop_loss": s.stop_loss, "take_profit": s.take_profit,
                "be_trigger": s.breakeven_trigger_price, "risk_pct": s.risk_per_trade_pct,
                "native_trade": None,
            })

    candidates.sort(key=lambda c: (c["timestamp_utc"], PRIORITY_ORDER[c["strategy_id"]]))
    equity = initial_equity
    peak_equity = initial_equity
    trades: list[ClosedTrade] = []
    curve: list[EquitySnapshot] = []
    autopsy: list[AutopsyEvent] = []
    open_pos: Optional[dict] = None
    sig_idx = 0

    for b_bid, b_ask in zip(m5_bid_bars, m5_ask_bars):
        bar_end = b_bid.timestamp_utc + timedelta(minutes=5)
        if open_pos is not None:
            nt: Optional[ClosedTrade] = open_pos.get("native_trade")
            if nt is not None:
                if bar_end >= nt.exit_time:
                    equity += nt.pnl
                    peak_equity = max(peak_equity, equity)
                    trades.append(nt)
                    autopsy.append(AutopsyEvent(nt.exit_time, f"{nt.exit_reason}_hit", {"strategy": "STRAT_01_LIQUIDITY_CHOCH_FVG", "pnl": float(nt.pnl)}))
                    open_pos = None
            else:
                d = open_pos["direction"]
                sl_p, tp_p, be_p = open_pos["sl"], open_pos["tp"], open_pos["be"]
                if be_p is not None and not open_pos["be_armed"]:
                    if (d == "long" and b_bid.high >= be_p) or (d == "short" and b_ask.low <= be_p):
                        open_pos["sl"] = open_pos["entry"]
                        open_pos["be_armed"] = True
                        sl_p = open_pos["sl"]
                hit_sl = (b_bid.low <= sl_p) if d == "long" else (b_ask.high >= sl_p)
                hit_tp = (b_bid.high >= tp_p) if d == "long" else (b_ask.low <= tp_p)
                if hit_sl or hit_tp:
                    exit_p = sl_p if hit_sl else tp_p
                    reason = "sl" if hit_sl else "tp"
                    raw_pnl = ((exit_p - open_pos["entry"]) if d == "long" else (open_pos["entry"] - exit_p)) * open_pos["size"]
                    pnl = raw_pnl.quantize(Decimal("0.01"), ROUND_HALF_UP)
                    pnl_r = (pnl / open_pos["risk_amt"]).quantize(Decimal("0.01"), ROUND_HALF_UP) if open_pos["risk_amt"] > 0 else Decimal("0")
                    equity += pnl
                    peak_equity = max(peak_equity, equity)
                    trades.append(ClosedTrade(d, open_pos["entry"], open_pos["entry_time"], exit_p, bar_end, reason, pnl, pnl_r, open_pos["risk_amt"], open_pos["size"], Decimal("0"), Decimal("0")))
                    open_pos = None

        while sig_idx < len(candidates) and candidates[sig_idx]["timestamp_utc"] <= bar_end:
            cand = candidates[sig_idx]
            sig_idx += 1
            if open_pos is not None:
                continue
            nt = cand.get("native_trade")
            if nt is not None:
                open_pos = {"native_trade": nt, "direction": nt.direction}
                autopsy.append(AutopsyEvent(nt.entry_time, "entry_filled", {"strategy": "STRAT_01_LIQUIDITY_CHOCH_FVG"}))
            elif SESSION_START <= bar_end.timetz() < SESSION_END:
                entry = Decimal(str(cand["entry_price"]))
                sl = Decimal(str(cand["stop_loss"]))
                tp = Decimal(str(cand["take_profit"]))
                risk_unit = abs(entry - sl)
                if risk_unit > 0:
                    risk_amt = equity * Decimal(str(cand["risk_pct"]))
                    size = (risk_amt / risk_unit).quantize(Decimal("0.01"), ROUND_HALF_UP)
                    if size > 0:
                        open_pos = {"direction": cand["direction"], "entry": entry, "entry_time": cand["timestamp_utc"], "sl": sl, "tp": tp, "be": Decimal(str(cand["be_trigger"])) if cand["be_trigger"] else None, "be_armed": False, "risk_amt": risk_amt, "size": size}
                        autopsy.append(AutopsyEvent(cand["timestamp_utc"], "entry_filled", {"strategy": cand["strategy_id"]}))

        dd = ((peak_equity - equity) / peak_equity) if peak_equity > 0 else Decimal("0")
        curve.append(EquitySnapshot(bar_end, equity, dd, Decimal("0"), open_pos is not None))

    return BacktestResult(trades=trades, equity_curve=curve, autopsy_log=autopsy, config=config, start_time=start_dt, end_time=end_dt, initial_equity=initial_equity, final_equity=equity)
