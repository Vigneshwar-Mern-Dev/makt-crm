import { NextRequest, NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { validateBridgeRequest } from "@/app/lib/whatsapp-security";

export const dynamic = "force-dynamic";

const WHATSAPP_OFFLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes
const PHONE_OFFLINE_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

type HealthAlert = {
  type: "WHATSAPP_OFFLINE" | "PHONE_OFFLINE";
  id: string;
  label: string;
  detail: string;
};

/**
 * Checks WhatsApp account connection status and Android Call Tracker heartbeats.
 * Optionally POSTs offline alerts to HEALTH_ALERT_WEBHOOK_URL if configured.
 */
export async function POST(req: NextRequest) {
  const auth = validateBridgeRequest(req);
  if (!auth.authorized && auth.response) {
    return auth.response;
  }

  const now = new Date();
  const waCutoff = new Date(now.getTime() - WHATSAPP_OFFLINE_THRESHOLD_MS);
  const phoneCutoff = new Date(now.getTime() - PHONE_OFFLINE_THRESHOLD_MS);

  const [waAccounts, phones] = await Promise.all([
    db.whatsAppAccount.findMany({
      where: { status: { not: "PAUSED" } },
      select: {
        id: true,
        label: true,
        status: true,
        lastConnectedAt: true,
        lastError: true,
      },
    }),
    db.companyPhone.findMany({
      where: { isActive: true },
      select: {
        id: true,
        label: true,
        phoneNumber: true,
        lastSeenAt: true,
      },
    }),
  ]);

  const alerts: HealthAlert[] = [];

  for (const account of waAccounts) {
    const isOfflineStatus =
      account.status === "DISCONNECTED" ||
      account.status === "ERROR" ||
      account.status === "QR_REQUIRED";
    const stale = !account.lastConnectedAt || account.lastConnectedAt < waCutoff;

    if (isOfflineStatus && stale) {
      alerts.push({
        type: "WHATSAPP_OFFLINE",
        id: account.id,
        label: account.label,
        detail: `Status ${account.status}${account.lastError ? ` (${account.lastError})` : ""}`,
      });
    }
  }

  for (const phone of phones) {
    if (!phone.lastSeenAt || phone.lastSeenAt < phoneCutoff) {
      alerts.push({
        type: "PHONE_OFFLINE",
        id: phone.id,
        label: `${phone.label} (${phone.phoneNumber})`,
        detail: phone.lastSeenAt
          ? `Last seen at ${phone.lastSeenAt.toISOString()}`
          : "Never sent a heartbeat",
      });
    }
  }

  let webhookSent = false;
  const webhookUrl = process.env.HEALTH_ALERT_WEBHOOK_URL?.trim();
  if (alerts.length > 0 && webhookUrl) {
    try {
      const resp = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "makt-crm-health-monitor",
          checkedAt: now.toISOString(),
          alertCount: alerts.length,
          alerts,
        }),
      });
      webhookSent = resp.ok;
    } catch (err) {
      console.error("[health-monitor] Failed to send webhook alert:", err);
    }
  }

  return NextResponse.json({
    ok: true,
    checkedAt: now.toISOString(),
    healthy: alerts.length === 0,
    webhookSent,
    alerts,
  });
}
