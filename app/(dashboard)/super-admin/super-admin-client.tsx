"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ThemeToggle } from "@/app/components/theme-toggle";
import {
  BILLING_MODE_LABELS,
  PLAN_DETAILS,
  type OrgBillingMode,
  type OrgGovernance,
  type OrgPlanTier,
} from "@/app/lib/org-governance";
import {
  assignPhoneToOrgAction,
  deleteOrganizationAction,
  toggleOrgSuspendAction,
  toggleSuperAdminAction,
  updateOrgGovernanceAction,
} from "@/app/lib/super-admin-actions";

type OrgRow = {
  id: string;
  name: string;
  slug: string;
  apiKey: string | null;
  createdAt: string;
  ownerUsername: string;
  ownerEmail: string;
  counts: {
    members: number;
    callLeads: number;
    companyPhones: number;
    whatsappAccounts: number;
  };
  governance: OrgGovernance;
};

type UserRow = {
  id: string;
  username: string;
  email: string;
  role: string;
  isSuperAdmin: boolean;
  isActive: boolean;
  orgName: string | null;
};

type PhoneRow = {
  id: string;
  label: string;
  phoneNumber: string;
  isActive: boolean;
  lastSeenAt: string | null;
  organizationId: string | null;
  orgName: string | null;
};

type SectionTab = "overview" | "organizations" | "voice" | "phones" | "users";

