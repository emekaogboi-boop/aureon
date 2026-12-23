import json
import urllib.request
from dataclasses import dataclass, asdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from shared.strategy_config.instruments import instruments_affected_by_currency

_HOST = "https://nfs.faireconomy" + ".media/"
FEED_URLS = [
    _HOST + "ff_calendar_thisweek.json",
    _HOST + "ff_calendar_nextweek.json",
]
CACHE_PATH = Path("data/manifests/news_calendar_cache.json")
MAX_CACHE_AGE_SECONDS = 30 * 60
CACHE_SCHEMA = 2


@dataclass
class NewsEvent:
    event_id: str
    title: str
    currency: str
    impact: str
    scheduled_utc: str
    window_start_utc: str
    window_end_utc: str
    affected_instruments: List[str]


def _parse_iso_utc(raw: str) -> datetime:
    dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("calendar timestamp must include offset")
    return dt.astimezone(timezone.utc)


def merge_blackout_windows(events: List[NewsEvent]) -> List[Dict[str, Any]]:
    if not events:
        return []
    ordered = sorted(events, key=lambda e: _parse_iso_utc(e.window_start_utc))
    merged: List[Dict[str, Any]] = []
    for ev in ordered:
        s = _parse_iso_utc(ev.window_start_utc)
        e = _parse_iso_utc(ev.window_end_utc)
        if not merged or s > _parse_iso_utc(merged[-1]["window_end_utc"]):
            merged.append({
                "window_start_utc": s.isoformat(),
                "window_end_utc": e.isoformat(),
                "titles": [ev.title],
                "currencies": [ev.currency],
                "affected_instruments": sorted(set(ev.affected_instruments)),
            })
        else:
            prev_end = _parse_iso_utc(merged[-1]["window_end_utc"])
            if e > prev_end:
                merged[-1]["window_end_utc"] = e.isoformat()
            if ev.title not in merged[-1]["titles"]:
                merged[-1]["titles"].append(ev.title)
            if ev.currency not in merged[-1]["currencies"]:
                merged[-1]["currencies"].append(ev.currency)
            merged[-1]["affected_instruments"] = sorted(
                set(merged[-1]["affected_instruments"]) | set(ev.affected_instruments)
            )
    return merged


