"""Read-only VPS broker diagnostics for the v2.63 demo pilot.

No OrderSend, account switch, or trade-permission changes. Run from a fresh
VPS PowerShell with explicit account identity. Results are diagnostics, not
permission to trade. A theoretical minimum-lot stop/margin probe isn't a fill.
"""
import argparse
import json
import math
import time
from pathlib import Path

SYMBOLS = ("XAUUSDm", "BTCUSDm", "EURUSDm", "USTECm")


def positive(value):
    return type(value) in (float, int) and math.isfinite(value) and value > 0


def probe_symbol(mt5, symbol, equity, now):
    info, tick = mt5.symbol_info(symbol), mt5.symbol_info_tick(symbol)
    result = {"symbol": symbol, "fresh_quote": False, "broker_spec_available": False}
    if info is None or tick is None:
        return result
    fields = ("point", "trade_tick_size", "volume_min", "volume_max", "volume_step")
    result["broker_spec_available"] = all(positive(getattr(info, name, None)) for name in fields)
    if not result["broker_spec_available"] or info.volume_max < info.volume_min:
        return result
    result.update({name: getattr(info, name) for name in fields})
    stops = getattr(info, "trade_stops_level", None)
    freeze = getattr(info, "trade_freeze_level", None)
    result.update(stops_level=stops, freeze_level=freeze, trade_mode=getattr(info, "trade_mode", None))
    age = now - getattr(tick, "time", 0)
    result["quote_age_sec"] = age
    if not positive(tick.bid) or not positive(tick.ask) or tick.ask < tick.bid:
        return result
    result["spread_points"] = round((tick.ask-tick.bid)/info.point)
    result["fresh_quote"] = 0 <= age <= 30
    if not result["fresh_quote"] or type(stops) is not int or stops < 0:
        return result
    # Arbitrary diagnostic distance, NOT a strategy signal or proposed order.
    distance = max((stops+2)*info.point, 2*info.trade_tick_size, tick.ask-tick.bid+info.trade_tick_size)
    probes = {}
    for name, kind, entry, raw_stop in (
        ("buy", mt5.ORDER_TYPE_BUY, tick.ask, tick.bid-distance),
        ("sell", mt5.ORDER_TYPE_SELL, tick.bid, tick.ask+distance)):
        stop = (math.floor(raw_stop/info.trade_tick_size) if name=="buy" else
                math.ceil(raw_stop/info.trade_tick_size))*info.trade_tick_size
        if stop<=0:
            continue
        try:
            loss = mt5.order_calc_profit(kind, symbol, info.volume_min, entry, stop)
            margin = mt5.order_calc_margin(kind, symbol, info.volume_min, entry)
            probes[name] = {"loss_calculated": type(loss) in (float,int) and math.isfinite(loss) and loss<0,
                            "margin_calculated": type(margin) in (float,int) and math.isfinite(margin) and margin>=0,
                            "minimum_volume_probe_loss_pct": round(-loss/equity*100, 5)
                            if type(loss) in (float,int) and math.isfinite(loss) and loss<0 else None}
        except (RuntimeError, TypeError, ValueError, OverflowError):
            probes[name] = {"loss_calculated": False, "margin_calculated": False}
    result["diagnostic_calculation_only"] = probes
    return result


def report(mt5, login, server, profile, folder, now):
    account, terminal = mt5.account_info(), mt5.terminal_info()
    if (account is None or terminal is None or not getattr(terminal, "connected", False)
            or getattr(account, "trade_mode", None) != mt5.ACCOUNT_TRADE_MODE_DEMO
            or account.login != login or account.server != server or not positive(account.equity)):
        return {"verified_demo": False, "error": "Connected demo identity did not match; no broker diagnostics collected"}
    positions, orders = mt5.positions_get(), mt5.orders_get()
    out = {"verified_demo": True, "profile": profile, "equity": account.equity,
           "positions": None if positions is None else len(positions),
           "pending_orders": None if orders is None else len(orders),
           "algo_trading_reported": bool(terminal.trade_allowed),
           "symbols": [probe_symbol(mt5, s, account.equity, now) for s in SYMBOLS]}
    # Identity again after broker calls, before returning account data.
    check = mt5.account_info()
    if check is None or check.login != login or check.server != server or check.trade_mode != mt5.ACCOUNT_TRADE_MODE_DEMO:
        return {"verified_demo": False, "error": "Account changed during diagnostics"}
    try:
        raw = json.loads((folder/"aureon_news_state.json").read_text(encoding="utf-8"))
        from datetime import datetime
        evaluated = datetime.fromisoformat(raw["evaluated_at_utc"]).timestamp()
        out["bridge_news_fresh_healthy"] = 0 <= now-evaluated <= 45 and raw.get("feed_healthy") is True
    except (OSError, ValueError, KeyError, TypeError):
        out["bridge_news_fresh_healthy"] = False
    out["radar"] = {}
    for symbol in SYMBOLS:
        try:
            raw = json.loads((folder/f"aureon_setup_radar_{symbol}.json").read_text(encoding="utf-8-sig"))
            out["radar"][symbol] = (raw.get("profile_id")==profile and raw.get("account_login")==login
                and raw.get("account_server")==server and raw.get("symbol")==symbol
                and type(raw.get("observed_epoch")) is int and 0<=now-raw["observed_epoch"]<=35)
        except (OSError, ValueError, TypeError):
            out["radar"][symbol] = False
    from backend.scripts.shadow_sync import read_candidate
    candidates = 0
    for f in folder.glob("aureon_shadow_*_open.json"):
        try:
            if read_candidate(f, profile, login, server, SYMBOLS) is not None:
                candidates += 1
        except (OSError, ValueError, TypeError):
            continue
    out["validated_local_shadow_records"] = candidates
    out["note"] = "Diagnostic calculations only; no order sent, no release authorized."
    return out


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--terminal", required=True, type=Path)
    p.add_argument("--login", required=True, type=int)
    p.add_argument("--server", required=True)
    p.add_argument("--profile", required=True)
    p.add_argument("--files", required=True, type=Path)
    args=p.parse_args()
    if not args.terminal.is_file() or not args.files.is_dir():
        p.error("Explicit existing terminal executable and MQL5 Files directory required.")
    import MetaTrader5 as mt5
    if not mt5.initialize(path=str(args.terminal)):
        print(json.dumps({"verified_demo":False,"error":"MT5 initialization failed"}))
        return 1
    try:
        result=report(mt5,args.login,args.server,args.profile,args.files,int(time.time()))
        print(json.dumps(result,indent=2,allow_nan=False))
        return 0 if result["verified_demo"] else 1
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
