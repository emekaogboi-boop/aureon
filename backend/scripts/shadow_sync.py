"""Read-only shadow evidence; writes only separate, idempotent decision-log rows."""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import uuid

STRATEGIES = {
    "STRAT_01_LIQUIDITY_CHOCH_FVG": 1,
    "STRAT_02_BREAK_RETEST": 2,
    "STRAT_03_BREAKER_BLOCK": 3,
}
OUTCOMES = {"TARGET_TOUCHED", "STOP_TOUCHED", "INTERRUPTED", "EXPIRED",
            "UNTRACKABLE_LEVELS", "CAPACITY_LIMIT"}


def _read(path):
    with path.open("rb") as f:
        raw = f.read(16385)
    if len(raw) > 16384:
        raise ValueError("Oversize shadow evidence")
    data = json.loads(raw.decode("utf-8-sig"))
    if not isinstance(data, dict):
        raise ValueError("Invalid shadow evidence")
    return data


def _identity_matches(data, profile, login, server, symbols):
    return (data.get("profile_id") == profile
            and type(data.get("account_login")) is int
            and data["account_login"] == login
            and data.get("account_server") == server
            and data.get("symbol") in symbols)


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _epoch(value):
    if type(value) is not int or not 0 < value < 4102444800:
        raise ValueError("Invalid shadow epoch")
    return datetime.fromtimestamp(value, timezone.utc).isoformat()


def read_candidate(path, profile, login, server, symbols):
    """Validate identity, immutable setup key and price geometry; never infer a fill."""
    data = _read(path)
    if not _identity_matches(data, profile, login, server, symbols):
        return None
    strategy = data.get("strategy_id")
    direction = data.get("direction")
    formation = data.get("formation_server_epoch")
    if strategy not in STRATEGIES or direction not in ("LONG", "SHORT"):
        raise ValueError("Invalid shadow strategy/direction")
    _epoch(formation)
    observed = _epoch(data.get("observed_epoch"))
    if not all(isinstance(v, str) and re.fullmatch(r"[a-zA-Z0-9_.-]{1,64}", v)
               for v in (profile, server, data["symbol"])):
        raise ValueError("Invalid shadow key components")
    key = f"aureon_shadow_{profile}_{login}_{server}_{data['symbol']}_{STRATEGIES[strategy]}_{formation}_{'L' if direction == 'LONG' else 'S'}"
    if data.get("key") != key or path.name != key + "_open.json":
        raise ValueError("Mismatched shadow key")
    entry, stop, target = (data.get(k) for k in ("entry", "stop", "target"))
    levels_valid = data.get("levels_valid")
    reason = data.get("reason")
    spread = data.get("spread_points")
    if (not all(_number(v) for v in (entry, stop, target)) or entry <= 0
            or type(levels_valid) is not bool or not isinstance(reason, str)
            or not 1 <= len(reason) <= 256 or type(spread) is not int or not -1 <= spread <= 2147483647):
        raise ValueError("Invalid shadow prices or reason")
    sign = 1 if direction == "LONG" else -1
    if levels_valid and (min(stop, target) <= 0 or sign * (entry - stop) <= 0 or sign * (target - entry) <= 0):
        raise ValueError("Invalid shadow price geometry")
    outcome = path.with_name(key + "_outcome.json")
    status, ended, quote = "OBSERVING_OR_UNRESOLVED", None, None
    if outcome.exists():
        final = _read(outcome)
        if (not _identity_matches(final, profile, login, server, symbols)
                or final.get("symbol") != data["symbol"] or final.get("key") != key
                or final.get("status") not in OUTCOMES):
            raise ValueError("Invalid shadow outcome identity")
        status = final["status"]
        ended = _epoch(final.get("ended_epoch"))
        if final["ended_epoch"] < data["observed_epoch"]:
            raise ValueError("Outcome before candidate")
        if status in ("TARGET_TOUCHED", "STOP_TOUCHED"):
            quote = final.get("exit_quote")
            if not levels_valid or not _number(quote) or quote <= 0:
                raise ValueError("Invalid shadow outcome quote")
            level = target if status == "TARGET_TOUCHED" else stop
            if (status == "TARGET_TOUCHED" and sign * (quote - level) < 0
                    or status == "STOP_TOUCHED" and sign * (quote - level) > 0):
                raise ValueError("Quote did not touch recorded level")
    rr = abs(target - entry) / abs(entry - stop) if levels_valid else None
    label = {"STRAT_01_LIQUIDITY_CHOCH_FVG": "FVG scalper", "STRAT_02_BREAK_RETEST": "Break & retest",
             "STRAT_03_BREAKER_BLOCK": "Breaker block"}[strategy]
    def price(v):
        return f"{v:.10f}".rstrip("0").rstrip(".")

    return {
        "id": str(uuid.uuid5(uuid.NAMESPACE_URL, "aureon-shadow-v1:" + key)),
        "profile_id": profile, "strategy_id": strategy, "event_type": "shadow_blocked_setup",
        "bias": "BULLISH" if direction == "LONG" else "BEARISH", "spread_points": spread,
        "created_at_utc": observed,
        "reason": f"SHADOW | {label} | {direction} | {reason} | {status} | Entry {price(entry)} / SL {price(stop)} / TP {price(target)} (simulated levels)",
        "metadata": {**data, "timeframe": "M5/M1" if STRATEGIES[strategy] == 1 else "M5",
                     "simulation_only": True, "status": status, "ended_at_utc": ended,
                     "observed_exit_quote": quote, "planned_rr": rr,
                     "model": "Fixed levels, observed bid/ask touches only; no fills, fees, slippage, break-even, news exits or portfolio constraints"},
    }


class ShadowSync:
    def __init__(self):
        self._sent = {}

    def sync(self, folder: Path, profile, login, server, symbols, request):
        # Source evidence remains on disk; content updates retain the same database ID.
        # No offsets, truncation, deletion, secrets or trade-journal writes.
        rows, fingerprints = [], {}
        for path in sorted(folder.glob("aureon_shadow_*_open.json")):
            try:
                st = path.stat()
                final = path.with_name(path.name[:-10] + "_outcome.json")
                end = final.stat() if final.exists() else None
                fingerprint = (st.st_mtime_ns, st.st_size,
                               end.st_mtime_ns if end else None, end.st_size if end else None)
                cache_key = (profile, login, server, str(path))
                if self._sent.get(cache_key) == fingerprint:
                    continue
                row = read_candidate(path, profile, login, server, symbols)
                if row is None:
                    continue
                rows.append(row)
                fingerprints[cache_key] = fingerprint
            except (OSError, ValueError, TypeError, OverflowError):
                continue
            if len(rows) >= 50:
                break
        if rows:
            request("POST", "autopsy_events?on_conflict=id", rows,
                    prefer="resolution=merge-duplicates,return=minimal")
            self._sent.update(fingerprints)
        return len(rows)
