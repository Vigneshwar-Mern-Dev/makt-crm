import { NextRequest, NextResponse } from "next/server";
import { db } from "@/app/lib/db";
import { consumeRateLimit, rateLimitKey } from "@/app/lib/rate-limit";

export type V1Organization = {
  id: string;
  name: string;
};

export type V1CustomerDTO = {
  unique_id: string;
  name: string;
  mobile_number: string;
};

/**
 * Builds standard JSON error responses for v1 REST endpoints.
 */
export function v1Error(
  code: string,
  message: string,
  status: number,
  extraHeaders?: Record<string, string>
) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
      },
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...extraHeaders,
      },
    }
  );
}

/**
 * Extracts and validates the Organization API key from Authorization Bearer or x-api-key,
 * then enforces per-organization + IP rate limiting.
 */
export async function authenticateV1Request(
  req: NextRequest
): Promise<{ org: V1Organization } | { response: NextResponse }> {
  const authHeader = req.headers.get("authorization") || "";
  const xApiKey = req.headers.get("x-api-key") || "";
  let apiKey = xApiKey.trim();

  if (!apiKey && authHeader.toLowerCase().startsWith("bearer ")) {
    apiKey = authHeader.slice(7).trim();
  }

  if (!apiKey) {
    return {
      response: v1Error(
        "UNAUTHORIZED",
        "Missing API credentials. Provide Authorization: Bearer <key> or x-api-key.",
        401
      ),
    };
  }

  const org = await db.organization.findUnique({
    where: { apiKey },
    select: { id: true, name: true },
  });

  if (!org) {
    return {
      response: v1Error("UNAUTHORIZED", "Invalid API credentials.", 401),
    };
  }

  const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = await consumeRateLimit({
    key: rateLimitKey("v1-api", org.id, forwardedFor),
    limit: 120,
    windowMs: 60_000,
  });

  if (!rate.allowed) {
    return {
      response: v1Error("RATE_LIMITED", "Too many requests. Please retry later.", 429, {
        "Retry-After": String(rate.retryAfterSeconds),
      }),
    };
  }

  return { org };
}

/**
 * Maps a CallLead row strictly to the three permitted customer API fields.
 */
export function mapCustomerRecord(lead: {
  id: string;
  displayName: string | null;
  phone: string | null;
}): V1CustomerDTO {
  return {
    unique_id: String(lead.id),
    name: typeof lead.displayName === "string" ? lead.displayName : "",
    mobile_number: typeof lead.phone === "string" ? lead.phone : "",
  };
}

/**
 * Parses and validates pagination & optional incremental sync parameters.
 */
export function parseCustomerListQuery(searchParams: URLSearchParams):
  | {
      page: number;
      limit: number;
      updatedSince: Date | null;
    }
  | { error: string } {
  const rawPage = searchParams.get("page");
  const rawLimit = searchParams.get("limit");
  const rawUpdatedSince = searchParams.get("updated_since");

  let page = 1;
  if (rawPage !== null && rawPage !== "") {
    const parsed = Number(rawPage);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { error: "Query parameter 'page' must be a positive integer." };
    }
    page = parsed;
  }

  let limit = 50;
  if (rawLimit !== null && rawLimit !== "") {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      return { error: "Query parameter 'limit' must be an integer between 1 and 100." };
    }
    limit = parsed;
  }

  let updatedSince: Date | null = null;
  if (rawUpdatedSince !== null && rawUpdatedSince !== "") {
    const parsedDate = new Date(rawUpdatedSince);
    if (Number.isNaN(parsedDate.getTime())) {
      return { error: "Query parameter 'updated_since' must be a valid ISO-8601 timestamp." };
    }
    updatedSince = parsedDate;
  }

  return { page, limit, updatedSince };
}

/**
 * Shared handler for GET /api/v1/customers and GET /api/v1/customers/sync.
 */
export async function handleListCustomers(req: NextRequest) {
  const auth = await authenticateV1Request(req);
  if ("response" in auth) return auth.response;

  const query = parseCustomerListQuery(req.nextUrl.searchParams);
  if ("error" in query) {
    return v1Error("VALIDATION_ERROR", query.error, 400);
  }

  const where = {
    organizationId: auth.org.id,
    deletedAt: null,
    isArchived: false,
    ...(query.updatedSince ? { updatedAt: { gte: query.updatedSince } } : {}),
  };

  const [total, rows] = await Promise.all([
    db.callLead.count({ where }),
    db.callLead.findMany({
      where,
      select: {
        id: true,
        displayName: true,
        phone: true,
      },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  const seen = new Set<string>();
  const data: V1CustomerDTO[] = [];
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    data.push(mapCustomerRecord(row));
  }

  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

  return NextResponse.json(
    {
      success: true,
      data,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        total_pages: totalPages,
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

/**
 * Compares stored CRM phone with incoming phone string while preserving formatting.
 * Accepts exact trimmed match or equivalent Indian local/E.164 variants (+91 / 0 / 10-digit).
 */
export function phonesMatch(storedPhone: string, incomingPhone: string): boolean {
  const storedTrimmed = storedPhone.trim();
  const incomingTrimmed = incomingPhone.trim();
  if (!storedTrimmed || !incomingTrimmed) return false;
  if (storedTrimmed === incomingTrimmed) return true;

  const stripToDigits = (val: string) => val.replace(/\D/g, "");
  const normalizeIn = (digits: string) => {
    if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
    return digits;
  };

  const a = stripToDigits(storedTrimmed);
  const b = stripToDigits(incomingTrimmed);
  if (!a || !b) return false;
  if (a === b) return true;

  const normA = normalizeIn(a);
  const normB = normalizeIn(b);
  return normA.length >= 10 && normA === normB;
}
