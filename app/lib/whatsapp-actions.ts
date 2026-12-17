"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/app/lib/db";
import { requireOrgRole, requireOrgUser } from "@/app/lib/org-session";
import { WhatsAppConnectionStatus, WhatsAppLeadStatus } from "@/app/lib/prisma-enums";
import { queueWhatsAppMessage } from "@/app/lib/whatsapp-lifecycle";
import { evaluateWhatsAppRetry } from "@/app/lib/whatsapp-retry";
import { pickWhatsAppAccount, pickWhatsAppAccountForCall } from "@/app/lib/whatsapp-account-picker";
import { hasCompletedWhatsAppDelivery } from "@/app/lib/whatsapp-delivery-status";

function formString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function formInt(formData: FormData, key: string, fallback: number) {
  const value = Number.parseInt(formString(formData, key), 10);
  return Number.isFinite(value) ? value : fallback;
}

function normalizePhone(value: string) {
  return value.replace(/[^\d+]/g, "");
}

type RetrySkippedRow = {
  leadId: string;
  phone: string;
  reasons: string[];
};

export type RetryFailedLeadsResult = {
  totalFailed: number;
  retryable: number;
  retried: number;
  skipped: number;
  skippedRows: RetrySkippedRow[];
};


export async function ensureWhatsAppAccount(organizationId?: string) {
  const existing = await db.whatsAppAccount.findFirst({
    where: organizationId ? { organizationId } : undefined,
    orderBy: { createdAt: "asc" },
  });

  if (existing) {
    return existing;
  }

  return db.whatsAppAccount.create({
    data: {
      organizationId: organizationId ?? null,
      label: "Primary WhatsApp",
      minDelaySeconds: 120,
      maxDelaySeconds: 180,
      hourlySendLimit: 10,
      contactCooldownDays: 7,
      autoPauseThreshold: 3,
      messageVariants: [
        `Hi! We are from ATM Franchise. Apologies for the delay in responding. We are currently receiving a high volume of inquiries.\n\nPlease fill out your details quickly using this secure link:\n{{formLink}}\nour team will contact you and provide complete information\nThank you!`,
      ].join("\n\n---\n\n"),
    },
  });
}

/** Return all WhatsApp accounts ordered by creation time, optionally filtered by org. */
export async function getWhatsAppAccounts(organizationId?: string) {
  return db.whatsAppAccount.findMany({
    where: organizationId ? { organizationId } : undefined,
    orderBy: { createdAt: "asc" },
    include: {
      companyPhone: {
        select: {
          id: true,
          label: true,
          phoneNumber: true,
          lastSeenAt: true,
          isActive: true,
        },
      },
    },
  });
}

/** Get a specific account by ID. */
export async function getWhatsAppAccountById(accountId: string) {
  return db.whatsAppAccount.findUnique({ where: { id: accountId } });
}

/** Admin-only: create a new WhatsApp account. */
export async function createWhatsAppAccountAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const label = formString(formData, "label") || "WhatsApp Account";

  await db.whatsAppAccount.create({
    data: {
      organizationId: org.id,
      label,
      minDelaySeconds: 120,
      maxDelaySeconds: 180,
      hourlySendLimit: 10,
      contactCooldownDays: 7,
      autoPauseThreshold: 3,
    },
  });

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/settings");
}

/** Admin-only: map one Android call-tracker phone to one WhatsApp sender. */
export async function mapCompanyPhoneToWhatsAppAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  const companyPhoneId = formString(formData, "companyPhoneId");
  if (!accountId) return;

  const account = await db.whatsAppAccount.findFirst({
    where: { id: accountId, organizationId: org.id },
    select: { id: true },
  });
  if (!account) return;

  if (!companyPhoneId) {
    await db.companyPhone.updateMany({
      where: { whatsappAccountId: account.id, organizationId: org.id },
      data: { whatsappAccountId: null },
    });
  } else {
    const companyPhone = await db.companyPhone.findFirst({
      where: { id: companyPhoneId, organizationId: org.id, isActive: true },
      select: { id: true },
    });
    if (!companyPhone) return;

    await db.$transaction(async (tx) => {
      await tx.companyPhone.updateMany({
        where: {
          whatsappAccountId: account.id,
          id: { not: companyPhone.id },
        },
        data: { whatsappAccountId: null },
      });
      await tx.companyPhone.update({
        where: { id: companyPhone.id },
        data: { whatsappAccountId: account.id },
      });
    });
  }

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/calls/phones");
}

