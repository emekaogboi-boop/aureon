# Aureon

Aureon is a research dashboard for MetaTrader 5. It answers two separate questions. What has the strategy detected, and what is the system allowed to do?

**Next.js · TypeScript · Python · MQL5 · Supabase / PostgreSQL**

## Reading the dashboard

In this example, the market session is open and the spread is within limits. The news feed is stale. The radar still shows a potential setup, while the execution gate stays locked.

![Aureon in dark mode showing a locked execution gate, risk snapshot and setup radar with synthetic data](docs/aureon-dashboard.jpg)

*Static design preview with fictional account values and trade records. No broker connection or performance results.*

## Engineering walkthrough

| Component | Design decision |
| --- | --- |
| [Setup radar](docs/PHASE_4_RADAR.md) | The terminal reports observations on a timer. Reading the dashboard does not trigger an order. |
| [Journal](docs/PHASE_6_INTELLIGENT_JOURNAL.md) | Records are tied to the account and server. Older unverified records stay outside the new analytics. |
| [Historical research](docs/PHASE_7_HISTORICAL_RESEARCH.md) | The replay workflow separates archived tick data from earlier simulator output. |
| [Strategy validation](docs/PHASE_8_CONTINUATION_RESEARCH.md) | Python reference implementations and native MQL5 code can be compared on the same inputs. Native compilation and independent parity checks remain pending. |

## Preview without an account

Open [the static dashboard](frontend/tests/theme-fixture.html) in a local checkout of this branch. The fixture uses sample values and supports light and dark themes. It needs no account credentials, terminal or API keys.

## Frontend development

Use Node.js 22 and npm. From the repository root, run

```sh
cd frontend
npm ci
npm test
npm run lint
npm run build
npm run dev
```

Open [localhost:3000](http://localhost:3000). The application requires authenticated services for account data. Use the static preview for a disconnected walkthrough.

## Research boundaries

Execution remains locked in the development build. The [engine](trading-engine/MQL5/AureonEngine.mq5), dashboard and bridge have distinct responsibilities. A stored risk limit or an observed signal alone does not establish that the engine enforced a rule. See the [validation checklist](docs/PHASE_5_STRATEGY_VALIDATION.md) before interpreting replay results.
