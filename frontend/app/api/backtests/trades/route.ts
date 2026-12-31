import { backtestTradesGET } from "@/src/lib/backtest-api.mjs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) { return backtestTradesGET(req); }
