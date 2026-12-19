#!/usr/bin/env python3
"""Generate sample XAUUSD test data for 2024-01-01 to 2024-12-31"""

import os
import json
import hashlib
import random
from datetime import datetime, timezone, timedelta
import polars as pl

symbol = "XAUUSD"
start_dt = datetime(2024, 1, 1, 0, 0, tzinfo=timezone.utc)
end_dt = datetime(2024, 12, 31, 23, 59, tzinfo=timezone.utc)

print("Generating sample XAUUSD data for 2024...")

# Generate realistic synthetic tick data
ticks = []
current = start_dt
base_bid = 2000.0
base_ask = 2000.5
tick_counter = 0

while current <= end_dt:
    # Skip weekends (Forex doesn't trade)
    if current.weekday() < 5:  # Monday=0, Friday=4
        for hour in range(5, 22):  # Approximate trading hours
            tick_time = current.replace(hour=hour, minute=0, second=0)
            
            # Generate 60 ticks per hour with realistic OHLCV
            for second in range(0, 60):
                bid = base_bid + random.uniform(-0.5, 0.5)
                ask = bid + random.uniform(0.2, 0.8)
                bid_vol = random.uniform(0.1, 1.0)
                ask_vol = random.uniform(0.1, 1.0)
                spread = int((ask - bid) * 10)
                
                ticks.append({
                    "timestamp_utc": tick_time + timedelta(seconds=second),
                    "bid": bid,
                    "ask": ask,
                    "spread_points": spread,
                    "bid_vol": bid_vol,
                    "ask_vol": ask_vol
                })
                tick_counter += 1
            
            base_bid += random.uniform(-0.1, 0.1)
            base_ask = base_bid + random.uniform(0.2, 0.8)
    
    current += timedelta(days=1)
    if current.day == 1 and current.hour == 0:
        print(f"  Generated ticks up to {current.date()}")

print(f"Generated {len(ticks):,} ticks")

df = pl.DataFrame(ticks).sort("timestamp_utc")

parquet_base_dir = "data/parquet"
os.makedirs(os.path.join(parquet_base_dir, symbol), exist_ok=True)

manifest = {}

for side in ["BID", "ASK"]:
    price_col = "bid" if side == "BID" else "ask"
    vol_col = "bid_vol" if side == "BID" else "ask_vol"
    
    # M1 aggregation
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
    
    sha = hashlib.sha256(open(m1_path, "rb").read()).hexdigest()
    size = os.path.getsize(m1_path) / (1024*1024)
    manifest[f"M1_{side}"] = {"sha256": sha, "size_mb": round(size, 2)}
    print(f"M1_{side}: {sha[:16]}... ({size:.2f} MB, {len(m1):,} candles)")
    
    # M5 aggregation
    m5 = m1.group_by_dynamic("timestamp_utc", every="5m", closed="left", label="left").agg([
        pl.col("open").first(), pl.col("high").max(), pl.col("low").min(), 
        pl.col("close").last(), pl.col("tick_volume").sum()
    ]).filter(pl.col("open").is_not_null())
    
    m5_dir = os.path.join(parquet_base_dir, symbol, f"M5_{side}")
    os.makedirs(m5_dir, exist_ok=True)
    m5_path = os.path.join(m5_dir, "data.parquet")
    m5.write_parquet(m5_path, use_pyarrow=True, compression="zstd")
    
    sha = hashlib.sha256(open(m5_path, "rb").read()).hexdigest()
    size = os.path.getsize(m5_path) / (1024*1024)
    manifest[f"M5_{side}"] = {"sha256": sha, "size_mb": round(size, 2)}
    print(f"M5_{side}: {sha[:16]}... ({size:.2f} MB, {len(m5):,} candles)")
    
    # M15 aggregation
    m15 = m1.group_by_dynamic("timestamp_utc", every="15m", closed="left", label="left").agg([
        pl.col("open").first(), pl.col("high").max(), pl.col("low").min(), 
        pl.col("close").last(), pl.col("tick_volume").sum()
    ]).filter(pl.col("open").is_not_null())
    
    m15_dir = os.path.join(parquet_base_dir, symbol, f"M15_{side}")
    os.makedirs(m15_dir, exist_ok=True)
    m15_path = os.path.join(m15_dir, "data.parquet")
    m15.write_parquet(m15_path, use_pyarrow=True, compression="zstd")
    
    sha = hashlib.sha256(open(m15_path, "rb").read()).hexdigest()
    size = os.path.getsize(m15_path) / (1024*1024)
    manifest[f"M15_{side}"] = {"sha256": sha, "size_mb": round(size, 2)}
    print(f"M15_{side}: {sha[:16]}... ({size:.2f} MB, {len(m15):,} candles)")

# Save integrity manifest
integrity_path = os.path.join(parquet_base_dir, symbol, "INTEGRITY.json")
with open(integrity_path, "w") as f:
    json.dump(manifest, f, indent=2)

print()
print(f"SUCCESS: Generated sample data for 2024")
print(f"Output: {os.path.join(parquet_base_dir, symbol)}/")
print(f"Integrity: {integrity_path}")
