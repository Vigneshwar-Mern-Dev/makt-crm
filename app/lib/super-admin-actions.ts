"use server";

import { revalidatePath } from "next/cache";
import { db } from "./db";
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
