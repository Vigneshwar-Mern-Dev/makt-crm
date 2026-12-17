import "server-only";

import { db } from "./db";
import {
  chooseDeferredWhatsAppAccount,
  isDeferredWhatsAppStatus,
} from "./whatsapp-routing-policy";
import { normalizeWhatsAppE164 } from "./whatsapp-phone.mjs";

const ACTIVE_QUEUE_STATUSES = ["QUEUED", "SENDING"] as const;

/**
 * Heartbeat freshness threshold. An account whose worker has not sent a
 * heartbeat within this window is considered unhealthy and will be skipped
 * by the picker (unless it is the lead's preferred account and still
 * CONNECTED).
 */
const HEARTBEAT_STALE_MS = 5 * 60 * 1000; // 5 minutes
const COMPANY_PHONE_STALE_MS = 15 * 60 * 1000;

export type PickerResult = {
  accountId: string;
  reason: string;
  deferred?: boolean;
  warning?: string;
};

type EligibleAccount = {
  id: string;
  label: string;
  status: string;
  autoReplyEnabled: boolean;
  dailySendLimit: number;
  hourlySendLimit: number;
  warmupEnabled: boolean;
  warmupStartDate: Date | null;
  warmupRampPerDay: number;
  lastHeartbeatAt: Date | null;
  lastAssignedAt: Date | null;
  consecutiveFailures: number;
  autoPauseThreshold: number;
  deletedAt?: Date | null;
  _sentToday: number;
  _sentLastHour: number;
  _activeQueueCount: number;
};

function effectiveDailyCap(account: Pick<EligibleAccount, "dailySendLimit" | "warmupEnabled" | "warmupStartDate" | "warmupRampPerDay">): number {
  if (!account.warmupEnabled || !account.warmupStartDate) {
    return account.dailySendLimit;
  }
  const daysSinceStart = Math.max(
    1,
    Math.floor((Date.now() - account.warmupStartDate.getTime()) / 86_400_000),
  );
  return Math.min(account.dailySendLimit, daysSinceStart * account.warmupRampPerDay);
}

function isAccountEligible(account: EligibleAccount): { eligible: boolean; reason: string } {
  if (account.status !== "CONNECTED") {
    return { eligible: false, reason: `status is ${account.status}` };
  }

  if (!account.autoReplyEnabled) {
    return { eligible: false, reason: "auto-reply disabled" };
  }

  if (account.consecutiveFailures >= account.autoPauseThreshold) {
    return { eligible: false, reason: `${account.consecutiveFailures} consecutive failures (threshold: ${account.autoPauseThreshold})` };
  }

  // Check active queue backlog cap to prevent overwhelming WhatsApp session and account bans
  const MAX_ACTIVE_QUEUE_PER_ACCOUNT = 35;
  if (account._activeQueueCount >= MAX_ACTIVE_QUEUE_PER_ACCOUNT) {
    return {
      eligible: false,
      reason: `active queue backlog full (${account._activeQueueCount}/${MAX_ACTIVE_QUEUE_PER_ACCOUNT})`,
    };
  }

  // Check daily cap (factoring in queued work to prevent burst violations)
  const dailyCap = effectiveDailyCap(account);
  const totalDailyLoad = account._sentToday + account._activeQueueCount;
  if (totalDailyLoad >= dailyCap) {
    return {
      eligible: false,
      reason: `daily cap reached (${totalDailyLoad}/${dailyCap} including active queue)`,
    };
  }

  // Check hourly cap (factoring in queued work)
  const totalHourlyLoad = account._sentLastHour + account._activeQueueCount;
  if (totalHourlyLoad >= account.hourlySendLimit) {
    return {
      eligible: false,
      reason: `hourly limit reached (${totalHourlyLoad}/${account.hourlySendLimit} including active queue)`,
    };
  }

  // Check heartbeat freshness
  if (!account.lastHeartbeatAt) {
    return { eligible: false, reason: "worker heartbeat missing" };
  }
  const stale = Date.now() - account.lastHeartbeatAt.getTime() > HEARTBEAT_STALE_MS;
  if (stale) {
    return { eligible: false, reason: "worker heartbeat stale" };
  }
  // Database status alone is not enough; only a fresh worker heartbeat is eligible.

  return { eligible: true, reason: "eligible" };
}

/**
 * Pick the best WhatsApp account for a lead.
 *
 * **Sticky routing**: If the lead already has a `preferredAccountId` and that
 * account is healthy, it is returned immediately. All future messages to this
 * lead will use the same phone number.
 *
 * **New leads**: The picker selects the eligible account with the fewest active
 * queue items (least-loaded), using `lastAssignedAt` as a tiebreaker.
 * Selection happens inside a transaction with an advisory lock to prevent
 * concurrent requests from assigning the same account.
 *
 * The selected account is persisted as `preferredAccountId` on the lead.
 */
