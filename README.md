# Aureon

Aureon is a research dashboard for MetaTrader 5. It answers two separate questions. What has the strategy detected, and what is the system allowed to do?

**Next.js · TypeScript · Python · MQL5 · Supabase / PostgreSQL**

**[Explore the current research build](https://github.com/emekaogboi-boop/aureon/tree/aureon-upgrade)** · [Dashboard source](https://github.com/emekaogboi-boop/aureon/tree/aureon-upgrade/frontend) · [Validation notes](https://github.com/emekaogboi-boop/aureon/blob/aureon-upgrade/docs/PHASE_8_CONTINUATION_RESEARCH.md)

The default branch contains the earlier implementation. The dashboard below comes from `aureon-upgrade`, where execution is locked for research. Account values and trades in the preview are fictional.

## Dashboard walkthrough

![Aureon research dashboard showing the execution lock, risk snapshot, strategy checks and journal](https://raw.githubusercontent.com/emekaogboi-boop/aureon/5b0e09300779a83a880092e052b1ba2b351c42dc/docs/aureon-dashboard.jpg)

The radar shows a potential setup while the news feed is stale. The execution panel stays locked. Keeping those states separate lets a reviewer investigate a signal without authorizing an order.

- **Observe** · [Setup radar](https://github.com/emekaogboi-boop/aureon/blob/aureon-upgrade/docs/PHASE_4_RADAR.md) shows the latest conditions reported by the terminal.
- **Review** · [Journal design](https://github.com/emekaogboi-boop/aureon/blob/aureon-upgrade/docs/PHASE_6_INTELLIGENT_JOURNAL.md) explains how verified account records are separated from historical imports.
- **Replay** · [Historical research](https://github.com/emekaogboi-boop/aureon/blob/aureon-upgrade/docs/PHASE_7_HISTORICAL_RESEARCH.md) documents tick archives and replay inputs.

## View the interface locally

```sh
git clone --branch aureon-upgrade --single-branch https://github.com/emekaogboi-boop/aureon.git
cd aureon
```

Open `frontend/tests/theme-fixture.html` in a browser to explore the static layout without credentials or a trading terminal. For the application setup and frontend checks, see the [research branch README](https://github.com/emekaogboi-boop/aureon/tree/aureon-upgrade#frontend-development).

## Earlier implementation

The [original dashboard](frontend/app/bot/page.tsx) reads [telemetry](frontend/src/lib/supabase.ts) and displays [strategy conditions](frontend/src/components/LiveSetupRadarPanel.tsx). Its configuration and execution paths differ from the research branch. For the original API examples and strategy notes, consult the [archived documentation](https://github.com/emekaogboi-boop/aureon/blob/739b246ff5afea81e69eff4573d51f0d6beafe88/README.md). Those historical examples are not release instructions.

Aureon is a development project. The screenshot illustrates interface behaviour and makes no claim about returns or readiness for live execution.
