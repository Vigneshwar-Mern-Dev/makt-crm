import { NextRequest } from "next/server";
import { handleListCustomers } from "@/app/lib/v1-api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handleListCustomers(req);
}
