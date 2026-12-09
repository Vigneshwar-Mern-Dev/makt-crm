import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/app/lib/db";
import { authenticateV1Request, phonesMatch, v1Error } from "@/app/lib/v1-api";

export const dynamic = "force-dynamic";

const callResultsSchema = z
  .object({
    unique_id: z.string().trim().min(1, "unique_id is required"),
    phone_number: z.string().trim().min(1, "phone_number is required"),
    call_direction: z.enum(["inbound", "outbound"]),
    call_status: z.enum(["completed", "no_answer", "busy", "failed", "rejected", "unknown"]),
    customer_name: z.string().nullable().optional().default(null),
    customer_place: z.string().nullable().optional().default(null),
    property: z.enum(["rental", "own"]).nullable().optional().default(null),
  })
  .strict();

function mapCallStatusToActivityType(status: z.infer<typeof callResultsSchema>["call_status"]) {
  if (status === "completed") return "CALL_COMPLETED" as const;
  if (status === "unknown") return "NOTE_ADDED" as const;
  return "CALL_MISSED" as const;
}

export async function POST(req: NextRequest) {
  const auth = await authenticateV1Request(req);
  if ("response" in auth) return auth.response;

  const rawBody = await req.json().catch(() => null);
  if (!rawBody || typeof rawBody !== "object") {
    return v1Error("VALIDATION_ERROR", "Invalid request data", 400);
  }

  const parsed = callResultsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return v1Error("VALIDATION_ERROR", "Invalid request data", 400);
  }

  const payload = parsed.data;

  const existingLead = await db.callLead.findFirst({
    where: {
      id: payload.unique_id,
      organizationId: auth.org.id,
      deletedAt: null,
    },
    select: {
      id: true,
      phone: true,
      displayName: true,
      city: true,
      ownershipType: true,
      status: true,
    },
  });

  if (!existingLead) {
    return v1Error("CUSTOMER_NOT_FOUND", "Customer record not found", 404);
  }

  if (!phonesMatch(existingLead.phone, payload.phone_number)) {
    return v1Error(
      "PHONE_NUMBER_MISMATCH",
      "Phone number does not match the customer record",
      409
    );
  }

  const trimmedName = payload.customer_name?.trim() || null;
  const trimmedPlace = payload.customer_place?.trim() || null;
  const propertyValue = payload.property ?? null;
  const now = new Date();

  await db.$transaction(async (tx) => {
    await tx.callLead.update({
      where: { id: existingLead.id },
      data: {
        lastContactedAt: now,
        ...(trimmedName ? { displayName: trimmedName } : {}),
        ...(trimmedPlace ? { city: trimmedPlace } : {}),
        ...(propertyValue ? { ownershipType: propertyValue } : {}),
        ...(payload.call_status === "completed" && existingLead.status === "NEW"
          ? { status: "CONTACTED" }
          : {}),
      },
    });

    await tx.callActivity.create({
      data: {
        leadId: existingLead.id,
        actionType: mapCallStatusToActivityType(payload.call_status),
        description: `External ${payload.call_direction} call result: ${payload.call_status}`,
        metadata: {
          source: "v1_call_results",
          call_direction: payload.call_direction,
          call_status: payload.call_status,
          property: propertyValue,
        },
      },
    });
  });

  return NextResponse.json(
    {
      success: true,
      message: "Record updated successfully",
      data: {
        unique_id: existingLead.id,
        call_status: payload.call_status,
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