class NewsCalendarProvider:
    def __init__(self, pre_minutes: int = 5, post_minutes: int = 5):
        self.pre_minutes = pre_minutes
        self.post_minutes = post_minutes

    def fetch_and_cache(self, now_utc: Optional[datetime] = None) -> Tuple[List[NewsEvent], str]:
        now = now_utc or datetime.now(timezone.utc)
        raw_items: List[Dict[str, Any]] = []
        complete_feeds = 0
        malformed = False
        for url in FEED_URLS:
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "AureonRiskEngine/2.3"})
                with urllib.request.urlopen(req, timeout=8) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    if not isinstance(payload, list):
                        malformed = True
                        continue
                    raw_items.extend(payload)
                    complete_feeds += 1
            except Exception:
                continue

        if complete_feeds == len(FEED_URLS) and not malformed:
            try:
                events = self._normalize_events(raw_items)
            except (ValueError, TypeError, AttributeError):
                return [], "UNAVAILABLE_FEED_LOCK"
            CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
            CACHE_PATH.write_text(
                json.dumps({
                    "schema": CACHE_SCHEMA,
                    "fetched_at_utc": now.isoformat(),
                    "events": [asdict(ev) for ev in events],
                }, indent=2),
                encoding="utf-8",
            )
            return events, "LIVE_SYNCED"

        # A partial or malformed successful fetch may hide new/changed events.
        # Never substitute an older calendar for partially received coverage.
        if malformed or complete_feeds:
            return [], "UNAVAILABLE_FEED_LOCK"

        if CACHE_PATH.exists():
            try:
                cached = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
                if cached.get("schema") != CACHE_SCHEMA or not isinstance(cached.get("events"), list):
                    return [], "UNAVAILABLE_FEED_LOCK"
                fetched_at = _parse_iso_utc(cached["fetched_at_utc"])
                age_sec = (now - fetched_at).total_seconds()
                events = [NewsEvent(**item) for item in cached.get("events", [])]
                # Rebuild events from validated cached schedule; do not trust
                # stored blackout boundaries or affected-symbol lists.
                events = self._normalize_events([{"impact": e.impact, "country": e.currency,
                    "title": e.title, "date": e.scheduled_utc} for e in events])
                if 0 <= age_sec <= MAX_CACHE_AGE_SECONDS:
                    return events, "CACHED_FRESH"
                return events, "STALE_FEED_LOCK"
            except Exception:
                pass
        return [], "UNAVAILABLE_FEED_LOCK"

    def _normalize_events(self, raw_items: List[Dict[str, Any]]) -> List[NewsEvent]:
        out: List[NewsEvent] = []
        seen = set()
        for item in raw_items:
            if not isinstance(item, dict) or not isinstance(item.get("impact"), str) or not isinstance(item.get("country"), str):
                raise ValueError("invalid calendar event")
            impact = item["impact"].strip().upper()
            ccy = item["country"].strip().upper()
            if impact not in ("HIGH", "MEDIUM", "LOW", "HOLIDAY", "NON-ECONOMIC") or not ccy:
                raise ValueError("unknown calendar impact or country")
            if impact != "HIGH" or ccy not in ("USD", "EUR"):
                continue
            affected = instruments_affected_by_currency(ccy)
            if not affected:
                continue
            raw_date = str(item.get("date", "")).strip()
            if not raw_date:
                raise ValueError("missing high-impact calendar timestamp")
            sched = _parse_iso_utc(raw_date)
            title = str(item.get("title", "")).strip()
            if not title:
                raise ValueError("missing high-impact calendar title")
            ev_id = f"{ccy}_{sched.strftime('%Y%m%dT%H%MZ')}_{title[:24]}"
            if ev_id in seen:
                continue
            seen.add(ev_id)
            w_start = sched - timedelta(minutes=self.pre_minutes)
            w_end = sched + timedelta(minutes=self.post_minutes)
            out.append(NewsEvent(
                event_id=ev_id,
                title=title,
                currency=ccy,
                impact="HIGH",
                scheduled_utc=sched.isoformat(),
                window_start_utc=w_start.isoformat(),
                window_end_utc=w_end.isoformat(),
                affected_instruments=affected,
            ))
        return sorted(out, key=lambda e: e.scheduled_utc)


def evaluate_news_state(now_utc: Optional[datetime] = None) -> Dict[str, Any]:
    now = now_utc or datetime.now(timezone.utc)
    provider = NewsCalendarProvider(pre_minutes=5, post_minutes=5)
    events, feed_status = provider.fetch_and_cache(now)
    windows = merge_blackout_windows(events)
    feed_healthy = feed_status in ("LIVE_SYNCED", "CACHED_FRESH")

    active_window = None
    next_event = None
    for w in windows:
        ws = _parse_iso_utc(w["window_start_utc"])
        we = _parse_iso_utc(w["window_end_utc"])
        if ws <= now <= we:
            active_window = w
            break

    for ev in events:
        if _parse_iso_utc(ev.window_end_utc) >= now:
            next_event = asdict(ev)
            break

    in_blackout = active_window is not None
    entry_blocked = (not feed_healthy) or in_blackout
    should_flatten_open = in_blackout

    reason = "CLEAR"
    if not feed_healthy:
        reason = "BLOCKED_BY_HIGH_IMPACT_NEWS_FEED_UNAVAILABLE"
    elif in_blackout:
        reason = "BLOCKED_BY_HIGH_IMPACT_NEWS"

    return {
        "evaluated_at_utc": now.isoformat(),
        "feed_status": feed_status,
        "feed_healthy": feed_healthy,
        "in_blackout": in_blackout,
        "entry_blocked": entry_blocked,
        "should_flatten_open": should_flatten_open,
        "reason": reason,
        "active_window": active_window,
        "next_event": next_event,
        "upcoming_windows": [
            w for w in windows if _parse_iso_utc(w["window_end_utc"]) >= now
        ][:8],
    }
