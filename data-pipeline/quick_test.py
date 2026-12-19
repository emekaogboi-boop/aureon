#!/usr/bin/env python3
"""Quick test: last 7 days of XAUUSD data"""

import sys
import os
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from downloader import DukascopyDownloader, parse_bi5_file
import polars as pl
import hashlib
import json

symbol = "XAUUSD"
end_dt = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
start_dt = end_dt - timedelta(days=7)

print(f"Downloading XAUUSD for {start_dt.date()} to {end_dt.date()}...")
downloader = DukascopyDownloader(cache_dir="data/raw/dukascopy")
downloader.fetch_range(symbol, start_dt, end_dt, offline_fixture=None)

print(f"Parsing ticks...")
all_ticks = []
curr = start_dt.replace(minute=0, second=0, microsecond=0)
while curr <= end_dt:
    file_path = downloader.get_hour_path(symbol, curr)
    if os.path.exists(file_path):
        all_ticks.extend(parse_bi5_file(file_path, curr, point_divisor=1000.0))
    curr += timedelta(hours=1)

if not all_ticks:
    print("ERROR: No ticks found")
    sys.exit(1)

print(f"Found {len(all_ticks):,} ticks")
df = pl.DataFrame(all_ticks).sort("timestamp_utc")

parquet_base_dir = "data/parquet"
for side in ["BID", "ASK"]:
    price_col = "bid" if side == "BID" else "ask"
    vol_col = "bid_vol" if side == "BID" else "ask_vol"
    
    m1 = df.group_by_dynamic("timestamp_utc", every="1m", closed="left", label="left").agg([
        pl.col(price_col).first().alias("open"),
        pl.col(price_col).max().alias("high"),
        pl.col(price_col).min().alias("low"),
        pl.col(price_col).last().alias("close"),
        pl.col(vol_col).sum().alias("tick_volume")
    ]).filter(pl.col("open").is_not_null())
    
    m1_dir = os.path.join(parquet_base_dir, symbol, f"M1_{side}")
    os.makedirs(m1_dir, exist_ok=True)
    m1_path = os.path.join(m1_dir, "data.parquet")
    m1.write_parquet(m1_path, use_pyarrow=True, compression="zstd")
    
    m5 = m1.group_by_dynamic("timestamp_utc", every="5m", closed="left", label="left").agg([
        pl.col("open").first(), pl.col("high").max(), pl.col("low").min(), 
        pl.col("close").last(), pl.col("tick_volume").sum()
    ]).filter(pl.col("open").is_not_null())
    
    m5_dir = os.path.join(parquet_base_dir, symbol, f"M5_{side}")
    os.makedirs(m5_dir, exist_ok=True)
    m5.write_parquet(os.path.join(m5_dir, "data.parquet"), use_pyarrow=True, compression="zstd")
    
    m15 = m1.group_by_dynamic("timestamp_utc", every="15m", closed="left", label="left").agg([
        pl.col("open").first(), pl.col("high").max(), pl.col("low").min(), 
        pl.col("close").last(), pl.col("tick_volume").sum()
    ]).filter(pl.col("open").is_not_null())
    
    m15_dir = os.path.join(parquet_base_dir, symbol, f"M15_{side}")
    os.makedirs(m15_dir, exist_ok=True)
    m15.write_parquet(os.path.join(m15_dir, "data.parquet"), use_pyarrow=True, compression="zstd")

print("Verifying SHA-256...")
manifest = {}
for side_tf in ["M1_BID", "M1_ASK", "M5_BID", "M5_ASK", "M15_BID", "M15_ASK"]:
    path = os.path.join(parquet_base_dir, symbol, side_tf, "data.parquet")
    if os.path.exists(path):
        sha = hashlib.sha256(open(path, "rb").read()).hexdigest()
        size = os.path.getsize(path) / (1024*1024)
        manifest[side_tf] = {"sha256": sha, "size_mb": round(size, 2)}
        print(f"  {side_tf}: {sha[:16]}... ({size:.1f} MB)")

with open(os.path.join(parquet_base_dir, symbol, "INTEGRITY.json"), "w") as f:
    json.dump(manifest, f, indent=2)

print("SUCCESS: Parquet files ready")
