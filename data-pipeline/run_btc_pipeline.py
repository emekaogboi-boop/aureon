import os, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parent))
from downloader import DukascopyDownloader, parse_bi5_file

def run_btc_pipeline() -> bool:
    start_dt = datetime(2021, 12, 18, 0, 0, tzinfo=timezone.utc)
    end_dt = datetime(2026, 12, 18, 23, 59, tzinfo=timezone.utc)
    symbol = "BTCUSD"
    dl = DukascopyDownloader(cache_dir="data/raw/dukascopy", checkpoint_file="data/manifests/download_state_BTCUSD.json")
    print(f"[1/3] Downloading {symbol} 24/7 .bi5 files ({start_dt.date()} -> {end_dt.date()})...")
    dl.fetch_range(symbol, start_dt, end_dt)

    print("[2/3] Aggregating M1/M5/M15 BID & ASK Parquet (point_divisor=100.0)...")
    m1_bid_parts, m1_ask_parts = [], []
    curr = start_dt
    while curr <= end_dt:
        fp = dl.get_hour_path(symbol, curr)
        if os.path.exists(fp):
            ticks = parse_bi5_file(fp, curr, point_divisor=100.0)
            if ticks:
                hdf = pl.DataFrame(ticks)
                for col, vcol, bag in [("bid", "bid_vol", m1_bid_parts), ("ask", "ask_vol", m1_ask_parts)]:
                    bag.append(
                        hdf.group_by_dynamic("timestamp_utc", every="1m", closed="left", label="left")
                        .agg([pl.col(col).first().alias("open"), pl.col(col).max().alias("high"), pl.col(col).min().alias("low"), pl.col(col).last().alias("close"), pl.col(vcol).sum().alias("tick_volume")])
                        .filter(pl.col("open").is_not_null())
                    )
        curr += timedelta(hours=1)

    if not m1_bid_parts:
        print("No BTCUSD ticks parsed.")
        return False

    for side, parts in [("BID", m1_bid_parts), ("ASK", m1_ask_parts)]:
        m1 = pl.concat(parts).sort("timestamp_utc").unique(subset=["timestamp_utc"], keep="last")
        for tf, every in [("M1", None), ("M5", "5m"), ("M15", "15m")]:
            out_df = m1 if every is None else m1.group_by_dynamic("timestamp_utc", every=every, closed="left", label="left").agg([pl.col("open").first(), pl.col("high").max(), pl.col("low").min(), pl.col("close").last(), pl.col("tick_volume").sum()]).filter(pl.col("open").is_not_null())
            out_path = Path(f"data/parquet/{symbol}/{tf}_{side}/data.parquet")
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_df.write_parquet(out_path, use_pyarrow=True, compression="zstd")
            print(f"  {tf}_{side}: {len(out_df):,} bars")

    print("[3/3] BTCUSD Parquet pipeline complete.")
    return True

if __name__ == "__main__":
    raise SystemExit(0 if run_btc_pipeline() else 1)