/** Admin-only: soft-delete a WhatsApp account and cancel its pending queue. */
export async function deleteWhatsAppAccountAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  if (!accountId) return;

  const account = await db.whatsAppAccount.findFirst({
    where: { id: accountId, organizationId: org.id },
    select: { id: true },
  });
  if (!account) return;

  const now = new Date();
  await db.$transaction([
    // Cancel all active queue items for this account
    db.whatsAppQueueItem.updateMany({
      where: {
        accountId,
        organizationId: org.id,
        status: { in: ["QUEUED", "SENDING"] },
        deletedAt: null,
      },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        lastError: "Account deleted by admin.",
      },
    }),
    // Clear preferredAccountId on leads that pointed to this account
    db.whatsAppLead.updateMany({
      where: { preferredAccountId: accountId, organizationId: org.id },
      data: { preferredAccountId: null },
    }),
    // Delete the account
    db.whatsAppAccount.delete({ where: { id: accountId } }),
  ]);

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/settings");
  revalidatePath("/admin/whatsapp/leads");
}

export async function saveWhatsAppSettingsAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  if (!accountId) return;

  const account = await db.whatsAppAccount.findFirst({ where: { id: accountId, organizationId: org.id } });
  if (!account) return;

  const minDelaySeconds = Math.max(30, formInt(formData, "minDelaySeconds", 120));
  const maxDelaySeconds = Math.max(minDelaySeconds, formInt(formData, "maxDelaySeconds", 180));
  const dailySendLimit = Math.min(300, Math.max(1, formInt(formData, "dailySendLimit", 100)));
  const hourlySendLimit = Math.min(60, Math.max(1, formInt(formData, "hourlySendLimit", 10)));
  const autoPauseThreshold = Math.max(1, formInt(formData, "autoPauseThreshold", 3));
  const contactCooldownDays = Math.max(0, formInt(formData, "contactCooldownDays", 7));
  const warmupRampPerDay = Math.max(1, formInt(formData, "warmupRampPerDay", 5));
  const warmupEnabled = formData.get("warmupEnabled") === "on";

  await db.whatsAppAccount.update({
    where: { id: account.id },
    data: {
      label: formString(formData, "label") || "WhatsApp Account",
      minDelaySeconds,
      maxDelaySeconds,
      dailySendLimit,
      hourlySendLimit,
      autoPauseThreshold,
      contactCooldownDays,
      requireOptIn: formData.get("requireOptIn") === "on",
      autoReplyEnabled: formData.get("autoReplyEnabled") === "on",
      warmupEnabled,
      warmupRampPerDay,
      warmupStartDate:
        warmupEnabled && !account.warmupStartDate
          ? new Date()
          : !warmupEnabled
            ? null
            : account.warmupStartDate,
      quietHoursStart: formString(formData, "quietHoursStart") || "21:00",
      quietHoursEnd: formString(formData, "quietHoursEnd") || "09:00",
      messageVariants: formString(formData, "messageVariants"),
    },
  });

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/settings");
}

export async function requestWhatsAppQrAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  if (!accountId) return;

  await db.whatsAppAccount.updateMany({
    where: { id: accountId, organizationId: org.id },
    data: {
      status: WhatsAppConnectionStatus.QR_REQUIRED,
      qrCodeData: null,
      lastError: null,
    },
  });

  revalidatePath("/admin/whatsapp");
}

export async function pauseWhatsAppAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  if (!accountId) return;

  await db.whatsAppAccount.updateMany({
    where: { id: accountId, organizationId: org.id },
    data: {
      status: WhatsAppConnectionStatus.PAUSED,
      autoReplyEnabled: false,
    },
  });

  revalidatePath("/admin/whatsapp");
}

export async function logoutWhatsAppAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  if (!accountId) return;

  await db.whatsAppAccount.updateMany({
    where: { id: accountId, organizationId: org.id },
    data: {
      status: WhatsAppConnectionStatus.DISCONNECTED,
      qrCodeData: null,
      phoneNumber: null,
      lastError: null,
    },
  });

  revalidatePath("/admin/whatsapp");
}

