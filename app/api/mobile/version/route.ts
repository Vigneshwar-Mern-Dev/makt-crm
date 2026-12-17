import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "4.4",
    versionCode: 19,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v4.4: Added Unsaved & Missed filter chips, SIM badges + SIM filtering, number blocklist (Never Sync), live CRM tag sync, 1-tap WhatsApp templates, and responsive UI polish.",
    mandatory: false,
  });
}
