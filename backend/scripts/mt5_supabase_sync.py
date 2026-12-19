import json
import os
import shutil
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    import MetaTrader5 as mt5
except ImportError:
    mt5 = None

SUPABASE_URL = os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL", "")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "")
SYMBOL = os.getenv("AUREON_SYMBOL", "XAUUSDm")
MAGIC_NUMBER = int(os.getenv("AUREON_MAGIC_NUMBER", "20261218"))
POLL_INTERVAL_SEC = int(os.getenv("AUREON_SYNC_INTERVAL_SEC", "10"))


def find_autopsy_file() -> Path | None:
    appdata = os.getenv("APPDATA", "")
    if not appdata:
        return None
    term_root = Path(appdata) / "MetaQuotes" / "Terminal"
    if not term_root.exists():
        return None
    candidates = list(term_root.glob("*/MQL5/Files/aureon_autopsy.jsonl"))
    if not candidates:
        return None
    return max(candidates, key=lambda p: p.stat().st_mtime)


def supabase_request(method: str, path: str, payload: dict | list, prefer: str = "return=minimal") -> None:
    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.")
    url = f"{SUPABASE_URL.rstrip('/')}/rest/v1/{path}"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", SUPABASE_SERVICE_KEY)
    req.add_header("Authorization", f"Bearer {SUPABASE_SERVICE_KEY}")
    req.add_header("Content-Type", "application/json")
    req.add_header("Prefer", prefer)
    with urllib.request.urlopen(req, timeout=10) as resp:
        resp.read()


def strategy_from_comment(comment: str) -> str:
    upper = (comment or "").upper()
    if "STRAT_02" in upper:
        return "STRAT_02_BREAK_RETEST"
    if "STRAT_03" in upper:
        return "STRAT_03_BREAKER_BLOCK"
    return "STRAT_01_LIQUIDITY_CHOCH_FVG"


def read_autopsy_lines_shared(autopsy_path: Path, autopsy_offset: int) -> tuple[list[str], int]:
    try:
        size = autopsy_path.stat().st_size
        if size < autopsy_offset:
            autopsy_offset = 0
        if size == autopsy_offset:
            return [], autopsy_offset
        with tempfile.NamedTemporaryFile(delete=False, suffix=".jsonl") as tmp:
            tmp_path = Path(tmp.name)
        try:
            shutil.copyfile(autopsy_path, tmp_path)
            with tmp_path.open("r", encoding="utf-8", errors="ignore") as f:
                f.seek(autopsy_offset)
                new_lines = f.readlines()
                new_offset = f.tell()
            return new_lines, new_offset
        finally:
            tmp_path.unlink(missing_ok=True)
    except PermissionError:
        return [], autopsy_offset


