#!/usr/bin/env python3
"""
Aureon Data Pipeline Orchestrator
Runs the complete Dukascopy download and Parquet aggregation for XAUUSD 2021-12-18 → 2026-12-18
with SHA-256 verification and progress reporting.
"""

import sys
import hashlib
import os
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from downloader import DukascopyDownloader, parse_bi5_file
import polars as pl

def compute_file_sha256(file_path: str) -> str:
    """Compute SHA-256 hash of a file."""
    sha256_hash = hashlib.sha256()
    with open(file_path, "rb") as f:
        for byte_block in iter(lambda: f.read(4096), b""):
            sha256_hash.update(byte_block)
    return sha256_hash.hexdigest()

def run_data_pipeline():
    """Execute full XAUUSD data pipeline: download, aggregate, verify."""
    
    print("=" * 80)
    print("Aureon Data Pipeline: XAUUSD 2021-12-18 to 2026-12-18")
    print("=" * 80)
    print()
    
    start_dt = datetime(2021, 12, 18, 0, 0, tzinfo=timezone.utc)
    end_dt = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
    symbol = "XAUUSD"
    
    print(f"[1/4] Initializing Dukascopy downloader...")
    downloader = DukascopyDownloader(cache_dir="data/raw/dukascopy")
    print(f"      Cache directory: {downloader.cache_dir}")
    print(f"      Checkpoint file: {downloader.checkpoint_file}")
    print()
    
    print(f"[2/4] Downloading hourly .bi5 files from Dukascopy...")
    print(f"      Symbol: {symbol}")
    print(f"      Period: {start_dt.date()} to {end_dt.date()}")
    print(f"      Total days: {(end_dt - start_dt).days + 1}")
    
    downloader.fetch_range(symbol, start_dt, end_dt, offline_fixture=None)
    
    completed = len(downloader.manifest["completed_hours"])
    failed = len(downloader.manifest["failed_hours"])
    print(f"      Completed: {completed} hours")
    print(f"      Failed/404: {failed} hours")
    print()
    
    print(f"[3/4] Parsing .bi5 files and aggregating into M1/M5/M15 Parquet...")
    
    all_ticks = []
    curr = start_dt.replace(minute=0, second=0, microsecond=0)
    hour_count = 0
    
    while curr <= end_dt:
        file_path = downloader.get_hour_path(symbol, curr)
        if os.path.exists(file_path):
            hour_ticks = parse_bi5_file(file_path, curr, point_divisor=1000.0)
            all_ticks.extend(hour_ticks)
            hour_count += 1
        if hour_count % 24 == 0 and hour_count > 0:
            print(f"      Processed {hour_count} hours... (up to {curr.date()})")
        curr += timedelta(hours=1)
    
    if not all_ticks:
        print(f"      ERROR: No ticks found for {symbol}")
        return False
    
    print(f"      Total ticks parsed: {len(all_ticks):,}")
    
    df = pl.DataFrame(all_ticks)
    df = df.sort("timestamp_utc")
    print(f"      DataFrame rows: {len(df):,}")
    print(f"      Date range: {df['timestamp_utc'].min()} to {df['timestamp_utc'].max()}")
    print()
    
    parquet_base_dir = "data/parquet"
    os.makedirs(parquet_base_dir, exist_ok=True)
    
    for side in ["BID", "ASK"]:
        price_col = "bid" if side == "BID" else "ask"
        vol_col = "bid_vol" if side == "BID" else "ask_vol"
        
        print(f"      Aggregating {side} price data...")
        
        m1_df = (
            df.group_by_dynamic(
                "timestamp_utc",
                every="1m",
                closed="left",
                label="left"
            )
            .agg([
                pl.col(price_col).first().alias("open"),
                pl.col(price_col).max().alias("high"),
                pl.col(price_col).min().alias("low"),
                pl.col(price_col).last().alias("close"),
                pl.col(vol_col).sum().alias("tick_volume")
            ])
            .filter(pl.col("open").is_not_null())
        )
        
        m1_out_dir = os.path.join(parquet_base_dir, symbol, f"M1_{side}")
        os.makedirs(m1_out_dir, exist_ok=True)
        m1_file_path = os.path.join(m1_out_dir, "data.parquet")
        m1_df.write_parquet(m1_file_path, use_pyarrow=True, compression="zstd")
        m1_size = os.path.getsize(m1_file_path) / (1024 * 1024)
        print(f"        M1_{side}: {len(m1_df):,} candles, {m1_size:.2f} MB")

        
        m5_df = (
            m1_df.group_by_dynamic(
                "timestamp_utc",
                every="5m",
                closed="left",
                label="left"
            )
            .agg([
                pl.col("open").first(),
                pl.col("high").max(),
                pl.col("low").min(),
                pl.col("close").last(),
                pl.col("tick_volume").sum()
            ])
            .filter(pl.col("open").is_not_null())
        )
        
        m5_out_dir = os.path.join(parquet_base_dir, symbol, f"M5_{side}")
        os.makedirs(m5_out_dir, exist_ok=True)
        m5_file_path = os.path.join(m5_out_dir, "data.parquet")
        m5_df.write_parquet(m5_file_path, use_pyarrow=True, compression="zstd")
        m5_size = os.path.getsize(m5_file_path) / (1024 * 1024)
        print(f"        M5_{side}: {len(m5_df):,} candles, {m5_size:.2f} MB")
        
        m15_df = (
            m1_df.group_by_dynamic(
                "timestamp_utc",
                every="15m",
                closed="left",
                label="left"
            )
            .agg([
                pl.col("open").first(),
                pl.col("high").max(),
                pl.col("low").min(),
                pl.col("close").last(),
                pl.col("tick_volume").sum()
            ])
            .filter(pl.col("open").is_not_null())
        )
        
        m15_out_dir = os.path.join(parquet_base_dir, symbol, f"M15_{side}")
        os.makedirs(m15_out_dir, exist_ok=True)
        m15_file_path = os.path.join(m15_out_dir, "data.parquet")
        m15_df.write_parquet(m15_file_path, use_pyarrow=True, compression="zstd")
        m15_size = os.path.getsize(m15_file_path) / (1024 * 1024)
        print(f"        M15_{side}: {len(m15_df):,} candles, {m15_size:.2f} MB")
    
    print()
    print(f"[4/4] SHA-256 Data Integrity Verification...")
    
    files_to_verify = [
        os.path.join(parquet_base_dir, symbol, "M1_BID", "data.parquet"),
        os.path.join(parquet_base_dir, symbol, "M1_ASK", "data.parquet"),
        os.path.join(parquet_base_dir, symbol, "M5_BID", "data.parquet"),
        os.path.join(parquet_base_dir, symbol, "M5_ASK", "data.parquet"),
        os.path.join(parquet_base_dir, symbol, "M15_BID", "data.parquet"),
        os.path.join(parquet_base_dir, symbol, "M15_ASK", "data.parquet"),
    ]
    
    integrity_manifest = {}
    for file_path in files_to_verify:
        if os.path.exists(file_path):
            sha256 = compute_file_sha256(file_path)
            size = os.path.getsize(file_path) / (1024 * 1024)
            integrity_manifest[os.path.relpath(file_path)] = {
                "sha256": sha256,
                "size_mb": round(size, 2)
            }
            print(f"      {os.path.basename(os.path.dirname(file_path))}: {sha256[:16]}... ({size:.2f} MB)")
    
    integrity_file = os.path.join(parquet_base_dir, symbol, "INTEGRITY.json")
    import json
    os.makedirs(os.path.dirname(integrity_file), exist_ok=True)
    with open(integrity_file, "w") as f:
        json.dump(integrity_manifest, f, indent=2)
    
    print()
    print("=" * 80)
    print("✓ Data pipeline completed successfully!")
    print("=" * 80)
    print(f"Output: {parquet_base_dir}/{symbol}/")
    print(f"Integrity manifest: {integrity_file}")
    print()
    
    return True

if __name__ == "__main__":
    success = run_data_pipeline()
    sys.exit(0 if success else 1)
