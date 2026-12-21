import { radarGET } from "@/src/lib/secure-api.mjs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) { return radarGET(req); }
