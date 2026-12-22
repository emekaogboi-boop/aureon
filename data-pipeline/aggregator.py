import os
import glob
from datetime import datetime, timezone, timedelta
import polars as pl
import pyarrow as pa
import pyarrow.parquet as pq

from downloader import DukascopyDownloader, parse_bi5_file

PARQUET_BASE_DIR = "data/parquet"

def process_symbol_range(symbol: str, start_utc: datetime, end_utc: datetime, cache_dir: str = "data/raw/dukascopy", offline_fixture: str | None = None):
    """
    Downloads/checks hourly .bi5 files, parses them into Polars DataFrames, 
    and builds M1, M5, and M15 Parquet datasets separately for BID and ASK.
    """
    if offline_fixture is not None:
        raise ValueError("Fixture data is prohibited in the historical aggregator; use separate tests.")
    downloader = DukascopyDownloader(cache_dir=cache_dir)
    downloader.fetch_range(symbol, start_utc, end_utc, offline_fixture=offline_fixture)

    all_ticks = []
    curr = start_utc.replace(minute=0, second=0, microsecond=0)
    while curr <= end_utc:
        file_path = downloader.get_hour_path(symbol, curr)
        if os.path.exists(file_path):
            hour_ticks = parse_bi5_file(file_path, curr, point_divisor=1000.0)
            all_ticks.extend(hour_ticks)
        curr += timedelta(hours=1)

    if not all_ticks:
        print(f"No ticks found for {symbol} between {start_utc} and {end_utc}")
        return

    # Convert to Polars DataFrame
    df = pl.DataFrame(all_ticks)
    if df.is_empty():
        return

    # Ensure sorted by timestamp
    df = df.sort("timestamp_utc")

    # Build BID dataset and ASK dataset separately
    for side in ["BID", "ASK"]:
        price_col = "bid" if side == "BID" else "ask"
        vol_col = "bid_vol" if side == "BID" else "ask_vol"

        # M1 Aggregation (closed-left interval)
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

        # Save M1 Parquet file
        m1_out_dir = os.path.join(PARQUET_BASE_DIR, symbol, f"M1_{side}")
        os.makedirs(m1_out_dir, exist_ok=True)
        m1_file_path = os.path.join(m1_out_dir, "data.parquet")
        
        m1_df.write_parquet(
            m1_file_path,
            use_pyarrow=True,
            compression="zstd"
        )

        # M5 Aggregation from M1 (closed-left, zero look-ahead bias)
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
        m5_out_dir = os.path.join(PARQUET_BASE_DIR, symbol, f"M5_{side}")
        os.makedirs(m5_out_dir, exist_ok=True)
        m5_df.write_parquet(os.path.join(m5_out_dir, "data.parquet"), use_pyarrow=True, compression="zstd")

        # M15 Aggregation from M1 (closed-left, zero look-ahead bias)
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
        m15_out_dir = os.path.join(PARQUET_BASE_DIR, symbol, f"M15_{side}")
        os.makedirs(m15_out_dir, exist_ok=True)
        m15_df.write_parquet(os.path.join(m15_out_dir, "data.parquet"), use_pyarrow=True, compression="zstd")

    print(f"Successfully built M1, M5, M15 Parquet datasets for {symbol} (BID & ASK)")

if __name__ == "__main__":
    start = datetime(2021, 12, 17, 0, 0, tzinfo=timezone.utc)
    end = datetime(2021, 12, 17, 3, 0, tzinfo=timezone.utc)
    process_symbol_range("XAUUSD", start, end)
