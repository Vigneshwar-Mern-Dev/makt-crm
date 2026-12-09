import { NextRequest, NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { authenticateV1Request, mapCustomerRecord, v1Error } from "@/app/lib/v1-api";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ unique_id: string }>;
};

export async function GET(req: NextRequest, context: RouteContext) {
  const auth = await authenticateV1Request(req);
  if ("response" in auth) return auth.response;

  const { unique_id } = await context.params;
  const trimmedId = unique_id?.trim();

  if (!trimmedId) {
    return v1Error("VALIDATION_ERROR", "Customer unique_id is required.", 400);
  }

  const lead = await db.callLead.findFirst({
    where: {
      id: trimmedId,
      organizationId: auth.org.id,
      deletedAt: null,
      isArchived: false,
    },
    select: {
      id: true,
      displayName: true,
      phone: true,
    },
  });

  if (!lead) {
    return v1Error("CUSTOMER_NOT_FOUND", "Customer record not found", 404);
  }

  return NextResponse.json(mapCustomerRecord(lead), {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