function formatShortDate(iso: string | null) {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SuperAdminClient({
  caller,
  orgs,
  users,
  phones,
  unlinkedLeadCount,
  totalLeadCount,
}: {
  caller: { id: string; username: string; email: string; organizationId: string | null };
  orgs: OrgRow[];
  users: UserRow[];
  phones: PhoneRow[];
  unlinkedLeadCount: number;
  totalLeadCount: number;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<SectionTab>("overview");
  const [search, setSearch] = useState("");
  const [openMenuOrgId, setOpenMenuOrgId] = useState<string | null>(null);
  const [editingOrg, setEditingOrg] = useState<OrgRow | null>(null);
  const [confirmDeleteOrg, setConfirmDeleteOrg] = useState<OrgRow | null>(null);
  const [planInput, setPlanInput] = useState<OrgPlanTier>("FREE_STARTER");
  const [billingInput, setBillingInput] = useState<OrgBillingMode>("FREE");
  const [voiceInput, setVoiceInput] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const activeOrgsCount = orgs.filter((o) => !o.governance.suspended).length;
  const suspendedOrgsCount = orgs.filter((o) => o.governance.suspended).length;
  const voiceEnabledCount = orgs.filter((o) => o.governance.voiceAgentEnabled).length;

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        o.ownerUsername.toLowerCase().includes(q) ||
        o.ownerEmail.toLowerCase().includes(q),
    );
  }, [orgs, search]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.orgName || "").toLowerCase().includes(q),
    );
  }, [users, search]);

  const openEditPlanModal = (org: OrgRow) => {
    setOpenMenuOrgId(null);
    setEditingOrg(org);
    setPlanInput(org.governance.plan);
    setBillingInput(org.governance.billingMode);
    setVoiceInput(org.governance.voiceAgentEnabled);
  };

  async function handleSaveGovernance(e: React.FormEvent) {
    e.preventDefault();
    if (!editingOrg) return;
    setBusy(true);
    setFeedback(null);
    const res = await updateOrgGovernanceAction({
      organizationId: editingOrg.id,
      plan: planInput,
      billingMode: billingInput,
      voiceAgentEnabled: voiceInput,
    });
    setBusy(false);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else {
      setFeedback({ ok: true, text: `Updated plan & permissions for ${editingOrg.name}.` });
      setEditingOrg(null);
      router.refresh();
    }
  }

  async function handleToggleSuspend(org: OrgRow, suspend: boolean) {
    setOpenMenuOrgId(null);
    setBusy(true);
    setFeedback(null);
    const res = await toggleOrgSuspendAction({ organizationId: org.id, suspend });
    setBusy(false);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else {
      setFeedback({
        ok: true,
        text: suspend
          ? `${org.name} suspended (logins, phones & WhatsApp paused).`
          : `${org.name} activated.`,
      });
      router.refresh();
    }
  }

  async function handleToggleVoiceQuick(org: OrgRow) {
    setOpenMenuOrgId(null);
    setBusy(true);
    setFeedback(null);
    const nextVoice = !org.governance.voiceAgentEnabled;
    const res = await updateOrgGovernanceAction({
      organizationId: org.id,
      plan: org.governance.plan,
      billingMode: org.governance.billingMode,
      voiceAgentEnabled: nextVoice,
    });
    setBusy(false);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else {
      setFeedback({
        ok: true,
        text: `Voice Agent ${nextVoice ? "enabled" : "disabled"} for ${org.name}.`,
      });
      router.refresh();
    }
  }

  async function handleDeleteOrg() {
    if (!confirmDeleteOrg) return;
    setBusy(true);
    setFeedback(null);
    const res = await deleteOrganizationAction({ organizationId: confirmDeleteOrg.id });
    setBusy(false);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else {
      setFeedback({ ok: true, text: `Deleted organization ${confirmDeleteOrg.name}.` });
      setConfirmDeleteOrg(null);
      router.refresh();
    }
  }

  const navItems: Array<{ id: SectionTab; label: string; badge?: string | number }> = [
    { id: "overview", label: "Overview" },
    { id: "organizations", label: "Organizations & Plans", badge: orgs.length },
    { id: "voice", label: "Voice Agent Access", badge: `${voiceEnabledCount}/${orgs.length}` },
    { id: "phones", label: "Company Phones", badge: phones.length },
    { id: "users", label: "All Users", badge: users.length },
  ];

  const showSection = (id: SectionTab) => activeTab === "overview" || activeTab === id;

  return (
    <div className="h-dvh overflow-hidden bg-[#07090d] text-slate-100">
      <div className="flex h-full min-h-0">
        {/* Super Admin Left Side Panel */}
        <aside className="hidden h-full w-72 shrink-0 flex-col border-r border-white/10 bg-[#0b0e14] p-5 lg:flex">
          <div className="mb-8 flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-amber-300 text-sm font-black text-slate-950">
              SA
            </span>
            <div>
              <span className="block text-base font-bold text-white">Super Admin</span>
              <span className="text-xs text-amber-300">Platform Governance</span>
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-medium transition ${
                    isActive
                      ? "bg-amber-300 text-slate-950 font-bold"
                      : "text-slate-400 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        isActive ? "bg-slate-950/15 text-slate-950" : "bg-white/10 text-slate-300"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-auto space-y-2 border-t border-white/10 pt-4">
            <Link
              href="/admin"
              className="flex h-10 w-full items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-400/10 text-xs font-bold text-cyan-200 transition hover:bg-cyan-400/20"
            >
              ← Back to Org Admin
            </Link>
            <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs">
              <p className="font-semibold text-white">{caller.username}</p>
              <p className="truncate text-slate-400">{caller.email}</p>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="z-20 shrink-0 border-b border-white/10 bg-[#07090d]/85 px-4 py-3 sm:px-5 sm:py-4 backdrop-blur md:px-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300">
                  Super Admin Console
                </p>
                <p className="mt-1 hidden text-sm text-slate-400 sm:block">
                  Manage organization plans, billing modes, suspensions, deletions, and Voice AI access.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <ThemeToggle />
                <Link
                  href="/admin"
                  className="inline-flex h-8 items-center rounded-full border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/10 lg:hidden"
                >
                  Org Admin
                </Link>
              </div>
            </div>

            <nav className="mt-3 flex gap-2 overflow-x-auto lg:hidden">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    activeTab === item.id
                      ? "bg-amber-300 text-slate-950"
                      : "border border-white/10 text-slate-300"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </header>

          <main className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8">
            <div className="mx-auto max-w-6xl space-y-6">
              {feedback && (
                <div
                  className={`rounded-xl border p-3.5 text-sm ${
                    feedback.ok
                      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
                      : "border-rose-400/30 bg-rose-400/10 text-rose-200"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Summary KPIs */}
              {showSection("overview") && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">Organizations</p>
                    <p className="mt-2 text-3xl font-black text-white">{orgs.length}</p>
                    <p className="mt-1 text-xs text-emerald-300">{activeOrgsCount} active</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">Suspended</p>
                    <p className={`mt-2 text-3xl font-black ${suspendedOrgsCount > 0 ? "text-rose-300" : "text-white"}`}>
                      {suspendedOrgsCount}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">Paused workspaces</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">Voice AI Enabled</p>
                    <p className="mt-2 text-3xl font-black text-cyan-300">{voiceEnabledCount}</p>
                    <p className="mt-1 text-xs text-slate-500">Per-org gated</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">Total Users</p>
                    <p className="mt-2 text-3xl font-black text-white">{users.length}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">Call Leads</p>
                    <p className="mt-2 text-3xl font-black text-white">{totalLeadCount}</p>
                    {unlinkedLeadCount > 0 && (
                      <p className="mt-1 text-xs text-amber-300">{unlinkedLeadCount} unlinked</p>
                    )}
                  </div>
                </div>
              )}

              {/* Search Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search organizations, owners, emails, or users..."
                  className="h-10 w-full max-w-md rounded-xl border border-white/10 bg-[#0b0f17] px-3.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-amber-300/60"
                />
              </div>

              {/* Organizations & Plans */}
              {showSection("organizations") && (
                <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-white">Organizations, Plans &amp; Billing</h2>
                      <p className="text-xs text-slate-400">
                        Control plan tiers, billing mode, Voice Agent access, and suspend/delete actions via the ⋮ menu.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left text-xs">
                      <thead className="uppercase tracking-[0.12em] text-slate-500">
                        <tr>
                          <th className="border-b border-white/10 py-3">Organization</th>
                          <th className="border-b border-white/10 py-3">Owner</th>
                          <th className="border-b border-white/10 py-3">Plan &amp; Billing</th>
                          <th className="border-b border-white/10 py-3">Voice AI</th>
                          <th className="border-b border-white/10 py-3">Usage</th>
                          <th className="border-b border-white/10 py-3">Status</th>
                          <th className="border-b border-white/10 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredOrgs.map((org) => {
                          const planMeta = PLAN_DETAILS[org.governance.plan];
                          const isPrimary = org.slug === "makt-solutions-pvt-ltd" || org.id === caller.organizationId;
                          return (
                            <tr key={org.id} className="hover:bg-white/[0.02]">
                              <td className="py-3.5">
                                <div className="font-bold text-white">{org.name}</div>
                                <div className="font-mono text-[11px] text-slate-500">{org.slug}</div>
                              </td>
                              <td className="py-3.5">
                                <div className="font-medium text-slate-200">{org.ownerUsername}</div>
                                <div className="text-[11px] text-slate-400">{org.ownerEmail}</div>
                              </td>
                              <td className="py-3.5">
                                <span className="inline-block rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-0.5 text-[11px] font-bold text-cyan-200">
                                  {planMeta.label} · {planMeta.priceInr}
                                </span>
                                <div className="mt-1 text-[11px] text-slate-400">
                                  {BILLING_MODE_LABELS[org.governance.billingMode]}
                                </div>
                              </td>
                              <td className="py-3.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                                    org.governance.voiceAgentEnabled
                                      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
                                      : "border-white/15 bg-white/5 text-slate-400"
                                  }`}
                                >
                                  {org.governance.voiceAgentEnabled ? "Enabled" : "Disabled"}
                                </span>
                              </td>
                              <td className="py-3.5 text-slate-300">
                                <div>
                                  {org.counts.members} users · {org.counts.companyPhones} phones
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {org.counts.whatsappAccounts} WA · {org.counts.callLeads} leads
                                </div>
                              </td>
                              <td className="py-3.5">
                                {org.governance.suspended ? (
                                  <span className="rounded-full border border-rose-400/30 bg-rose-400/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-200">
                                    Suspended
                                  </span>
                                ) : (
                                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                                    Active
                                  </span>
                                )}
                              </td>
                              <td className="relative py-3.5 text-right">
                                <button
                                  type="button"
                                  aria-label={`Actions for ${org.name}`}
                                  onClick={() =>
                                    setOpenMenuOrgId(openMenuOrgId === org.id ? null : org.id)
                                  }
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-sm font-bold text-slate-200 transition hover:bg-white/15"
                                >
                                  ⋮
                                </button>

                                {openMenuOrgId === org.id && (
                                  <div className="absolute right-0 top-12 z-30 w-52 rounded-xl border border-white/15 bg-[#0f1623] p-1.5 text-left shadow-2xl">
                                    <button
                                      type="button"
                                      onClick={() => openEditPlanModal(org)}
                                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                                    >
                                      💳 Set Plan &amp; Billing
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleVoiceQuick(org)}
                                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                                    >
                                      🎙️ {org.governance.voiceAgentEnabled ? "Disable Voice AI" : "Enable Voice AI"}
                                    </button>
                                    {!isPrimary && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleSuspend(org, !org.governance.suspended)}
                                          className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold hover:bg-white/10 ${
                                            org.governance.suspended ? "text-emerald-300" : "text-amber-300"
                                          }`}
                                        >
                                          {org.governance.suspended ? "▶ Activate Org" : "⏸ Suspend Org"}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenMenuOrgId(null);
                                            setConfirmDeleteOrg(org);
                                          }}
                                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/15"
                                        >
                                          🗑 Delete Organization
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Voice Agent Access Matrix */}
              {showSection("voice") && (
                <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
                  <h2 className="text-lg font-bold text-white">Voice Agent (Vobiz AI) Access Control</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Only enabled organizations can view Vobiz AI call logs or trigger AI voice calls.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredOrgs.map((org) => (
                      <div
                        key={org.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-4"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">{org.name}</p>
                          <p className="text-[11px] text-slate-400">
                            {PLAN_DETAILS[org.governance.plan].label}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleVoiceQuick(org)}
                          className={`h-8 shrink-0 rounded-lg border px-3 text-xs font-bold transition ${
                            org.governance.voiceAgentEnabled
                              ? "border-emerald-400/30 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25"
                              : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                          }`}
                        >
                          {org.governance.voiceAgentEnabled ? "Enabled ✓" : "Enable"}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Company Phones */}
              {showSection("phones") && (
                <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
                  <h2 className="text-lg font-bold text-white">Company Phones &amp; Sync Status</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Reassign phones across organizations or backfill unlinked leads.
                  </p>
                  <div className="mt-4 space-y-3">
                    {phones.map((phone) => (
                      <div
                        key={phone.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-4"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate font-semibold text-white">{phone.label}</p>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                phone.isActive
                                  ? "bg-emerald-400/15 text-emerald-300"
                                  : "bg-rose-400/15 text-rose-300"
                              }`}
                            >
                              {phone.isActive ? "Active" : "Paused"}
                            </span>
                          </div>
                          <p suppressHydrationWarning className="mt-0.5 text-xs text-slate-400">
                            {phone.phoneNumber} · Org:{" "}
                            <span className="text-emerald-300">{phone.orgName ?? "Unassigned"}</span> · Last seen:{" "}
                            {formatShortDate(phone.lastSeenAt)}
                          </p>
                        </div>

                        <form action={assignPhoneToOrgAction} className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                          <input type="hidden" name="phoneId" value={phone.id} />
                          <input type="hidden" name="backfillUnlinked" value="false" />
                          <select
                            name="organizationId"
                            defaultValue={phone.organizationId ?? ""}
                            className="h-9 w-full min-w-0 max-w-full rounded-lg border border-white/10 bg-[#0b0f17] px-3 text-xs text-white sm:w-auto"
                          >
                            <option value="" disabled>
                              Select Organization...
                            </option>
                            {orgs.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            className="h-9 rounded-lg bg-cyan-400 px-3 text-xs font-bold text-slate-950 transition hover:bg-cyan-300"
                          >
                            Assign Phone
                          </button>
                        </form>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* All Users */}
              {showSection("users") && (
                <section className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
                  <h2 className="text-lg font-bold text-white">All Users</h2>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="uppercase tracking-[0.12em] text-slate-500">
                        <tr>
                          <th className="border-b border-white/10 py-2.5">Username</th>
                          <th className="border-b border-white/10 py-2.5">Email</th>
                          <th className="border-b border-white/10 py-2.5">Organization</th>
                          <th className="border-b border-white/10 py-2.5">Status</th>
                          <th className="border-b border-white/10 py-2.5">Super Admin</th>
                          <th className="border-b border-white/10 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredUsers.map((u) => (
                          <tr key={u.id}>
                            <td className="py-2.5 font-semibold text-white">{u.username}</td>
                            <td className="py-2.5 text-slate-300">{u.email}</td>
                            <td className="py-2.5 text-slate-300">{u.orgName ?? "No Org"}</td>
                            <td className="py-2.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  u.isActive
                                    ? "bg-emerald-400/15 text-emerald-300"
                                    : "bg-rose-400/15 text-rose-300"
                                }`}
                              >
                                {u.isActive ? "Active" : "Suspended"}
                              </span>
                            </td>
                            <td className="py-2.5">
                              {u.isSuperAdmin ? (
                                <span className="rounded bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                  SUPER ADMIN
                                </span>
                              ) : (
                                <span className="text-slate-500">No</span>
                              )}
                            </td>
                            <td className="py-2.5 text-right">
                              {u.id !== caller.id ? (
                                <form action={toggleSuperAdminAction} className="inline">
                                  <input type="hidden" name="userId" value={u.id} />
                                  <input type="hidden" name="nextValue" value={u.isSuperAdmin ? "false" : "true"} />
                                  <button
                                    type="submit"
                                    className="rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                                  >
                                    {u.isSuperAdmin ? "Revoke" : "Make Super Admin"}
                                  </button>
                                </form>
                              ) : (
                                <span className="text-[11px] text-slate-500">Current user</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Plan, Billing Mode & Voice AI Modal */}
      {editingOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1220] p-5 sm:p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white">Plan &amp; Billing — {editingOrg.name}</h3>
            <p className="mt-1 text-xs text-slate-400">
              Configure subscription tier, billing mode, and Voice AI access.
            </p>
            <form onSubmit={handleSaveGovernance} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">Plan Tier</label>
                <select
                  value={planInput}
                  onChange={(e) => setPlanInput(e.target.value as OrgPlanTier)}
                  className="h-10 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white"
                >
                  {(Object.keys(PLAN_DETAILS) as OrgPlanTier[]).map((tier) => (
                    <option key={tier} value={tier}>
                      {PLAN_DETAILS[tier].label} ({PLAN_DETAILS[tier].priceInr} / {PLAN_DETAILS[tier].priceUsd})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">Billing Mode</label>
                <select
                  value={billingInput}
                  onChange={(e) => setBillingInput(e.target.value as OrgBillingMode)}
                  className="h-10 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white"
                >
                  {(Object.keys(BILLING_MODE_LABELS) as OrgBillingMode[]).map((mode) => (
                    <option key={mode} value={mode}>
                      {BILLING_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={voiceInput}
                  onChange={(e) => setVoiceInput(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                <span>Enable Vobiz Voice AI Agent for this organization</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingOrg(null)}
                  className="h-10 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-semibold text-slate-300 hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 rounded-xl bg-cyan-400 px-4 text-xs font-extrabold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  {busy ? "Saving..." : "Save Plan & Billing"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Organization Confirmation Modal */}
      {confirmDeleteOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-rose-400/30 bg-[#0b1220] p-5 sm:p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-rose-200">Delete {confirmDeleteOrg.name}?</h3>
            <p className="mt-2 text-xs leading-5 text-slate-300">
              This permanently removes <strong>{confirmDeleteOrg.name}</strong> along with its{" "}
              {confirmDeleteOrg.counts.members} user(s), {confirmDeleteOrg.counts.companyPhones} phone(s),{" "}
              {confirmDeleteOrg.counts.whatsappAccounts} WhatsApp account(s), and{" "}
              {confirmDeleteOrg.counts.callLeads} call lead(s). This cannot be undone.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOrg(null)}
                className="h-10 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-semibold text-slate-300 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteOrg}
                className="h-10 rounded-xl bg-rose-500 px-4 text-xs font-extrabold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {busy ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