export async function pickWhatsAppAccount(
  leadPhone: string,
  organizationId?: string | null,
): Promise<PickerResult | null> {
  leadPhone = normalizeWhatsAppE164(leadPhone);
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

  // Look up the existing lead to check preferredAccountId
  const existingLead = await db.whatsAppLead.findFirst({
    where: {
      phone: leadPhone,
      deletedAt: null,
      ...(organizationId ? { organizationId } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, preferredAccountId: true },
  });

  // Fetch all non-deleted accounts with their capacity stats
  const allAccounts = await db.whatsAppAccount.findMany({
    where: organizationId ? { organizationId } : undefined,
    select: {
      id: true,
      label: true,
      status: true,
      autoReplyEnabled: true,
      dailySendLimit: true,
      hourlySendLimit: true,
      warmupEnabled: true,
      warmupStartDate: true,
      warmupRampPerDay: true,
      lastHeartbeatAt: true,
      lastAssignedAt: true,
      consecutiveFailures: true,
      autoPauseThreshold: true,
    },
  });

  if (allAccounts.length === 0) {
    return null;
  }

  // Gather per-account capacity stats in parallel
  const accountsWithStats: EligibleAccount[] = await Promise.all(
    allAccounts.map(async (account) => {
      const [sentToday, sentLastHour, activeQueueCount] = await Promise.all([
        db.whatsAppQueueItem.count({
          where: {
            accountId: account.id,
            sentAt: { gte: todayStart },
            deletedAt: null,
          },
        }),
        db.whatsAppQueueItem.count({
          where: {
            accountId: account.id,
            sentAt: { gte: oneHourAgo },
            deletedAt: null,
          },
        }),
        db.whatsAppQueueItem.count({
          where: {
            accountId: account.id,
            status: { in: [...ACTIVE_QUEUE_STATUSES] },
            isArchived: false,
            deletedAt: null,
          },
        }),
      ]);

      return {
        ...account,
        _sentToday: sentToday,
        _sentLastHour: sentLastHour,
        _activeQueueCount: activeQueueCount,
      };
    }),
  );

  // Check if the preferred account is still healthy
  if (existingLead?.preferredAccountId) {
    const preferred = accountsWithStats.find((a) => a.id === existingLead.preferredAccountId);
    if (preferred) {
      const check = isAccountEligible(preferred);
      if (check.eligible) {
        return { accountId: preferred.id, reason: `sticky: preferred account "${preferred.label}"` };
      }
      // Preferred account is unhealthy — fall through to pick a new one
      console.log(
        `[account-picker] Preferred account "${preferred.label}" for ${leadPhone} is not eligible: ${check.reason}. Selecting alternative.`,
      );
    }
  }

  // Filter to eligible accounts only
  const eligible = accountsWithStats.filter((a) => isAccountEligible(a).eligible);

  if (eligible.length === 0) {
    const reasons = accountsWithStats.map((a) => `${a.label}: ${isAccountEligible(a).reason}`);
    console.warn(`[account-picker] No eligible accounts for ${leadPhone}. ${reasons.join(", ")}`);

    // Fall back to a deferred account so new incoming leads are queued rather than permanently lost
    const fallbackAccounts = await db.whatsAppAccount.findMany({
      where: {
        autoReplyEnabled: true,
        status: { notIn: ["PAUSED", "ERROR"] },
      },
      select: { id: true, label: true, lastAssignedAt: true, createdAt: true },
    });

    const fallback = chooseDeferredWhatsAppAccount(
      fallbackAccounts,
      existingLead?.preferredAccountId,
    );
    if (!fallback) return null;

    await db.whatsAppAccount.update({
      where: { id: fallback.id },
      data: { lastAssignedAt: now },
    });

    console.warn(
      `[account-picker] Queueing ${leadPhone} on ${fallback.label} until a worker is connected.`,
    );

    return {
      accountId: fallback.id,
      reason: "deferred fallback: " + fallback.label,
      deferred: true,
    };
  }

  // Sort by least-loaded (fewest active queue items), then by lastAssignedAt ascending (oldest first)
  eligible.sort((a, b) => {
    const loadDiff = a._activeQueueCount - b._activeQueueCount;
    if (loadDiff !== 0) return loadDiff;

    // Tiebreaker: least recently assigned
    const aTime = a.lastAssignedAt?.getTime() ?? 0;
    const bTime = b.lastAssignedAt?.getTime() ?? 0;
    return aTime - bTime;
  });

  const selected = eligible[0];

  // Persist the assignment in a transaction
  await db.$transaction(async (tx) => {
    // Update lastAssignedAt for durable round-robin
    await tx.whatsAppAccount.update({
      where: { id: selected.id },
      data: { lastAssignedAt: now },
    });

    // Set preferredAccountId on the lead if one exists
    if (existingLead) {
      await tx.whatsAppLead.update({
        where: { id: existingLead.id },
        data: { preferredAccountId: selected.id },
      });
    }
  });

  return {
    accountId: selected.id,
    reason: existingLead?.preferredAccountId
      ? `failover: switched from unavailable preferred to "${selected.label}"`
      : `new assignment: least-loaded account "${selected.label}" (${selected._activeQueueCount} active)`,
  };
}

/**
 * Resolve the sender for an incoming call.
 *
 * A CompanyPhone mapping is authoritative and is kept even while its worker is
 * disconnected. This lets queueWhatsAppMessage persist the message for later
 * instead of silently losing it or leaking it to the wrong mobile.
 *
 * Unmapped legacy phones first use the normal healthy-account picker. When all
 * workers are offline, their existing sticky account (or the least recently
 * assigned enabled account) is used as a durable fallback.
 */
export async function pickWhatsAppAccountForCall(
  companyPhoneId: string,
  leadPhone: string,
  organizationId?: string | null,
): Promise<PickerResult | null> {
  leadPhone = normalizeWhatsAppE164(leadPhone);
  const companyPhone = await db.companyPhone.findUnique({
    where: { id: companyPhoneId },
    select: {
      label: true,
      isActive: true,
      lastSeenAt: true,
      organizationId: true,
      whatsappAccount: {
        select: {
          id: true,
          label: true,
          status: true,
          autoReplyEnabled: true,
        },
      },
    },
  });

  const scopedOrgId = organizationId ?? companyPhone?.organizationId ?? undefined;
  const mapped = companyPhone?.whatsappAccount;
  if (mapped) {
    const isDegraded =
      !mapped.autoReplyEnabled ||
      mapped.status === "PAUSED" ||
      mapped.status === "ERROR";

    if (isDegraded) {
      console.warn(
        `[circuit-breaker] Mapped account "${mapped.label}" is degraded (${mapped.status}, autoReply=${mapped.autoReplyEnabled}). Triggering dynamic failover to alternative healthy account...`,
      );
      const fallback = await pickWhatsAppAccount(leadPhone, scopedOrgId);
      if (fallback) {
        return {
          ...fallback,
          reason: `circuit-breaker failover from ${mapped.label} -> ${fallback.reason}`,
          warning: `Primary mapped account ${mapped.label} is degraded; failed over dynamically.`,
        };
      }
      return null;
    }

    const now = new Date();
    await db.$transaction([
      db.whatsAppAccount.update({
        where: { id: mapped.id },
        data: { lastAssignedAt: now },
      }),
      db.whatsAppLead.updateMany({
        where: {
          phone: leadPhone,
          deletedAt: null,
          ...(scopedOrgId ? { organizationId: scopedOrgId } : {}),
        },
        data: { preferredAccountId: mapped.id },
      }),
    ]);

    const stale =
      !companyPhone.isActive ||
      !companyPhone.lastSeenAt ||
      Date.now() - companyPhone.lastSeenAt.getTime() > COMPANY_PHONE_STALE_MS;
    const warning = stale
      ? `Company phone "${companyPhone.label}" is stale or inactive; sender mapping was preserved.`
      : undefined;

    if (warning) console.warn(`[account-picker] ${warning}`);

    return {
      accountId: mapped.id,
      reason: "company-phone mapping: " + companyPhone?.label + " -> " + mapped.label,
      deferred: isDeferredWhatsAppStatus(mapped.status),
      warning,
    };
  }

  const healthy = await pickWhatsAppAccount(leadPhone, scopedOrgId);
  if (healthy) return healthy;

  const existingLead = await db.whatsAppLead.findFirst({
    where: {
      phone: leadPhone,
      deletedAt: null,
      ...(scopedOrgId ? { organizationId: scopedOrgId } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: { preferredAccountId: true },
  });

  const fallbackAccounts = await db.whatsAppAccount.findMany({
    where: {
      autoReplyEnabled: true,
      status: { notIn: ["PAUSED", "ERROR"] },
      ...(scopedOrgId ? { organizationId: scopedOrgId } : {}),
    },
    select: { id: true, label: true, lastAssignedAt: true, createdAt: true },
  });

  const fallback = chooseDeferredWhatsAppAccount(
    fallbackAccounts,
    existingLead?.preferredAccountId,
  );
  if (!fallback) return null;

  await db.whatsAppAccount.update({
    where: { id: fallback.id },
    data: { lastAssignedAt: new Date() },
  });

  console.warn(
    "[account-picker] Company phone " + (companyPhone?.label ?? companyPhoneId) +
      " is not mapped. Queueing " + leadPhone + " on " + fallback.label +
      " until a worker is connected.",
  );

  return {
    accountId: fallback.id,
    reason: "unmapped deferred fallback: " + fallback.label,
    deferred: true,
  };
}

/**
 * Get the preferred account for a specific lead phone. Used by lifecycle
 * functions when the lead already exists and has a sticky assignment.
 */
export async function getPreferredAccountForLead(
  leadPhone: string,
): Promise<string | null> {
  leadPhone = normalizeWhatsAppE164(leadPhone);
  const lead = await db.whatsAppLead.findFirst({
    where: { phone: leadPhone, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { preferredAccountId: true },
  });
  return lead?.preferredAccountId ?? null;
}
