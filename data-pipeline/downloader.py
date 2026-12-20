import os
import json
import time
import struct
import lzma
import urllib.request
import urllib.error
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any, Optional

MANIFEST_DIR = "data/manifests"
CHECKPOINT_FILE = os.path.join(MANIFEST_DIR, "download_state.json")
DEFAULT_CACHE_DIR = "data/raw/dukascopy"

class DukascopyDownloader:
    def __init__(self, cache_dir: str = DEFAULT_CACHE_DIR, checkpoint_file: str = CHECKPOINT_FILE):
        self.cache_dir = cache_dir
        self.checkpoint_file = checkpoint_file
        self.manifest = self._load_manifest()
        self._manifest_lock = threading.Lock()

    def _load_manifest(self) -> Dict[str, Any]:
        if os.path.exists(self.checkpoint_file):
            try:
                with open(self.checkpoint_file, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        return {"completed_hours": [], "failed_hours": {}, "last_updated": None}

    def _save_manifest(self):
        with self._manifest_lock:
            os.makedirs(os.path.dirname(self.checkpoint_file), exist_ok=True)
            self.manifest["last_updated"] = datetime.now(timezone.utc).isoformat()
            with open(self.checkpoint_file, "w", encoding="utf-8") as f:
                json.dump(self.manifest, f, indent=2)
    def download_hour(self, symbol: str, dt: datetime, max_retries: int = 2, backoff_factor: float = 0.6, offline_fixture: Optional[str] = None) -> bool:
        # Skip hours more than 2 hours in the past
        cutoff_time = datetime.now(timezone.utc) - timedelta(hours=2)
        if dt > cutoff_time or (dt.weekday() >= 5 and not symbol.upper().startswith('BTC')):
            return False
        
        key = f"{symbol}/{dt.strftime('%Y-%m-%d-%H')}"
        if key in self.manifest["completed_hours"]:
            file_path = self.get_hour_path(symbol, dt)
            if os.path.exists(file_path):
                return True

        file_path = self.get_hour_path(symbol, dt)
        os.makedirs(os.path.dirname(file_path), exist_ok=True)

        if offline_fixture and os.path.exists(offline_fixture):
            with open(offline_fixture, "rb") as src, open(file_path, "wb") as dst:
                dst.write(src.read())
            if key not in self.manifest["completed_hours"]:
                self.manifest["completed_hours"].append(key)
                self._save_manifest()
            return True

        year = dt.strftime("%Y")
        month_idx = f"{int(dt.strftime('%m')) - 1:02d}"
        day = dt.strftime("%d")
        hour = dt.strftime("%H")
        
        url = f"https://datafeed.dukascopy.com/datafeed/{symbol}/{year}/{month_idx}/{day}/{hour}h_ticks.bi5"

        for attempt in range(1, max_retries + 1):
            try:
                req = urllib.request.Request(
                    url,
                    headers={"User-Agent": "Mozilla/5.0"}
                )
                with urllib.request.urlopen(req, timeout=8) as response:
                    time.sleep(0.15)
                    content = response.read()
                    if content:
                        with open(file_path, "wb") as f:
                            f.write(content)
                        if key not in self.manifest["completed_hours"]:
                            self.manifest["completed_hours"].append(key)
                            self._save_manifest()
                        return True
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
                if isinstance(e, urllib.error.HTTPError) and e.code == 404:
                    with open(file_path, "wb") as f:
                        f.write(lzma.compress(b""))
                    if key not in self.manifest["completed_hours"]:
                        self.manifest["completed_hours"].append(key)
                        self._save_manifest()
                    return True
                
                if attempt == max_retries:
                    self.manifest["failed_hours"][key] = str(e)
                    self._save_manifest()
                    return False
                time.sleep(backoff_factor ** attempt)
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    self.manifest["failed_hours"][key] = "HTTP 404"
                    return False
                if attempt == max_retries:
                    self.manifest["failed_hours"][key] = str(e)
                    self._save_manifest()
                    return False
                time.sleep(backoff_factor * attempt)
            except Exception as e:
                if attempt == max_retries:
                    self.manifest["failed_hours"][key] = str(e)
                    self._save_manifest()
                    return False
                time.sleep(backoff_factor * attempt)
        return False

    def fetch_range(self, symbol: str, start_utc: datetime, end_utc: datetime, offline_fixture: Optional[str] = None):
        curr = start_utc.replace(minute=0, second=0, microsecond=0)
        hours_to_download = []
        while curr <= end_utc:
            hours_to_download.append(curr)
            curr += timedelta(hours=1)
        
        total_hours = len(hours_to_download)
        progress_counter = [0]  # Use list to allow modification in nested function
        
        def download_with_progress(dt: datetime) -> bool:
            result = self.download_hour(symbol, dt, offline_fixture=offline_fixture)
            progress_counter[0] += 1
            if progress_counter[0] % 500 == 0:
                print(f"Progress: {progress_counter[0]}/{total_hours} hours processed ({symbol})")
            return result
        
        with ThreadPoolExecutor(max_workers=8) as executor:
            list(executor.map(download_with_progress, hours_to_download))


    def get_hour_path(self, symbol: str, dt: datetime) -> str:
        year = dt.strftime("%Y")
        month = dt.strftime("%m")
        day = dt.strftime("%d")
        hour = dt.strftime("%H")
        return os.path.join(self.cache_dir, symbol, year, month, day, f"{hour}h_ticks.bi5")

def parse_bi5_file(file_path: str, hour_start_utc: datetime, point_divisor: float = 1000.0) -> List[Dict[str, Any]]:
    ticks = []
    if not os.path.exists(file_path):
        return ticks

    try:
        with open(file_path, "rb") as f:
            compressed = f.read()
        if not compressed:
            return ticks
        
        try:
            raw_data = lzma.decompress(compressed)
        except Exception:
            raw_data = compressed

        record_size = 20
        num_records = len(raw_data) // record_size

        for i in range(num_records):
            chunk = raw_data[i * record_size : (i + 1) * record_size]
            if len(chunk) < record_size:
                break
            ms_offset, ask_raw, bid_raw, ask_vol, bid_vol = struct.unpack(">IIIff", chunk)
            
            tick_time = hour_start_utc + timedelta(milliseconds=ms_offset)
            ask = float(ask_raw) / point_divisor
            bid = float(bid_raw) / point_divisor
            spread_points = int(round((ask - bid) * point_divisor))

            ticks.append({
                "timestamp_utc": tick_time,
                "bid": bid,
                "ask": ask,
                "spread_points": spread_points,
                "bid_vol": float(bid_vol),
                "ask_vol": float(ask_vol)
            })
    except Exception as e:
        print(f"Error parsing .bi5 file {file_path}: {e}")

    return ticks
