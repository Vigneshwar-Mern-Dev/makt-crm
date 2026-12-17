import "server-only";

import type { OrgRole } from "@prisma/client";
import { redirect } from "next/navigation";
import { db } from "./db";
import { readSession } from "./session";

class OrgApiAuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Organization-aware session context.
 *
 * Contains the authenticated user, their organization, and their role
 * within that organization. This is the primary auth context for all
 * multi-tenant operations.
 */
export type OrgContext = {
  user: {
    id: string;
    username: string;
    email: string;
    isSuperAdmin: boolean;
  };
  org: {
    id: string;
    name: string;
    slug: string;
  };
  orgRole: OrgRole;
};

/**
 * Returns the authenticated user's org context.
 *
 * Validates the session, looks up org membership, and returns a typed
 * OrgContext. Redirects to /login if no session, to /create-org if the
 * user has no organization.
 */
async function resolveOrgUser(): Promise<
  | { ok: true; ctx: OrgContext }
  | { ok: false; reason: "unauthenticated" | "no_org" }
> {
  const session = await readSession();
  if (!session) return { ok: false, reason: "unauthenticated" };

  const user = await db.user.findFirst({
    where: { id: session.userId, isActive: true },
    select: {
      id: true,
      username: true,
      email: true,
      isSuperAdmin: true,
      sessionVersion: true,
      organizationId: true,
    },
  });

  if (!user || user.sessionVersion !== session.sessionVersion) {
    return { ok: false, reason: "unauthenticated" };
  }

  if (!user.organizationId) {
    return { ok: false, reason: "no_org" };
  }

  const membership = await db.orgMember.findFirst({
    where: {
      userId: user.id,
      organizationId: user.organizationId,
    },
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  });

  if (!membership) {
    return { ok: false, reason: "no_org" };
  }

  return {
    ok: true,
    ctx: {
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        isSuperAdmin: user.isSuperAdmin,
      },
      org: membership.organization,
      orgRole: membership.role,
    },
  };
}

export async function requireOrgUser(): Promise<OrgContext> {
  const resolved = await resolveOrgUser();
  if (!resolved.ok) {
    redirect(resolved.reason === "no_org" ? "/create-org" : "/login");
  }
  return resolved.ctx;
}

export async function requireOrgApiUser(): Promise<OrgContext> {
  const resolved = await resolveOrgUser();
  if (!resolved.ok) {
    throw new OrgApiAuthError(
      resolved.reason === "no_org" ? "Organization setup required." : "Authentication required.",
      resolved.reason === "no_org" ? 403 : 401,
    );
  }
  return resolved.ctx;
}

export async function requireOrgApiRole(minimumRole: OrgRole): Promise<OrgContext> {
  const ctx = await requireOrgApiUser();
  if (ROLE_HIERARCHY[ctx.orgRole] < ROLE_HIERARCHY[minimumRole]) {
    throw new OrgApiAuthError("Forbidden: insufficient organization role.", 403);
  }
  return ctx;
}

/**
 * Require a minimum org role level.
 *
 * Role hierarchy: OWNER > ADMIN > MEMBER
 *
 * Redirects to the dashboard home if the user doesn't meet the required role.
 */
const ROLE_HIERARCHY: Record<OrgRole, number> = {
  MEMBER: 0,
  ADMIN: 1,
  OWNER: 2,
};

export async function requireOrgRole(
  minimumRole: OrgRole,
): Promise<OrgContext> {
  const ctx = await requireOrgUser();

  if (ROLE_HIERARCHY[ctx.orgRole] < ROLE_HIERARCHY[minimumRole]) {
    redirect("/user");
  }

  return ctx;
}

/**
 * Check if the current user has at least the given role level.
 * Non-redirecting variant — returns boolean.
 */
export function hasMinRole(
  currentRole: OrgRole,
  requiredRole: OrgRole,
): boolean {
  return ROLE_HIERARCHY[currentRole] >= ROLE_HIERARCHY[requiredRole];
}
