import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.9",
    versionCode: 14,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v3.9: Removed hardcoded default company phone number so each device auto-detects its own SIM number.",
    mandatory: false,
  });
}
