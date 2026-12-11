import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.3",
    versionCode: 8,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog: "Planle CRM v3.3: Safe release build (disabled aggressive R8 shrinking to fix launch crashes) + V1/V2/V3 APK signing.",
    mandatory: false,
  });
}
