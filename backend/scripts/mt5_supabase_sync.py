import json
import math
import re
import os
import shutil
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path
ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))
from backend.app.news.calendar_provider import evaluate_news_state
from backend.scripts.journal_reconcile import JournalSync
JOURNAL_SYNC = JournalSync()
from backend.scripts.shadow_sync import ShadowSync
SHADOW_SYNC = ShadowSync()
from backend.scripts.demo_pilot_risk import RISK_FILE, update_risk_lease, daily_reference_for_report, HALT_FILE, write_portfolio_halt
from backend.scripts.demo_gate import GATE_TTL_SECONDS, atomic_write, gate_line, master_enabled, strategy_flags, verify_demo_account

try:
    import MetaTrader5 as mt5
except ImportError:
    mt5 = None

def _autoload_env() -> None:
    for env_rel in [".env.supabase", ".env"]:
        ef = ROOT_DIR / env_rel
        if ef.exists():
            for line in ef.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

_autoload_env()
SUPABASE_URL = os.getenv("AUREON_SECURE_SUPABASE_URL", "")
SUPABASE_SERVICE_KEY = os.getenv("AUREON_SECURE_SUPABASE_SERVICE_ROLE_KEY", "")
_default_syms = "XAUUSD,BTCUSD,EURUSD,US100" if os.getenv("AUREON_PROFILE_ID") == "prop_eval_100k" else "XAUUSDm,BTCUSDm,EURUSDm,USTECm"
SYMBOLS = [s.strip() for s in os.getenv("AUREON_SYMBOLS", _default_syms).split(",") if s.strip()]
SYMBOL = SYMBOLS[0]
MAGIC_NUMBER = int(os.getenv("AUREON_MAGIC_NUMBER", "20261218"))
PHASE5_VALIDATION_LOCK = True  # The legacy gate is never released.
PILOT_GATE_FILE = "aureon_demo_forward_gate_v266.txt"
OLD_FORWARD_GATE_FILE = "aureon_demo_forward_gate_v265.txt"
OLD_PILOT_GATE_FILE = "aureon_demo_pilot_gate_v264.txt"
FORWARD_SYMBOLS = frozenset(("XAUUSDm", "BTCUSDm", "EURUSDm", "USTECm"))
PILOT_PROFILE = "local-validation-261"

def pilot_scope_enabled(account):
    profile = account.get("active_profile") or {}
    return (os.getenv("AUREON_DEMO_FORWARD_V266") == "true"
            and account.get("verified") is True
            and PROFILE_ID == PILOT_PROFILE == account.get("profile_id") == profile.get("id")
            and profile.get("category") == "PERSONAL_DEMO"
            and profile.get("risk_basis") == "EQUITY" and profile.get("dd_mode") == "STATIC"
            and all(type(profile.get(key)) in (int, float) and 0 < profile[key] <= cap
                    for key, cap in (("risk_pct",1),("daily_loss_pct",10),("max_dd_pct",10)))
            and set(SYMBOLS) == FORWARD_SYMBOLS and len(SYMBOLS) == len(FORWARD_SYMBOLS)
            and SYMBOL in FORWARD_SYMBOLS and MAGIC_NUMBER == 20261218)

def forward_execution_uncertain(files_dir, account):
    login = account.get("mt5_login")
    return type(login) is not int or login <= 0 or (files_dir / f"aureon_forward_uncertain_v265_{login}.txt").exists()

POLL_INTERVAL_SEC = int(os.getenv("AUREON_SYNC_INTERVAL_SEC", "10"))
STALE_TICK_MAX_SEC = int(os.getenv("AUREON_STALE_TICK_SEC", "30"))
PROFILE_ID = os.getenv("AUREON_PROFILE_ID", "").strip()
BOT_ROW_ID = f"aureon_secure_profile_{PROFILE_ID}"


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
        raise RuntimeError("Missing isolated AUREON_SECURE_SUPABASE_URL or AUREON_SECURE_SUPABASE_SERVICE_ROLE_KEY.")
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


