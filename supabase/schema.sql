-- Aureon Telemetry & Strategy Control Schema

create extension if not exists "pgcrypto";

create table if not exists public.bot_status (
    id text primary key,
    symbol text not null default 'XAUUSDm',
    account_login bigint not null default 486499678,
    execution_mode text not null default 'DEMO' check (execution_mode in ('BACKTEST', 'DEMO', 'LIVE')),
    algo_enabled boolean not null default true,
    balance numeric(14, 2) not null default 100000.00,
    equity numeric(14, 2) not null default 100000.00,
    daily_pnl numeric(14, 2) not null default 0.00,
    daily_pnl_pct numeric(8, 4) not null default 0.0000,
    drawdown_pct numeric(8, 4) not null default 0.0000,
    spread_points integer not null default 0,
    open_positions integer not null default 0,
    active_strategy text not null default 'PORTFOLIO_ALL',
    last_heartbeat_utc timestamptz not null default now()
);

create table if not exists public.strategy_controls (
    strategy_id text primary key,
    display_name text not null,
    enabled boolean not null default true,
    risk_per_trade_pct numeric(6, 3) not null default 0.250,
    max_trades_per_day integer not null default 5,
    max_spread_points integer not null default 500,
    updated_at_utc timestamptz not null default now()
);

create table if not exists public.trades (
    id uuid primary key default gen_random_uuid(),
    ticket bigint unique,
    strategy_id text not null default 'STRAT_01_LIQUIDITY_CHOCH_FVG',
    symbol text not null default 'XAUUSDm',
    execution_mode text not null default 'DEMO',
    direction text not null check (direction in ('LONG', 'SHORT')),
    lots numeric(10, 2) not null default 0.00,
    entry_price numeric(14, 5) not null default 0.00000,
    stop_loss numeric(14, 5) not null default 0.00000,
    take_profit numeric(14, 5) not null default 0.00000,
    exit_price numeric(14, 5),
    pnl numeric(14, 2) not null default 0.00,
    pnl_r numeric(8, 3) not null default 0.000,
    breakeven_armed boolean not null default false,
    status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
    opened_at_utc timestamptz not null default now(),
    closed_at_utc timestamptz
);

create index if not exists idx_trades_opened_at_utc on public.trades (opened_at_utc desc);

create table if not exists public.autopsy_events (
    id uuid primary key default gen_random_uuid(),
    strategy_id text not null default 'PORTFOLIO_ALL',
    event_type text not null,
    bias text not null default 'NEUTRAL',
    spread_points integer not null default 0,
    reason text not null default '',
    metadata jsonb not null default '{}'::jsonb,
    created_at_utc timestamptz not null default now()
);

create index if not exists idx_autopsy_events_created_at_utc on public.autopsy_events (created_at_utc desc);

insert into public.bot_status (
    id, symbol, account_login, execution_mode, algo_enabled,
    balance, equity, daily_pnl, daily_pnl_pct, drawdown_pct,
    spread_points, open_positions, active_strategy, last_heartbeat_utc
)
values (
    'aureon_xauusd_primary', 'XAUUSDm', 486499678, 'DEMO', true,
    100000.00, 100000.00, 0.00, 0.0000, 0.0000,
    0, 0, 'PORTFOLIO_ALL', now()
)
on conflict (id) do nothing;

insert into public.strategy_controls (
    strategy_id, display_name, enabled, risk_per_trade_pct, max_trades_per_day, max_spread_points
)
values
    ('STRAT_01_LIQUIDITY_CHOCH_FVG', 'STRAT 01 — Liquidity CHoCH + FVG', true, 0.250, 5, 500),
    ('STRAT_02_BREAK_RETEST', 'STRAT 02 — Structure Break & Retest', true, 0.200, 2, 300),
    ('STRAT_03_BREAKER_BLOCK', 'STRAT 03 — Failed OB Breaker Block', true, 0.200, 2, 300)
on conflict (strategy_id) do nothing;

alter table public.bot_status enable row level security;
alter table public.strategy_controls enable row level security;
alter table public.trades enable row level security;
alter table public.autopsy_events enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update on public.bot_status to anon, authenticated, service_role;
grant select, insert, update on public.strategy_controls to anon, authenticated, service_role;
grant select, insert, update on public.trades to anon, authenticated, service_role;
grant select, insert, update on public.autopsy_events to anon, authenticated, service_role;

drop policy if exists "bot_status_select" on public.bot_status;
create policy "bot_status_select" on public.bot_status for select to anon, authenticated using (true);

drop policy if exists "bot_status_update" on public.bot_status;
create policy "bot_status_update" on public.bot_status for update to anon, authenticated using (true) with check (true);

drop policy if exists "strategy_controls_select" on public.strategy_controls;
create policy "strategy_controls_select" on public.strategy_controls for select to anon, authenticated using (true);

drop policy if exists "strategy_controls_update" on public.strategy_controls;
create policy "strategy_controls_update" on public.strategy_controls for update to anon, authenticated using (true) with check (true);

drop policy if exists "trades_select" on public.trades;
create policy "trades_select" on public.trades for select to anon, authenticated using (true);

drop policy if exists "autopsy_events_select" on public.autopsy_events;
create policy "autopsy_events_select" on public.autopsy_events for select to anon, authenticated using (true);
