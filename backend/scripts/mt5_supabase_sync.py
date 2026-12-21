import json
import os
import shutil
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path
ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))
from backend.app.news.calendar_provider import evaluate_news_state
from backend.scripts.demo_gate import GATE_TTL_SECONDS, atomic_write, gate_line, master_enabled, strategy_flags, verify_demo_account

try:
    import MetaTrader5 as mt5
except ImportError:
    mt5 = None

def _autoload_env() -> None:
    for env_rel in [".env.supabase", ".env", "frontend/.env.local"]:
        ef = ROOT_DIR / env_rel
        if ef.exists():
            for line in ef.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

_autoload_env()
SUPABASE_URL = os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL", "")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
_default_syms = "XAUUSD,BTCUSD,EURUSD,US100" if os.getenv("AUREON_PROFILE_ID") == "prop_eval_100k" else "XAUUSDm,BTCUSDm,EURUSDm,USTECm"
SYMBOLS = [s.strip() for s in os.getenv("AUREON_SYMBOLS", _default_syms).split(",") if s.strip()]
SYMBOL = SYMBOLS[0]
MAGIC_NUMBER = int(os.getenv("AUREON_MAGIC_NUMBER", "20261218"))
POLL_INTERVAL_SEC = int(os.getenv("AUREON_SYNC_INTERVAL_SEC", "10"))
STALE_TICK_MAX_SEC = int(os.getenv("AUREON_STALE_TICK_SEC", "30"))
PROFILE_ID = os.getenv("AUREON_PROFILE_ID", "").strip()
BOT_ROW_ID = f"aureon_profile_{PROFILE_ID}"


def find_mql5_files_dir(term_exe: str | None = None) -> Path | None:
    explicit_dir = os.getenv("MT5_MQL5_FILES_DIR", "").strip()
    if explicit_dir:
        path = Path(explicit_dir)
        return path if path.is_dir() else None
    if not term_exe or not os.getenv("APPDATA"):
        return None
    candidates = list((Path(os.environ["APPDATA"]) / "MetaQuotes" / "Terminal").glob("*/MQL5/Files"))
    target_install = str(Path(term_exe).resolve().parent).lower()
    matches = []
    for c in candidates:
        origin = c.parents[1] / "origin.txt"
        if origin.exists():
            raw = origin.read_bytes().replace(b"\x00", b"").decode("utf-8-sig", errors="ignore").strip().lower()
            if raw == target_install:
                matches.append(c)
    return matches[0] if len(matches) == 1 else None


def supabase_request(method: str, path: str, payload: dict | list | None = None, prefer: str = "return=minimal"):
    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.")
    url = f"{SUPABASE_URL.rstrip('/')}/rest/v1/{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", SUPABASE_SERVICE_KEY)
    req.add_header("Authorization", f"Bearer {SUPABASE_SERVICE_KEY}")
    req.add_header("Content-Type", "application/json")
    req.add_header("Prefer", prefer)
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = resp.read().decode("utf-8", errors="ignore")
        return json.loads(raw) if raw else None


def strategy_from_comment(comment: str) -> str:
    upper = (comment or "").upper()
    if "STRAT_02" in upper:
        return "STRAT_02_BREAK_RETEST"
    if "STRAT_03" in upper:
        return "STRAT_03_BREAKER_BLOCK"
    return "STRAT_01_LIQUIDITY_CHOCH_FVG"


def compute_open_risk_pct(positions: list, equity: float) -> float:
    if equity <= 0.0:
        return 0.0
    total_risk_usd = 0.0
    for p in positions:
        if int(p.magic) != MAGIC_NUMBER:
            continue
        sym_info = mt5.symbol_info(p.symbol)
        tick_val = float(getattr(sym_info, "trade_tick_value", 0.0) or 0.0)
        tick_size = float(getattr(sym_info, "trade_tick_size", 0.0) or 0.0)
        sl = float(p.sl)
        entry = float(p.price_open)
        lots = float(p.volume)
        if sl <= 0.0:
            total_risk_usd += equity * 0.01
        elif tick_val > 0.0 and tick_size > 0.0:
            total_risk_usd += (abs(entry - sl) / tick_size) * tick_val * lots
        else:
            total_risk_usd += abs(entry - sl) * 100.0 * lots
    return round((total_risk_usd / equity) * 100.0, 4)