export async function createWhatsAppLeadAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const phone = normalizePhone(formString(formData, "phone"));
  const displayName = formString(formData, "displayName");

  if (!phone || !displayName) {
    return;
  }

  const picked = await pickWhatsAppAccount(phone, org.id);
  if (!picked) {
    console.warn("[createWhatsAppLeadAction] No eligible account.");
    return;
  }

  const message = formString(formData, "message") || null;

  await queueWhatsAppMessage({
    accountId: picked.accountId,
    phone,
    displayName,
    message,
    organizationId: org.id,
    consentAt: new Date(),
    source: "manual_admin",
  });

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
}

export async function deleteWhatsAppLeadAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const leadId = formString(formData, "leadId");

  if (!leadId) {
    return;
  }

  const lead = await db.whatsAppLead.findFirst({
    where: { id: leadId, organizationId: org.id },
    select: {
      id: true,
      phone: true,
      formSubmissions: { select: { status: true } },
    },
  });

  if (lead) {
    const hasSubmitted = lead.formSubmissions.some((s) => s.status === "FORM_SUBMITTED");
    if (hasSubmitted) {
      await db.whatsAppQueueItem.deleteMany({
        where: {
          whatsappLeadId: lead.id,
          status: { in: ["QUEUED", "SENDING"] },
        },
      });
    } else {
      await db.$transaction([
        db.formSubmission.deleteMany({
          where: { whatsappLeadId: lead.id },
        }),
        db.whatsAppQueueItem.deleteMany({
          where: { whatsappLeadId: lead.id },
        }),
        db.whatsAppLead.delete({
          where: { id: lead.id },
        }),
      ]);
    }
  }

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
}

/**
 * Immediately stops/cancels any active QUEUED or SENDING WhatsApp queue item
 * for a given lead/call/phone and permanently deletes the unsubmitted WhatsApp
 * lead & queue rows so the worker will never send the message.
 * Never deletes a submitted customer form.
 */
export async function stopAndDeleteWhatsAppQueueAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const whatsappLeadId = formString(formData, "whatsappLeadId");
  const callLeadId = formString(formData, "callLeadId");
  const rawPhone = formString(formData, "phone");

  if (!whatsappLeadId && !callLeadId && !rawPhone) {
    return;
  }

  let phone = rawPhone ? normalizePhone(rawPhone) : "";
  if (!phone && callLeadId) {
    const callLead = await db.callLead.findFirst({
      where: { id: callLeadId, organizationId: org.id },
      select: { phone: true },
    });
    if (callLead?.phone) {
      phone = normalizePhone(callLead.phone);
    }
  }

  const candidatePhones = new Set<string>();
  if (rawPhone) {
    candidatePhones.add(rawPhone);
  }
  if (phone) {
    candidatePhones.add(phone);
    const digits = phone.replace(/\D/g, "");
    if (digits) {
      candidatePhones.add(digits);
      candidatePhones.add(`+${digits}`);
    }
  }

  const matchedLeads = await db.whatsAppLead.findMany({
    where: {
      organizationId: org.id,
      OR: [
        ...(whatsappLeadId ? [{ id: whatsappLeadId }] : []),
        ...(candidatePhones.size > 0 ? [{ phone: { in: Array.from(candidatePhones) } }] : []),
      ],
    },
    select: {
      id: true,
      formSubmissions: {
        select: { status: true },
      },
    },
  });

  if (matchedLeads.length === 0) {
    revalidatePath("/admin/whatsapp");
    revalidatePath("/admin/whatsapp/leads");
    return;
  }

  const deletableLeadIds: string[] = [];
  const submittedLeadIds: string[] = [];

  for (const lead of matchedLeads) {
    const hasSubmitted = lead.formSubmissions.some((s) => s.status === "FORM_SUBMITTED");
    if (hasSubmitted) {
      submittedLeadIds.push(lead.id);
    } else {
      deletableLeadIds.push(lead.id);
    }
  }

  await db.$transaction([
    ...(deletableLeadIds.length > 0
      ? [
          db.formSubmission.deleteMany({
            where: { whatsappLeadId: { in: deletableLeadIds } },
          }),
          db.whatsAppQueueItem.deleteMany({
            where: { whatsappLeadId: { in: deletableLeadIds } },
          }),
          db.whatsAppLead.deleteMany({
            where: { id: { in: deletableLeadIds } },
          }),
        ]
      : []),
    ...(submittedLeadIds.length > 0
      ? [
          db.whatsAppQueueItem.deleteMany({
            where: {
              whatsappLeadId: { in: submittedLeadIds },
              status: { in: ["QUEUED", "SENDING"] },
            },
          }),
        ]
      : []),
  ]);

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
  revalidatePath("/admin/calls/leads");
}

