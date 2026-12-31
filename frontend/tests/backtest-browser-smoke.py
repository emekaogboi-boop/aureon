"""Local-only UI smoke test with synthetic API responses. Requires Python Playwright + Chromium.
Run next start on 127.0.0.1:3456 first; no real Supabase or trading service is contacted.
"""
import json
import os
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:3456"
ID = "33333333-3333-4333-8333-333333333333"
params = dict(start_date="2024-01-02", end_date="2024-03-28", orb_minutes=5,
              method="A", starting_balance=100000, risk_percent=1, reward_risk=1,
              commission_percent=.004, slippage_points=1, sizing="fractional", dataset="strict")
profile = dict(id="fixture-account", category="PERSONAL_DEMO", label="Synthetic account", mt5_login=9001)
job = dict(id=ID, status="QUEUED", parameters=params, progress_completed=0, progress_total=None,
           timeout_seconds=300, created_at_utc="2024-03-29T00:00:00Z")
result = dict(job_id=ID, summary=dict(parameters=params, metrics=dict(ending_equity=100100,
    return_percent=.1, net_pnl=100, max_daily_close_drawdown_percent=-.1, win_rate_percent=100,
    profit_factor=None, expectancy_dollars=100), assumptions=["Synthetic test only"]),
    equity_curve=[dict(session="2024-01-02", equity=100100, drawdown_percent=0)],
    monthly=[], yearly=[], trade_count=1)
overview = dict(worker=dict(online=True,coverage_start=params["start_date"],coverage_end=params["end_date"]),
                limits=dict(max_active=2,max_saved=30,max_submissions_per_hour=10,timeout_seconds=300),
                usage=dict(active=0,saved=0,submissions_last_hour=0))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("AUREON_TEST_CHROMIUM") or None, args=["--no-sandbox"])
    for width in (1366, 390):
        state = {"jobs": [], "complete": False, "cancelled": False}
        context = browser.new_context(viewport={"width": width, "height": 880}, accept_downloads=True)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        def route(r):
            request = r.request
            u = urlparse(request.url)
            if u.netloc != "127.0.0.1:3456":
                return r.abort()
            if u.path == "/api/session":
                body = {"profiles": [profile]}
            elif u.path == "/api/backtests":
                if request.method == "POST":
                    assert request.post_data_json["orb_minutes"] == 5
                    state["jobs"] = [job.copy()]
                    body = {"job": job.copy()}
                elif request.method == "DELETE":
                    state["jobs"] = []
                    body = {"ok": True}
                elif parse_qs(u.query).get("id"):
                    status = "CANCELLED" if state["cancelled"] else "COMPLETED" if state["complete"] else "RUNNING"
                    body = {"job": dict(job, status=status), "result": result if status == "COMPLETED" else None}
                else:
                    body = {"jobs": state["jobs"], "overview": overview}
            elif u.path == "/api/backtests/cancel":
                state["cancelled"] = True
                body = {"job": dict(job, status="CANCELLED")}
            elif u.path == "/api/backtests/trades":
                body = {"page":0,"page_size":50,"total":1,"trades":[dict(seq=0,session="2024-01-02",
                        symbol="NQH4",side="long",entry_price=17000,exit_price=17001,quantity=1,net_pnl=100,exit_reason="fixture")]}
            elif u.path == "/api/backtests/export":
                return r.fulfill(status=200,content_type="text/csv",body="session,net_pnl\n2024-01-02,100\n")
            elif u.path.startswith("/api/"):
                return r.fulfill(status=503,content_type="application/json",body='{"error":"fixture-only"}')
            else:
                return r.continue_()
            return r.fulfill(status=200,content_type="application/json",body=json.dumps(body))
        page.route("**/*", route)
        page.goto(BASE+"/backtest")
        run = page.get_by_role("button",name="Run backtest",exact=True).first
        run.wait_for()
        page.get_by_text("Worker online",exact=True).wait_for()
        run.click()
        page.get_by_role("button",name="Cancel",exact=True).wait_for()
        if width == 390:
            page.get_by_role("button",name="Cancel",exact=True).click()
            page.get_by_text("CANCELLED",exact=True).wait_for()
        else:
            state["complete"] = True
            page.get_by_text("Ending equity",exact=True).wait_for(timeout=10000)
            page.get_by_text("NQH4",exact=True).wait_for()
            with page.expect_download() as download:
                page.get_by_role("button", name="trades",exact=True).click()
            assert "trades.csv" in download.value.suggested_filename
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "horizontal overflow"
        context.close()
        print(f"PASS synthetic browser smoke: {width}px")
    browser.close()
