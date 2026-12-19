from datetime import datetime, timezone, time
from typing import List, Dict, Any, Optional, Tuple
import uuid

from shared.schemas.events import Candle, Tick, FairValueGap, FVGState, AutopsyEvent, TradeRecord, PriceSide
from shared.strategy_config.config_loader import load_config, StrategyConfig
from backend.app.strategy.structure import (
    calculate_atr,
    detect_swing_points,
    determine_m15_bias,
    detect_liquidity_sweep,
    detect_choch_and_displacement,
)


class FVGManager:
    """
    Deterministic FVG engine and execution manager.
    """
    def __init__(self, config: Optional[StrategyConfig] = None):
        self.config = config or load_config()
        self.fvgs: List[FairValueGap] = []
        self.autopsy_logs: List[AutopsyEvent] = []
        self.trades: List[TradeRecord] = []
        self.daily_trade_counts: Dict[str, int] = {}
        self.consecutive_losses: int = 0
        self.open_positions_count: int = 0

    def emit_autopsy(self, event_type: str, fvg_id: Optional[str], spread_points: int, m15_bias: str, reason: str, metadata: Optional[Dict[str, Any]] = None) -> AutopsyEvent:
        evt = AutopsyEvent(
            event_id=f"evt_{uuid.uuid4().hex[:12]}",
            timestamp_utc=datetime.now(timezone.utc),
            event_type=event_type,
            fvg_id=fvg_id,
            spread_points=spread_points,
            m15_bias=m15_bias,
            reason=reason,
            metadata=metadata or {}
        )
        self.autopsy_logs.append(evt)
        return evt

    def is_within_session(self, dt: datetime) -> bool:
        t = dt.time()
        start_parts = self.config.session_start_utc.split(":")
        end_parts = self.config.session_end_utc.split(":")
        start_t = time(int(start_parts[0]), int(start_parts[1]))
        end_t = time(int(end_parts[0]), int(end_parts[1]))
        return start_t <= t <= end_t

    def detect_fvgs(self, candles: List[Candle], side: PriceSide = PriceSide.BID, timeframe: str = "M5") -> List[FairValueGap]:
        if len(candles) < 3:
            return []
        c3 = candles[-3]
        c2 = candles[-2]
        c1 = candles[-1]
        detected = []
        min_gap = 0.30 if timeframe == "M5" else 0.05
        if side == PriceSide.BID:
            if c1.low > c3.high:
                gap = c1.low - c3.high
                if gap >= min_gap:
                    top = c1.low
                    bottom = c3.high
                    midpoint = (top + bottom) / 2.0
                    detected.append(FairValueGap(direction="BULLISH", top=top, bottom=bottom, midpoint=midpoint, created_at_utc=c1.timestamp_utc, state=FVGState.DETECTED, timeframe=timeframe))
        else:
            if c1.high < c3.low:
                gap = c3.low - c1.high
                if gap >= min_gap:
                    top = c3.low
                    bottom = c1.high
                    midpoint = (top + bottom) / 2.0
                    detected.append(FairValueGap(direction="BEARISH", top=top, bottom=bottom, midpoint=midpoint, created_at_utc=c1.timestamp_utc, state=FVGState.DETECTED, timeframe=timeframe))
        return detected

    def refine_with_m1(self, m5_fvg: FairValueGap, m1_candles: List[Candle]) -> float:
        m1_fvgs = []
        if len(m1_candles) >= 3:
            m1_detected = self.detect_fvgs(m1_candles, side=PriceSide.BID if m5_fvg.direction == "BULLISH" else PriceSide.ASK, timeframe="M1")
            for mf in m1_detected:
                if mf.direction == m5_fvg.direction and mf.bottom >= m5_fvg.bottom and mf.top <= m5_fvg.top:
                    m1_fvgs.append(mf)
        if m1_fvgs:
            return m1_fvgs[-1].midpoint
    def update_lifecycle(self, current_candle: Candle, current_tick: Tick, m15_bias: str, m1_candles: List[Candle]) -> Optional[TradeRecord]:
        trade_executed = None
        for fvg in self.fvgs:
            # First check session expiration for active/confirmed/detected FVGs
            if not self.is_within_session(current_tick.timestamp_utc):
                fvg.state = FVGState.EXPIRED
                self.emit_autopsy("GATE_REJECTED_SESSION", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "Outside session window")
                continue

            if fvg.state == FVGState.DETECTED:
                fvg.state = FVGState.CONFIRMED
                self.emit_autopsy("FVG_CONFIRMED", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "FVG confirmed")
            elif fvg.state == FVGState.CONFIRMED:
                fvg.state = FVGState.ACTIVE
                self.emit_autopsy("FVG_ACTIVE", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "FVG active")
            
            if fvg.state in (FVGState.ACTIVE, FVGState.APPROACHING, FVGState.CONFIRMED):
                if fvg.direction == "BULLISH":
                    if current_tick.ask <= fvg.midpoint and current_tick.ask >= fvg.bottom:
                        fvg.state = FVGState.TOUCHED
                        self.emit_autopsy("FVG_TOUCHED", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "Ask reached Bullish FVG midpoint")
                        trade_executed = self._evaluate_execution_gate(fvg, current_tick, m15_bias, m1_candles)
                    elif current_tick.ask <= fvg.top + 5.0 and current_tick.ask > fvg.midpoint:
                        fvg.state = FVGState.APPROACHING
                    elif current_tick.ask < fvg.bottom:
                        fvg.state = FVGState.MITIGATED
                        self.emit_autopsy("FVG_MITIGATED", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "Bullish FVG mitigated")
                else:
                    if current_tick.bid >= fvg.midpoint and current_tick.bid <= fvg.top:
                        fvg.state = FVGState.TOUCHED
                        self.emit_autopsy("FVG_TOUCHED", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "Bid reached Bearish FVG midpoint")
                        trade_executed = self._evaluate_execution_gate(fvg, current_tick, m15_bias, m1_candles)
                    elif current_tick.bid >= fvg.bottom - 5.0 and current_tick.bid < fvg.midpoint:
                        fvg.state = FVGState.APPROACHING
                    elif current_tick.bid > fvg.top:
                        fvg.state = FVGState.MITIGATED
                        self.emit_autopsy("FVG_MITIGATED", fvg.created_at_utc.isoformat(), current_tick.spread_points, m15_bias, "Bearish FVG mitigated")
        return trade_executed


    def _evaluate_execution_gate(self, fvg: FairValueGap, tick: Tick, m15_bias: str, m1_candles: List[Candle]) -> Optional[TradeRecord]:
        if not self.is_within_session(tick.timestamp_utc):
            fvg.state = FVGState.EXPIRED
            self.emit_autopsy("GATE_REJECTED_SESSION", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Outside session")
            return None
        if tick.spread_points > self.config.max_spread_points:
            fvg.state = FVGState.EXPIRED
            self.emit_autopsy("GATE_REJECTED_SPREAD", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Spread exceeded")
            return None
        if self.open_positions_count >= self.config.max_open_positions:
            self.emit_autopsy("GATE_REJECTED_POSITIONS", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Max positions")
            return None
        date_str = tick.timestamp_utc.strftime("%Y-%m-%d")
        if self.daily_trade_counts.get(date_str, 0) >= self.config.max_trades_per_day:
            self.emit_autopsy("GATE_REJECTED_DAILY_LIMIT", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Daily limit")
            return None
        if self.consecutive_losses >= self.config.consecutive_loss_pause:
            self.emit_autopsy("GATE_REJECTED_CONSECUTIVE_LOSS", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Consecutive losses")
            return None
        if fvg.direction == "BULLISH" and m15_bias != "BULLISH":
            fvg.state = FVGState.INVALIDATED
            self.emit_autopsy("GATE_REJECTED_BIAS", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Bias mismatch")
            return None
        if fvg.direction == "BEARISH" and m15_bias != "BEARISH":
            fvg.state = FVGState.INVALIDATED
            self.emit_autopsy("GATE_REJECTED_BIAS", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Bias mismatch")
            return None
            
        refined_midpoint = self.refine_with_m1(fvg, m1_candles)
        if fvg.direction == "BULLISH":
            direction = "BUY"
            entry_price = tick.ask
            stop_loss = fvg.bottom - 2.0
            risk = entry_price - stop_loss
            take_profit = entry_price + (risk * self.config.target_rr)
        else:
            direction = "SELL"
            entry_price = tick.bid
            stop_loss = fvg.top + 2.0
            risk = stop_loss - entry_price
            take_profit = entry_price - (risk * self.config.target_rr)
            
        fvg.state = FVGState.TRADED
        self.open_positions_count += 1
        self.daily_trade_counts[date_str] = self.daily_trade_counts.get(date_str, 0) + 1
        
        trade = TradeRecord(
            trade_id=f"trd_{uuid.uuid4().hex[:12]}",
            execution_mode=self.config.execution_mode,
            direction=direction,
            entry_time_utc=tick.timestamp_utc,
            entry_price=entry_price,
            stop_loss=stop_loss,
            take_profit=take_profit,
            spread_at_entry=tick.spread_points
        )
        self.trades.append(trade)
        self.emit_autopsy("TRADE_EXECUTED", fvg.created_at_utc.isoformat(), tick.spread_points, m15_bias, "Trade executed", {"trade_id": trade.trade_id})
        return trade
