import { NextResponse } from "next/server";
import { requireOrgApiRole } from "@/app/lib/org-session";
import { generateDevicePairingCode } from "@/app/lib/call-tracker";

export async function POST() {
  try {
    const { org } = await requireOrgApiRole("ADMIN");
    const result = await generateDevicePairingCode(org.id);
    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    const status =
      error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    const message = error instanceof Error ? error.message : "Failed to generate pairing code";
    return NextResponse.json(
      {
        ok: false,
        error: message,
      },
      { status }
    );
  }
}
