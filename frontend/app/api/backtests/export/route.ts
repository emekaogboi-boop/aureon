import { backtestExportGET } from "@/src/lib/backtest-api.mjs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) { return backtestExportGET(req); }
