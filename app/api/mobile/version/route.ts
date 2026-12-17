import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "4.5",
    versionCode: 20,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog:
      "Planle CRM v4.5: Fixed SIM/In CRM badge alignment in call cards and made the entire top dashboard scroll smoothly with the call list.",
    mandatory: false,
  });
}
