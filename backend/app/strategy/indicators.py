from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from typing import List, Optional, Sequence


class StructureBias(str, Enum):
    BULLISH = "BULLISH"
    BEARISH = "BEARISH"
    NEUTRAL = "NEUTRAL"


@dataclass(frozen=True)
class Bar:
    timestamp_utc: datetime
    open: float
    high: float
    low: float
    close: float
    tick_volume: float = 0.0

    @property
    def body_size(self) -> float:
        return abs(self.close - self.open)

    @property
    def is_bullish(self) -> bool:
        return self.close > self.open

    @property
    def is_bearish(self) -> bool:
        return self.close < self.open


@dataclass(frozen=True)
class SwingPivot:
    index: int
    timestamp_utc: datetime
    price: float
    kind: str  # "HIGH" or "LOW"
    confirmed_at_index: int
    consumed: bool = False


def compute_atr14(bars: Sequence[Bar], period: int = 14) -> List[Optional[float]]:
    """
    Compute Wilder's Average True Range over closed bars.
    Returns a list aligned 1:1 with `bars`, where entries prior to `period` are None.
    """
    n = len(bars)
    atr: List[Optional[float]] = [None] * n
    if n <= period:
        return atr

    true_ranges: List[float] = [0.0] * n
    true_ranges[0] = bars[0].high - bars[0].low
    for i in range(1, n):
        prev_close = bars[i - 1].close
        high = bars[i].high
        low = bars[i].low
        true_ranges[i] = max(
            high - low,
            abs(high - prev_close),
            abs(low - prev_close),
        )

    initial_sum = sum(true_ranges[1 : period + 1])
    prev_atr = initial_sum / float(period)
    atr[period] = prev_atr

    alpha = 1.0 / float(period)
    for i in range(period + 1, n):
        prev_atr = (prev_atr * (period - 1) + true_ranges[i]) * alpha
        atr[i] = prev_atr

    return atr


def detect_confirmed_pivots(
    bars: Sequence[Bar],
    left: int = 2,
    right: int = 2,
    as_of_index: Optional[int] = None,
) -> List[SwingPivot]:
    """
    Detect non-repainting fractal swing highs and lows using `left` and `right` closed bars.
    A pivot at index `p` is strictly confirmed only once bar `p + right` has closed
    (`p + right <= max_closed_idx`), eliminating look-ahead bias.
    """
    n = len(bars)
    max_closed_idx = (n - 1) if as_of_index is None else min(as_of_index, n - 1)
    if max_closed_idx < left + right:
        return []

    pivots: List[SwingPivot] = []
    last_candidate = max_closed_idx - right

    for p in range(left, last_candidate + 1):
        center = bars[p]
        is_swing_high = True
        is_swing_low = True

        for offset in range(1, left + 1):
            if bars[p - offset].high >= center.high:
                is_swing_high = False
            if bars[p - offset].low <= center.low:
                is_swing_low = False

        for offset in range(1, right + 1):
            if bars[p + offset].high > center.high:
                is_swing_high = False
            if bars[p + offset].low < center.low:
                is_swing_low = False

        confirmed_idx = p + right
        if is_swing_high:
            pivots.append(
                SwingPivot(
                    index=p,
                    timestamp_utc=center.timestamp_utc,
                    price=center.high,
                    kind="HIGH",
                    confirmed_at_index=confirmed_idx,
                )
            )
        if is_swing_low:
            pivots.append(
                SwingPivot(
                    index=p,
                    timestamp_utc=center.timestamp_utc,
                    price=center.low,
                    kind="LOW",
                    confirmed_at_index=confirmed_idx,
                )
            )

    pivots.sort(key=lambda item: (item.confirmed_at_index, item.index, item.kind))
    return pivots