def safe_managed_portfolio(positions, orders):
    """Hedge positions must have recognized identity and valid attached stops."""
    if positions is None or orders is None or orders:
        return False
    try:
        for p in positions:
            if (p.symbol not in FORWARD_SYMBOLS or p.magic != MAGIC_NUMBER
                or not re.fullmatch(r"(?:STRAT_01_FVG|STRAT_02_BR|STRAT_03_BB)(?:@[1-9][0-9]*)?", p.comment)
                or p.type not in (mt5.POSITION_TYPE_BUY, mt5.POSITION_TYPE_SELL)
                or not all(math.isfinite(v) and v > 0 for v in (p.sl,p.tp,p.price_current,p.price_open,p.volume))
                or (p.sl >= p.price_current if p.type == mt5.POSITION_TYPE_BUY else p.sl <= p.price_current)):
                return False
        return True
    except (AttributeError, TypeError, ValueError, OverflowError):
        return False


def compute_open_risk_pct(positions: list, equity: float) -> float | None:
    """Reported stop risk in account currency. Unknown risk is null, never guessed."""
    if not math.isfinite(equity) or equity <= 0:
        return None
    risk = 0.0
    for p in positions:
        if int(p.magic) != MAGIC_NUMBER:
            return None
        try:
            sl, entry, lots = float(p.sl), float(p.price_current), float(p.volume)
            if not all(math.isfinite(v) and v > 0 for v in (sl, entry, lots)):
                return None
            if p.type == mt5.POSITION_TYPE_BUY:
                order_type = mt5.ORDER_TYPE_BUY
            elif p.type == mt5.POSITION_TYPE_SELL:
                order_type = mt5.ORDER_TYPE_SELL
            else:
                return None
            pnl = mt5.order_calc_profit(order_type, p.symbol, lots, entry, sl)
            if pnl is None or not math.isfinite(pnl):
                return None
            risk += max(0.0, -pnl)
        except (AttributeError, TypeError, ValueError, RuntimeError):
            return None
    return round(risk / equity * 100, 4)


def evaluate_account_verification(remote_controls: list[dict], mt5_login: int, mt5_server: str,
                                  trade_mode=None) -> dict:
    return verify_demo_account(remote_controls, mt5_login, mt5_server, trade_mode, PROFILE_ID,
                               os.getenv("AUREON_EXPECTED_LOGIN", ""),
                               os.getenv("AUREON_EXPECTED_SERVER", ""))


def scoped_profile(rows, profile_id, owner_id):
    """The service-role bridge must enforce its own owner/profile boundary."""
    try:
        owner = str(uuid.UUID(owner_id))
    except (ValueError, TypeError, AttributeError):
        return None
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        return None
    row = rows[0]
    if row.get("id") != profile_id or row.get("owner_id") != owner:
        return None
    return row


def scoped_controls(rows, profile_id):
    if not isinstance(rows, list) or any(not isinstance(r, dict) or r.get("profile_id") != profile_id for r in rows):
        return []
    return rows


def remote_profile_verification(profile, login, server, trade_mode):
    state = [{"strategy_id": "ACCOUNT_MANAGER_STATE",
              "display_name": json.dumps({"profiles": [profile]})}] if profile else []
    return evaluate_account_verification(state, login, server, trade_mode)


def telemetry_identity_matches(payload, account):
    return (isinstance(payload, dict) and payload.get("profile_id") == PROFILE_ID
            and type(payload.get("account_login")) is int
            and payload.get("account_login") == account.get("mt5_login")
            and payload.get("account_server") == account.get("mt5_server")
            and account.get("verified") is True)


def publish_profile_state(kind, payload, now_utc):
    supabase_request("POST", "aureon_profile_state?on_conflict=profile_id,kind", [{
        "profile_id": PROFILE_ID, "kind": kind, "payload": payload,
        "updated_at_utc": now_utc.isoformat(),
    }], prefer="resolution=merge-duplicates,return=minimal")


