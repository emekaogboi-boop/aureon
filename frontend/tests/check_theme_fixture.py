"""Optional local CSS layout smoke test; uses a static synthetic HTML fixture.
Install free Playwright/Chromium locally, or set AUREON_CHROMIUM_PATH.
This does not test React, Supabase authentication, real telemetry, or execution.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

fixture = Path(__file__).with_name("theme-fixture.html").resolve()
with sync_playwright() as p:
    options = {"executable_path": os.environ["AUREON_CHROMIUM_PATH"]} if os.environ.get("AUREON_CHROMIUM_PATH") else {}
    browser = p.chromium.launch(**options)
    for width, height in [(1440,1000),(1024,800),(768,900),(390,844),(320,700)]:
        page = browser.new_page(viewport={"width":width,"height":height}, device_scale_factor=1)
        page.goto(fixture.as_uri())
        for theme in ("light","dark"):
            page.evaluate("(theme)=>document.documentElement.dataset.theme=theme",theme)
            report = page.evaluate("""() => ({
                viewport:innerWidth, body:document.documentElement.scrollWidth,
                bg:getComputedStyle(document.body).backgroundColor,
                metric:getComputedStyle(document.querySelector('.au-metric')).backgroundColor,
                mobileLabel:innerWidth<681?getComputedStyle(document.querySelector('.au-mobile-nav .au-nav-label')).display:null
            })""")
            assert report["body"] <= width, report
            assert report["bg"] == ("rgb(242, 245, 250)" if theme=="light" else "rgb(9, 17, 31)"), report
            assert report["metric"] == ("rgb(255, 255, 255)" if theme=="light" else "rgb(16, 28, 46)"), report
            if width<681: assert report["mobileLabel"]!="none", report
            print(width, theme, "layout fixture passed")
        page.close()
    browser.close()
