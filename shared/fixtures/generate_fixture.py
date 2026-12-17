import os
import struct
import lzma
from datetime import datetime, timezone, timedelta

def generate_sample_ticks_bi5(output_path: str = "shared/fixtures/sample_ticks.bi5", num_ticks: int = 120):
    """
    Generates a synthetic Dukascopy .bi5 LZMA compressed file containing valid XAUUSD tick records.
    Each record is 20 bytes:
    - uint32: ms offset from hour start (big endian)
    - uint32: ask price raw (big endian, e.g. 2000000 for 2000.000)
    - uint32: bid price raw (big endian, e.g. 1999800 for 1999.800)
    - float32: ask volume (big endian)
    - float32: bid volume (big endian)
    """
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    
    buffer = bytearray()
    base_ask = 2000000.0  # 2000.0 USD
    base_bid = 1999800.0  # 1999.8 USD
    
    for i in range(num_ticks):
        # 30 seconds apart across 1 hour (or 30 seconds per tick)
        ms_offset = i * 30000  # 30 seconds in ms
        # slight price variation
        ask_raw = int(base_ask + (i % 5) * 100)
        bid_raw = int(base_bid + (i % 5) * 100)
        ask_vol = 1.0
        bid_vol = 1.0
        
        record = struct.pack(">IIIff", ms_offset, ask_raw, bid_raw, ask_vol, bid_vol)
        buffer.extend(record)
        
    compressed_data = lzma.compress(bytes(buffer))
    with open(output_path, "wb") as f:
        f.write(compressed_data)
        
    print(f"Generated sample .bi5 fixture at {output_path} ({len(compressed_data)} bytes compressed)")

if __name__ == "__main__":
    generate_sample_ticks_bi5()
