import "server-only";

import { db } from "./db";
import { queueWhatsAppMessage } from "./whatsapp-lifecycle";
import { pickWhatsAppAccount, pickWhatsAppAccountForCall } from "./whatsapp-account-picker";

const ANSWERED_TEMPLATE = `{Welcome|Hello}! 🙏 *Welcome to ATM Franchise*

{Thank you for calling us|Thank you for your call} {{name}}!

Please *reply 1–5* to get the Intro Video & details in your language:
1️⃣ Tamil (தமிழ்)
2️⃣ English
3️⃣ Hindi (हिंदी)
4️⃣ Kannada (ಕನ್ನಡ)
5️⃣ Telugu (తెలుగు)

Or *tap directly to open the form* 👉 {{formLink}}`;

const MISSED_TEMPLATE = `{Welcome|Hello}! 🙏 *Welcome to ATM Franchise*

{Sorry we missed your call|We missed your call} {{name}}!

Please *reply 1–5* to get the Intro Video & details in your language:
1️⃣ Tamil (தமிழ்)
2️⃣ English
3️⃣ Hindi (हिंदी)
4️⃣ Kannada (ಕನ್ನಡ)
5️⃣ Telugu (తెలుగు)

Or *tap directly to open the form* 👉 {{formLink}}`;

export async function autoQueueWhatsAppForCaller(
  callerPhone: string,
  displayName: string,
  callState: "ANSWERED" | "MISSED",
  callLeadId?: string,
  companyPhoneId?: string,
  organizationId?: string,
  options?: { skipSavedContactCheck?: boolean },
): Promise<void> {
  try {
    const digitsOnly = String(callerPhone || "").replace(/\D/g, "");
    if (digitsOnly.length < 10 || digitsOnly.length > 13) {
      console.log(
        `[whatsapp-auto-queue] Skipping invalid/non-phone number ${callerPhone} (${digitsOnly.length} digits).`,
      );
      return;
    }

    // Auto-skip saved phone contacts (e.g. family/personal numbers like "Mumy") for call-tracker calls.
    // Manual lead additions and admin "Send WA" actions bypass this check.
    if (!options?.skipSavedContactCheck) {
      const rawName = String(displayName || "").trim();
      const lowerName = rawName.toLowerCase();
      const isUnsavedCaller =
        !rawName ||
        lowerName === "caller" ||
        lowerName.startsWith("caller ") ||
        lowerName === "lead" ||
        lowerName.startsWith("lead ") ||
        lowerName.startsWith("unknown") ||
        /^[+\d\s\-()]+$/.test(rawName);
      if (!isUnsavedCaller) {
        console.log(
          `[whatsapp-auto-queue] Skipping saved contact "${rawName}" (${callerPhone}).`,
        );
        return;
      }
    }

    const picked = companyPhoneId
      ? await pickWhatsAppAccountForCall(companyPhoneId, callerPhone, organizationId)
      : await pickWhatsAppAccount(callerPhone, organizationId);

    if (!picked) {
      console.log(
        "[whatsapp-auto-queue] No enabled account for " + callerPhone +
          (companyPhoneId ? ". Map the company phone or enable auto-reply." : ". No available WhatsApp accounts."),
      );
      return;
    }

    // Fetch account-level settings for cooldown check
    const account = await db.whatsAppAccount.findUnique({
      where: { id: picked.accountId },
      select: {
        id: true,
        autoReplyEnabled: true,
        contactCooldownDays: true,
      },
    });

    if (!account?.autoReplyEnabled) {
      return;
    }

    const existing = await db.whatsAppLead.findFirst({
      where: { phone: callerPhone, deletedAt: null },
      select: { id: true, status: true, lastSentAt: true, lastReplyAt: true },
    });

    if (existing?.status === "DO_NOT_CONTACT") {
      console.log(`[whatsapp-auto-queue] Skipping ${callerPhone}: DO_NOT_CONTACT.`);
      return;
    }

    if (existing?.status === "SENT" || existing?.status === "REPLIED") {
      const lastContactDate = existing.lastReplyAt ?? existing.lastSentAt;

      if (lastContactDate && account.contactCooldownDays > 0) {
        const cooldownMs = account.contactCooldownDays * 24 * 60 * 60 * 1000;
        const timeSinceContact = Date.now() - lastContactDate.getTime();

        if (timeSinceContact < cooldownMs) {
          const hoursLeft = Math.ceil((cooldownMs - timeSinceContact) / (60 * 60 * 1000));
          console.log(
            `[whatsapp-auto-queue] Skipping ${callerPhone}: cooldown active, ${hoursLeft}h remaining.`,
          );
          return;
        }
      }
    }

    const selectedMessage = callState === "ANSWERED" ? ANSWERED_TEMPLATE : MISSED_TEMPLATE;
    const result = await queueWhatsAppMessage({
      accountId: account.id,
      phone: callerPhone,
      displayName,
      message: selectedMessage,
      consentAt: new Date(),
      callLeadId,
      organizationId,
      source: `auto_${callState.toLowerCase()}`,
      routingReason: picked.reason,
      routingWarning: picked.warning,
    });

    if (result.queued) {
      console.log(
        "[whatsapp-auto-queue] Queued WhatsApp for " + callerPhone +
          " (account=" + account.id + ", callLead=" + (callLeadId ?? "none") +
          ", queueItem=" + result.queueItemId + ", deferred=" + Boolean(picked.deferred) + ").",
      );
    } else {
      console.log(
        `[whatsapp-auto-queue] Skipped duplicate for ${callerPhone}: ${result.reason} (callLead=${callLeadId ?? "none"}).`,
      );
      if (callLeadId) {
        await db.callActivity.create({
          data: {
            leadId: callLeadId,
            actionType: "NOTE_ADDED",
            description: `[Duplicate WhatsApp Skipped] Automatic message to ${callerPhone} was suppressed (${result.reason.replace(/_/g, " ")}).`,
            metadata: {
              phone: callerPhone,
              reason: result.reason,
            },
          },
        }).catch(() => {});
      }
    }
  } catch (error) {
    console.error("[whatsapp-auto-queue] Failed to queue WhatsApp message:", error);
  }
}
