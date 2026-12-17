import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "4.3",
    versionCode: 18,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v4.3: Full dark SaaS UI redesign, new Planle CRM app icon, and Boss Mode unsaved-only sync toggle.",
    mandatory: false,
  });
}