/**
 * Permanently deletes all FAILED WhatsApp leads (and their queue items/unsubmitted forms)
 * from the database. Never touches leads with a submitted form.
 */
export async function purgeFailedWhatsAppLeadsAction(): Promise<{ deletedCount: number }> {
  const { org } = await requireOrgRole("ADMIN");

  const failedLeads = await db.whatsAppLead.findMany({
    where: {
      AND: [
        {
          OR: [{ organizationId: org.id }, { organizationId: null }],
        },
        {
          OR: [
            { status: WhatsAppLeadStatus.FAILED },
            { queueItems: { some: { status: "FAILED" } } },
          ],
        },
        {
          formSubmissions: {
            none: { status: "FORM_SUBMITTED" },
          },
        },
      ],
    },
    select: { id: true },
  });

  const ids = failedLeads.map((l) => l.id);
  if (ids.length === 0) {
    return { deletedCount: 0 };
  }

  await db.$transaction([
    db.formSubmission.deleteMany({
      where: { whatsappLeadId: { in: ids } },
    }),
    db.whatsAppQueueItem.deleteMany({
      where: { whatsappLeadId: { in: ids } },
    }),
    db.whatsAppLead.deleteMany({
      where: { id: { in: ids } },
    }),
  ]);

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
  return { deletedCount: ids.length };
}

export async function deleteCallLeadDirectAction(formData: FormData) {
  const { user: admin, org } = await requireOrgRole("ADMIN");
  const callLeadId = formString(formData, "callLeadId");

  if (!callLeadId) {
    return;
  }

  const now = new Date();
  const callLead = await db.callLead.findFirst({
    where: { id: callLeadId, organizationId: org.id },
    select: { phone: true },
  });
  if (!callLead) {
    return;
  }

  await db.$transaction([
    ...(callLead?.phone
      ? [
          db.whatsAppQueueItem.updateMany({
            where: {
              organizationId: org.id,
              phone: callLead.phone,
              status: { in: ["QUEUED", "SENDING"] },
              deletedAt: null,
            },
            data: {
              status: "CANCELLED",
              cancelledAt: now,
              lastError: "Call lead deleted by admin.",
            },
          }),
        ]
      : []),
    db.callLead.update({
      where: { id: callLeadId },
      data: {
        isArchived: true,
        archivedAt: now,
        archivedBy: admin.id,
        deletedAt: now,
        deletedBy: admin.id,
      },
    }),
    db.callSession.updateMany({
      where: { leadId: callLeadId },
      data: {
        isArchived: true,
        archivedAt: now,
        archivedBy: admin.id,
        deletedAt: now,
        deletedBy: admin.id,
      },
    }),
    db.callFollowUp.updateMany({
      where: { leadId: callLeadId },
      data: {
        isArchived: true,
        archivedAt: now,
        archivedBy: admin.id,
        deletedAt: now,
        deletedBy: admin.id,
      },
    }),
    db.callActivity.create({
      data: {
        leadId: callLeadId,
        userId: admin.id,
        actionType: "ARCHIVED",
        description: "Call lead archived by admin",
      },
    }),
  ]);

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
}

export async function retryWhatsAppLeadAction(formData: FormData): Promise<void> {
  const { org } = await requireOrgRole("ADMIN");
  const leadId = formString(formData, "leadId");

  if (!leadId) {
    return;
  }

  const lead = await db.whatsAppLead.findFirst({
    where: { id: leadId, organizationId: org.id },
    select: {
      id: true,
      phone: true,
      displayName: true,
      message: true,
      status: true,
      lastError: true,
      queueItems: {
        where: { deletedAt: null, isArchived: false },
        orderBy: { queuedAt: "desc" },
        select: { status: true, lastError: true },
      },
      formSubmissions: {
        where: { deletedAt: null },
        select: { status: true },
      },
    },
  });

  if (!lead) {
    return;
  }

  const eligibility = evaluateWhatsAppRetry(lead);
  const result: RetryFailedLeadsResult = {
    totalFailed: lead.status === WhatsAppLeadStatus.FAILED ? 1 : 0,
    retryable: eligibility.retryable ? 1 : 0,
    retried: 0,
    skipped: eligibility.retryable ? 0 : 1,
    skippedRows: eligibility.retryable ? [] : [{ leadId: lead.id, phone: lead.phone, reasons: eligibility.reasons }],
  };

  if (!eligibility.retryable) {
    console.log(`[retry] Skipping ${lead.phone}: ${eligibility.reasons.join("; ")}`);
    return;
  }

  const picked = await pickWhatsAppAccount(lead.phone, org.id);
  if (!picked) {
    console.warn(`[retry] No eligible account for ${lead.phone}.`);
    return;
  }
  const queued = await queueWhatsAppMessage({
    accountId: picked.accountId,
    phone: lead.phone,
    displayName: lead.displayName,
    message: lead.message,
    organizationId: org.id,
    consentAt: new Date(),
    source: "retry_admin",
  });

  if (queued.queued) {
    result.retried = 1;
  } else {
    result.retryable = 0;
    result.skipped = 1;
    result.skippedRows = [{ leadId: lead.id, phone: lead.phone, reasons: [queued.reason] }];
  }

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
  return;
}

