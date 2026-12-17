import { NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { expireStaleRingingCalls } from "@/app/lib/call-session-maintenance";
import { requireOrgApiUser } from "@/app/lib/org-session";

export async function GET() {
  const { user, org } = await requireOrgApiUser();
  await expireStaleRingingCalls();

  const calls = await db.callSession.findMany({
    where: {
      organizationId: org.id,
      status: { in: ["RINGING", "ANSWERED"] },
      endedAt: null,
      deletedAt: null,
      isArchived: false,
      lead: { is: { deletedAt: null, isArchived: false } },
      OR: [
        { assignedToId: user.id },
        { lead: { assignedToId: user.id } },
        { lead: { assignedToId: null } },
      ],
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
  });

  return NextResponse.json(
    { ok: true, serverTime: new Date().toISOString(), calls },
    { headers: { "Cache-Control": "no-store" } },
  );
}
