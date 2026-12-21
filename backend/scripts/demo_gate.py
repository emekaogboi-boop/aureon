"""Strict, short-lived authorization for the isolated personal-demo bridge."""
import json
import re
from pathlib import Path
import tempfile

GATE_VERSION = "AUREON_GATE_V1"
GATE_TTL_SECONDS = 30
STRATEGIES = (
    "STRAT_01_LIQUIDITY_CHOCH_FVG",
    "STRAT_02_BREAK_RETEST",
    "STRAT_03_BREAKER_BLOCK",
)


def positive_login(value):
    if type(value) is int:
        return value if 0 < value <= 9223372036854775807 else 0
    if isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,18}", value):
        return positive_login(int(value))
    return 0


def safe_field(value):
    return isinstance(value, str) and bool(re.fullmatch(r"[A-Za-z0-9_. -]{1,100}", value)) and value == value.strip()


def verify_demo_account(controls, login, server, trade_mode, profile_id, expected_login, expected_server):
    result = {
        "verified": False, "mt5_login": login, "mt5_server": server,
        "expected_login": positive_login(expected_login), "expected_server": expected_server,
        "active_profile": {}, "profile_id": profile_id, "reason": "LOCAL_BINDING_MISMATCH",
    }
    if (not safe_field(profile_id) or not safe_field(server) or
        not safe_field(expected_server) or not positive_login(login) or
        positive_login(login) != positive_login(expected_login) or server != expected_server or
        type(trade_mode) is not int or trade_mode != 0):
        return result
    result["reason"] = "PROFILE_MISSING_OR_INVALID"
    if not isinstance(controls, list) or any(not isinstance(r, dict) for r in controls):
        return result
    rows = [r for r in controls if r.get("strategy_id") == "ACCOUNT_MANAGER_STATE"]
    if len(rows) != 1:
        return result
    try:
        state = json.loads(rows[0]["display_name"])
        profiles = state["profiles"]
        if not isinstance(profiles, list) or any(not isinstance(p, dict) for p in profiles):
            return result
        matches = [p for p in profiles if p.get("id") == profile_id]
        if len(matches) != 1:
            return result
        profile = matches[0]
    except (KeyError, TypeError, ValueError):
        return result
    if (profile.get("category") != "PERSONAL_DEMO" or
        positive_login(profile.get("mt5_login")) != positive_login(login) or
        profile.get("mt5_server") != server):
        result["reason"] = "PROFILE_IDENTITY_MISMATCH"
        return result
    result.update(verified=True, active_profile=profile, reason="VERIFIED_DEMO")
    return result


def strategy_flags(controls):
    if not isinstance(controls, list) or any(not isinstance(r, dict) for r in controls):
        return (False, False, False)
    flags = []
    for strategy in STRATEGIES:
        rows = [r for r in controls if r.get("strategy_id") == strategy]
        flags.append(len(rows) == 1 and rows[0].get("enabled") is True)
    return tuple(flags)


def master_enabled(status):
    return (isinstance(status, list) and len(status) == 1 and
            isinstance(status[0], dict) and status[0].get("algo_enabled") is True)


def gate_line(issued_epoch, account, enabled, flags, news):
    """No identity or malformed fields can produce an armed lease."""
    login = positive_login(account.get("mt5_login"))
    server = account.get("mt5_server")
    profile = account.get("profile_id")
    if not login or not safe_field(server) or not safe_field(profile) or account.get("verified") is not True:
        return ""
    healthy = news.get("feed_healthy") is True
    blocked = not healthy or news.get("entry_blocked") is not False or news.get("in_blackout") is not False
    flatten = healthy and news.get("in_blackout") is True and news.get("should_flatten_open") is True
    armed = enabled is True and not blocked and not flatten
    fields = [GATE_VERSION, str(issued_epoch), str(login), server, profile,
              "1" if armed else "0"]
    fields += ["1" if armed and f is True else "0" for f in flags]
    fields += ["1" if blocked or flatten else "0", "1" if flatten else "0"]
    return "|".join(fields)


def atomic_write(path: Path, content: str):
    """Replace complete files; readers must never accept a partial line."""
    with tempfile.NamedTemporaryFile(mode="w", encoding="ascii", dir=path.parent,
                                     prefix=path.name + ".", suffix=".tmp", delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(content)
        except BaseException:
            f.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
