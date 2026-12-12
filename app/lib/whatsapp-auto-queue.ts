import "server-only";

import { db } from "./db";
import { queueWhatsAppMessage } from "./whatsapp-lifecycle";
import { pickWhatsAppAccount, pickWhatsAppAccountForCall } from "./whatsapp-account-picker";

const ANSWERED_TEMPLATE = `{Hi|Hello|வணக்கம்} {{name}}! 🙏

{Thank you for speaking with *MAKT Solutions Pvt Ltd* about the *EPS ATM Franchise*.|MAKT Solutions Pvt Ltd-ஐ தொடர்பு கொண்டு *EPS ATM Franchise* பற்றி பேசியதற்கு நன்றி.}

{We have attached our *Brochure (PDF)* and *Intro Video* with full details below:|முழு விவரங்களுடன் கூடிய *Brochure (PDF)* மற்றும் *Intro Video* கீழே இணைக்கப்பட்டுள்ளது:} 📎
• *Plan A (Full Shop):* ₹1,65,000
• *Plan B (Shop in Shop):* ₹1,15,000
• *Website:* https://ownatm.in

{To check location eligibility & book a callback (takes 30 seconds), please submit your details here:|உங்கள் இடத்தின் தகுதியை சரிபார்க்க கீழே உள்ள பாதுகாப்பான லிங்கில் விவரங்களை பதிவு செய்யுங்கள்:}
{{formLink}}

✅ *Support:* 9585888319 / 8883335553
📞 {Reply *TALK* for a callback or *OFFICE* for our location.|உதவிக்கு *TALK* அல்லது முகவரிக்கு *OFFICE* என reply செய்யவும்.}

_Reply STOP anytime to opt out._`;

const MISSED_TEMPLATE = `{Hi|Hello|வணக்கம்} {{name}}! 🙏

{Sorry we missed your call at *MAKT Solutions Pvt Ltd*!|MAKT Solutions Pvt Ltd-ல் உங்கள் அழைப்பை எடுக்க முடியாததற்கு மன்னிக்கவும்!}

{We have attached our *EPS ATM Franchise Brochure (PDF)* and *Intro Video* with full details below:|முழு விவரங்களுடன் கூடிய *EPS ATM Franchise Brochure (PDF)* மற்றும் *Intro Video* கீழே இணைக்கப்பட்டுள்ளது:} 📎
• *Plan A (Full Shop):* ₹1,65,000
• *Plan B (Shop in Shop):* ₹1,15,000
• *Website:* https://ownatm.in

{Please share your city & space details here so our team can call you back with availability:|எங்கள் குழு உங்களை விரைவில் தொடர்பு கொள்ள கீழே உள்ள லிங்கில் உங்கள் விவரங்களை பதிவு செய்யவும்:}
{{formLink}}

✅ *Support:* 9585888319 / 8883335553
📞 {Reply *TALK* for an urgent callback or *OFFICE* for our location.|உடனடி அழைப்புக்கு *TALK* அல்லது முகவரிக்கு *OFFICE* என reply செய்யவும்.}

_Reply STOP anytime to opt out._`;

export async function autoQueueWhatsAppForCaller(
  callerPhone: string,
  displayName: string,
  callState: "ANSWERED" | "MISSED",
  callLeadId?: string,
  companyPhoneId?: string,
  organizationId?: string,
): Promise<void> {
  try {
    const digitsOnly = String(callerPhone || "").replace(/\D/g, "");
    if (digitsOnly.length < 10 || digitsOnly.length > 13) {
      console.log(
        `[whatsapp-auto-queue] Skipping invalid/non-phone number ${callerPhone} (${digitsOnly.length} digits).`,
      );
      return;
    }

    const picked = companyPhoneId
      ? await pickWhatsAppAccountForCall(companyPhoneId, callerPhone)
      : await pickWhatsAppAccount(callerPhone);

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
