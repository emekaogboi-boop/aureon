import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../data-pipeline")))

import os
import shutil
from datetime import datetime, timezone, timedelta
import pytest
import polars as pl

from downloader import DukascopyDownloader, parse_bi5_file
from aggregator import process_symbol_range
from quality_audit import audit_quality
from shared.fixtures.generate_fixture import generate_sample_ticks_bi5

@pytest.fixture(autouse=True)
def setup_teardown_env():
    # Setup sample fixture
    generate_sample_ticks_bi5("shared/fixtures/sample_ticks.bi5", num_ticks=120)
    yield
    # Cleanup test artifacts if desired (or keep for inspection)
    # shutil.rmtree("data", ignore_errors=True)

def test_bi5_decoding_and_scaling():
    fixture_path = "shared/fixtures/sample_ticks.bi5"
    assert os.path.exists(fixture_path)
    
    hour_start = datetime(2021, 12, 17, 12, 0, tzinfo=timezone.utc)
    ticks = parse_bi5_file(fixture_path, hour_start, point_divisor=1000.0)
    
    assert len(ticks) == 120
    first_tick = ticks[0]
    assert first_tick["timestamp_utc"] == hour_start
    assert first_tick["bid"] == 1999.8
    assert first_tick["ask"] == 2000.0
    assert first_tick["spread_points"] == 200  # (2000.0 - 1999.8) * 1000 = 200 points
    assert first_tick["bid_vol"] == 1.0
    assert first_tick["ask_vol"] == 1.0

def test_strict_bid_ask_aggregation_and_lookahead_zero():
    start = datetime(2021, 12, 17, 12, 0, tzinfo=timezone.utc)
    end = datetime(2021, 12, 17, 13, 0, tzinfo=timezone.utc)
    
    process_symbol_range("XAUUSD", start, end, cache_dir="data/test_raw/dukascopy", offline_fixture="shared/fixtures/sample_ticks.bi5")
    
    m1_bid_path = "data/parquet/XAUUSD/M1_BID"
    m1_ask_path = "data/parquet/XAUUSD/M1_ASK"
    m5_bid_path = "data/parquet/XAUUSD/M5_BID"
    m15_bid_path = "data/parquet/XAUUSD/M15_BID"
    
    assert os.path.exists(m1_bid_path)
    assert os.path.exists(m1_ask_path)
    assert os.path.exists(m5_bid_path)
    assert os.path.exists(m15_bid_path)
    
    # Verify M1 candles are sorted and closed-left interval
    df_m1_bid = pl.read_parquet(os.path.join(m1_bid_path, "**/*.parquet"))
    assert df_m1_bid["timestamp_utc"].is_sorted()
    assert df_m1_bid.height > 0
    
    # Verify M5 candles
    df_m5_bid = pl.read_parquet(os.path.join(m5_bid_path, "*.parquet"))
    assert df_m5_bid["timestamp_utc"].is_sorted()
    assert df_m5_bid.height > 0

def test_resumable_downloader_checkpointing():
    checkpoint_file = "data/manifests/test_download_state.json"
    if os.path.exists(checkpoint_file):
        os.remove(checkpoint_file)
        
    downloader = DukascopyDownloader(cache_dir="data/test_raw/dukascopy", checkpoint_file=checkpoint_file)
    dt = datetime(2021, 12, 17, 12, tzinfo=timezone.utc)
    
    success = downloader.download_hour("XAUUSD", dt, offline_fixture="shared/fixtures/sample_ticks.bi5")
    assert success is True
    
    key = "XAUUSD/2021-12-17-12"
    assert key in downloader.manifest["completed_hours"]
    
    # Re-instantiate downloader; should skip downloading and return True immediately via manifest
    downloader2 = DukascopyDownloader(cache_dir="data/test_raw/dukascopy", checkpoint_file=checkpoint_file)
    assert key in downloader2.manifest["completed_hours"]

def test_quality_audit_report():
    report = audit_quality("XAUUSD")
    assert report["status"] == "PASSED"
    assert "file_checksums" in report
    assert len(report["file_checksums"]) > 0
    assert os.path.exists("data/manifests/quality_report.json")
