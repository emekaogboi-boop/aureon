# Phase 7 — Historical research and FVG v3 validation

> Phase 8 adds [independent continuation research paths](PHASE_8_CONTINUATION_RESEARCH.md); portfolio/native validation is still pending.

## Status and scope

Development branch only. Orders, live/prop execution, production database and deployment remain locked/unmodified. This phase builds the collection and research tooling, **not a proven profitable strategy**. It does not change the actual MT5 EA. Phase 5 MQL/Python parity, broker integration and forward demo validation remain outstanding. The Phase 6 broker journal is not written by simulations.

Default XAUUSD five-calendar-year request is **2021-12-18 00:00 UTC through 2026-12-18 00:00 UTC, end exclusive**, exactly 43,824 hourly partitions. This preserves the prior project's date interval and avoids incomplete current-day ticks. Dates are configurable. Gold is first. EURUSD is supported with its own feed divisor; BTCUSD and NASDAQ100 (Dukascopy USATECHIDXUSD proxy) require independent verification of their price divisor before any archive is opened. Feed prices/specs are not the broker's instrument specs; do not substitute NASDAQ futures/index for the broker CFD without verifying the mapping.

**Observed in development:** a real request for XAUUSD 2025-01-07 12:00 UTC returned HTTP 503 (including a repeat through the new CLI). No genuine provider bytes were received and no five-year historical results were calculated. The clean archive audit initially found 0 verified hours and 43,824 missing. The probe subsequently records one FAILED hour. Internet availability on the Windows VPS must be tested; no guarantee of provider access, retention or download speed.

## Free data first

Dukascopy Historical Data Export (bid/ask and volume):
https://www.dukascopy.com/api/data/get/historical-data-export
Provider datafeed endpoint uses zero-based month, hourly compressed BI5. Review provider availability/licensing and instrument metadata. The decoder is based on the public BI5 convention (big-endian offset milliseconds, ask and bid integer prices, float volumes). XAUUSD divisor 1,000 and EURUSD 100,000 are feed conventions, **not broker point/tick size**; spot-check against provider exports. A broker's MT5 tick history is the next free comparison source, if available (https://www.mql5.com/en/docs/python_metatrader5/mt5copyticksrange_py). MT5 history export/import is not implemented in this phase; it must be a separately identified source and its clock convention checked against actual broker timestamps.

Archive in `data/research-v3/<symbol>/raw/YYYY/MM/DD/HHh.bi5` and SQLite manifest. No storage or egress charged to Supabase. No Python package dependencies beyond stdlib for this path. Disk quota is unknown: verify VPS free space; downloader stops if less than 2 GiB free. Start with one sample hour, then month, then multi-year collection. Two workers by default (max four), bounded compressed/decompressed bytes, strict LZMA and 20-byte record validation, chronological offsets, finite nonnegative volumes and actual bid/ask, SHA-256 and atomic writes, retry/backoff, restart-safe manifest. All hours including Sundays are queried. Missing files/404/empty/failed downloads **never count as verified ticks**. Reviewed full-hour closures are separate attestations. Corrupt cache is never trusted. Hashes verify integrity, not economic accuracy or the completeness of a provider's individual tick stream. No forward-fill of missing data. The original data-pipeline directory/legacy backtest remain for compatibility and are **not valid inputs** to this engine; the old aggregator no longer defaults to synthetic fixture data.

## Run on Windows VPS

Open a PowerShell window in the isolated `aureon-upgrade` checkout, using Python 3.10+ already installed. Nothing below sends or manages orders. Keep the source validation locks and existing demo account binding. Do not use production credentials.

```powershell
python -m backend.app.backtester.research_cli probe --symbol XAUUSD --hour 2025-01-07T12:00:00Z
python -m backend.app.backtester.research_cli download --symbol XAUUSD --start 2025-01-06 --end 2025-01-07
python -m backend.app.backtester.research_cli audit --symbol XAUUSD --start 2025-01-06 --end 2025-01-07 --output data/research-v3/smoke-coverage.json
```

Probe must say VERIFIED and positive ticks. Inspect the coverage audit, compare quoted prices to the provider, and verify usable disk/time. If reachable, run the five-year job (not a Vercel request):

```powershell
.\backend\scripts\start_research_download.ps1
python -m backend.app.backtester.research_cli audit --output data/research-v3/xauusd-coverage.json
```

The download resumes on rerun. FAILED hours are retried; `--retry-missing` repeats empty/404 responses. The download exit code zero means queue processed, not all hours available. Audit exits 2 on incomplete history. A provider outage stops after a bounded batch of consecutive failures. Long requests and high disk usage are possible; runtime and storage must be measured on the VPS. Run on the isolated research checkout; do not replace the running trading service.

## Inputs required for full research

Copy the example inputs in `docs/research` to **local ignored data paths** and populate them from broker/provider records. Example costs/sizing are placeholders, not recommended actual risk or market specs.

