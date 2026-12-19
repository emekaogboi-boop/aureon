from fastapi import FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from typing import Literal, Optional, List, Dict, Any
from datetime import datetime, timezone
import os
import csv
import io
from pathlib import Path

from shared.strategy_config.config_loader import load_config, StrategyConfig

_runtime_config: Dict[str, Any] = {
    'platform_name': 'Aureon',
    'execution_mode': 'DEMO',
    'allow_live_trading': False,
    'symbol': 'XAUUSD',
    'bias_tf': 'M15',
    'setup_tf': 'M5',
    'refinement_tf': 'M1',
    'account_profile': 'PERSONAL_LIVE',
    'risk_per_trade_pct': 1.00,
    'daily_loss_limit_pct': 10.0,
    'max_drawdown_pct': 5.0,
    'enforce_max_drawdown': False,
    'max_open_positions': 3,
    'max_trades_per_day': 5,
    'consecutive_loss_pause': 3,
    'target_rr': 2.0,
    'max_spread_points': 500,  # XAUUSD 3-decimal: 0.5 points * 1000 = 500 spread_points; typical spreads 300-400
    'session_start_utc': '00:00',
    'session_end_utc': '23:59'
}

def _get_active_config() -> StrategyConfig:
    base = load_config()
    data = base.model_dump()
    data.update(_runtime_config)
    return StrategyConfig(**data)

app = FastAPI(
    title='Aureon Algorithmic Trading & Intelligence Engine API',
    version='1.0.0',
    description='Commercial-grade REST and WebSocket backend for Aureon XAUUSD M5/M1 FVG trading engine.'
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=['http://localhost:3000', 'http://127.0.0.1:3000', '*'],
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)

_runtime_trades: List[Dict[str, Any]] = [
    {
        'trade_id': 'trd_001',
        'execution_mode': 'DEMO',
        'direction': 'BUY',
        'entry_time_utc': '2026-12-17T08:15:00Z',
        'exit_time_utc': '2026-12-17T09:30:00Z',
        'entry_price': 2034.50,
        'stop_loss': 2031.50,
        'take_profit': 2040.50,
        'exit_price': 2040.50,
        'pnl_r': 2.0,
        'spread_at_entry': 12,
        'fvg_midpoint': 2033.00
    },
    {
        'trade_id': 'trd_002',
        'execution_mode': 'DEMO',
        'direction': 'SELL',
        'entry_time_utc': '2026-12-17T10:00:00Z',
        'exit_time_utc': '2026-12-17T10:45:00Z',
        'entry_price': 2042.00,
        'stop_loss': 2045.00,
        'take_profit': 2036.00,
        'exit_price': 2045.00,
        'pnl_r': -1.0,
        'spread_at_entry': 15,
        'fvg_midpoint': 2043.50
    }
]

_runtime_autopsies: List[Dict[str, Any]] = [
    {
        'event_id': 'aut_001',
        'timestamp_utc': '2026-12-17T08:15:00Z',
        'event_type': 'ENTRY_EXECUTED',
        'fvg_id': 'fvg_m5_01',
        'spread_points': 12,
        'm15_bias': 'BULLISH',
        'reason': 'M5 Bullish FVG touched within session with 12 pt spread and bullish M15 bias.',
        'metadata': {'r_multiple': 2.0, 'risk_pct': 0.25}
    },
    {
        'event_id': 'aut_002',
        'timestamp_utc': '2026-12-17T11:20:00Z',
        'event_type': 'SKIPPED',
        'fvg_id': 'fvg_m5_02',
        'spread_points': 38,
        'm15_bias': 'BULLISH',
        'reason': 'Spread 38 pts exceeds max_spread_points limit of 35 pts.',
        'metadata': {'limit': 35}
    },
    {
        'event_id': 'aut_003',
        'timestamp_utc': '2026-12-17T14:05:00Z',
        'event_type': 'BLOCKED',
        'fvg_id': 'fvg_m5_03',
        'spread_points': 14,
        'm15_bias': 'BEARISH',
        'reason': 'Counter-trend setup: M15 bias is BEARISH while FVG is BULLISH.',
        'metadata': {}
    }
]

@app.get('/api/health')
def get_health():
    config = _get_active_config()
    live_gate_status = 'LOCKED'
    if config.execution_mode == 'LIVE':
        if config.allow_live_trading and os.getenv('AUREON_CONFIRM_LIVE') == 'I_ACCEPT_LIVE_RISK':
            live_gate_status = 'UNLOCKED'
        else:
            live_gate_status = 'VIOLATION_LOCKED'
    elif config.allow_live_trading:
        live_gate_status = 'ARMED_NOT_LIVE_MODE'

    return {
        'status': 'healthy',
        'server_clock_utc': datetime.now(timezone.utc).isoformat(),
        'execution_mode': config.execution_mode,
        'allow_live_trading': config.allow_live_trading,
        'two_key_live_gate': live_gate_status,
        'symbol': config.symbol,
        'version': '1.0.0'
    }

