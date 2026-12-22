# Phase 8 — Break & Retest and Breaker Block research parity

## Release status

Development-only. Native source and matching Python research references have been implemented; **native MetaEditor compilation and independent broker/bar parity remain pending**. The Phase 5 source-level execution lock, demo-only bridge and dashboard release gates remain unchanged. No production modifications, orders, or database changes. Synthetic tests are rule checks, not evidence of profitability. Phase 7's provider probe returned no genuine historical ticks in this environment.

## Revised rule contracts

- **BREAK_RETEST_V2:** H1 confirmed two-sided structure bias with neutral transition on direct reversal; M15 displacement close crosses a previously confirmed pivot; then M5 retest within 12 bars, invalidation beyond 0.10 prior ATR, directionally confirming body at least 0.50 prior ATR. Stop beyond retest extreme by 0.10 ATR.
- **BREAKER_BLOCK_V2:** H4 structure bias; H1 qualifying structure break records the preceding opposing order block; opposing close through an existing block can convert it to a breaker. Observe later M15 zone reaction, then a separate M5 confirmation after the reaction closes. Respect bias, age, zone and invalidation gates; stop outside zone by 0.10 M5 ATR.
- Fixed bearish fallback comparison (recent high versus older high) and pivot look-ahead (the crossing candle may not be a pivot confirmation neighbor). Bar-0 time is used for freshness, never its OHLC. Confirmed fills, not merely observed signals, consume setups.
- Both continuation strategies have at most two entries per UTC day and 30-minute post-fill cooldown, with native symbol session constraints. Research uses the shared conservative risk/cost model; +1R break-even is modeled with actual modeled entry, tick alignment and stop/freeze distances. A break-even stop may still lose after costs. This is not a guarantee of the exact broker fill or native order-management behavior.

The native strategy revision attached to newly recorded evidence changes only for these two strategies. Existing V1 journals remain readable; no old fills are upgraded or reclassified. Simulation output is not inserted into the broker journal.

## Run on the Windows VPS

Follow [Phase 7](PHASE_7_HISTORICAL_RESEARCH.md) for genuine archived ticks, independently reviewed quote divisor, closed-hour coverage, scheduled HIGH news and broker specification/cost assumptions. The config must explicitly contain broker `freeze_points` for continuation research. Use separate output paths per strategy. Default FVG command remains backward compatible.

```powershell
python -m backend.app.backtester.research_cli validate --strategy break-retest --config data/research-v3/xauusd-config.json --closures data/research-v3/xauusd-closures.json --news data/research-v3/xauusd-news.json --output data/research-v3/xauusd-break-retest.json
python -m backend.app.backtester.research_cli validate --strategy breaker-block --config data/research-v3/xauusd-config.json --closures data/research-v3/xauusd-closures.json --news data/research-v3/xauusd-news.json --output data/research-v3/xauusd-breaker-block.json
```

Use `--diagnostic` only for exploratory incomplete inputs; never use diagnostic results to release the EA. Research schema 2 identifies the strategy and each period/trade revision. Backtest Lab accepts previous FVG schema 1 and new schema 2 local files. The trade ledger records setup evidence, initial/final stops, costs and exit reasons. Report files remain on the user's device. Each strategy and symbol is replayed independently, not as a simultaneous portfolio. Broker timezone and DST (especially H1/H4 bar boundaries), actual order constraints, spread, fees, stop/target behavior, shared portfolio risk and forward demo remain separate acceptance items.

## Acceptance checks

1. Run `python -m unittest discover -s tests -p 'test_*.py'` and `node --test frontend/tests/*.test.mjs`. Phase 8 fixtures check both directional BR/BB state paths, no premature confirmation, corrected bearish bias, invalidated/missing history, entry caps/cooldown, fill consumption, break-even costs and report compatibility.
2. On a flat, disconnected or otherwise locked demo MT5 terminal only, install the repository include files and compile `AureonEngine.mq5` and `Scripts/VerifyPhase8Continuation.mq5` in MetaEditor. Run the script; it feeds predetermined closed candles into the same native strategy evaluator and places no orders. Save compilation and Experts log results; compare with Python fixtures. Re-run Phase 5 fixtures as well.
3. Validate matching actual provider/broker bars, strategy events and executable quotes (including clock offsets); obtain genuine tick archives and reviewed news/specifications before historical results. Evaluate untouched chronological holdout without changing strategy parameters after seeing results.
4. Verify portfolio-level correlated exposure/risk, MT5 risk sizing and native/bridge synchronization in separate integration tests. Then and only after a separately reviewed demo release decision, conduct weeks of monitored forward demo trades. Do not remove safety locks based on synthetic or historical tests alone.

No MetaEditor or MT5 terminal is available in the development environment; this document does not attest to native fixture results, actual historical performance or broker readiness.
