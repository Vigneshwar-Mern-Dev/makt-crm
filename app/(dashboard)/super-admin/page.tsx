import Link from "next/link";
import { db } from "@/app/lib/db";
import { requireSuperAdmin } from "@/app/lib/session";
import {
  assignPhoneToOrgAction,
  toggleSuperAdminAction,
} from "@/app/lib/super-admin-actions";

export const dynamic = "force-dynamic";

export default async function SuperAdminPage() {
  const caller = await requireSuperAdmin();

  const [orgs, users, phones, unlinkedLeadCount, totalLeadCount] = await Promise.all([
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
        lastSuccessfulSyncAt: true,
        organizationId: true,
        organization: { select: { name: true } },
      },
    }),
    db.callLead.count({ where: { organizationId: null, deletedAt: null } }),
    db.callLead.count({ where: { deletedAt: null } }),
  ]);

  return (
    <main className="min-h-screen bg-[#07090d] px-6 py-8 text-white">
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300">
              Super Admin Console
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
              Platform Overview
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Signed in as <span className="font-semibold text-white">{caller.username}</span> ({caller.email})
            </p>
          </div>
          <Link
            href="/admin"
            className="inline-flex h-10 items-center rounded-lg border border-white/10 bg-white/5 px-4 text-sm font-semibold text-slate-200 transition hover:bg-white/10"
          >
            Back to Org Admin
          </Link>
        </div>

        {/* Summary Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-5">
            <p className="text-xs uppercase tracking-wider text-slate-400">Organizations</p>
            <p className="mt-2 text-3xl font-bold text-white">{orgs.length}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-5">
            <p className="text-xs uppercase tracking-wider text-slate-400">Total Users</p>
            <p className="mt-2 text-3xl font-bold text-white">{users.length}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-5">
            <p className="text-xs uppercase tracking-wider text-slate-400">Total Call Leads</p>
            <p className="mt-2 text-3xl font-bold text-white">{totalLeadCount}</p>
          </div>
          <div className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5">
            <p className="text-xs uppercase tracking-wider text-amber-300">Unlinked Leads</p>
            <p className="mt-2 text-3xl font-bold text-amber-200">{unlinkedLeadCount}</p>
          </div>
        </div>

        {/* Organizations */}
        <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
          <h2 className="text-lg font-semibold text-white">Organizations</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Organization</th>
                  <th className="py-2 pr-4">Owner / Email</th>
                  <th className="py-2 pr-4">Created</th>
                  <th className="py-2 pr-4">Members</th>
                  <th className="py-2 pr-4">Phones</th>
                  <th className="py-2 pr-4">WhatsApp</th>
                  <th className="py-2 pr-4">Call Leads</th>
                  <th className="py-2">API Key</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {orgs.map((org) => {
                  const owner =
                    org.members.find((m) => m.role === "OWNER") ??
                    org.members.find((m) => m.role === "ADMIN") ??
                    org.members[0] ??
                    null;
                  const adminEmails = org.members
                    .filter((m) => m.role === "OWNER" || m.role === "ADMIN")
                    .map((m) => m.user.email);

                  return (
                    <tr key={org.id}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-white">{org.name}</p>
                        <p className="text-xs text-slate-500">{org.slug}</p>
                      </td>
                      <td className="py-3 pr-4">
                        {owner ? (
                          <div>
                            <p className="text-slate-200">{owner.user.username}</p>
                            <p className="text-xs text-cyan-300">{owner.user.email}</p>
                            {adminEmails.length > 1 ? (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                +{adminEmails.length - 1} more admin{adminEmails.length > 2 ? "s" : ""}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">No members</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-400">
                        {org.createdAt.toISOString().slice(0, 10)}
                      </td>
                      <td className="py-3 pr-4 text-slate-300">{org._count.members}</td>
                      <td className="py-3 pr-4 text-slate-300">{org._count.companyPhones}</td>
                      <td className="py-3 pr-4 text-slate-300">{org._count.whatsappAccounts}</td>
                      <td className="py-3 pr-4 text-slate-300">{org._count.callLeads}</td>
                      <td className="py-3">
                        {org.apiKey ? (
                          <span className="rounded bg-emerald-400/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                            {org.apiKey.slice(0, 10)}…
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">Not set</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Company Phones & Unlinked Lead Assignment */}
        <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-white">Company Phones &amp; Sync Status</h2>
              <p className="mt-1 text-xs text-slate-400">
                Assign unlinked phones to an organization to make their synced mobile leads visible.
              </p>
            </div>
          </div>
          <div className="mt-4 space-y-3">
            {phones.map((phone) => (
              <div
                key={phone.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-4"
              >
                <div>
                  <p className="font-medium text-white">{phone.label}</p>
                  <p className="text-xs text-slate-400">
                    {phone.phoneNumber} · Org:{" "}
                    <span className={phone.organization ? "text-emerald-300" : "text-amber-300"}>
                      {phone.organization?.name ?? "Unlinked (null)"}
                    </span>{" "}
                    · Last seen: {phone.lastSeenAt ? phone.lastSeenAt.toISOString() : "Never"}
                  </p>
                </div>

                <form action={assignPhoneToOrgAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="phoneId" value={phone.id} />
                  <input type="hidden" name="backfillUnlinked" value="true" />
                  <select
                    name="organizationId"
                    defaultValue={phone.organizationId ?? orgs[0]?.id ?? ""}
                    className="h-9 rounded-lg border border-white/10 bg-[#07090d] px-3 text-xs text-white"
                  >
                    {orgs.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="h-9 rounded-lg bg-cyan-300 px-3 text-xs font-semibold text-slate-950 transition hover:bg-cyan-200"
                  >
                    Assign Phone &amp; Unlinked Leads
                  </button>
                </form>
              </div>
            ))}
          </div>
        </section>

        {/* Users */}
        <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
          <h2 className="text-lg font-semibold text-white">All Users</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Username</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Organization</th>
                  <th className="py-2 pr-4">Super Admin</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4 font-medium text-white">{u.username}</td>
                    <td className="py-3 pr-4 text-slate-400">{u.email}</td>
                    <td className="py-3 pr-4 text-slate-300">{u.role}</td>
                    <td className="py-3 pr-4 text-slate-300">{u.organization?.name ?? "None"}</td>
                    <td className="py-3 pr-4">
                      {u.isSuperAdmin ? (
                        <span className="rounded-full bg-amber-300/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                          SUPER ADMIN
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">No</span>
                      )}
                    </td>
                    <td className="py-3">
                      {u.id === caller.id ? (
                        <span className="text-xs text-slate-500">Current user</span>
                      ) : (
                        <form action={toggleSuperAdminAction}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="nextValue" value={String(!u.isSuperAdmin)} />
                          <button
                            type="submit"
                            className="rounded-lg border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-white/10"
                          >
                            {u.isSuperAdmin ? "Revoke" : "Grant"}
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
