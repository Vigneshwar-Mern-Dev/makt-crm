export function isAtmFranchiseOrg(org?: { slug?: string | null } | null): boolean {
  if (!org?.slug) return true;
  return org.slug === "makt-solutions-pvt-ltd";
}

export function getOrgBrandName(org?: { name?: string | null; slug?: string | null } | null): string {
  if (isAtmFranchiseOrg(org)) return "ATM Franchise";
  return org?.name?.trim() || "Our Team";
}
