import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/app/lib/db";
import { apiErrorResponse } from "@/app/lib/call-tracker-api-response";
import { authenticateCompanyPhone } from "@/app/lib/call-tracker";
import { consumeRateLimit, rateLimitKey } from "@/app/lib/rate-limit";
import { triggerMobilePriorityCall } from "@/app/lib/voice-agent-client";
import { normalizePhoneNumber } from "@/app/lib/validators/common";

export const dynamic = "force-dynamic";

const aiHandoffSchema = z.object({
  deviceId: z.string().trim().min(1),
  callerNumber: z.string().trim().min(7),
  callerName: z.string().trim().max(120).optional().nullable(),
});

function getBearerToken(request: NextRequest) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }
  return authorization.slice("Bearer ".length).trim();
}

function nowIstIso(): string {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return `${ist.toISOString().slice(0, 19)}+05:30`;
}

export async function POST(request: NextRequest) {
  try {
    const token = getBearerToken(request);
    if (!token) {
      return apiErrorResponse({
        code: "AUTH_REQUIRED",
        error: "A bearer token is required.",
        status: 401,
        retryable: false,
      });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = aiHandoffSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiErrorResponse({
        code: "VALIDATION_ERROR",
        error: "Invalid AI handoff payload.",
        status: 400,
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
      key: rateLimitKey("call-tracker-ai-handoff", companyPhone.id),
      limit: 60,
      windowMs: 60 * 1000,
    });
    if (!limit.allowed) {
      return apiErrorResponse({
        code: "RATE_LIMITED",
        error: "Too many AI handoff requests. Try again shortly.",
        status: 429,
        retryable: true,
      });
    }

    const normalizedPhone = normalizePhoneNumber(parsed.data.callerNumber);
    const digits = normalizedPhone.replace(/\D/g, "");
    const e164 = digits.length === 10 ? `+91${digits}` : `+${digits}`;
    const displayName = parsed.data.callerName?.trim() || "Customer";

    const res = await triggerMobilePriorityCall({
      name: displayName,
      mobile_number: e164,
      triggered_at: nowIstIso(),
    });

    if (!res.ok) {
      return apiErrorResponse({
        code: "VOICE_AGENT_ERROR",
        error: res.error || "Failed to queue Vobiz AI call.",
        status: 502,
        retryable: true,
      });
    }

    const existingLead = await db.callLead.findUnique({
      where: { phone: e164 },
      select: { id: true },
    });

    if (existingLead) {
      await db.callActivity
        .create({
          data: {
            leadId: existingLead.id,
            actionType: "NOTE_ADDED",
            description: `[AI Voice Agent Handoff] Swipe-to-AI triggered from ${companyPhone.label} (${res.data.unique_id})`,
            metadata: {
              companyPhoneId: companyPhone.id,
              voiceAgentUniqueId: res.data.unique_id,
              dispatchStatus: res.data.dispatch_status,
            },
          },
        })
        .catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      uniqueId: res.data.unique_id,
      dispatchStatus: res.data.dispatch_status,
      phone: e164,
    });
  } catch (error) {
    console.error("[call-tracker/ai-handoff] Error:", error);
    return apiErrorResponse({
      code: "INTERNAL_ERROR",
      error: "Unexpected error triggering AI Voice Agent.",
      status: 500,
      retryable: true,
    });
  }
}
