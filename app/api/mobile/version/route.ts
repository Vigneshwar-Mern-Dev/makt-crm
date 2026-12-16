import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.5",
    versionCode: 10,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v3.5: Improved 'Swipe / Tap to AI Voice Agent' call popup with bright thumb + 1-tap button, main-screen overlay permission prompt & Test Popup button.",
    mandatory: false,
  });
}
