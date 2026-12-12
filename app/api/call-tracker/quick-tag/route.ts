import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/app/lib/db";
import { apiErrorResponse } from "@/app/lib/call-tracker-api-response";
import { authenticateCompanyPhone } from "@/app/lib/call-tracker";
import { consumeRateLimit, rateLimitKey } from "@/app/lib/rate-limit";
import { CallLeadStatus } from "@/app/lib/prisma-enums";
import { normalizePhoneNumber } from "@/app/lib/validators/common";

export const dynamic = "force-dynamic";

const quickTagSchema = z.object({
  deviceId: z.string().trim().min(1),
  phoneNumber: z.string().trim().min(7),
  tag: z.enum(["INTERESTED", "CALLBACK", "NOT_INTERESTED", "WRONG_NUMBER", "RENTAL", "OWN"]),
  note: z.string().trim().max(500).optional().nullable(),
});

function getBearerToken(request: NextRequest) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }
  return authorization.slice("Bearer ".length).trim();
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = quickTagSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiErrorResponse({
        code: "VALIDATION_ERROR",
        error: "Invalid quick-tag payload.",
        status: 400,
        retryable: false,
      });
    }

    const token = getBearerToken(request);
    if (!token) {
      return apiErrorResponse({
        code: "AUTH_REQUIRED",
        error: "A bearer token is required.",
        status: 401,
        retryable: false,
      });
    }

    const companyPhone = await authenticateCompanyPhone(parsed.data.deviceId, token);
    if (!companyPhone) {
      return apiErrorResponse({
        code: "UNAUTHORIZED_DEVICE",
        error: "Unauthorized device.",
        status: 401,
        retryable: false,
      });
    }

    const limit = await consumeRateLimit({
      key: rateLimitKey("call-tracker-quick-tag", companyPhone.id),
      limit: 120,
      windowMs: 60 * 1000,
    });
    if (!limit.allowed) {
      return apiErrorResponse({
        code: "RATE_LIMITED",
        error: "Too many quick-tag updates. Try again shortly.",
        status: 429,
        retryable: true,
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }

    const normalizedPhone =
      normalizePhoneNumber(parsed.data.phoneNumber) || parsed.data.phoneNumber.trim();
    const { tag } = parsed.data;
    const cleanNote = parsed.data.note?.trim() || null;

    const existingLead = await db.callLead.findFirst({
      where: {
        phone: normalizedPhone,
        deletedAt: null,
        ...(companyPhone.organizationId ? { organizationId: companyPhone.organizationId } : {}),
      },
      select: { id: true, notes: true, status: true, ownershipType: true },
    });

    if (!existingLead) {
      return apiErrorResponse({
        code: "LEAD_NOT_FOUND",
        error: "Call lead not found for this phone number.",
        status: 404,
        retryable: false,
      });
    }

    const statusUpdate: CallLeadStatus | undefined =
      tag === "INTERESTED"
        ? CallLeadStatus.INTERESTED
        : tag === "CALLBACK"
          ? CallLeadStatus.FOLLOW_UP
          : tag === "NOT_INTERESTED"
            ? CallLeadStatus.NOT_INTERESTED
            : tag === "WRONG_NUMBER"
              ? CallLeadStatus.CLOSED
              : undefined;

    const ownershipUpdate =
      tag === "RENTAL" ? "RENTAL" : tag === "OWN" ? "OWN" : undefined;

    const now = new Date();
    const noteLine = cleanNote
      ? `[${now.toISOString().slice(0, 16).replace("T", " ")}] Quick Tag (${tag}): ${cleanNote}`
      : null;
    const mergedNotes = noteLine
      ? existingLead.notes
        ? `${existingLead.notes}\n${noteLine}`
        : noteLine
      : undefined;

    const updated = await db.$transaction(async (tx) => {
      const lead = await tx.callLead.update({
        where: { id: existingLead.id },
        data: {
          lastContactedAt: now,
          ...(statusUpdate ? { status: statusUpdate } : {}),
          ...(ownershipUpdate ? { ownershipType: ownershipUpdate } : {}),
          ...(mergedNotes !== undefined ? { notes: mergedNotes } : {}),
        },
        select: { id: true, status: true, ownershipType: true },
      });

      await tx.callActivity.create({
        data: {
          leadId: existingLead.id,
          actionType: "NOTE_ADDED",
          description: cleanNote
            ? `Mobile Quick Tag: ${tag} — ${cleanNote}`
            : `Mobile Quick Tag: ${tag}`,
          metadata: {
            source: "mobile_quick_tag",
            companyPhone: companyPhone.phoneNumber,
            tag,
            note: cleanNote,
          },
        },
      });

      return lead;
    });

    return NextResponse.json({
      ok: true,
      leadId: updated.id,
      status: updated.status,
      ownershipType: updated.ownershipType,
    });
  } catch (error) {
    console.error("Quick tag error:", error);
    return apiErrorResponse({
      code: "INTERNAL_ERROR",
      error: "Failed to save quick tag.",
      status: 500,
      retryable: true,
    });
  }
}
