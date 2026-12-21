import { profilesGET, profilesPOST } from "@/src/lib/secure-api.mjs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) { return profilesGET(req); }
export async function POST(req: Request) { return profilesPOST(req); }
