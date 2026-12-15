import { NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { WhatsAppLeadStatus } from "@/app/lib/prisma-enums";
import { validateBody } from "@/app/lib/validators/validate";
import { whatsappInboxPayloadSchema } from "@/app/lib/validators/whatsapp";
import { processInboundBotReply } from "@/app/lib/whatsapp-bot";
import {
  sanitizeIncomingWhatsAppMessage,
  validateBridgeRequest,
} from "@/app/lib/whatsapp-security";

export async function POST(request: Request) {
  const auth = validateBridgeRequest(request);
  if (!auth.authorized) {
    return auth.response!;
  }

  const validation = await validateBody(request, whatsappInboxPayloadSchema);
  if (!validation.success) {
    return validation.response;
  }

  const payload = validation.data;
  const phone = payload.phone;
  const message = sanitizeIncomingWhatsAppMessage(payload.message, 1000);
  const receivedAt = payload.receivedAt ?? new Date();
  const snippet = message.slice(0, 200) || "(no text)";

  const account =
    (payload.accountId
      ? await db.whatsAppAccount.findUnique({
          where: { id: payload.accountId },
          select: { id: true },
        })
      : null) ||
    (await db.whatsAppAccount.findFirst({
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }));
  const callLead = await db.callLead.upsert({
    where: { phone },
    update: { lastContactedAt: receivedAt },
    create: {
      phone,
      displayName: `Caller ${phone.slice(-4)}`,
      lastContactedAt: receivedAt,
    },
    select: { id: true, displayName: true, localContactName: true },
  });

  const isPersonalContact = (() => {
    if (callLead.localContactName?.trim()) return true;
    const raw = (callLead.displayName || "").trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const isGeneric =
      lower === "caller" ||
      lower.startsWith("caller ") ||
      lower === "lead" ||
      lower.startsWith("lead ") ||
      lower.startsWith("unknown") ||
      /^[+\d\s\-()]+$/.test(raw);
    return !isGeneric;
  })();

  const lead = await db.whatsAppLead.findFirst({
    where: { phone, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      status: true,
      accountId: true,
      displayName: true,
      lastSentAt: true,
      queueItems: {
        where: { deletedAt: null },
        take: 1,
        select: { id: true },
      },
    },
  });

  if (!lead) {
    if (isPersonalContact) {
      console.log(`[whatsapp-inbox] Skipping bot & lead creation for saved personal contact "${callLead.displayName}" (${phone}).`);
      return NextResponse.json({ ok: true, action: "ignored_personal_contact" });
    }

    const created = await db.whatsAppLead.create({
      data: {
        accountId: account?.id ?? null,
        preferredAccountId: account?.id ?? null,
        phone,
        displayName: `Caller ${phone.slice(-4)}`,
        status: WhatsAppLeadStatus.REPLIED,
        lastReplyAt: receivedAt,
        lastReplySnippet: snippet,
      },
      select: { id: true },
    });

    await db.callActivity.create({
      data: {
        leadId: callLead.id,
        actionType: "NOTE_ADDED",
        description: `Inbound WhatsApp reply: ${snippet}`,
        metadata: { whatsappLeadId: created.id, receivedAt },
      },
    });

    // Also run keyword / language-selection bot for first-time inbound messages
    const botResult = await processInboundBotReply({
      phone,
      message,
      callLeadId: callLead.id,
      accountId: account?.id,
      displayName: callLead.displayName,
    }).catch(() => null);

    return NextResponse.json({
      ok: true,
      action: "created_from_unknown",
      leadId: created.id,
      botHandled: botResult?.handled ?? false,
    });
  }

  if (lead.status === WhatsAppLeadStatus.DO_NOT_CONTACT) {
    return NextResponse.json({ ok: true, action: "ignored_dnc" });
  }

  await db.$transaction([
    db.whatsAppLead.update({
      where: { id: lead.id },
      data: {
        status:
          lead.status === WhatsAppLeadStatus.FORM_SUBMITTED
            ? WhatsAppLeadStatus.FORM_SUBMITTED
            : WhatsAppLeadStatus.REPLIED,
        lastReplyAt: receivedAt,
        lastReplySnippet: snippet,
        lastError: null,
      },
    }),
    db.callActivity.create({
      data: {
        leadId: callLead.id,
        actionType: "NOTE_ADDED",
        description: `Inbound WhatsApp reply: ${snippet}`,
        metadata: { whatsappLeadId: lead.id, receivedAt },
      },
    }),
  ]);

  console.log(`[whatsapp-inbox] Tracked reply for lead ${lead.id} (${phone}).`);

  // Evaluate interactive bot keywords:
  // If we already sent this contact a WhatsApp campaign/welcome message (e.g. Manual Add or Send WA),
  // ALWAYS process their 1-5 / FAQ replies even if their CallLead has a real name.
  const hasOutboundCampaign = Boolean(lead.lastSentAt || lead.queueItems.length > 0);
  let botResult = null;
  if (isPersonalContact && !hasOutboundCampaign) {
    console.log(`[whatsapp-inbox] Skipping bot auto-reply for saved personal contact "${callLead.displayName}" (${phone}).`);
  } else {
    try {
      botResult = await processInboundBotReply({
        phone,
        message,
        callLeadId: callLead.id,
        accountId: account?.id ?? lead?.accountId,
        displayName: callLead.displayName,
      });
    } catch (botErr) {
      console.error("[whatsapp-inbox] Bot processing error:", botErr);
    }
  }

  return NextResponse.json({
    ok: true,
    action: "marked_replied",
    leadId: lead.id,
    bot: botResult,
  });
}