export async function retryFailedLeadsAction(): Promise<RetryFailedLeadsResult> {
  const { org } = await requireOrgRole("ADMIN");

  const failedLeads = await db.whatsAppLead.findMany({
    where: {
      organizationId: org.id,
      status: WhatsAppLeadStatus.FAILED,
      deletedAt: null,
      isArchived: false,
    },
    select: {
      id: true,
      phone: true,
      displayName: true,
      message: true,
      status: true,
      lastError: true,
      queueItems: {
        where: { deletedAt: null, isArchived: false },
        orderBy: { queuedAt: "desc" },
        select: { status: true, lastError: true },
      },
      formSubmissions: {
        where: { deletedAt: null },
        select: { status: true },
      },
    },
  });

  const summary: RetryFailedLeadsResult = {
    totalFailed: failedLeads.length,
    retryable: 0,
    retried: 0,
    skipped: 0,
    skippedRows: [],
  };

  for (const lead of failedLeads) {
    const eligibility = evaluateWhatsAppRetry(lead);

    if (!eligibility.retryable) {
      summary.skipped++;
      summary.skippedRows.push({ leadId: lead.id, phone: lead.phone, reasons: eligibility.reasons });
      continue;
    }

    summary.retryable++;
    const picked = await pickWhatsAppAccount(lead.phone, org.id);
    if (!picked) {
      summary.retryable--;
      summary.skipped++;
      summary.skippedRows.push({ leadId: lead.id, phone: lead.phone, reasons: ["no eligible account"] });
      continue;
    }
    const queued = await queueWhatsAppMessage({
      accountId: picked.accountId,
      phone: lead.phone,
      displayName: lead.displayName,
      message: lead.message,
      organizationId: org.id,
      consentAt: new Date(),
      source: "bulk_retry_admin",
    });

    if (queued.queued) {
      summary.retried++;
    } else {
      summary.retryable--;
      summary.skipped++;
      summary.skippedRows.push({ leadId: lead.id, phone: lead.phone, reasons: [queued.reason] });
    }
  }

  console.log(
    `[bulk-retry] Failed: ${summary.totalFailed}, Retryable: ${summary.retryable}, Retried: ${summary.retried}, Skipped: ${summary.skipped}`,
  );

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
  return summary;
}

export async function resumeWhatsAppAction(formData: FormData) {
  const { org } = await requireOrgRole("ADMIN");
  const accountId = formString(formData, "accountId");
  if (!accountId) return;

  await db.whatsAppAccount.updateMany({
    where: { id: accountId, organizationId: org.id },
    data: {
      status: WhatsAppConnectionStatus.CONNECTING,
      autoReplyEnabled: true,
      consecutiveFailures: 0,
      lastError: null,
    },
  });

  revalidatePath("/admin/whatsapp");
}