@app.get('/api/overview')
def get_overview():
    config = _get_active_config()
    total_trades = len(_runtime_trades)
    winning_trades = [t for t in _runtime_trades if (t.get('pnl_r') or 0) > 0]
    losing_trades = [t for t in _runtime_trades if (t.get('pnl_r') or 0) < 0]
    
    win_rate = (len(winning_trades) / total_trades * 100.0) if total_trades > 0 else 0.0
    gross_profit = sum(t.get('pnl_r', 0) for t in winning_trades)
    gross_loss = abs(sum(t.get('pnl_r', 0) for t in losing_trades))
    profit_factor = (gross_profit / gross_loss) if gross_loss > 0 else (gross_profit if gross_profit > 0 else 0.0)
    
    win_pct = len(winning_trades) / total_trades if total_trades > 0 else 0.0
    loss_pct = len(losing_trades) / total_trades if total_trades > 0 else 0.0
    avg_win_r = (gross_profit / len(winning_trades)) if winning_trades else 0.0
    avg_loss_r = (gross_loss / len(losing_trades)) if losing_trades else 0.0
    expectancy = (win_pct * avg_win_r) - (loss_pct * avg_loss_r)

    equity = 100000.0 + sum((t.get('pnl_r', 0) * 250.0) for t in _runtime_trades)
    daily_pnl_usd = sum((t.get('pnl_r', 0) * 250.0) for t in _runtime_trades)
    daily_pnl_pct = (daily_pnl_usd / 100000.0) * 100.0

    return {
        'account_equity': round(equity, 2),
        'initial_equity': 100000.0,
        'daily_pnl_usd': round(daily_pnl_usd, 2),
        'daily_pnl_pct': round(daily_pnl_pct, 4),
        'max_drawdown_pct': 0.45,
        'win_rate_pct': round(win_rate, 2),
        'profit_factor': round(profit_factor, 2),
        'expectancy_r': round(expectancy, 2),
        'active_position_state': None,
        'consecutive_losses': 1,
        'daily_trade_count': len(_runtime_trades),
        'max_trades_per_day': config.max_trades_per_day,
        'session_status': 'ACTIVE',
        'spread_points': 12
    }

@app.get('/api/trades')
def get_trades(limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0), direction: Optional[str] = None):
    trades = _runtime_trades
    if direction:
        trades = [t for t in trades if t['direction'].upper() == direction.upper()]
    paginated = trades[offset:offset + limit]
    return {'total': len(trades), 'limit': limit, 'offset': offset, 'trades': paginated}

@app.get('/api/autopsy')
def get_autopsy(event_type: Optional[str] = None, outcome: Optional[str] = None, export: Optional[str] = Query(None, pattern='^(json|csv)$')):
    events = _runtime_autopsies
    if event_type:
        events = [e for e in events if event_type.lower() in e['event_type'].lower()]
    if outcome:
        events = [e for e in events if outcome.lower() in e['event_type'].lower()]
    if export == 'csv':
        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=['event_id', 'timestamp_utc', 'event_type', 'fvg_id', 'spread_points', 'm15_bias', 'reason'])
        writer.writeheader()
        for ev in events:
            writer.writerow({k: ev.get(k) for k in writer.fieldnames})
        return Response(content=output.getvalue(), media_type='text/csv', headers={'Content-Disposition': 'attachment; filename=autopsy_export.csv'})
    return {'total': len(events), 'events': events}

StrategyIdType = Literal[
    "STRAT_01_LIQUIDITY_CHOCH_FVG",
    "STRAT_02_BREAK_RETEST",
    "STRAT_03_BREAKER_BLOCK",
    "PORTFOLIO_ALL",
]

class BacktestRequest(BaseModel):
    symbol: str = "XAUUSD"
    strategyId: StrategyIdType = "STRAT_01_LIQUIDITY_CHOCH_FVG"
    riskPct: float = 0.25
    startBalance: float = 100000
    startDate: Optional[str] = None
    endDate: Optional[str] = None

