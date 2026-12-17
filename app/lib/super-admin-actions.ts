"use server";

import { revalidatePath } from "next/cache";
import { db } from "./db";
import {
  getOrgGovernance,
  saveOrgGovernance,
  type OrgBillingMode,
  type OrgPlanTier,
} from "./org-governance";
import { requireSuperAdmin } from "./session";

/**
 * Links a CompanyPhone (and optionally all unlinked organizationId=null CallLeads/CallEvents)
 * to a target Organization. Restricted to Super Admins.
 */
export async function assignPhoneToOrgAction(formData: FormData) {
  await requireSuperAdmin();

  const phoneId = String(formData.get("phoneId") || "").trim();
  const organizationId = String(formData.get("organizationId") || "").trim();
  const backfillUnlinked = formData.get("backfillUnlinked") === "true";

  if (!phoneId || !organizationId) {
    return;
  }

  const org = await db.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (!org) {
    return;
  }

  await db.$transaction(async (tx) => {
    await tx.companyPhone.update({
      where: { id: phoneId },
      data: { organizationId: org.id },
    });

    if (backfillUnlinked) {
      await tx.callLead.updateMany({
        where: { organizationId: null },
        data: { organizationId: org.id },
      });
      await tx.callEvent.updateMany({
        where: { companyPhoneId: phoneId, organizationId: null },
        data: { organizationId: org.id },
      });
      await tx.callSession.updateMany({
        where: { companyPhoneId: phoneId, organizationId: null },
        data: { organizationId: org.id },
      });
    }
  });

  revalidatePath("/super-admin");
  revalidatePath("/admin/calls/leads");
  revalidatePath("/admin/calls/phones");
}

/**
 * Toggles Super Admin status for a user (cannot revoke own Super Admin access).
 */
export async function toggleSuperAdminAction(formData: FormData) {
  const caller = await requireSuperAdmin();

  const userId = String(formData.get("userId") || "").trim();
  const nextValue = formData.get("nextValue") === "true";

  if (!userId || (userId === caller.id && !nextValue)) {
    return;
  }

  await db.user.update({
    where: { id: userId },
    data: { isSuperAdmin: nextValue },
  });

  revalidatePath("/super-admin");
}

export async function updateOrgGovernanceAction(input: {
  organizationId: string;
  plan: OrgPlanTier;
  billingMode: OrgBillingMode;
  voiceAgentEnabled: boolean;
}) {
  await requireSuperAdmin();

  const org = await db.organization.findUnique({
    where: { id: input.organizationId },
    select: { id: true, slug: true },
  });
  if (!org) {
    return { error: "Organization not found." };
  }

  const current = await getOrgGovernance(org.id, org.slug);
  await saveOrgGovernance(org.id, {
    ...current,
    plan: input.plan,
    billingMode: input.billingMode,
    voiceAgentEnabled: input.voiceAgentEnabled,
  });

  revalidatePath("/super-admin");
  revalidatePath("/admin/voice-agent");
  revalidatePath("/user/voice-agent");
  return { success: true };
}

export async function toggleOrgSuspendAction(input: {
  organizationId: string;
  suspend: boolean;
}) {
  const caller = await requireSuperAdmin();

  const [org, callerRecord] = await Promise.all([
    db.organization.findUnique({
      where: { id: input.organizationId },
      select: { id: true, slug: true, name: true },
    }),
    db.user.findUnique({ where: { id: caller.id }, select: { organizationId: true } }),
  ]);
  if (!org) {
    return { error: "Organization not found." };
  }
  if (input.suspend && (org.id === callerRecord?.organizationId || org.slug === "makt-solutions-pvt-ltd")) {
    return { error: "Cannot suspend your primary active organization." };
  }

  const current = await getOrgGovernance(org.id, org.slug);
  await saveOrgGovernance(org.id, {
    ...current,
    suspended: input.suspend,
  });

  await db.$transaction(async (tx) => {
    if (input.suspend) {
      await tx.user.updateMany({
        where: { organizationId: org.id, isSuperAdmin: false },
        data: { isActive: false, sessionVersion: { increment: 1 } },
      });
      await tx.companyPhone.updateMany({
        where: { organizationId: org.id },
        data: { isActive: false },
      });
      await tx.whatsAppAccount.updateMany({
        where: { organizationId: org.id },
        data: { autoReplyEnabled: false, status: "PAUSED" },
      });
    } else {
      await tx.user.updateMany({
        where: { organizationId: org.id, isSuperAdmin: false },
        data: { isActive: true },
      });
      await tx.companyPhone.updateMany({
        where: { organizationId: org.id },
        data: { isActive: true },
      });
    }
  });

  revalidatePath("/super-admin");
  return { success: true };
}

