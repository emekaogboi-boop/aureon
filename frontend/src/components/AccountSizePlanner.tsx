"use client";

import { useEffect, useState } from "react";
import { Calculator } from "lucide-react";
import { number } from "@/src/components/ui";
import {
  ACCOUNT_SIZE_PRESETS, accountSizeStorageKey, parsePlanningSize, previewRiskAmount, sizePreset,
} from "@/src/lib/account-size-planner.mjs";

type PreviewRules = {
  risk_pct: number;
  daily_loss_pct: number;
  max_dd_pct: number;
  max_open_risk_pct: number;
  dd_enabled: boolean;
};

// Deliberately a separate component with no runtime command or account-binding
// access. Planning amounts cannot override equity or a protected DD reference.
export default function AccountSizePlanner({ profileId, config, plannedSize }: {
  profileId: string; config: PreviewRules; plannedSize?: number | null;
}) {
  const [amount, setAmount] = useState("");
  const storageKey = accountSizeStorageKey(profileId);

  useEffect(() => {
    let saved = plannedSize != null ? String(plannedSize) : "";
    try {
      const value = storageKey ? window.localStorage.getItem(storageKey) : null;
      if (value !== null && parsePlanningSize(value) !== null) saved = value;
    } catch { /* storage may be unavailable; in-session editing still works */ }
    setAmount(saved);
  }, [storageKey,plannedSize]);

  function update(value: string) {
    setAmount(value);
    if (!storageKey) return;
    try {
      if (parsePlanningSize(value) === null) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, value);
    } catch { /* no storage guarantee */ }
  }

  const risk = (pct: number) => number(previewRiskAmount(amount, pct));
  const valid = parsePlanningSize(amount) !== null;
  return (
    <section className="au-info-box">
      <div className="au-row" style={{gap:8}}>
        <Calculator size={18} aria-hidden="true" />
        <h3>Account size &amp; risk preview</h3>
      </div>
      <div className="au-form-grid" style={{marginTop:12}}>
        <label className="au-field">Account size preset
          <select className="au-input" value={sizePreset(amount)} onChange={e => update(e.target.value === "custom" ? "" : e.target.value)}>
            <option value="custom">Custom amount</option>
            {ACCOUNT_SIZE_PRESETS.map(size => <option value={String(size)} key={size}>{number(size, 0)}</option>)}
          </select>
        </label>
        <label className="au-field">Planned account size (account currency)
          <input className="au-input" type="number" min=".01" max="1000000000000" step=".01"
            placeholder="Enter your account size" value={amount} onChange={e => update(e.target.value)}
            aria-invalid={amount !== "" && !valid} />
        </label>
      </div>
      {amount !== "" && !valid && <p className="au-muted au-small" role="alert">Enter a positive amount with at most two decimal places.</p>}
      <dl className="au-detail-list">
        <div className="au-detail-row"><dt>Planned per-trade risk</dt><dd>{risk(config.risk_pct)}</dd></div>
        <div className="au-detail-row"><dt>Illustrative daily loss ceiling</dt><dd>{risk(config.daily_loss_pct)}</dd></div>
        <div className="au-detail-row"><dt>Illustrative overall drawdown</dt><dd>{config.dd_enabled ? risk(config.max_dd_pct) : "Off"}</dd></div>
        <div className="au-detail-row"><dt>Illustrative combined open risk</dt><dd>{risk(config.max_open_risk_pct)}</dd></div>
      </dl>
      <p className="au-muted au-small">
        Preview only, remembered in this browser for this profile. The engine uses the verified MT5 account and protected risk references, not this amount. Actual limits may use different daily or trailing references.
      </p>
    </section>
  );
}