def evaluate_account_verification(remote_controls: list[dict], mt5_login: int, mt5_server: str,
                                  trade_mode=None) -> dict:
    return verify_demo_account(remote_controls, mt5_login, mt5_server, trade_mode, PROFILE_ID,
                               os.getenv("AUREON_EXPECTED_LOGIN", ""),
                               os.getenv("AUREON_EXPECTED_SERVER", ""))


def write_gate_state_file(files_dir: Path, algo_enabled: bool, controls: list[dict], stale_tick: bool,
                          open_risk_pct: float, news_state: dict, acct_check: dict | None = None,
                          eod_equity: float = 0.0, issued_epoch: int | None = None) -> None:
    flags = strategy_flags(controls)
    account = acct_check or {}
    enabled = algo_enabled is True and not stale_tick and os.getenv("AUREON_DEMO_ENTRY_ENABLED") == "true"
    lease = gate_line(issued_epoch if issued_epoch is not None else int(time.time()),
                      account, enabled, flags, news_state)
    # Legacy files are telemetry only; never arm an old EA through this bridge.
    strat_map = {f"STRAT_0{i}": flag for i, flag in enumerate(flags, 1)}
    gate_doc = {
        "updated_utc": datetime.now(timezone.utc).isoformat(),
        "algo_enabled": False,
        "stale_tick": bool(stale_tick),
        "open_risk_pct": open_risk_pct,
        "max_open_risk_pct": 0.30 if "prop" in str(((acct_check or {}).get("active_profile") or {}).get("id", "")).lower() else 3.0,
        "news_entry_blocked": bool(news_state.get("entry_blocked", True)),
        "news_should_flatten": bool(news_state.get("should_flatten_open", False)),
        "news_reason": str(news_state.get("reason", "UNKNOWN")),
        "strat_01_enabled": strat_map["STRAT_01"],
        "strat_02_enabled": strat_map["STRAT_02"],
        "strat_03_enabled": strat_map["STRAT_03"],
        "account_verified": account.get("verified") is True,
        "risk_basis": str(((acct_check or {}).get("active_profile") or {}).get("risk_basis", "EQUITY")),
        "dd_mode": str(((acct_check or {}).get("active_profile") or {}).get("dd_mode", "TRAILING_HWM")),
        "initial_balance": float(((acct_check or {}).get("active_profile") or {}).get("initial_balance", 0.0) or 0.0),
        "nominal_capital": float(((acct_check or {}).get("active_profile") or {}).get("nominal_capital", 0.0) or 0.0),
        "fixed_risk_usd": float(((acct_check or {}).get("active_profile") or {}).get("fixed_risk_usd", 0.0) or 0.0),
        "safety_buffer_pct": float(((acct_check or {}).get("active_profile") or {}).get("safety_buffer_pct", 0.15) or 0.15),
        "eod_equity": round(float(eod_equity), 2),
    }
    for fname, doc in [("aureon_gate_state.json", gate_doc), ("aureon_news_state.json", news_state)]:
        atomic_write(files_dir / fname, json.dumps(doc, separators=(",", ":"), ensure_ascii=True))
    atomic_write(files_dir / "aureon_demo_gate_v1.txt", lease)


def relay_setup_radar_files(files_dir: Path | None, now_utc: datetime) -> None:
    if files_dir is None:
        return
    radars: dict[str, dict] = {}
    for sym in SYMBOLS:
        rfile = files_dir / f"aureon_setup_radar_{sym}.json"
        if not rfile.exists():
            continue
        try:
            radars[sym] = json.loads(rfile.read_bytes().replace(b"\x00", b"").decode("utf-8-sig", errors="ignore").strip())
        except Exception:
            continue
    if not radars:
        return
    payload = {"updated_utc": now_utc.isoformat(), "profile_id": PROFILE_ID, "symbols": radars}
    for tid in [f"SETUP_RADAR_STATE_{PROFILE_ID}", "SETUP_RADAR_STATE"]:
        try:
            supabase_request("POST", "strategy_controls?on_conflict=strategy_id", [{
                "strategy_id": tid,
                "display_name": json.dumps(payload, separators=(",", ":")),
                "enabled": True,
                "risk_per_trade_pct": 0.0,
                "max_trades_per_day": 0,
                "max_spread_points": 0,
                "updated_at_utc": now_utc.isoformat(),
            }], prefer="resolution=merge-duplicates,return=minimal")
        except Exception:
            pass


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


