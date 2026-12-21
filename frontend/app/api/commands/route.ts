import { commandPATCH } from "@/src/lib/secure-api.mjs";

export const dynamic = "force-dynamic";
export async function PATCH(req: Request) { return commandPATCH(req); }
