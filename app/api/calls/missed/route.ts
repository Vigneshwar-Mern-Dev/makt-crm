import { NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { expireStaleRingingCalls } from "@/app/lib/call-session-maintenance";
import { requireOrgApiRole } from "@/app/lib/org-session";

export async function GET() {
  const { org } = await requireOrgApiRole("ADMIN");
  await expireStaleRingingCalls();

  const calls = await db.callSession.findMany({
    where: {
      organizationId: org.id,
      status: "MISSED",
      deletedAt: null,
      isArchived: false,
      lead: { is: { deletedAt: null, isArchived: false } },
    },
    include: {
      companyPhone: {
        select: { id: true, phoneNumber: true, label: true },
      },
      lead: {
        select: {
          id: true,
          phone: true,
          displayName: true,
          status: true,
          assignedToId: true,
          nextFollowUpAt: true,
          createdAt: true,
          localContactName: true,
          _count: { select: { sessions: true } },
        },
      },
      assignedTo: {
        select: { id: true, username: true, email: true },
      },
    },
    orderBy: { firstRingAt: "desc" },
    take: 100,
  });

  return NextResponse.json(
    { ok: true, serverTime: new Date().toISOString(), calls },
    { headers: { "Cache-Control": "no-store" } },
  );
}
