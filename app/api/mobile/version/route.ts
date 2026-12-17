import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "4.1",
    versionCode: 16,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v4.1: Wait 30 seconds after cutting the incoming call before Vobiz AI Voice Agent calls the customer back.",
    mandatory: false,
  });
}
