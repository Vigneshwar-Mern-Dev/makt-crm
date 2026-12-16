import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.7",
    versionCode: 12,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v3.7: Added a 4-second carrier teardown delay after cutting the incoming call so Vobiz AI outbound calls don't hit 'outbound · busy'.",
    mandatory: false,
  });
}