def find_mt5_terminal_exe() -> str | None:
    env_p = os.getenv("MT5_TERMINAL_PATH", "").strip()
    return env_p if env_p and Path(env_p).is_file() else None

def sync_cycle(peak_equity: float, day_start_equity: float, current_day: object, autopsy_offset: int) -> tuple[float, float, object, int]:
    if mt5 is None:
        raise RuntimeError("MetaTrader5 Python package is not installed in active environment.")
    term_exe = find_mt5_terminal_exe()
    files_dir = find_mql5_files_dir(term_exe)
    if not PROFILE_ID or any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in PROFILE_ID):
        raise RuntimeError("Explicit AUREON_PROFILE_ID required.")
    if not term_exe or files_dir is None:
        raise RuntimeError("Explicit MT5 terminal and unambiguous MQL5 Files directory required.")
    issued_epoch = int(time.time())
    if not mt5.initialize(path=term_exe):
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
    account_server = str(getattr(acct, "server", "") or "")
    terminal_algo = bool(acct.trade_allowed)

    remote_status = supabase_request("GET", f"bot_status?id=eq.aureon_profile_{PROFILE_ID}&select=algo_enabled") or []
    remote_controls = supabase_request("GET", "strategy_controls?select=strategy_id,enabled,display_name") or []
    acct_check = evaluate_account_verification(remote_controls, account_login, account_server, getattr(acct, "trade_mode", None))
    if acct_check["verified"] is not True:
        atomic_write(files_dir / "aureon_demo_gate_v1.txt", "")
        raise RuntimeError("Demo account binding failed; telemetry and entries blocked.")
    terminal_info = mt5.terminal_info()
    cloud_algo = master_enabled(remote_status)
    algo_enabled = (terminal_algo and cloud_algo and bool(getattr(acct, "trade_expert", False))
                    and bool(getattr(terminal_info, "connected", False))
                    and bool(getattr(terminal_info, "trade_allowed", False))
                    and os.getenv("AUREON_DEMO_ENTRY_ENABLED") == "true")

    tick = mt5.symbol_info_tick(SYMBOL)
    spread_points = 0
    stale_tick = True
    if tick is not None and tick.bid > 0 and tick.ask > 0:
        spread_points = int(round((tick.ask - tick.bid) * 1000.0))
        tick_age = int(time.time()) - int(tick.time)
        stale_tick = tick_age < 0 or tick_age > STALE_TICK_MAX_SEC

    positions = [p for s in SYMBOLS for p in (mt5.positions_get(symbol=s) or [])]
    open_positions = sum(1 for p in positions if int(p.magic) == MAGIC_NUMBER)
    open_risk_pct = compute_open_risk_pct(positions, equity)

    news_state = evaluate_news_state(now_utc)
    # Recheck the live terminal binding after external calls, before issuing a lease.
    refreshed = mt5.account_info()
    if (refreshed is None or int(refreshed.login) != account_login or
            getattr(refreshed, "server", None) != account_server or getattr(refreshed, "trade_mode", None) != 0):
        atomic_write(files_dir / "aureon_demo_gate_v1.txt", "")
        raise RuntimeError("MT5 account changed during sync.")
    write_gate_state_file(files_dir, algo_enabled, remote_controls, stale_tick, open_risk_pct,
                          news_state, acct_check, day_start_equity, issued_epoch)
    algo_enabled = (algo_enabled and not stale_tick and news_state.get("feed_healthy") is True
                    and news_state.get("entry_blocked") is False
                    and news_state.get("in_blackout") is False
                    and any(strategy_flags(remote_controls))
                    and 0 <= int(time.time()) - issued_epoch <= GATE_TTL_SECONDS)

    for p in positions:
        if int(p.magic) != MAGIC_NUMBER:
            continue
        direction = "LONG" if int(p.type) == mt5.POSITION_TYPE_BUY else "SHORT"
        be_armed = (direction == "LONG" and p.sl >= p.price_open) or (direction == "SHORT" and 0 < p.sl <= p.price_open)
        trade_row = {
            "ticket": int(p.ticket),
            "strategy_id": f"{strategy_from_comment(p.comment)}@{account_login}",
            "symbol": str(p.symbol),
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
    in_by_pos = {int(x.position_id): x for x in deals if int(getattr(x, "entry", -1)) == mt5.DEAL_ENTRY_IN}
    risk_pct_cfg = float(((acct_check or {}).get("active_profile") or {}).get("risk_pct", 0.10 if "prop" in PROFILE_ID.lower() else 1.0) or 1.0)
    risk_usd_est = max(1.0, equity * (risk_pct_cfg / 100.0))
    for d in deals:
        if int(d.magic) != MAGIC_NUMBER or int(d.entry) != mt5.DEAL_ENTRY_OUT:
            continue
        in_deal = in_by_pos.get(int(d.position_id))
        open_px = round(float(in_deal.price), 5) if in_deal is not None else round(float(d.price), 5)
        close_px = round(float(d.price), 5)
        deal_sym = str(getattr(d, "symbol", "") or (getattr(in_deal, "symbol", "") if in_deal is not None else "") or SYMBOL)
        net_pnl = round(float(d.profit) + float(getattr(d, "swap", 0.0)) + float(getattr(d, "commission", 0.0)), 2)
        closed_row = {
            "ticket": int(d.position_id),
            "strategy_id": f"{strategy_from_comment(in_deal.comment if in_deal is not None and in_deal.comment else d.comment)}@{account_login}",
            "symbol": deal_sym,
            "execution_mode": "DEMO",
            "direction": "SHORT" if int(d.type) == mt5.DEAL_TYPE_BUY else "LONG",
            "lots": round(float(d.volume), 2),
            "entry_price": open_px,
            "stop_loss": 0.0,
            "take_profit": 0.0,
            "exit_price": close_px,
            "pnl": net_pnl,
            "pnl_r": round(net_pnl / risk_usd_est, 2),
            "status": "CLOSED",
            "closed_at_utc": datetime.fromtimestamp(int(d.time), tz=timezone.utc).isoformat(),
        }
        if in_deal is not None:
            closed_row["opened_at_utc"] = datetime.fromtimestamp(int(in_deal.time), tz=timezone.utc).isoformat()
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
        "gate_state": "ARMED" if algo_enabled else "PAUSED",
        "balance": round(balance, 2),
        "equity": round(equity, 2),
        "daily_pnl": round(daily_pnl, 2),
        "daily_pnl_pct": round(daily_pnl_pct, 4),
        "drawdown_pct": round(drawdown_pct, 4),
        "spread_points": spread_points,
        "open_positions": open_positions,
        "last_heartbeat_utc": now_utc.isoformat(),
    }
    prof_row = dict(status_payload, id=BOT_ROW_ID, execution_mode="DEMO", active_strategy="PORTFOLIO_ALL")
    supabase_request("PATCH", f"bot_status?id=eq.{BOT_ROW_ID}", prof_row)
    # The selected profile is authoritative; never overwrite another profile's legacy row.
    try:
        supabase_request("POST", "strategy_controls?on_conflict=strategy_id", [{
            "strategy_id": f"ACCOUNT_VERIFY_STATE_{PROFILE_ID}",
            "display_name": json.dumps(acct_check, separators=(",", ":")),
            "enabled": bool(acct_check["verified"]),
            "risk_per_trade_pct": 0.0,
            "max_trades_per_day": 0,
            "max_spread_points": 0,
            "updated_at_utc": now_utc.isoformat(),
        }], prefer="resolution=merge-duplicates,return=minimal")
        supabase_request("POST", "strategy_controls?on_conflict=strategy_id", [{
            "strategy_id": "NEWS_GUARD_STATE",
            "display_name": json.dumps(news_state),
            "enabled": not bool(news_state.get("entry_blocked", False)),
            "risk_per_trade_pct": 0.0,
            "max_trades_per_day": 0,
            "max_spread_points": 0,
            "updated_at_utc": now_utc.isoformat(),
        }], prefer="resolution=merge-duplicates,return=minimal")
    except Exception:
        pass

    relay_setup_radar_files(files_dir, now_utc)
    if files_dir is not None:
        autopsy_path = files_dir / "aureon_autopsy.jsonl"
        if autopsy_path.exists():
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
        except Exception as exc:
            try:
                folder = find_mql5_files_dir(find_mt5_terminal_exe())
                if folder is not None:
                    atomic_write(folder / "aureon_demo_gate_v1.txt", "")
            except OSError:
                pass
            print(f"[{datetime.now(timezone.utc).isoformat()}] Sync warning: {exc}")
        time.sleep(POLL_INTERVAL_SEC)


if __name__ == "__main__":
    main()


