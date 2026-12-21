import { sessionGET, sessionPOST, sessionDELETE } from "@/src/lib/secure-api.mjs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) { return sessionGET(req); }
export async function POST(req: Request) { return sessionPOST(req); }
export async function DELETE(req: Request) { return sessionDELETE(req); }
