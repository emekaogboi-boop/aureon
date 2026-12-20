-- Aureon Master Specification v1.0 (DEMO ONLY) Migration
-- Ensures strategy_controls and bot_status support Live Setup Radar, Account Manager, and Multi-Asset Telemetry

ALTER TABLE IF EXISTS public.bot_status
  ADD COLUMN IF NOT EXISTS risk_profile TEXT DEFAULT 'PERSONAL_DEMO',
  ADD COLUMN IF NOT EXISTS daily_loss_limit_pct DOUBLE PRECISION DEFAULT 10.0,
  ADD COLUMN IF NOT EXISTS max_dd_limit_pct DOUBLE PRECISION DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS open_risk_pct DOUBLE PRECISION DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS gate_state TEXT DEFAULT 'PAUSED';

INSERT INTO public.strategy_controls (strategy_id, display_name, enabled, risk_per_trade_pct, max_trades_per_day, max_spread_points)
VALUES
  ('SETUP_RADAR_STATE', '{"symbols":{}}', TRUE, 0.0, 0, 0),
  ('ACCOUNT_MANAGER_STATE', '{"active_profile_id":"exness_demo_primary","profiles":[]}', TRUE, 0.0, 0, 0),
  ('ACCOUNT_VERIFY_STATE', '{"verified":true}', TRUE, 0.0, 0, 0)
ON CONFLICT (strategy_id) DO NOTHING;