export async function deleteOrganizationAction(input: { organizationId: string }) {
  const caller = await requireSuperAdmin();

  const [org, callerRecord] = await Promise.all([
    db.organization.findUnique({
      where: { id: input.organizationId },
      select: { id: true, slug: true, name: true },
    }),
    db.user.findUnique({ where: { id: caller.id }, select: { organizationId: true } }),
  ]);
  if (!org) {
    return { error: "Organization not found." };
  }
  if (org.id === callerRecord?.organizationId || org.slug === "makt-solutions-pvt-ltd") {
    return { error: "Cannot delete the primary organization or your current organization." };
  }

  await db.$transaction(async (tx) => {
    const callLeads = await tx.callLead.findMany({
      where: { organizationId: org.id },
      select: { id: true },
    });
    const callLeadIds = callLeads.map((l) => l.id);

    const tasks = await tx.task.findMany({
      where: { organizationId: org.id },
      select: { id: true },
    });
    const taskIds = tasks.map((t) => t.id);

    await tx.formSubmission.deleteMany({ where: { organizationId: org.id } });
    await tx.whatsAppQueueItem.deleteMany({ where: { organizationId: org.id } });
    await tx.whatsAppLead.deleteMany({ where: { organizationId: org.id } });
    await tx.companyPhone.updateMany({
      where: { organizationId: org.id },
      data: { whatsappAccountId: null },
    });
    await tx.whatsAppAccount.deleteMany({ where: { organizationId: org.id } });

    if (callLeadIds.length > 0) {
      await tx.callActivity.deleteMany({ where: { leadId: { in: callLeadIds } } });
      await tx.callFollowUp.deleteMany({ where: { leadId: { in: callLeadIds } } });
    }
    await tx.callEvent.deleteMany({ where: { organizationId: org.id } });
    await tx.callSession.deleteMany({ where: { organizationId: org.id } });
    await tx.callLead.deleteMany({ where: { organizationId: org.id } });
    await tx.companyPhone.deleteMany({ where: { organizationId: org.id } });

    if (taskIds.length > 0) {
      await tx.taskComment.deleteMany({ where: { taskId: { in: taskIds } } });
    }
    await tx.task.deleteMany({ where: { organizationId: org.id } });
    await tx.leadIntegration.deleteMany({ where: { organizationId: org.id } });
    await tx.websiteLead.deleteMany({ where: { organizationId: org.id } });
    await tx.instagramLead.deleteMany({ where: { organizationId: org.id } });
    await tx.orgInvitation.deleteMany({ where: { organizationId: org.id } });
    await tx.orgMember.deleteMany({ where: { organizationId: org.id } });
    await tx.user.deleteMany({ where: { organizationId: org.id, isSuperAdmin: false } });
    await tx.user.updateMany({
      where: { organizationId: org.id },
      data: { organizationId: null },
    });
    await tx.rateLimitBucket.deleteMany({
      where: { key: { startsWith: `org-gov:${org.id}:` } },
    });
    await tx.organization.delete({ where: { id: org.id } });
  });

  revalidatePath("/super-admin");
  return { success: true };
}
