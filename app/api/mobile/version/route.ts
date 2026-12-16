import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.8",
    versionCode: 13,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v3.8: Wait 20 seconds after cutting the incoming call before Vobiz AI Voice Agent calls the customer back.",
    mandatory: false,
  });
}