export async function manualQueueWhatsAppForCallLeadAction(callLeadId: string) {
  const { org } = await requireOrgRole("ADMIN");

  const callLead = await db.callLead.findFirst({
    where: { id: callLeadId, organizationId: org.id },
    select: {
      id: true,
      phone: true,
      displayName: true,
      organizationId: true,
      sessions: {
        where: { deletedAt: null, isArchived: false },
        orderBy: { firstRingAt: "desc" },
        take: 1,
        select: { companyPhoneId: true },
      },
    },
  });

  if (!callLead || !callLead.phone) {
    return;
  }

  const companyPhoneId = callLead.sessions[0]?.companyPhoneId;
  const picked = companyPhoneId
    ? await pickWhatsAppAccountForCall(companyPhoneId, callLead.phone, org.id)
    : await pickWhatsAppAccount(callLead.phone, org.id);
  if (!picked) {
    console.warn(`[manualQueue] No eligible account for ${callLead.phone}.`);
    return;
  }

  await queueWhatsAppMessage({
    accountId: picked.accountId,
    phone: callLead.phone,
    displayName: callLead.displayName || "Caller",
    message: null,
    consentAt: new Date(),
    callLeadId: callLead.id,
    organizationId: callLead.organizationId,
    source: "manual_call_lead",
    routingReason: picked.reason,
    allowFollowUp: true,
  });

  revalidatePath("/admin/calls/leads");
  revalidatePath("/admin/whatsapp/leads");
}

export type BulkCleanupResult = {
  totalCleaned: number;
  failedCleaned: number;
  awaitingCleaned: number;
  keptSubmitted: number;
  keptReplied: number;
};

export async function bulkCleanupNonSubmittedLeadsAction(): Promise<BulkCleanupResult> {
  const { user: admin, org } = await requireOrgRole("ADMIN");
  const now = new Date();

  // Find all non-archived, non-deleted leads in this organization
  const allLeads = await db.whatsAppLead.findMany({
    where: { organizationId: org.id, deletedAt: null, isArchived: false },
    select: {
      id: true,
      phone: true,
      status: true,
      lastError: true,
      lastReplyAt: true,
      queueItems: {
        where: { deletedAt: null, isArchived: false },
        orderBy: [{ queuedAt: "desc" }, { createdAt: "desc" }],
        select: { status: true, lastError: true, queuedAt: true, sendAfterAt: true, updatedAt: true },
      },
      formSubmissions: {
        where: { deletedAt: null },
        select: { status: true },
      },
    },
  });

  // Classify each lead
  const FORM_SUBMITTED = "FORM_SUBMITTED";
  const ACTIVE_QUEUE = ["QUEUED", "SENDING"] as const;

  function hasSubmittedForm(lead: (typeof allLeads)[number]) {
    return lead.formSubmissions.some((s) => s.status === FORM_SUBMITTED);
  }
  function hasReply(lead: (typeof allLeads)[number]) {
    return lead.status === WhatsAppLeadStatus.REPLIED || Boolean(lead.lastReplyAt);
  }
  function hasFailedState(lead: (typeof allLeads)[number]) {
    if (hasCompletedWhatsAppDelivery(lead.queueItems.map((item) => item.status))) {
      return false;
    }
    return lead.status === WhatsAppLeadStatus.FAILED || lead.queueItems[0]?.status === "FAILED";
  }
  function hasActiveQueue(lead: (typeof allLeads)[number]) {
    return lead.queueItems.some((item) => ACTIVE_QUEUE.includes(item.status as (typeof ACTIVE_QUEUE)[number]));
  }
  function isAwaiting(lead: (typeof allLeads)[number]) {
    return !hasSubmittedForm(lead) &&
      !hasReply(lead) &&
      !hasFailedState(lead) &&
      !hasActiveQueue(lead) &&
      hasCompletedWhatsAppDelivery(lead.queueItems.map((item) => item.status));
  }

  const result: BulkCleanupResult = {
    totalCleaned: 0,
    failedCleaned: 0,
    awaitingCleaned: 0,
    keptSubmitted: 0,
    keptReplied: 0,
  };

  const toDelete: string[] = [];

  for (const lead of allLeads) {
    if (hasSubmittedForm(lead)) {
      result.keptSubmitted++;
      continue;
    }
    if (hasReply(lead)) {
      result.keptReplied++;
      continue;
    }
    if (hasFailedState(lead)) {
      result.failedCleaned++;
      toDelete.push(lead.id);
      continue;
    }
    if (isAwaiting(lead)) {
      result.awaitingCleaned++;
      toDelete.push(lead.id);
      continue;
    }
  }

  result.totalCleaned = toDelete.length;

  if (toDelete.length > 0) {
    // Batch soft-delete in a transaction
    await db.$transaction([
      db.whatsAppLead.updateMany({
        where: { id: { in: toDelete } },
        data: {
          status: WhatsAppLeadStatus.CANCELLED,
          isArchived: true,
          archivedAt: now,
          archivedBy: admin.id,
          deletedAt: now,
          deletedBy: admin.id,
        },
      }),
      db.whatsAppQueueItem.updateMany({
        where: { whatsappLeadId: { in: toDelete } },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          isArchived: true,
          archivedAt: now,
          archivedBy: admin.id,
          deletedAt: now,
          deletedBy: admin.id,
        },
      }),
      db.formSubmission.updateMany({
        where: { whatsappLeadId: { in: toDelete } },
        data: {
          isArchived: true,
          archivedAt: now,
          archivedBy: admin.id,
          deletedAt: now,
          deletedBy: admin.id,
        },
      }),
    ]);
  }

  console.log(
    `[bulk-cleanup] Cleaned ${result.totalCleaned} leads (${result.failedCleaned} failed, ${result.awaitingCleaned} awaiting). Kept ${result.keptSubmitted} submitted, ${result.keptReplied} replied.`,
  );

  revalidatePath("/admin/whatsapp");
  revalidatePath("/admin/whatsapp/leads");
  return result;
}