- `xauusd.simulation.example.json`: broker point, tick size, USD linear contract units/lot, lot step/min/max, stops, spread ceiling, commission, assumed adverse slippage/deviation, UTC-day financing cost, leverage, starting simulated balance, risk, day/drawdown/entry limits and RR. `source_reviewed: true` only after confirming the complete assumptions. Current model supports USD profit currency/USD simulation account and a linear contract. Margin estimate = notional/leverage; financing uses UTC calendar days, not broker-specific triple swap, tiered margin, or funding. Account and broker execution parity require separate testing.
- `closures.example.json`: reviewed full-hour schedule/holiday closure ranges for exact provider/symbol, UTC start inclusive/end exclusive. No closure inferred from 404. The archive refuses a declared closure that conflicts with received ticks. Partially open hours are not closed-hour exceptions.
- `news.example.json`: historical **scheduled** UTC event times, source, reviewed range (include five extra minutes before/after target period), events with currency and impact HIGH/MEDIUM/LOW/HOLIDAY. For EURUSD block EUR/USD HIGH; USD HIGH for gold, BTC and NASDAQ. Reviewed input is an operator attestation, not independent proof; full calendar months in extended ranges require at least one relevant HIGH event. Current-week live news API cannot reconstruct five years of historical schedules. No fabricated historical red-folder archive or claim of historical news coverage.

Audit with reviewed closures:

```powershell
python -m backend.app.backtester.research_cli audit --closures data/research-v3/xauusd-closures.json --output data/research-v3/xauusd-coverage-reviewed.json
```

Run strict fixed-rule research (one full replay or three chronological splits):

```powershell
python -m backend.app.backtester.research_cli replay --config data/research-v3/xauusd-config.json --closures data/research-v3/xauusd-closures.json --news data/research-v3/xauusd-news.json --output data/research-v3/xauusd-full.json
python -m backend.app.backtester.research_cli validate --config data/research-v3/xauusd-config.json --closures data/research-v3/xauusd-closures.json --news data/research-v3/xauusd-news.json --output data/research-v3/xauusd-validation.json
```

The defaults partition the window into development 2021-12-18→2024-12-18, validation 2024-12-18→2025-12-18, holdout 2025-12-18→2026-12-18, end exclusive. Frozen strategy rules and one hashed configuration; no selection on holdout, parameter optimization, or combined compounded equity. Each fold resets capital/exposure; latter folds warm up on preceding seven days, with no trades during warmup. These are chronological evaluation splits, not optimized walk-forward folds. Freeze all assumptions before evaluating holdout. No actual historical results can be claimed before real data is collected.

For explicit exploratory price-only testing without news, or incomplete data, add `--diagnostic` and omit the news file. **Strict mode refuses missing/unreviewed inputs.** Diagnostic results cannot validate release; missing open-market hour resets strategy history, and an open simulated position crossing an unresolved hour aborts the run rather than guessing a fill. No ticks means no performance report even in diagnostic mode.

## Replay mechanics

- Same Python FVG v3 closed-bar reference from Phase 5 with as-of chronological M15 bias (MQL swing definition), genuine bid ticks build M1/M5/M15 history without future bars. No signal before required history and freshness. No synthesized missing minutes. Executable ask for longs, bid for shorts, invalidation latch and one fill per formation.
- Market entry at eligible quote plus explicit adverse slippage. Stop/target rounded outward, stop distance and spread validated, volume floored to step, risk budget includes adverse allowance, modeled costs, and approximate margin. One simulated position per symbol. FVG 07–17 UTC; NASDAQ intersection 13:30–17 UTC, weekends blocked except BTC. Daily and cumulative drawdown gates, daily loss-streak and trade-count gates (research assumptions, not prop rules). Tick stop at worse observed quote plus slippage; target conservatively at requested target. Protective exits take precedence on a tick. News block includes start/end (5 min before/after), open position liquidates at first available executable quote even if no quote occurred inside the window; delay is reported when applicable. No guarantee of closing at the precise boundary in gaps.
- Calculate net P&L including declared linked commissions/financing, net R relative to actual modeled initial stop distance, win/loss/breakeven, profit factor (undefined without losses), expectancy, marked peak-to-trough drawdown, marked equity, and reasons. End-of-period open position remains open/marked, never called a win. Daily observations chart; max drawdown computed at observed ticks. All trade facts kept in local per-period JSONL with hash. Results never touch the demo broker journal.
- Strict input completeness is not validated profitability. Quantities and cost model are explicit approximations. Broker bid/ask execution, calendar latency, stop gap behavior, partial fills, portfolio correlation, broker margin/swap, clock/DST and actual MQL parity are not certified. BR/BB and multi-strategy portfolio retain legacy/unverified status; separate Phase 5 parity ports and portfolio replay required before claiming newer-strategy backtests.

## Dashboard

Open Backtest Lab on the isolated preview. Import the generated coverage JSON or report JSON from your local computer after transferring it from the VPS. File stays in browser memory; not uploaded to Vercel/Supabase, no new service/subscription. Imported results are user-supplied, not authenticated proof; schema checks and scope labels reject legacy, contradictory coverage, invalid counts or overlapping periods. View equity and costs, switches among independent splits, recent closes and limitations. Original local simulator remains behind an explicit legacy warning.

## Acceptance checklist

1. Actual historical probe, one-day checksum/quote audit, then complete data collection. Confirm free disk and download batches.
2. Establish reviewed closed-hour calendar, full scheduled red-folder archive, and demo broker specs. Compare independently sampled ticks and chart bars.
3. Run fixed-rule replay and evaluate development, validation, untouched holdout independently. Review sample sizes, costs, gaps, day and drawdown outcomes. No selection on holdout.
4. Compile MT5 EA/fixture, compare bar times and FVG criteria/fills against matched historical examples; port BR/BB updated rules, validate account-wide portfolio/risk. Run weeks of separately authorized forward demo only, after locked-build review.
5. Run automated regression: `python -m unittest discover -s tests -p 'test_*.py'` and `node --test frontend/tests/*.test.mjs`. Tests use synthetic fixtures and mocked provider responses, not historical performance.
