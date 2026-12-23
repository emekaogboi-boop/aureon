import json
import tempfile
import unittest
from pathlib import Path
from backend.scripts.demo_gate import STRATEGIES
from backend.scripts.demo_pilot_risk import update_risk_lease, baseline_path, RISK_FILE, daily_reference_for_report

ACCOUNT={"profile_id":"demo-a","mt5_login":1234,"mt5_server":"Broker-Demo","verified":True}
PROFILE={"id":"demo-a","category":"PERSONAL_DEMO","risk_basis":"EQUITY","dd_mode":"TRAILING_HWM",
         "risk_pct":1,"daily_loss_pct":10,"max_dd_pct":5,"entry_release_enabled":False,"risk_config_revision":0}
CONTROLS=[{"profile_id":"demo-a","strategy_id":s,"risk_per_trade_pct":1,
           "max_trades_per_day":5,"max_spread_points":500,"daily_loss_pct":10,"risk_config_revision":0} for s in STRATEGIES]
START=86400*20000+1000

class PilotTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); self.folder=Path(d.name)

    def update(self, equity=1000, now=START, **kw):
        args=dict(folder=self.folder,profile=PROFILE,controls=CONTROLS,account=ACCOUNT,
                  equity=equity,now_epoch=now,flat=True,allow_initialize=False)
        args.update(kw)
        return update_risk_lease(**args)

    def lease(self):
        return (self.folder/RISK_FILE).read_text()

    def test_explicit_initialization_flat_paused_only(self):
        self.assertEqual(self.update(),"BASELINE_NOT_INITIALIZED")
        self.assertEqual(self.update(allow_initialize=True, flat=False),"BASELINE_NOT_INITIALIZED")
        self.assertEqual(self.update(allow_initialize=True, profile={**PROFILE,"entry_release_enabled":True}),"BASELINE_NOT_INITIALIZED")
        self.assertEqual(self.lease(),"")
        self.assertEqual(self.update(allow_initialize=True),"BASELINE_AND_LIMITS_READY")
        f=self.lease().split("|")
        self.assertEqual(len(f),22)
        self.assertEqual(f[2:5],["1234","Broker-Demo","demo-a"])
        self.assertEqual(list(map(float,f[6:13])),[1000,1000,10,5,1,1,1])

    def test_restart_preserves_day_and_peak(self):
        self.update(allow_initialize=True)
        self.update(1050,START+10)
        self.update(1010,START+20)
        f=self.lease().split("|")
        self.assertEqual(list(map(float,f[6:8])),[1000,1050])
        self.assertEqual(json.loads(baseline_path(self.folder,ACCOUNT).read_text())["initial"],1000)

    def test_sticky_observation_gap(self):
        self.update(allow_initialize=True)
        self.assertEqual(self.update(900,START+121),"BASELINE_REVIEW_REQUIRED")
        self.assertEqual(self.lease(),"")
        self.assertEqual(self.update(900,START+122,allow_initialize=True),"BASELINE_REVIEW_REQUIRED")

    def test_invalid_caps_and_account_fail_closed(self):
        self.update(allow_initialize=True)
        for kwargs in (dict(profile={**PROFILE,"risk_basis":"FIXED_USD"}),
                       dict(controls=CONTROLS[:-1]),dict(account={**ACCOUNT,"verified":False}),
                       dict(profile={**PROFILE,"risk_pct":float("nan")})):
            self.assertEqual(self.update(now=START+10,**kwargs),"BASELINE_OR_LIMITS_INVALID")
            self.assertEqual(self.lease(),"")

    def test_midnight_preserves_peak_but_updates_daily_reference(self):
        start=86400*20001-10
        self.update(1000,start,allow_initialize=True)
        self.update(990,start+20)
        f=self.lease().split("|")
        self.assertEqual(list(map(float,f[6:8])),[1000,1000])
        self.assertEqual(int(f[5]),20001)

    def test_midnight_with_exposure_blocks(self):
        start=86400*20001-10
        self.update(1000,start,allow_initialize=True)
        self.assertEqual(self.update(990,start+20,flat=False),"BASELINE_REVIEW_REQUIRED")
        self.assertEqual(self.lease(),"")

    def test_strictest_cap(self):
        lower=[dict(c,risk_per_trade_pct=.25) for c in CONTROLS]
        self.update(controls=lower,allow_initialize=True)
        self.assertEqual(list(map(float,self.lease().split("|")[10:13])),[.25,.25,.25])

    def test_1000_to_900_halts_for_rest_of_utc_day(self):
        profile={**PROFILE,"max_dd_pct":30}
        self.update(allow_initialize=True,profile=profile)
        self.assertEqual(self.update(901,START+10,profile=profile),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(self.update(900,START+20,profile=profile),"DAILY_LOSS_HALT")
        self.assertEqual(self.lease(),"")
        self.assertEqual(self.update(950,START+30,profile=profile),"DAILY_LOSS_HALT")
        self.assertEqual(self.update(950,START+40,profile={**profile,"daily_loss_pct":20}),"DAILY_LOSS_HALT")

    def test_strategy_daily_limits_follow_revision_not_source_defaults(self):
        controls=[dict(c,risk_config_revision=1,daily_loss_pct=d) for c,d in zip(CONTROLS,[2,4,7])]
        profile={**PROFILE,"risk_config_revision":1}
        self.assertEqual(self.update(allow_initialize=True,profile=profile,controls=controls),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(list(map(float,self.lease().split("|")[19:22])),[2,4,7])
        self.assertEqual(self.update(now=START+10,profile=profile,controls=CONTROLS),"BASELINE_OR_LIMITS_INVALID")
        self.assertEqual(self.lease(),"")

    def test_account_ceiling_dominates_strategy_caps(self):
        lower={**PROFILE,"daily_loss_pct":3}
        self.assertEqual(self.update(allow_initialize=True,profile=lower),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(list(map(float,self.lease().split("|")[19:22])),[3,3,3])

    def test_report_uses_persisted_reference_even_on_halt(self):
        self.update(allow_initialize=True)
        self.assertEqual(self.update(900,START+10),"MAX_DD_HALT")
        self.assertEqual(daily_reference_for_report(self.folder,ACCOUNT,START+10,"MAX_DD_HALT"),1000)
        self.assertIsNone(daily_reference_for_report(self.folder,ACCOUNT,START+41,"DAILY_LOSS_HALT"))
        self.assertIsNone(daily_reference_for_report(self.folder,ACCOUNT,START+10,"BASELINE_OR_LIMITS_INVALID"))


    def test_static_drawdown_permanently_latches_even_after_rebound(self):
        profile={**PROFILE,"dd_mode":"STATIC"}
        self.update(allow_initialize=True,profile=profile)
        self.assertEqual(self.update(950,START+10,profile=profile),"MAX_DD_HALT")
        self.assertEqual(self.update(1000,START+20,profile=profile),"MAX_DD_HALT")
        self.assertEqual(self.lease(),"")

    def test_verified_managed_exposure_can_roll_at_midnight(self):
        start=86400*20001-10
        self.update(1000,start,allow_initialize=True)
        self.assertEqual(self.update(990,start+20,flat=False,rollover_managed=True),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(list(map(float,self.lease().split("|")[6:8])),[1000,1000])

    def test_static_10_percent_on_100_account(self):
        profile={**PROFILE,"dd_mode":"STATIC","max_dd_pct":10}
        self.assertEqual(self.update(100,START,allow_initialize=True,profile=profile),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(self.update(90.01,START+10,flat=False,profile=profile),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(self.update(90,START+20,flat=False,profile=profile),"MAX_DD_HALT")
        self.assertEqual(self.update(100,START+30,profile=profile),"MAX_DD_HALT")

    def test_daily_halt_requires_flat_before_next_day_release(self):
        profile={**PROFILE,"dd_mode":"STATIC","max_dd_pct":50}
        start=86400*20001-30
        self.update(100,start,allow_initialize=True,profile=profile)
        self.assertEqual(self.update(90,start+10,flat=False,profile=profile),"DAILY_LOSS_HALT")
        self.assertEqual(self.update(95,start+40,flat=False,rollover_managed=True,profile=profile),"DAILY_LOSS_HALT")
        self.assertEqual(self.update(95,start+50,flat=True,profile=profile),"BASELINE_AND_LIMITS_READY")
        self.assertEqual(self.update(95,start+60,flat=False,profile=profile),"BASELINE_AND_LIMITS_READY")