export async function sendCustomWhatsAppMessageAction(data: {
  phone: string;
  message: string;
  callLeadId?: string;
  displayName?: string;
}) {
  try {
    const { user, org } = await requireOrgUser();
    const phone = normalizePhone(data.phone);
    const message = data.message?.trim();

    if (!phone || !message) {
      return { error: "Valid phone number and message are required." };
    }

    let routedAccountId: string | null = null;
    let routingReason: string | undefined;

    if (data.callLeadId) {
      const latestSession = await db.callSession.findFirst({
        where: { leadId: data.callLeadId, organizationId: org.id, deletedAt: null, isArchived: false },
        orderBy: { firstRingAt: "desc" },
        select: { companyPhoneId: true },
      });
      if (latestSession?.companyPhoneId) {
        const picked = await pickWhatsAppAccountForCall(latestSession.companyPhoneId, phone, org.id);
        routedAccountId = picked?.accountId ?? null;
        routingReason = picked?.reason;
      }
    }

    if (!routedAccountId) {
      const picked = await pickWhatsAppAccount(phone, org.id);
      routedAccountId = picked?.accountId ?? null;
      routingReason = picked?.reason;
    }

    if (!routedAccountId) {
      const fallbackAccount =
        (await db.whatsAppAccount.findFirst({
          where: { organizationId: org.id, autoReplyEnabled: true, status: "CONNECTED" },
          orderBy: { lastAssignedAt: "asc" },
          select: { id: true },
        })) ||
        (await db.whatsAppAccount.findFirst({
          where: { organizationId: org.id },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        }));
      routedAccountId = fallbackAccount?.id ?? null;
    }

    if (!routedAccountId) {
      return { error: "No active WhatsApp sender account configured." };
    }

    const result = await queueWhatsAppMessage({
      accountId: routedAccountId,
      phone,
      displayName: data.displayName || "Customer",
      message,
      callLeadId: data.callLeadId,
      organizationId: org.id,
      source: `agent_${user.username}`,
      routingReason,
      allowFollowUp: true,
      allowAfterSubmit: true,
      urgent: true,
    });

    if (!result.queued) {
      return {
        error: `Message could not be queued (${result.reason?.replace(/_/g, " ") || "skipped"}).`,
      };
    }

    if (data.callLeadId) {
      await db.callActivity.create({
        data: {
          leadId: data.callLeadId,
          userId: user.id,
          actionType: "WHATSAPP_QUEUED",
          description: `Direct message queued by ${user.username}: "${message.slice(0, 100)}${message.length > 100 ? "..." : ""}"`,
        },
      });
    }

    revalidatePath("/admin/calls");
    revalidatePath("/admin/calls/leads");
    revalidatePath("/user/calls");

    return { success: true, queueItemId: result.queueItemId };
  } catch (error) {
    console.error("sendCustomWhatsAppMessageAction error:", error);
    return { error: error instanceof Error ? error.message : "Failed to queue WhatsApp message." };
  }
}

export async function triggerWhatsAppDripAction() {
  const { org } = await requireOrgRole("ADMIN");
  const { runWhatsAppDripReengagement } = await import("./whatsapp-drip");
  const result = await runWhatsAppDripReengagement(org.id);
  revalidatePath("/admin/whatsapp/leads");
  revalidatePath("/admin/calls");
  return result;
}