def evaluate_structure_bias(
    bars: Sequence[Bar],
    left: int = 2,
    right: int = 2,
    require_neutral_transition: bool = True,
) -> List[StructureBias]:
    """
    Compute bar-by-bar directional structure bias from closed-bar confirmed pivots.
    When `require_neutral_transition` is True, a confirmed bullish regime cannot flip
    directly to bearish without first passing through NEUTRAL on a structure break,
    and vice versa.
    """
    n = len(bars)
    biases: List[StructureBias] = [StructureBias.NEUTRAL] * n
    if n < left + right + 1:
        return biases

    all_pivots = detect_confirmed_pivots(bars, left=left, right=right, as_of_index=n - 1)
    pivots_by_confirm: dict[int, List[SwingPivot]] = {}
    for p in all_pivots:
        pivots_by_confirm.setdefault(p.confirmed_at_index, []).append(p)

    swing_highs: List[SwingPivot] = []
    swing_lows: List[SwingPivot] = []
    current_bias = StructureBias.NEUTRAL

    for i in range(n):
        for p in pivots_by_confirm.get(i, ()):
            if p.kind == "HIGH":
                swing_highs.append(p)
            else:
                swing_lows.append(p)

        if len(swing_highs) >= 2 and len(swing_lows) >= 2:
            h1, h2 = swing_highs[-2].price, swing_highs[-1].price
            l1, l2 = swing_lows[-2].price, swing_lows[-1].price
            close_price = bars[i].close

            bullish_structure = (h2 > h1 and l2 > l1) or (close_price > h2 and l2 >= l1)
            bearish_structure = (h2 < h1 and l2 < l1) or (close_price < l2 and h2 <= h1)

            if bullish_structure and not bearish_structure:
                target = StructureBias.BULLISH
            elif bearish_structure and not bullish_structure:
                target = StructureBias.BEARISH
            else:
                target = StructureBias.NEUTRAL

            if require_neutral_transition:
                if current_bias == StructureBias.BULLISH and target == StructureBias.BEARISH:
                    current_bias = StructureBias.NEUTRAL
                elif current_bias == StructureBias.BEARISH and target == StructureBias.BULLISH:
                    current_bias = StructureBias.NEUTRAL
                else:
                    current_bias = target
            else:
                current_bias = target

        biases[i] = current_bias

    return biases


def resample_closed_bars(
    bars: Sequence[Bar],
    timeframe_minutes: int,
) -> List[Bar]:
    """
    Aggregate lower-timeframe closed UTC bars into strictly closed higher-timeframe bars
    (e.g., 60 for H1, 240 for H4). Incomplete trailing buckets are omitted so callers
    never inspect an unclosed higher-timeframe candle.
    """
    if not bars or timeframe_minutes <= 0:
        return []

    bucket_seconds = timeframe_minutes * 60
    buckets: dict[int, List[Bar]] = {}

    for bar in bars:
        ts = bar.timestamp_utc
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        epoch = int(ts.timestamp())
        bucket_start = (epoch // bucket_seconds) * bucket_seconds
        buckets.setdefault(bucket_start, []).append(bar)

    sorted_keys = sorted(buckets.keys())
    if not sorted_keys:
        return []

    last_key = sorted_keys[-1]
    last_bar = buckets[last_key][-1]
    last_bar_epoch = int(
        (
            last_bar.timestamp_utc.replace(tzinfo=timezone.utc)
            if last_bar.timestamp_utc.tzinfo is None
            else last_bar.timestamp_utc
        ).timestamp()
    )
    expected_final_bar_start = last_key + bucket_seconds - 60
    if last_bar_epoch < expected_final_bar_start:
        sorted_keys = sorted_keys[:-1]

    aggregated: List[Bar] = []
    for key in sorted_keys:
        group = buckets[key]
        aggregated.append(
            Bar(
                timestamp_utc=datetime.fromtimestamp(key, tz=timezone.utc),
                open=group[0].open,
                high=max(b.high for b in group),
                low=min(b.low for b in group),
                close=group[-1].close,
                tick_volume=sum(b.tick_volume for b in group),
            )
        )

    return aggregated
