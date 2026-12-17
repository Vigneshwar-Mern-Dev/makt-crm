import { db } from "@/app/lib/db";
import { getAllOrgGovernanceMap } from "@/app/lib/org-governance";
import { requireSuperAdmin } from "@/app/lib/session";
import { SuperAdminClient } from "./super-admin-client";

export const dynamic = "force-dynamic";

export default async function SuperAdminPage() {
  const caller = await requireSuperAdmin();

  const [orgs, users, phones, unlinkedLeadCount, totalLeadCount, callerRecord] = await Promise.all([
    db.organization.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        apiKey: true,
        createdAt: true,
        members: {
          orderBy: { joinedAt: "asc" },
          select: {
            role: true,
            user: {
              select: {
                username: true,
                email: true,
              },
            },
          },
        },
        _count: {
          select: {
            members: true,
            callLeads: true,
            companyPhones: true,
            whatsappAccounts: true,
          },
        },
      },
    }),
    db.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        isSuperAdmin: true,
        isActive: true,
        organization: { select: { name: true, slug: true } },
      },
    }),
    db.companyPhone.findMany({
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        label: true,
        phoneNumber: true,
        isActive: true,
        lastSeenAt: true,
        organizationId: true,
        organization: { select: { name: true } },
      },
    }),
    db.callLead.count({ where: { organizationId: null, deletedAt: null } }),
    db.callLead.count({ where: { deletedAt: null } }),
    db.user.findUnique({ where: { id: caller.id }, select: { organizationId: true } }),
  ]);

  const govMap = await getAllOrgGovernanceMap(orgs.map((o) => ({ id: o.id, slug: o.slug })));

  return (
    <SuperAdminClient
      caller={{
        id: caller.id,
        username: caller.username,
        email: caller.email,
        organizationId: callerRecord?.organizationId ?? null,
      }}
      orgs={orgs.map((org) => {
        const owner = org.members.find((m) => m.role === "OWNER") ?? org.members[0];
        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          apiKey: org.apiKey,
          createdAt: org.createdAt.toISOString(),
          ownerUsername: owner?.user.username ?? "N/A",
          ownerEmail: owner?.user.email ?? "",
          counts: org._count,
          governance: govMap[org.id],
        };
      })}
      phones={phones.map((p) => ({
        id: p.id,
        label: p.label,
        phoneNumber: p.phoneNumber,
        isActive: p.isActive,
        lastSeenAt: p.lastSeenAt ? p.lastSeenAt.toISOString() : null,
        organizationId: p.organizationId,
        orgName: p.organization?.name ?? null,
      }))}
      totalLeadCount={totalLeadCount}
      unlinkedLeadCount={unlinkedLeadCount}
      users={users.map((u) => ({
        id: u.id,
        username: u.username,
        email: u.email,
        role: u.role,
        isSuperAdmin: u.isSuperAdmin,
        isActive: u.isActive,
        orgName: u.organization?.name ?? null,
      }))}
    />
  );
}
