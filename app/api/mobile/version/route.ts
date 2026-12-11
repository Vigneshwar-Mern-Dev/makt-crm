import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    latestVersion: "3.1",
    versionCode: 6,
    downloadUrl: "https://crm.planle.com/downloads/makt-tracker.apk",
    changelog: "Planle CRM v3.1: Android 15 dataSync 6-hour timeout fix with automatic JobScheduler handoff, plus improved background sync reliability.",
    mandatory: false,
  });
}
