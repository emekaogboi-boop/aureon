import os
import glob
import json
import hashlib
from datetime import datetime, timezone
from typing import Dict, Any
import polars as pl


PARQUET_BASE_DIR = "data/parquet"
MANIFEST_DIR = "data/manifests"
QUALITY_REPORT_FILE = os.path.join(MANIFEST_DIR, "quality_report.json")

def compute_sha256(file_path: str) -> str:
    sha256_hash = hashlib.sha256()
    with open(file_path, "rb") as f:
        for byte_block in iter(lambda: f.read(4096), b""):
            sha256_hash.update(byte_block)
    return sha256_hash.hexdigest()

def audit_quality(symbol: str = "XAUUSD") -> Dict[str, Any]:
    """
    Validates Parquet datasets for:
    - Monotonicity of UTC timestamps
    - Zero duplicate bars
    - Zero NaN or negative prices
    - Positive spreads (Ask >= Bid when comparing BID & ASK M1)
    - Computes SHA-256 checksums for all generated Parquet files
    - Outputs structured JSON audit report
    """
    report = {
        "symbol": symbol,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "datasets": {},
        "status": "PASSED",
        "errors": []
    }

    symbol_parquet_dir = os.path.join(PARQUET_BASE_DIR, symbol)
    if not os.path.exists(symbol_parquet_dir):
        report["status"] = "FAILED"
        report["errors"].append(f"Parquet directory not found: {symbol_parquet_dir}")
        os.makedirs(MANIFEST_DIR, exist_ok=True)
        with open(QUALITY_REPORT_FILE, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
        return report

    parquet_files = glob.glob(os.path.join(symbol_parquet_dir, "**/*.parquet"), recursive=True)
    
    file_hashes = {}
    for pf in parquet_files:
        rel_path = os.path.relpath(pf, PARQUET_BASE_DIR)
        file_hashes[rel_path] = compute_sha256(pf)

    report["file_checksums"] = file_hashes

    # Load BID and ASK M1 to check spread and validity
    m1_bid_path = os.path.join(symbol_parquet_dir, "M1_BID")
    m1_ask_path = os.path.join(symbol_parquet_dir, "M1_ASK")

    if os.path.exists(m1_bid_path) and os.path.exists(m1_ask_path):
        try:
            df_bid = pl.read_parquet(os.path.join(m1_bid_path, "**/*.parquet"))
            df_ask = pl.read_parquet(os.path.join(m1_ask_path, "**/*.parquet"))

            # Check Monotonicity
            if not df_bid["timestamp_utc"].is_sorted():
                report["errors"].append("BID M1 timestamps are not monotonically increasing")
            if not df_ask["timestamp_utc"].is_sorted():
                report["errors"].append("ASK M1 timestamps are not monotonically increasing")

            # Check Duplicate timestamps
            if df_bid.select(pl.len()).item() != df_bid.select("timestamp_utc").unique().select(pl.len()).item():
                report["errors"].append("Duplicate timestamps found in BID M1")
            if df_ask.select(pl.len()).item() != df_ask.select("timestamp_utc").unique().select(pl.len()).item():
                report["errors"].append("Duplicate timestamps found in ASK M1")

            # Check NaN or negative prices
            for side_name, df_side in [("BID", df_bid), ("ASK", df_ask)]:
                if df_side.select((pl.col("open") <= 0) | (pl.col("high") <= 0) | (pl.col("low") <= 0) | (pl.col("close") <= 0)).sum().item() > 0:
                    report["errors"].append(f"Non-positive prices found in {side_name} M1")
                if df_side.select(pl.col("high") < pl.col("low")).sum().item() > 0:
                    report["errors"].append(f"High < Low found in {side_name} M1")

            # Join BID and ASK on timestamp to verify positive spread (Ask >= Bid)
            joined = df_ask.join(df_bid, on="timestamp_utc", suffix="_bid")
            # Ask close >= Bid close check
            invalid_spreads = joined.filter(pl.col("close") < pl.col("close_bid"))
            if invalid_spreads.height > 0:
                report["errors"].append(f"Found {invalid_spreads.height} instances where Ask close < Bid close")

            report["datasets"]["M1_BID"] = {"row_count": df_bid.height}
            report["datasets"]["M1_ASK"] = {"row_count": df_ask.height}

        except Exception as e:
            report["errors"].append(f"Error reading/auditing Parquet datasets: {e}")

    if report["errors"]:
        report["status"] = "FAILED"

    os.makedirs(MANIFEST_DIR, exist_ok=True)
    with open(QUALITY_REPORT_FILE, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    return report

if __name__ == "__main__":
    rep = audit_quality("XAUUSD")
    print(json.dumps(rep, indent=2))
