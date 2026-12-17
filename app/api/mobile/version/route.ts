import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "4.0",
    versionCode: 15,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v4.0: Removed hardcoded registration secret for multi-tenant security — new devices pair via 6-digit CRM Pairing Code.",
    mandatory: false,
  });
}
