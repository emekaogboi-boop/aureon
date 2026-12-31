import { backtestCancelPOST } from "@/src/lib/backtest-api.mjs";

export const dynamic = "force-dynamic";
export async function POST(req: Request) { return backtestCancelPOST(req); }
