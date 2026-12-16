import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.4",
    versionCode: 9,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v3.4: Incoming Call 'Swipe to AI Voice Agent' floating popup (Vobiz callback handoff) + 'Ignore Saved Contacts (Mom/Dad)' toggle.",
    mandatory: false,
  });
}
