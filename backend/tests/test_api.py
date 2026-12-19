from fastapi.testclient import TestClient
import os
import pytest
from backend.app.api.main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert "server_clock_utc" in data
    assert "execution_mode" in data


def test_overview_endpoint():
    response = client.get("/api/overview")
    assert response.status_code == 200
    data = response.json()
    assert "account_equity" in data
    assert "win_rate_pct" in data
    assert "daily_pnl_usd" in data


def test_trades_endpoint():
    response = client.get("/api/trades")
    assert response.status_code == 200
    data = response.json()
    assert "trades" in data
    assert "total" in data


def test_autopsy_endpoint():
    response = client.get("/api/autopsy")
    assert response.status_code == 200
    data = response.json()
    assert "events" in data

    # Test CSV export
    csv_resp = client.get("/api/autopsy?export=csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]


def test_backtest_run():
    response = client.post("/api/backtest/run", json={
        "symbol": "XAUUSD",
        "riskPct": 0.25,
        "startBalance": 100000,
        "startDate": None,
        "endDate": None
    })
    assert response.status_code in (200, 404)
    if response.status_code == 200:
        data = response.json()
        assert data["success"] in (True, False)
        assert "metrics" in data
    else:
        assert "not found" in response.json()["detail"].lower()


def test_config_get_and_patch():
    response = client.get("/api/config")
    assert response.status_code == 200
    cfg = response.json()
    assert cfg["execution_mode"] in ("BACKTEST", "DEMO", "LIVE")

    # Patch valid non-live config
    patch_resp = client.patch("/api/config", json={"risk_per_trade_pct": 0.5})
    assert patch_resp.status_code == 200
    assert patch_resp.json()["config"]["risk_per_trade_pct"] == 0.5


def test_demo_and_live_execution_modes():
    # Test DEMO mode and prop firm demo/contest modes
    patch_resp = client.patch("/api/config", json={"execution_mode": "DEMO"})
    assert patch_resp.status_code == 200
    assert patch_resp.json()["config"]["execution_mode"] == "DEMO"

    # Test LIVE mode with valid Two-Key Gate
    os.environ["AUREON_CONFIRM_LIVE"] = "I_ACCEPT_LIVE_RISK"
    try:
        live_resp = client.patch("/api/config", json={"execution_mode": "LIVE", "allow_live_trading": True})
        assert live_resp.status_code == 200
        assert live_resp.json()["config"]["execution_mode"] == "LIVE"
        assert live_resp.json()["config"]["allow_live_trading"] is True

        # Verify health endpoint reports UNLOCKED two-key gate
        health_resp = client.get("/api/health")
        assert health_resp.status_code == 200
        assert health_resp.json()["two_key_live_gate"] == "UNLOCKED"
    finally:
        os.environ.pop("AUREON_CONFIRM_LIVE", None)
        # Reset back to default DEMO/BACKTEST config
        client.patch("/api/config", json={"execution_mode": "DEMO", "allow_live_trading": False})