def sync_cycle(peak_equity: float, day_start_equity: float, current_day: object, autopsy_offset: int) -> tuple[float, float, object, int]:
    if mt5 is None:
        raise RuntimeError("MetaTrader5 Python package is not installed in active environment.")
    if not mt5.initialize():
        raise RuntimeError(f"MetaTrader 5 terminal unavailable ({mt5.last_error()}); skipping Supabase status write.")

    acct = mt5.account_info()
    if acct is None or float(acct.equity) <= 0.0:
        raise RuntimeError("MetaTrader 5 account info unavailable; preserving last persisted equity.")

    now_utc = datetime.now(timezone.utc)
    if current_day != now_utc.date():
        current_day = now_utc.date()
        day_start_equity = 0.0

    balance = float(acct.balance)
    equity = float(acct.equity)
    account_login = int(acct.login)
    algo_enabled = bool(acct.trade_allowed)

    tick = mt5.symbol_info_tick(SYMBOL)
    spread_points = 0
    if tick is not None and tick.bid > 0 and tick.ask > 0:
        spread_points = int(round((tick.ask - tick.bid) * 1000.0))

    positions = mt5.positions_get(symbol=SYMBOL) or []
    open_positions = sum(1 for p in positions if int(p.magic) == MAGIC_NUMBER)

    for p in positions:
        if int(p.magic) != MAGIC_NUMBER:
            continue
        direction = "LONG" if int(p.type) == mt5.POSITION_TYPE_BUY else "SHORT"
        be_armed = (direction == "LONG" and p.sl >= p.price_open) or (direction == "SHORT" and 0 < p.sl <= p.price_open)
        trade_row = {
            "ticket": int(p.ticket),
            "strategy_id": strategy_from_comment(p.comment),
            "symbol": SYMBOL,
            "execution_mode": "DEMO",
            "direction": direction,
            "lots": round(float(p.volume), 2),
            "entry_price": round(float(p.price_open), 5),
            "stop_loss": round(float(p.sl), 5),
            "take_profit": round(float(p.tp), 5),
            "pnl": round(float(p.profit), 2),
            "breakeven_armed": bool(be_armed),
            "status": "OPEN",
            "opened_at_utc": datetime.fromtimestamp(int(p.time), tz=timezone.utc).isoformat(),
        }
        supabase_request("POST", "trades?on_conflict=ticket", [trade_row], prefer="resolution=merge-duplicates,return=minimal")

    deals = mt5.history_deals_get(now_utc - timedelta(days=7), now_utc + timedelta(hours=1)) or []
    for d in deals:
        if int(d.magic) != MAGIC_NUMBER or int(d.entry) != mt5.DEAL_ENTRY_OUT:
            continue
        closed_row = {
            "ticket": int(d.position_id),
            "strategy_id": strategy_from_comment(d.comment),
            "symbol": SYMBOL,
            "execution_mode": "DEMO",
            "direction": "SHORT" if int(d.type) == mt5.DEAL_TYPE_BUY else "LONG",
            "lots": round(float(d.volume), 2),
            "entry_price": round(float(d.price), 5),
            "stop_loss": 0.0,
            "take_profit": 0.0,
            "exit_price": round(float(d.price), 5),
            "pnl": round(float(d.profit), 2),
            "status": "CLOSED",
            "closed_at_utc": datetime.fromtimestamp(int(d.time), tz=timezone.utc).isoformat(),
        }
        supabase_request("POST", "trades?on_conflict=ticket", [closed_row], prefer="resolution=merge-duplicates,return=minimal")

    if day_start_equity <= 0.0:
        day_start_equity = equity
    if equity > peak_equity:
        peak_equity = equity

    daily_pnl = equity - day_start_equity
    daily_pnl_pct = (daily_pnl / day_start_equity * 100.0) if day_start_equity > 0 else 0.0
    drawdown_pct = ((peak_equity - equity) / peak_equity * 100.0) if peak_equity > 0 else 0.0

    status_payload = {
        "symbol": SYMBOL,
        "account_login": account_login,
        "algo_enabled": algo_enabled,
        "balance": round(balance, 2),
        "equity": round(equity, 2),
        "daily_pnl": round(daily_pnl, 2),
        "daily_pnl_pct": round(daily_pnl_pct, 4),
        "drawdown_pct": round(drawdown_pct, 4),
        "spread_points": spread_points,
        "open_positions": open_positions,
        "last_heartbeat_utc": now_utc.isoformat(),
    }
    supabase_request("PATCH", "bot_status?id=eq.aureon_xauusd_primary", status_payload)

    autopsy_path = find_autopsy_file()
    if autopsy_path is not None and autopsy_path.exists():
        new_lines, autopsy_offset = read_autopsy_lines_shared(autopsy_path, autopsy_offset)
        events = []
        for raw in new_lines[-50:]:
            raw = raw.strip()
            if not raw:
                continue
            try:
                item = json.loads(raw)
                events.append({
                    "strategy_id": item.get("strategy", "PORTFOLIO_ALL"),
                    "event_type": item.get("event", "tick_evaluated"),
                    "bias": item.get("bias", "NEUTRAL"),
                    "spread_points": int(item.get("spread", spread_points)),
                    "reason": item.get("event", ""),
                    "metadata": item,
                })
            except json.JSONDecodeError:
                continue
        if events:
            supabase_request("POST", "autopsy_events", events)

    return peak_equity, day_start_equity, current_day, autopsy_offset


def main() -> None:
    print(f"[{datetime.now(timezone.utc).isoformat()}] Starting Aureon MT5 -> Supabase telemetry bridge for {SYMBOL}...")
    peak_equity = 0.0
    day_start_equity = 0.0
    current_day = None
    autopsy_offset = 0

    while True:
        try:
            peak_equity, day_start_equity, current_day, autopsy_offset = sync_cycle(
                peak_equity, day_start_equity, current_day, autopsy_offset
            )
            print(f"[{datetime.now(timezone.utc).isoformat()}] Synced OK | Equity=${peak_equity:,.2f}")
        except (urllib.error.URLError, RuntimeError, OSError) as exc:
            print(f"[{datetime.now(timezone.utc).isoformat()}] Sync warning: {exc}")
        time.sleep(POLL_INTERVAL_SEC)


if __name__ == "__main__":
    main()
