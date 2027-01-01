// Planning amounts only. Never pass these values into the execution payload.
export const ACCOUNT_SIZE_PRESETS = Object.freeze([
  1000, 2000, 2500, 3000, 4000, 5000, 6000, 8000, 10000, 12500,
  15000, 20000, 25000, 30000, 40000, 50000, 60000, 75000, 80000,
  100000, 125000, 150000, 200000, 250000, 300000, 400000, 500000,
  1000000, 2000000
]);

export function parsePlanningSize(value) {
  // Account-currency units, precision up to cents. The custom option is not
  // restricted to the displayed presets.
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= .01 && n <= 1e12 ? n : null;
}
export function sizePreset(value) {
  const n = parsePlanningSize(value);
  return n !== null && ACCOUNT_SIZE_PRESETS.includes(n) ? String(n) : "custom";
}
export function previewRiskAmount(reference, pct) {
  const n = parsePlanningSize(reference);
  if (n === null || typeof pct !== "number" || !Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return n * pct / 100;
}
export function accountSizeStorageKey(profileId) {
  if (typeof profileId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(profileId)) return null;
  return "aureon.planning-size.v1." + profileId;
}
