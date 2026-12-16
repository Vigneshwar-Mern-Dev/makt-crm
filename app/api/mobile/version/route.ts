import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.6",
    versionCode: 11,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v3.6: Added main-screen 'Allow Call Control' permission prompt & call-cut retry so swiping to AI Voice Agent cleanly ends the incoming ringing call.",
    mandatory: false,
  });
}
