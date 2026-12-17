import { db } from "./db";

export type OrgPlanTier = "FREE_STARTER" | "GROWTH_PRO" | "AGENCY";
export type OrgBillingMode = "FREE" | "RAZORPAY_INR" | "STRIPE_USD" | "MANUAL_INVOICE";

export type OrgGovernance = {
  plan: OrgPlanTier;
  billingMode: OrgBillingMode;
  voiceAgentEnabled: boolean;
  suspended: boolean;
};

export const PLAN_DETAILS: Record<
  OrgPlanTier,
  { label: string; priceInr: string; priceUsd: string; maxMembers: number; maxWa: number; monthlyLeads: number }
> = {
  FREE_STARTER: {
    label: "Free Starter",
    priceInr: "₹0/mo",
    priceUsd: "$0/mo",
    maxMembers: 2,
    maxWa: 1,
    monthlyLeads: 250,
  },
  GROWTH_PRO: {
    label: "Growth Pro",
    priceInr: "₹1,999/mo",
    priceUsd: "$29/mo",
    maxMembers: 10,
    maxWa: 3,
    monthlyLeads: 2500,
  },
  AGENCY: {
    label: "Business / Agency",
    priceInr: "₹4,999/mo",
    priceUsd: "$69/mo",
    maxMembers: 999,
    maxWa: 10,
    monthlyLeads: 15000,
  },
};

export const BILLING_MODE_LABELS: Record<OrgBillingMode, string> = {
  FREE: "Free / Trial",
  RAZORPAY_INR: "Razorpay (INR)",
  STRIPE_USD: "Stripe (USD)",
  MANUAL_INVOICE: "Manual Invoice",
};

const PREFIX = "org-gov:";

function defaultGovernance(orgSlug?: string): OrgGovernance {
  const isPrimaryMakt = orgSlug === "makt-solutions-pvt-ltd";
  return {
    plan: isPrimaryMakt ? "AGENCY" : "FREE_STARTER",
    billingMode: isPrimaryMakt ? "MANUAL_INVOICE" : "FREE",
    voiceAgentEnabled: isPrimaryMakt,
    suspended: false,
  };
}

function parseKey(key: string, orgSlug?: string): { orgId: string; gov: OrgGovernance } | null {
  if (!key.startsWith(PREFIX)) return null;
  const parts = key.split(":");
  // org-gov:<orgId>:<plan>:<billingMode>:<voice:0|1>:<suspended:0|1>
  if (parts.length < 6) return null;
  const [, orgId, planRaw, billingRaw, voiceRaw, suspRaw] = parts;
  const def = defaultGovernance(orgSlug);
  const plan = (planRaw in PLAN_DETAILS ? planRaw : def.plan) as OrgPlanTier;
  const billingMode = (billingRaw in BILLING_MODE_LABELS ? billingRaw : def.billingMode) as OrgBillingMode;
  return {
    orgId,
    gov: {
      plan,
      billingMode,
      voiceAgentEnabled: voiceRaw === "1",
      suspended: suspRaw === "1",
    },
  };
}

export async function getOrgGovernance(orgId: string, orgSlug?: string): Promise<OrgGovernance> {
  const row = await db.rateLimitBucket.findFirst({
    where: { key: { startsWith: `${PREFIX}${orgId}:` } },
    select: { key: true },
  });
  if (!row) return defaultGovernance(orgSlug);
  return parseKey(row.key, orgSlug)?.gov ?? defaultGovernance(orgSlug);
}

export async function getAllOrgGovernanceMap(
  orgs: Array<{ id: string; slug: string }>,
): Promise<Record<string, OrgGovernance>> {
  const rows = await db.rateLimitBucket.findMany({
    where: { key: { startsWith: PREFIX } },
    select: { key: true },
  });

  const slugMap = new Map(orgs.map((o) => [o.id, o.slug]));
  const map: Record<string, OrgGovernance> = {};
  for (const org of orgs) {
    map[org.id] = defaultGovernance(org.slug);
  }
  for (const row of rows) {
    const parsed = parseKey(row.key, slugMap.get(row.key.split(":")[1] ?? ""));
    if (parsed) {
      map[parsed.orgId] = parsed.gov;
    }
  }
  return map;
}

export async function saveOrgGovernance(orgId: string, next: OrgGovernance): Promise<void> {
  const newKey = `${PREFIX}${orgId}:${next.plan}:${next.billingMode}:${next.voiceAgentEnabled ? "1" : "0"}:${next.suspended ? "1" : "0"}`;
  const now = new Date();

  await db.$transaction(async (tx) => {
    await tx.rateLimitBucket.deleteMany({
      where: {
        key: { startsWith: `${PREFIX}${orgId}:` },
      },
    });
    await tx.rateLimitBucket.create({
      data: {
        key: newKey,
        count: 1,
        windowStartedAt: now,
      },
    });
  });
}
