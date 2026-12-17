import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "4.2",
    versionCode: 17,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v4.2: Added Boss Mode toggle — when ON, saved contacts are never sent to CRM and only unsaved numbers sync.",
    mandatory: false,
  });
}
