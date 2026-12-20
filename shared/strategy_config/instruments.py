from dataclasses import dataclass, field
from typing import Dict, List, Optional


@dataclass(frozen=True)
class InstrumentSpec:
    canonical_symbol: str
    display_name: str
    asset_class: str
    broker_aliases: List[str]
    enabled: bool = True
    environment: str = "DEMO"
    point_size: float = 0.01
    contract_size: float = 100.0
    max_spread_points: int = 500
    min_fvg_points: int = 50
    min_stop_points: int = 100
    max_stop_points: int = 1500
    displacement_atr_mult: float = 1.5
    max_zone_age_bars: int = 24
    risk_per_trade_pct: float = 1.00
    max_open_positions: int = 1
    session_start_utc: str = "07:00"
    session_end_utc: str = "17:00"
    trade_weekends: bool = False
    news_protection_enabled: bool = True
    news_currencies: List[str] = field(default_factory=lambda: ["USD"])
    pre_event_minutes: int = 5
    post_event_minutes: int = 5
    correlation_group: Optional[str] = None
    max_group_positions: int = 1


INSTRUMENT_REGISTRY: Dict[str, InstrumentSpec] = {
    "XAUUSD": InstrumentSpec(
        canonical_symbol="XAUUSD",
        display_name="Gold / US Dollar",
        asset_class="METALS",
        broker_aliases=["XAUUSD", "XAUUSDm", "GOLD", "GOLDm"],
        enabled=True,
        environment="DEMO",
        point_size=0.01,
        contract_size=100.0,
        max_spread_points=500,
        min_fvg_points=50,
        min_stop_points=100,
        max_stop_points=1500,
        displacement_atr_mult=1.5,
        max_zone_age_bars=24,
        risk_per_trade_pct=1.00,
        max_open_positions=1,
        session_start_utc="07:00",
        session_end_utc="17:00",
        trade_weekends=False,
        news_protection_enabled=True,
        news_currencies=["USD"],
    ),
    "BTCUSD": InstrumentSpec(
        canonical_symbol="BTCUSD",
        display_name="Bitcoin / US Dollar",
        asset_class="CRYPTO",
        broker_aliases=["BTCUSD", "BTCUSDm", "BTCUSD.a"],
        enabled=True,
        environment="DEMO",
        point_size=0.01,
        contract_size=1.0,
        max_spread_points=4500,
        min_fvg_points=500,
        min_stop_points=1500,
        max_stop_points=25000,
        displacement_atr_mult=1.6,
        max_zone_age_bars=36,
        risk_per_trade_pct=1.00,
        max_open_positions=1,
        session_start_utc="00:00",
        session_end_utc="24:00",
        trade_weekends=True,
        news_protection_enabled=True,
        news_currencies=["USD"],
    ),
    "EURUSD": InstrumentSpec(
        canonical_symbol="EURUSD",
        display_name="Euro / US Dollar",
        asset_class="FOREX",
        broker_aliases=["EURUSD", "EURUSDm", "EURUSD.a"],
        enabled=True,
        environment="DEMO",
        point_size=0.00001,
        contract_size=100000.0,
        max_spread_points=25,
        min_fvg_points=40,
        min_stop_points=80,
        max_stop_points=600,
        displacement_atr_mult=1.5,
        max_zone_age_bars=24,
        risk_per_trade_pct=1.00,
        max_open_positions=1,
        session_start_utc="07:00",
        session_end_utc="17:00",
        trade_weekends=False,
        news_protection_enabled=True,
        news_currencies=["EUR", "USD"],
    ),
    "NASDAQ100": InstrumentSpec(
        canonical_symbol="NASDAQ100",
        display_name="US Tech 100 Index",
        asset_class="INDICES",
        broker_aliases=["USTEC", "USTEC_x100m", "NAS100", "NAS100m", "NDX", "US100"],
        enabled=True,
        environment="DEMO",
        point_size=0.01,
        contract_size=1.0,
        max_spread_points=250,
        min_fvg_points=800,
        min_stop_points=1500,
        max_stop_points=15000,
        displacement_atr_mult=1.5,
        max_zone_age_bars=24,
        risk_per_trade_pct=1.00,
        max_open_positions=1,
        session_start_utc="13:30",
        session_end_utc="20:00",
        trade_weekends=False,
        news_protection_enabled=True,
        news_currencies=["USD"],
        correlation_group="US_EQUITY_INDEX",
        max_group_positions=1,
    ),
}

_ALIAS_INDEX: Dict[str, str] = {}
for _canon, _spec in INSTRUMENT_REGISTRY.items():
    _ALIAS_INDEX[_canon.upper()] = _canon
    for _alias in _spec.broker_aliases:
        _ALIAS_INDEX[_alias.upper()] = _canon


def resolve_symbol(raw_symbol: str) -> str:
    if not raw_symbol:
        raise ValueError("Empty symbol cannot be resolved.")
    cleaned = raw_symbol.strip()
    upper = cleaned.upper()
    if upper in _ALIAS_INDEX:
        return _ALIAS_INDEX[upper]
    stripped = cleaned.rstrip("mM._aA").upper()
    if stripped in _ALIAS_INDEX:
        return _ALIAS_INDEX[stripped]
    raise KeyError(f"Unregistered broker symbol: {raw_symbol}")


def get_instrument(symbol: str) -> InstrumentSpec:
    canon = resolve_symbol(symbol)
    return INSTRUMENT_REGISTRY[canon]


def list_enabled_instruments() -> List[InstrumentSpec]:
    return [spec for spec in INSTRUMENT_REGISTRY.values() if spec.enabled]


def instruments_affected_by_currency(currency: str) -> List[str]:
    ccy = currency.strip().upper()
    return [
        spec.canonical_symbol
        for spec in INSTRUMENT_REGISTRY.values()
        if spec.enabled and spec.news_protection_enabled and ccy in [c.upper() for c in spec.news_currencies]
    ]