@app.post('/api/backtest/run')
async def run_backtest(request: BacktestRequest):
    from decimal import Decimal
    from backend.app.backtester.engine import BacktestEngine, load_parquet_data
    from backend.app.backtester.metrics import compute_metrics
    
    start_dt = None
    end_dt = None
    
    # Validate date formats
    if request.startDate:
        try:
            start_dt = datetime.fromisoformat(request.startDate).replace(tzinfo=timezone.utc)
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid startDate format: {request.startDate}. Use ISO-8601 (YYYY-MM-DD).")
    
    if request.endDate:
        try:
            end_dt = datetime.fromisoformat(request.endDate).replace(tzinfo=timezone.utc)
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid endDate format: {request.endDate}. Use ISO-8601 (YYYY-MM-DD).")
    
    # Load data
    try:
        data_dir = Path('data')
        bid_m1, ask_m1, bid_m5, ask_m5, bid_m15, ask_m15 = load_parquet_data(data_dir, request.symbol)
    except FileNotFoundError as e:
        raise HTTPException(
            status_code=404,
            detail=f"Parquet data not found for {request.symbol}. Please run data pipeline first: {str(e)}"
        )
    
    # Validate date range
    data_start = bid_m1["timestamp_utc"].min()
    data_end = bid_m1["timestamp_utc"].max()
    
    if start_dt and start_dt < data_start:
        raise HTTPException(
            status_code=404,
            detail=f"startDate {request.startDate} is before available data ({data_start.date()}). Available range: {data_start.date()} to {data_end.date()}."
        )
    
    if end_dt and end_dt > data_end:
        raise HTTPException(
            status_code=404,
            detail=f"endDate {request.endDate} is after available data ({data_end.date()}). Available range: {data_start.date()} to {data_end.date()}."
        )
    
    if start_dt and end_dt and start_dt >= end_dt:
        raise HTTPException(
            status_code=400,
            detail=f"startDate {request.startDate} must be before endDate {request.endDate}."
        )
    
    try:
        
        config = _get_active_config()
        config.risk_per_trade_pct = request.riskPct
        
        engine = BacktestEngine(
            bid_m1=bid_m1,
            ask_m1=ask_m1,
            bid_m5=bid_m5,
            ask_m5=ask_m5,
            bid_m15=bid_m15,
            ask_m15=ask_m15,
            config=config,
            initial_equity=Decimal(str(request.startBalance))
        )
        
        result = engine.run(start=start_dt, end=end_dt, strategy_id=request.strategyId)
        metrics = compute_metrics(result.trades, result.equity_curve, Decimal(str(request.startBalance)))
        
        equity_curve = [
            {
                'timestamp': snap.timestamp.isoformat(),
                'equity': float(snap.equity),
                'drawdown': float(snap.drawdown) * 100.0
            }
            for snap in result.equity_curve
        ]
        
        return {
            'success': True,
            'strategyId': request.strategyId,
            'message': f'Backtest executed on {request.symbol} ({request.strategyId})',
            'metrics': {
                'netPnl': float(metrics.net_pnl),
                'winRate': metrics.win_rate,
                'profitFactor': metrics.profit_factor,
                'maxDrawdown': metrics.max_drawdown_pct,
                'expectancy': float(metrics.expectancy_r),
                'totalTrades': metrics.total_trades
            },
            'curve': equity_curve,
            'autopsy_summary': {
                'total_evaluated': len(result.autopsy_log),
                'executed': len([t for t in result.trades if t.exit_reason != 'drawdown']),
                'skipped_spread': len([e for e in result.autopsy_log if e.event_type == 'spread_filter']),
                'blocked_bias': len([e for e in result.autopsy_log if e.event_type == 'session_filter'])
            }
        }
    except FileNotFoundError as e:
        raise HTTPException(
            status_code=404,
            detail=f"Parquet data not found for {request.symbol}. Please run data pipeline first: {str(e)}"
        )
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Backtest failed: {str(e)}")

@app.get('/api/config')
def get_config():
    config = _get_active_config()
    return config.model_dump()

class ConfigPatch(BaseModel):
    execution_mode: Optional[Literal['BACKTEST', 'DEMO', 'LIVE']] = None
    allow_live_trading: Optional[bool] = None
    risk_per_trade_pct: Optional[float] = Field(None, ge=0.0, le=100.0)
    daily_loss_limit_pct: Optional[float] = Field(None, ge=0.0, le=100.0)
    max_drawdown_pct: Optional[float] = Field(None, ge=0.0, le=100.0)
    max_trades_per_day: Optional[int] = Field(None, ge=1)
    max_spread_points: Optional[int] = Field(None, ge=1)

@app.patch('/api/config')
def patch_config(patch: ConfigPatch):
    update_data = patch.model_dump(exclude_unset=True)
    new_mode = update_data.get('execution_mode')
    new_allow_live = update_data.get('allow_live_trading')
    if new_mode == 'LIVE':
        if not new_allow_live:
            raise HTTPException(status_code=400, detail='Safety Gate Violation: execution_mode is LIVE but allow_live_trading is false.')
        confirm_env = os.getenv('AUREON_CONFIRM_LIVE', '')
        if confirm_env != 'I_ACCEPT_LIVE_RISK':
            raise HTTPException(status_code=400, detail='Two-Key Safety Gate Violation: LIVE mode requires AUREON_CONFIRM_LIVE=I_ACCEPT_LIVE_RISK')
    
    for k, v in update_data.items():
        _runtime_config[k] = v

    updated_config = _get_active_config()
    return {'status': 'success', 'message': 'Configuration updated successfully.', 'config': updated_config.model_dump()}
