import {ibbGET} from "@/src/lib/ibb-research.mjs";
export const dynamic="force-dynamic";
export async function GET(req:Request){return ibbGET(req);}
