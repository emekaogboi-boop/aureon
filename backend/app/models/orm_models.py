from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy import String, Float, Integer, DateTime, JSON, Text
from datetime import datetime, timezone


class Base(DeclarativeBase):
    pass


class FairValueGapRecord(Base):
    __tablename__ = "fair_value_gaps"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    direction: Mapped[str] = mapped_column(String(16), nullable=False)
    top: Mapped[float] = mapped_column(Float, nullable=False)
    bottom: Mapped[float] = mapped_column(Float, nullable=False)
    midpoint: Mapped[float] = mapped_column(Float, nullable=False)
    created_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    state: Mapped[str] = mapped_column(String(32), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(16), nullable=False)


class AutopsyEventRecord(Base):
    __tablename__ = "autopsy_events"

    event_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    timestamp_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    fvg_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    spread_points: Mapped[int] = mapped_column(Integer, nullable=False)
    m15_bias: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    event_metadata: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class TradeRecordORM(Base):
    __tablename__ = "trade_records"

    trade_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    execution_mode: Mapped[str] = mapped_column(String(16), nullable=False)
    direction: Mapped[str] = mapped_column(String(8), nullable=False)
    entry_time_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    exit_time_utc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    entry_price: Mapped[float] = mapped_column(Float, nullable=False)
    stop_loss: Mapped[float] = mapped_column(Float, nullable=False)
    take_profit: Mapped[float] = mapped_column(Float, nullable=False)
    exit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    pnl_r: Mapped[float | None] = mapped_column(Float, nullable=True)
    spread_at_entry: Mapped[int] = mapped_column(Integer, nullable=False)
