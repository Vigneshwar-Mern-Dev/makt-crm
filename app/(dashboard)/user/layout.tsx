import type { ReactNode } from "react";
import { db } from "@/app/lib/db";
import { requireOrgUser } from "@/app/lib/org-session";
import { getUserWorkloadSummary } from "@/app/lib/user-workload";
import { UserShell } from "./components/user-shell";

export const dynamic = "force-dynamic";

export default async function UserLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const { user, org } = await requireOrgUser();
  const [{ data: workload }, member] = await Promise.all([
    getUserWorkloadSummary(user.id, org.id),
    db.orgMember.findFirst({
      where: { userId: user.id, organizationId: org.id },
      select: { availabilityStatus: true },
    }),
  ]);

  return (
    <UserShell
      availabilityStatus={member?.availabilityStatus ?? "ONLINE"}
      org={{ name: org.name, slug: org.slug }}
      user={user}
      workload={{
        callFollowups: workload.callFollowups,
        callOpenLeads: workload.callOpenLeads,
        openTasks: workload.openTasks,
        overdueTasks: workload.overdueTasks,
      }}
    >
      {children}
    </UserShell>
  );
}