def write_gate_state_file(files_dir: Path, algo_enabled: bool, controls: list[dict], stale_tick: bool,
                          open_risk_pct: float | None, news_state: dict, acct_check: dict | None = None,
                          eod_equity: float = 0.0, issued_epoch: int | None = None) -> None:
    flags = strategy_flags(controls)
    account = acct_check or {}
    enabled = (pilot_scope_enabled(account) and not forward_execution_uncertain(files_dir, account)
               and (account.get("active_profile") or {}).get("entry_release_enabled") is True
               and algo_enabled is True and not stale_tick
               and os.getenv("AUREON_DEMO_ENTRY_ENABLED") == "true")
    lease = gate_line(issued_epoch if issued_epoch is not None else int(time.time()),
                      account, enabled, flags, news_state)
    # Legacy files are telemetry only; never arm an old EA through this bridge.
    strat_map = {f"STRAT_0{i}": flag for i, flag in enumerate(flags, 1)}
    gate_doc = {
        "updated_utc": datetime.now(timezone.utc).isoformat(),
        "algo_enabled": False,
        "validation_lock": PHASE5_VALIDATION_LOCK,
        "stale_tick": bool(stale_tick),
        "open_risk_pct": open_risk_pct,
        "max_open_risk_pct": None if not pilot_scope_enabled(account) else 10.0,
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
    atomic_write(files_dir / "aureon_demo_gate_v1.txt",
                 gate_line(issued_epoch if issued_epoch is not None else int(time.time()),
                           account, False, flags, news_state))
    atomic_write(files_dir / OLD_PILOT_GATE_FILE, "")
    atomic_write(files_dir / OLD_FORWARD_GATE_FILE, "")
    atomic_write(files_dir / PILOT_GATE_FILE, lease)


RADAR_MAX_AGE_SECONDS = 35

def fresh_radar_file(raw, now_utc):
    # Never refresh a stale file by merely re-uploading it.
    if not isinstance(raw, dict) or type(raw.get("observed_epoch")) is not int:
        return False
    age = now_utc.timestamp() - raw["observed_epoch"]
    if not -2 <= age <= RADAR_MAX_AGE_SECONDS:
        return False
    version = raw.get("schema_version", 1)
    return type(version) is int and (version == 1 or (version in (2, 3, 4, 5, 6) and isinstance(raw.get("evidence"), dict)
                                    and (version not in (4, 5, 6) or isinstance(raw["evidence"].get("gates"), dict))))

def relay_setup_radar_files(files_dir: Path | None, now_utc: datetime, account: dict) -> None:
    if files_dir is None:
        return
    radars: dict[str, dict] = {}
    for sym in SYMBOLS:
        rfile = files_dir / f"aureon_setup_radar_{sym}.json"
        if not rfile.exists():
            continue
        try:
            # The EA writes a small JSON payload; a partial write or oversized file is ignored.
            if rfile.stat().st_size > 65536:
                continue
            raw = json.loads(rfile.read_bytes().decode("utf-8-sig").strip())
            if telemetry_identity_matches(raw, account) and raw.get("symbol") == sym and fresh_radar_file(raw, now_utc):
                radars[sym] = raw
        except Exception:
            continue
    payload = {"updated_utc": now_utc.isoformat(), "profile_id": PROFILE_ID, "symbols": radars}
    publish_profile_state("RADAR", payload, now_utc)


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
    if not 1 <= len(PROFILE_ID) <= 64 or any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in PROFILE_ID):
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

    owner_id = os.getenv("AUREON_OWNER_ID", "")
    profile_filter = f"profile_id=eq.{PROFILE_ID}"
    profile = scoped_profile(supabase_request("GET", f"aureon_accounts?id=eq.{PROFILE_ID}&select=*"), PROFILE_ID, owner_id)
    if profile is None:
        atomic_write(files_dir / "aureon_demo_gate_v1.txt", "")
        atomic_write(files_dir / OLD_PILOT_GATE_FILE, "")
        atomic_write(files_dir / OLD_FORWARD_GATE_FILE, "")
        atomic_write(files_dir / HALT_FILE, "")
        atomic_write(files_dir / PILOT_GATE_FILE, "")
        atomic_write(files_dir / RISK_FILE, "")
        raise RuntimeError("Profile ownership binding failed; telemetry and entries blocked.")
    remote_status = scoped_controls(supabase_request("GET", f"aureon_account_commands?{profile_filter}&select=profile_id,algo_enabled"), PROFILE_ID)
    remote_controls = scoped_controls(supabase_request("GET", f"aureon_strategy_controls?{profile_filter}&select=*"), PROFILE_ID)
    acct_check = remote_profile_verification(profile, account_login, account_server, getattr(acct, "trade_mode", None))
    if acct_check["verified"] is not True:
        atomic_write(files_dir / "aureon_demo_gate_v1.txt", "")
        atomic_write(files_dir / OLD_PILOT_GATE_FILE, "")
        atomic_write(files_dir / OLD_FORWARD_GATE_FILE, "")
        atomic_write(files_dir / HALT_FILE, "")
        atomic_write(files_dir / PILOT_GATE_FILE, "")
        atomic_write(files_dir / RISK_FILE, "")
        # Do not upload actual identity/broker balances from the mismatched account.
        publish_profile_state("VERIFICATION", {"verified": False, "reason": "ACCOUNT_BINDING_MISMATCH"}, now_utc)
        raise RuntimeError("Demo account binding failed; telemetry and entries blocked.")
    terminal_info = mt5.terminal_info()
    cloud_algo = profile.get("entry_release_enabled") is True and master_enabled(remote_status)
    algo_enabled = (pilot_scope_enabled(acct_check) and not forward_execution_uncertain(files_dir, acct_check) and terminal_algo and cloud_algo and bool(getattr(acct, "trade_expert", False))
                    and bool(getattr(terminal_info, "connected", False))
                    and bool(getattr(terminal_info, "trade_allowed", False))
                    and os.getenv("AUREON_DEMO_ENTRY_ENABLED") == "true")

    tick = mt5.symbol_info_tick(SYMBOL)
    # -1 is the explicit unavailable sentinel for the existing NOT NULL DB column.
    spread_points = -1
    stale_tick = True
    if tick is not None and tick.bid > 0 and tick.ask > 0:
        sym_info = mt5.symbol_info(SYMBOL) if hasattr(mt5, "symbol_info") else None
        point = float(getattr(sym_info, "point", 0.0) or 0.0)
        if point > 0 and tick.ask >= tick.bid:
            spread_points = int(round((tick.ask - tick.bid) / point))
        tick_age = int(time.time()) - int(tick.time)
        stale_tick = tick_age < 0 or tick_age > STALE_TICK_MAX_SEC

    positions = [p for s in SYMBOLS for p in (mt5.positions_get(symbol=s) or [])]
    open_positions = sum(1 for p in positions if int(p.magic) == MAGIC_NUMBER)
    all_positions = mt5.positions_get()
    open_risk_pct = compute_open_risk_pct(list(all_positions), equity) if all_positions is not None else None
    if all_positions is not None:
        open_positions = sum(1 for p in all_positions if int(p.magic) == MAGIC_NUMBER)

    news_state = evaluate_news_state(now_utc)
    # Recheck the live terminal binding after external calls, before issuing a lease.
    refreshed = mt5.account_info()
    if (refreshed is None or int(refreshed.login) != account_login or
            getattr(refreshed, "server", None) != account_server or getattr(refreshed, "trade_mode", None) != 0):
        atomic_write(files_dir / "aureon_demo_gate_v1.txt", "")
        atomic_write(files_dir / OLD_PILOT_GATE_FILE, "")
        atomic_write(files_dir / OLD_FORWARD_GATE_FILE, "")
        atomic_write(files_dir / HALT_FILE, "")
        atomic_write(files_dir / PILOT_GATE_FILE, "")
        atomic_write(files_dir / RISK_FILE, "")
        raise RuntimeError("MT5 account changed during sync.")
    # A fresh, persistent account risk baseline is mandatory for a future release.
    # Baselines are never initialized on an armed profile or from unknown exposure.
    risk_positions = mt5.positions_get()
    orders = mt5.orders_get() if hasattr(mt5, "orders_get") else None
    # A closed gold session must not suspend BTC or another open instrument.
    def fresh_quote(symbol):
        q = mt5.symbol_info_tick(symbol)
        return q is not None and q.bid > 0 and q.ask >= q.bid and 0 <= int(time.time()) - int(q.time) <= STALE_TICK_MAX_SEC
    stale_tick = not any(fresh_quote(symbol) for symbol in SYMBOLS)
    # All recognized protected hedge positions share one account risk budget.
    managed = safe_managed_portfolio(risk_positions, orders) and getattr(refreshed,"margin_mode",None) == 2
    risk_status = update_risk_lease(
        files_dir, profile, remote_controls, acct_check, float(refreshed.equity), int(time.time()),
        flat=risk_positions is not None and orders is not None and not risk_positions and not orders,
        rollover_managed=managed,
        allow_initialize=(os.getenv("AUREON_INIT_DEMO_BASELINE") == "true"
                          and os.getenv("AUREON_DEMO_ENTRY_ENABLED") == "false"
                          and profile.get("entry_release_enabled") is False
                          and len(remote_status) == 1 and remote_status[0].get("algo_enabled") is False),
    )
    algo_enabled = algo_enabled and risk_status == "BASELINE_AND_LIMITS_READY"
    write_portfolio_halt(files_dir, acct_check, int(time.time()), risk_status)
    acct_check["pilot_risk_status"] = risk_status
    acct_check["forward_v266_ready"] = (pilot_scope_enabled(acct_check)
        and not forward_execution_uncertain(files_dir, acct_check)
        and risk_status == "BASELINE_AND_LIMITS_READY"
        and managed
        and news_state.get("feed_healthy") is True
        and news_state.get("entry_blocked") is False
        and news_state.get("in_blackout") is False
        and not stale_tick
        and 0 <= int(time.time()) - issued_epoch <= GATE_TTL_SECONDS)
    algo_enabled = algo_enabled and acct_check["forward_v266_ready"]
    acct_check["risk_config_revision"] = profile.get("risk_config_revision") if risk_status in ("BASELINE_AND_LIMITS_READY","DAILY_LOSS_HALT","MAX_DD_HALT") else None
    daily_reference = daily_reference_for_report(files_dir, acct_check, int(time.time()), risk_status)
    acct_check["daily_risk_reference"] = daily_reference
    if daily_reference is not None:
        # Report the same durable reference used by the limiter, including after restart.
        day_start_equity = daily_reference
        equity = float(refreshed.equity)
        balance = float(refreshed.balance)
    write_gate_state_file(files_dir, algo_enabled, remote_controls, stale_tick, open_risk_pct,
                          news_state, acct_check, day_start_equity, issued_epoch)
    algo_enabled = (algo_enabled and not stale_tick and news_state.get("feed_healthy") is True
                    and news_state.get("entry_blocked") is False
                    and news_state.get("in_blackout") is False
                    and any(strategy_flags(remote_controls))
                    and 0 <= int(time.time()) - issued_epoch <= GATE_TTL_SECONDS)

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
        "gate_state": risk_status if risk_status in ("DAILY_LOSS_HALT","MAX_DD_HALT") else "ARMED" if algo_enabled else "PAUSED",
        "algo_enabled": algo_enabled,
        "open_risk_pct": open_risk_pct,
        "balance": round(balance, 2),
        "equity": round(equity, 2),
        "daily_pnl": round(daily_pnl, 2),
        "daily_pnl_pct": round(daily_pnl_pct, 4),
        "drawdown_pct": round(drawdown_pct, 4),
        "spread_points": spread_points,
        "open_positions": open_positions,
        "last_heartbeat_utc": now_utc.isoformat(),
    }
    prof_row = dict(status_payload, id=BOT_ROW_ID, profile_id=PROFILE_ID,
                    execution_mode="DEMO", active_strategy="PORTFOLIO_ALL",
                    risk_profile="PERSONAL_DEMO", daily_loss_limit_pct=profile["daily_loss_pct"],
                    max_dd_limit_pct=profile["max_dd_pct"])
    supabase_request("POST", "bot_status?on_conflict=profile_id", [prof_row],
                     prefer="resolution=merge-duplicates,return=minimal")
    # The profile row is immutable; publish only account-scoped state.
    publish_profile_state("VERIFICATION", {k: acct_check[k] for k in (
        "verified", "mt5_login", "mt5_server", "expected_login", "expected_server", "reason", "pilot_risk_status", "risk_config_revision", "daily_risk_reference", "forward_v266_ready")}, now_utc)
    publish_profile_state("NEWS", news_state, now_utc)
    relay_setup_radar_files(files_dir, datetime.now(timezone.utc), acct_check)
    # Legacy trades are retained as an archive; never write fabricated R or partial closes.
    try:
        JOURNAL_SYNC.run(mt5, supabase_request, files_dir,
                         {"profile_id": PROFILE_ID, "account_login": account_login, "account_server": account_server},
                         MAGIC_NUMBER, str(getattr(acct, "currency", "") or ""), now_utc)
    except Exception as exc:
        # A missing staging migration must not break heartbeat/radar delivery. No entry release.
        print(f"Journal sync unavailable: {type(exc).__name__}")
        try:
            check=mt5.account_info()
            if check is not None and int(check.login)==account_login and check.server==account_server and check.trade_mode==0:
                supabase_request("POST","aureon_journal_sync?on_conflict=profile_id",[{
                    "profile_id":PROFILE_ID,"account_login":account_login,"account_server":account_server,
                    "status":"ERROR","currency":str(getattr(acct,"currency","") or ""),
                    "history_from_utc":(now_utc-timedelta(days=90)).isoformat(),"history_through_utc":None,
                    "updated_at_utc":now_utc.isoformat(),"pending":0,"incomplete":0,
                    "message":"Journal reconciliation unavailable; retrying"}],
                    prefer="resolution=merge-duplicates,return=minimal")
        except Exception:
            pass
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
                    if not telemetry_identity_matches(item, acct_check):
                        continue
                    events.append({
                        "profile_id": PROFILE_ID,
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

    # Compatibility: keep the older decision log flowing, separate from verified journal evidence.
    autopsy_path=files_dir / "aureon_autopsy.jsonl"
    if autopsy_path.exists():
        try:
            with autopsy_path.open("rb") as f:
                if autopsy_offset > autopsy_path.stat().st_size: autopsy_offset=0
                f.seek(autopsy_offset)
                events=[]
                next_offset=autopsy_offset
                for _ in range(50):
                    raw=f.readline(65537)
                    if not raw or not raw.endswith(b"\n"): break
                    next_offset=f.tell()
                    try: item=json.loads(raw.decode("utf-8-sig"))
                    except (UnicodeError,ValueError): continue
                    if telemetry_identity_matches(item,acct_check):
                        events.append({"profile_id":PROFILE_ID,"strategy_id":item.get("strategy","PORTFOLIO_ALL"),
                            "event_type":item.get("event","tick_evaluated"),"bias":item.get("bias","NEUTRAL"),
                            "spread_points":int(item.get("spread",spread_points)),"reason":item.get("event",""),"metadata":item})
                if events: supabase_request("POST","autopsy_events",events)
                autopsy_offset=next_offset
        except (OSError,ValueError,RuntimeError): pass
    # Shadow setup telemetry is independent of the trade journal and gate lease.
    try:
        check = mt5.account_info()
        if (check is not None and int(check.login) == account_login and check.server == account_server
                and check.trade_mode == 0):
            SHADOW_SYNC.sync(files_dir, PROFILE_ID, account_login, account_server, SYMBOLS, supabase_request)
    except Exception as exc:
        print(f"Shadow sync unavailable: {type(exc).__name__}; will retry")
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
                    atomic_write(folder / OLD_PILOT_GATE_FILE, "")
                    atomic_write(folder / OLD_FORWARD_GATE_FILE, "")
                    atomic_write(folder / HALT_FILE, "")
                    atomic_write(folder / PILOT_GATE_FILE, "")
                    atomic_write(folder / RISK_FILE, "")
            except OSError:
                pass
            print(f"[{datetime.now(timezone.utc).isoformat()}] Sync warning: {exc}")
        time.sleep(POLL_INTERVAL_SEC)


if __name__ == "__main__":
    main()


