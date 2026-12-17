"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/app/lib/db";
import { getOrgGovernance } from "@/app/lib/org-governance";
import { requireOrgRole, requireOrgUser } from "@/app/lib/org-session";
import {
  fetchVoiceAgentCallResults,
  pushOutboundContactsToVoiceAgent,
  setVoiceAgentScheduler,
  triggerMobilePriorityCall,
} from "@/app/lib/voice-agent-client";

function toE164India(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

function nowIstIso(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  return `${ist.toISOString().slice(0, 19)}+05:30`;
}

export async function isVoiceAgentEnabledForOrg(
  org: { id: string; slug: string },
  _user?: { isSuperAdmin?: boolean },
): Promise<boolean> {
  const configuredOrgId = (process.env.VOICE_AGENT_ORG_ID || "").trim();
  if (configuredOrgId && org.id === configuredOrgId) return true;
  const gov = await getOrgGovernance(org.id, org.slug);
  return gov.voiceAgentEnabled;
}

export async function toggleVoiceAgentSchedulerAction(action: "start" | "stop") {
  const { user, org } = await requireOrgRole("ADMIN");
  if (!(await isVoiceAgentEnabledForOrg(org, user))) {
    return { error: "Voice Agent is not enabled for your organization." };
  }
  const res = await setVoiceAgentScheduler(action);
  revalidatePath("/admin/voice-agent");
  if (!res.ok) {
    return { error: res.error };
  }
  return { success: true, data: res.data };
}

export async function syncCrmLeadsToVoiceAgentAction(limit = 50) {
  const { user, org } = await requireOrgRole("ADMIN");
  if (!(await isVoiceAgentEnabledForOrg(org, user))) {
    return { error: "Voice Agent is not enabled for your organization." };
  }

  const leads = await db.callLead.findMany({
    where: {
      organizationId: org.id,
      deletedAt: null,
      isArchived: false,
      phone: { not: { startsWith: "UNKNOWN-" } },
      status: { notIn: ["CLOSED", "CONVERTED", "NOT_INTERESTED"] },
    },
    orderBy: { updatedAt: "desc" },
    take: Math.min(100, Math.max(1, limit)),
    select: { id: true, displayName: true, phone: true },
  });

  const contacts: Array<{ unique_id: string; name: string; mobile_number: string }> = [];
  for (const lead of leads) {
    const mobile = toE164India(lead.phone);
    if (!mobile) continue;
    contacts.push({
      unique_id: lead.id,
      name: lead.displayName.trim() || "Customer",
      mobile_number: mobile,
    });
  }

  if (contacts.length === 0) {
    return { error: "No eligible active CRM call leads with valid E.164 phone numbers." };
  }

  const res = await pushOutboundContactsToVoiceAgent(contacts);
  revalidatePath("/admin/voice-agent");
  if (!res.ok) {
    return { error: res.error };
  }

  return { success: true, pushedCount: contacts.length };
}

export async function triggerPriorityVoiceCallAction(data: {
  name: string;
  phone: string;
  callLeadId?: string;
}) {
  const { user, org } = await requireOrgUser();
  if (!(await isVoiceAgentEnabledForOrg(org, user))) {
    return { error: "Voice Agent is not enabled for your organization." };
  }
  const mobile = toE164India(data.phone);
  if (!mobile) {
    return { error: "Enter a valid 10-digit or E.164 mobile number." };
  }

  const cleanName = data.name.trim() || "Customer";
  const res = await triggerMobilePriorityCall({
    name: cleanName,
    mobile_number: mobile,
    triggered_at: nowIstIso(),
  });

  if (!res.ok) {
    return { error: res.error };
  }

  if (data.callLeadId) {
    const ownedLead = await db.callLead.findFirst({
      where: { id: data.callLeadId, organizationId: org.id },
      select: { id: true },
    });
    if (ownedLead) {
      await db.callActivity
        .create({
          data: {
            leadId: ownedLead.id,
            userId: user.id,
            actionType: "NOTE_ADDED",
            description: `[AI Voice Agent Queued] Priority AI call queued by ${user.username} (${res.data.unique_id})`,
            metadata: {
              organizationId: org.id,
              voiceAgentUniqueId: res.data.unique_id,
              dispatchStatus: res.data.dispatch_status,
            },
          },
        })
        .catch(() => {});
    }
  }

  revalidatePath("/admin/voice-agent");
  revalidatePath("/user/voice-agent");
  return {
    success: true,
    uniqueId: res.data.unique_id,
    dispatchStatus: res.data.dispatch_status,
  };
}

export async function syncVoiceAgentResultsToCrmAction() {
  const { user, org } = await requireOrgRole("ADMIN");
  if (!(await isVoiceAgentEnabledForOrg(org, user))) {
    return { error: "Voice Agent is not enabled for your organization." };
  }
  const res = await fetchVoiceAgentCallResults(50);
  if (!res.ok) {
    return { error: res.error };
  }

  const results = Array.isArray(res.data?.results) ? res.data.results : [];
  let updatedCount = 0;

  for (const row of results) {
    const mobile = toE164India(row.phone_number);
    const lead = await db.callLead.findFirst({
      where: {
        organizationId: org.id,
        deletedAt: null,
        OR: [
          { id: row.unique_id },
          ...(mobile ? [{ phone: mobile }] : []),
          { phone: row.phone_number },
        ],
      },
      select: { id: true, displayName: true, city: true, ownershipType: true },
    });

    if (!lead) continue;

    const alreadySynced = await db.callActivity.findFirst({
      where: {
        leadId: lead.id,
        description: { contains: row.unique_id },
      },
      select: { id: true },
    });
    if (alreadySynced) continue;

    const normalizedProp =
      row.property === "own"
        ? "OWN"
        : row.property === "rental"
          ? "RENTAL"
          : undefined;

    await db.$transaction([
      db.callLead.update({
        where: { id: lead.id },
        data: {
          ...(row.customer_name?.trim() ? { displayName: row.customer_name.trim() } : {}),
          ...(row.customer_place?.trim() ? { city: row.customer_place.trim() } : {}),
          ...(normalizedProp ? { ownershipType: normalizedProp } : {}),
          ...(row.call_status === "completed" ? { isImportant: true } : {}),
          lastContactedAt: new Date(row.called_at || Date.now()),
        },
      }),
      db.callActivity.create({
        data: {
          leadId: lead.id,
          userId: user.id,
          actionType: "NOTE_ADDED",
          description: `[AI Voice Call ${row.unique_id}] ${row.call_direction} (${row.call_status})${row.customer_place ? ` · Place: ${row.customer_place}` : ""}${row.property ? ` · Property: ${row.property}` : ""}`,
        },
      }),
    ]);

    updatedCount += 1;
  }

  revalidatePath("/admin/voice-agent");
  revalidatePath("/admin/calls/leads");
  return { success: true, scannedCount: results.length, updatedCount };
}
