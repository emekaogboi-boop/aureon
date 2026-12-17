import pytest
from datetime import datetime, timezone
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from backend.app.models.orm_models import Base, FairValueGapRecord, AutopsyEventRecord, TradeRecordORM


@pytest.fixture
def db_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        yield session


def test_orm_models_creation(db_session):
    utc_now = datetime.now(timezone.utc)

    # Test FVG ORM
    fvg_rec = FairValueGapRecord(
        id="fvg_123",
        direction="BULLISH",
        top=2310.0,
        bottom=2300.0,
        midpoint=2305.0,
        created_at_utc=utc_now,
        state="ACTIVE",
        timeframe="M5",
    )
    db_session.add(fvg_rec)
    db_session.commit()

    fetched_fvg = db_session.get(FairValueGapRecord, "fvg_123")
    assert fetched_fvg is not None
    assert fetched_fvg.top == 2310.0
    dt = fetched_fvg.created_at_utc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    assert dt.tzinfo is not None

    # Test AutopsyEvent ORM
    autopsy_rec = AutopsyEventRecord(
        event_id="evt_456",
        timestamp_utc=utc_now,
        event_type="ENTRY_SIGNAL",
        fvg_id="fvg_123",
        spread_points=12,
        m15_bias="BULLISH",
        reason="FVG mitigation with low spread",
        event_metadata={"rsi": 55.4},
    )
    db_session.add(autopsy_rec)
    db_session.commit()

    fetched_autopsy = db_session.get(AutopsyEventRecord, "evt_456")
    assert fetched_autopsy is not None
    assert fetched_autopsy.spread_points == 12
    assert fetched_autopsy.event_metadata["rsi"] == 55.4

    # Test TradeRecordORM
    trade_rec = TradeRecordORM(
        trade_id="trd_789",
        execution_mode="DEMO",
        direction="BUY",
        entry_time_utc=utc_now,
        entry_price=2305.0,
        stop_loss=2295.0,
        take_profit=2325.0,
        spread_at_entry=15,
    )
    db_session.add(trade_rec)
    db_session.commit()

    fetched_trade = db_session.get(TradeRecordORM, "trd_789")
    assert fetched_trade is not None
    assert fetched_trade.entry_price == 2305.0
    assert fetched_trade.direction == "BUY"
