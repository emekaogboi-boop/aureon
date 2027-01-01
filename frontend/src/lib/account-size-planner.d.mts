export const ACCOUNT_SIZE_PRESETS: readonly number[];
export function parsePlanningSize(value: unknown): number | null;
export function sizePreset(value: unknown): string;
export function previewRiskAmount(reference: unknown, pct: unknown): number | null;
export function accountSizeStorageKey(profileId: unknown): string | null;
