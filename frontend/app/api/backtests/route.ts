import { backtestsGET, backtestsPOST, backtestsDELETE } from "@/src/lib/backtest-api.mjs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) { return backtestsGET(req); }
export async function POST(req: Request) { return backtestsPOST(req); }
export async function DELETE(req: Request) { return backtestsDELETE(req); }
