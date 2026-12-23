"""Fail-closed risk baseline and short-lived limits for a single-terminal demo pilot.

Never sends or manages orders. The v2.63 candidate retains all source locks.
The baseline is explicitly initialized once while release is disabled and the
isolated account is flat. Deleting/reinitializing the baseline is not recovery.
"""
import json
import math
import re
from pathlib import Path

from backend.scripts.demo_gate import STRATEGIES, atomic_write, positive_login, safe_field

HALT_FILE = "aureon_demo_halt_v266.txt"
RISK_FILE = "aureon_demo_risk_v263_config.txt"
RISK_VERSION = "AUREON_RISK_V263_CONFIG"
MAX_OBSERVATION_GAP = 120


def _number(value, *, upper=None):
    if type(value) not in (float, int) or not math.isfinite(value) or value <= 0:
        raise ValueError("Invalid positive numeric limit")
    if upper is not None and value > upper:
        raise ValueError("Limit outside supported range")
    return float(value)


def identity(account):
    profile = account.get("profile_id")
    server = account.get("mt5_server")
    login = positive_login(account.get("mt5_login"))
    if (account.get("verified") is not True or not login or
            not isinstance(profile, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", profile)
            or not safe_field(server)):
        raise ValueError("Verified personal demo required")
    return {"profile_id": profile, "login": login, "server": server}


def configured_limits(profile, controls):
    """No guessed defaults or silent reinterpretation of unsupported risk bases."""
    if profile.get("risk_basis") != "EQUITY" or profile.get("dd_mode") not in ("STATIC", "TRAILING_HWM"):
        raise ValueError("Pilot requires equity risk and static/trailing drawdown")
    risk = _number(profile.get("risk_pct"), upper=100)
    daily = _number(profile.get("daily_loss_pct"), upper=100)
    drawdown = _number(profile.get("max_dd_pct"), upper=100)
    if not isinstance(controls, list) or any(not isinstance(row, dict) for row in controls):
        raise ValueError("Strategy caps unavailable")
    revision = profile.get("risk_config_revision")
    if type(revision) is not int or revision < 0:
        raise ValueError("Risk revision unavailable")
    risks, strategy_daily, counts, spreads = [], [], [], []
    for strategy in STRATEGIES:
        rows = [row for row in controls if row.get("strategy_id") == strategy]
        if len(rows) != 1 or rows[0].get("profile_id") != profile.get("id"):
            raise ValueError("Missing or duplicate scoped strategy")
        row = rows[0]
        if type(row.get("risk_config_revision")) is not int or row["risk_config_revision"] != revision:
            raise ValueError("Mixed risk configuration revisions")
        risks.append(min(risk, _number(row.get("risk_per_trade_pct"), upper=100)))
        strategy_daily.append(min(daily, _number(row.get("daily_loss_pct"), upper=100)))
        count, spread = row.get("max_trades_per_day"), row.get("max_spread_points")
        if type(count) is not int or not 1 <= count <= 100000 or type(spread) is not int or not 1 <= spread <= 1000000:
            raise ValueError("Invalid count/spread limit")
        counts.append(count)
        spreads.append(spread)
    return daily, drawdown, risks, counts, spreads, strategy_daily


def baseline_path(folder, account):
    return Path(folder) / ("aureon_demo_baseline_v263_" + identity(account)["profile_id"] + ".json")


def update_risk_lease(folder, profile, controls, account, equity, now_epoch, *, flat,
                      allow_initialize=False, rollover_managed=False):
    """Write baseline before lease. On any failure clear lease, retaining baseline.

    A gap >120s or a missed UTC boundary latches the baseline for operator review.
    Equity reference is the first explicitly authorized flat demo observation.
    The initial day is partial; it is not reconstructed midnight equity.
    """
    folder = Path(folder)
    lease = folder / RISK_FILE
    # Old risk authorization must not survive a failed update.
    atomic_write(lease, "")
    try:
        ids = identity(account)
        if profile.get("id") != ids["profile_id"] or profile.get("category") != "PERSONAL_DEMO":
            raise ValueError("Profile identity mismatch")
        if type(now_epoch) is not int or now_epoch <= 0:
            raise ValueError("Invalid observation time")
        equity = _number(equity)
        daily, drawdown, risks, counts, spreads, strategy_daily = configured_limits(profile, controls)
        path = baseline_path(folder, account)
        day = now_epoch // 86400
        if not path.exists():
            if allow_initialize is not True or flat is not True or profile.get("entry_release_enabled") is not False:
                return "BASELINE_NOT_INITIALIZED"
            # Create exclusively, so a second bridge cannot silently replace a baseline.
            state = dict(ids, version=1, day=day, initial=equity, daily=equity,
                         peak=equity, last_equity=equity, last_seen=now_epoch, blocked="")
            with path.open("x", encoding="ascii") as f:
                json.dump(state, f, ensure_ascii=True, allow_nan=False)
        else:
            if path.stat().st_size > 16384:
                raise ValueError("Baseline oversized")
            state = json.loads(path.read_text(encoding="utf-8"))
            if state.get("version") != 1 or any(state.get(k) != v for k, v in ids.items()):
                raise ValueError("Baseline identity mismatch")
            for key in ("initial", "daily", "peak", "last_equity"):
                _number(state[key])
            if (type(state["day"]) is not int or type(state["last_seen"]) is not int
                    or not isinstance(state["blocked"], str)
                    or state["day"] != state["last_seen"] // 86400):
                raise ValueError("Baseline chronology invalid")
            if state["blocked"]:
                return "BASELINE_REVIEW_REQUIRED"
            elapsed = now_epoch - state["last_seen"]
            if elapsed < 0 or elapsed > MAX_OBSERVATION_GAP or day not in (state["day"], state["day"] + 1):
                state["blocked"] = "OBSERVATION_GAP"
                atomic_write(path, json.dumps(state, ensure_ascii=True, allow_nan=False))
                return "BASELINE_REVIEW_REQUIRED"
            if day != state["day"]:
                if flat is not True and rollover_managed is not True:
                    state["blocked"] = "MIDNIGHT_EXPOSURE"
                    atomic_write(path, json.dumps(state, ensure_ascii=True, allow_nan=False))
                    return "BASELINE_REVIEW_REQUIRED"
                # Conservative reference over the observed short midnight interval.
                state["daily"] = max(state["last_equity"], equity)
                state["day"] = day
            state["peak"] = max(state["peak"], equity)
            state["last_equity"] = equity
            state["last_seen"] = now_epoch
            atomic_write(path, json.dumps(state, ensure_ascii=True, allow_nan=False))
        # Retain daily halt across restarts and same-day settings edits.
        daily_halt = state.get("daily_halt_day")
        if daily_halt is not None and type(daily_halt) is not int:
            raise ValueError("Invalid daily halt state")
        # A prior daily halt may release only after the account is flat on a later UTC day.
        if daily_halt is not None and daily_halt < day and flat is True:
            state.pop("daily_halt_day", None)
            daily_halt = None
            atomic_write(path, json.dumps(state, ensure_ascii=True, allow_nan=False))
        if equity <= state["daily"] * (1 - daily / 100):
            state["daily_halt_day"] = day
            atomic_write(path, json.dumps(state, ensure_ascii=True, allow_nan=False))
            daily_halt = day
        reference = state["initial"] if profile["dd_mode"] == "STATIC" else state["peak"]
        dd_halt = state.get("drawdown_halt", False)
        if type(dd_halt) is not bool:
            raise ValueError("Invalid drawdown halt state")
        if dd_halt or equity <= reference * (1 - drawdown / 100):
            state["drawdown_halt"] = True
            atomic_write(path, json.dumps(state, ensure_ascii=True, allow_nan=False))
            return "MAX_DD_HALT"
        if daily_halt == day or (daily_halt is not None and daily_halt < day and flat is not True):
            return "DAILY_LOSS_HALT"
        values = [RISK_VERSION, str(now_epoch), str(ids["login"]), ids["server"], ids["profile_id"], str(day)]
        values += [f"{v:.8f}" for v in (state["daily"], reference, daily, drawdown, *risks)]
        values += [str(v) for v in (*counts, *spreads)]
        values += [f"{v:.8f}" for v in strategy_daily]
        atomic_write(lease, "|".join(values))
        return "BASELINE_AND_LIMITS_READY"
    except (ValueError, TypeError, KeyError, OSError, AttributeError, OverflowError):
        return "BASELINE_OR_LIMITS_INVALID"


def daily_reference_for_report(folder, account, now_epoch, risk_status):
    """Expose only a verified, current durable reference, never a guessed midnight balance."""
    if risk_status not in ("BASELINE_AND_LIMITS_READY", "DAILY_LOSS_HALT", "MAX_DD_HALT"):
        return None
    try:
        ids = identity(account)
        path = baseline_path(folder, account)
        if path.stat().st_size > 16384:
            return None
        state = json.loads(path.read_text(encoding="utf-8"))
        if (state.get("version") != 1 or any(state.get(k) != v for k, v in ids.items()) or
                state.get("blocked") != "" or state.get("day") != now_epoch // 86400 or
                type(state.get("last_seen")) is not int or not 0 <= now_epoch-state["last_seen"] <= 30):
            return None
        return _number(state["daily"])
    except (ValueError, TypeError, KeyError, OSError, AttributeError, OverflowError):
        return None


def write_portfolio_halt(folder, account, now_epoch, status):
    """Fresh identity-bound close-only status, never an entry authorization."""
    line = ""
    if status in ("DAILY_LOSS_HALT", "MAX_DD_HALT"):
        try:
            ids = identity(account)
            if ids["profile_id"] == "local-validation-261" and type(now_epoch) is int and now_epoch > 0:
                line = "|".join(("AUREON_HALT_V266", str(now_epoch), str(ids["login"]),
                                 ids["server"], ids["profile_id"], str(now_epoch//86400),status))
        except (ValueError, TypeError, KeyError):
            pass
    atomic_write(Path(folder)/HALT_FILE,line)
