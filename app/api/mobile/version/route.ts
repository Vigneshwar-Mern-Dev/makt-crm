import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.2",
    versionCode: 7,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog: "Planle CRM v3.2: Post-call 1-tap Quick Tag & Note notification (Interested, Callback, Rental, Own, Not Interested, Wrong #) synced directly to CRM.",
    mandatory: false,
  });
}
