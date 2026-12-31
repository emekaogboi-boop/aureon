// Shared by the browser form and the server routes. No secrets, no network access.
const keys = ["start_date", "end_date", "orb_minutes", "method", "starting_balance", "risk_percent",
  "reward_risk", "commission_percent", "slippage_points", "sizing", "dataset"];

// The audited Phase 2 baseline settings.
export const backtestDefaults = Object.freeze({
  start_date: "", end_date: "", orb_minutes: 5, method: "A", starting_balance: 100000, risk_percent: 1,
  reward_risk: 1, commission_percent: 0.004, slippage_points: 1, sizing: "fractional", dataset: "strict",
});
export const activeStatuses = Object.freeze(["QUEUED", "RUNNING", "CANCEL_REQUESTED"]);
export const exportFiles = Object.freeze(["summary", "trades", "equity_curve", "monthly", "yearly"]);

function calendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const finite = value => typeof value === "number" && Number.isFinite(value);
const fail = error => ({ ok: false, error });

// Mirrors the engine's validate_parameters. The database and the engine both check again.
export function validateBacktestParameters(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("Backtest parameters are required");
  if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) {
    return fail("Unexpected or missing backtest parameters");
  }
  if (!calendarDate(input.start_date) || !calendarDate(input.end_date)) return fail("Enter valid start and end dates");
  if (input.start_date < "2000-01-01" || input.end_date > "2100-01-01") return fail("Dates are out of range");
  if (input.end_date < input.start_date) return fail("End date must be on or after start date");
  if (![5, 15, 30].includes(input.orb_minutes)) return fail("Opening range must be 5, 15 or 30 minutes");
  if (!["A", "B"].includes(input.method)) return fail("Entry method must be A or B");
  if (!["strict", "full"].includes(input.dataset)) return fail("Dataset must be strict or full");
  if (!["fractional", "whole"].includes(input.sizing)) return fail("Sizing must be fractional or whole");
  if (!finite(input.starting_balance) || input.starting_balance <= 0 || input.starting_balance > 1e12) {
    return fail("Starting balance must be above 0");
  }
  if (!finite(input.risk_percent) || input.risk_percent <= 0 || input.risk_percent > 100) {
    return fail("Risk percentage must be above 0 and at most 100");
  }
  if (!finite(input.reward_risk) || input.reward_risk <= 0 || input.reward_risk > 100) {
    return fail("Reward to risk must be above 0 and at most 100");
  }
  if (!finite(input.commission_percent) || input.commission_percent < 0 || input.commission_percent > 100) {
    return fail("Commission percentage must be between 0 and 100");
  }
  if (!finite(input.slippage_points) || input.slippage_points < 0 || input.slippage_points > 1000
      || !Number.isInteger(input.slippage_points * 4)) {
    return fail("Slippage must be 0 to 1000 points in 0.25 steps");
  }
  return { ok: true, value: Object.fromEntries(keys.map(key => [key, input[key]])) };
}

// Spreadsheets run a text cell that starts with one of these as a formula.
function csvCell(value) {
  let text = value === null || value === undefined ? ""
    : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (typeof value !== "number" && /^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function toCsv(rows) {
  const columns = [];
  for (const row of rows) for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
  return [columns, ...rows.map(row => columns.map(key => row[key]))]
    .map(line => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
export function summaryRow(summary) {
  const part = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return { ...part(summary?.parameters), ...part(summary?.metrics), ...part(summary?.dataset_provenance),
    baseline_verification: part(summary?.baseline_verification).status ?? "" };
}
