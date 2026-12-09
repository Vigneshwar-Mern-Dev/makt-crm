import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockFindUniqueOrg = vi.fn();
const mockCallLeadCount = vi.fn();
const mockCallLeadFindMany = vi.fn();
const mockCallLeadFindFirst = vi.fn();
const mockCallLeadUpdate = vi.fn();
const mockCallActivityCreate = vi.fn();
const mockTransaction = vi.fn();
const mockConsumeRateLimit = vi.fn();

vi.mock("@/app/lib/db", () => ({
  db: {
    organization: {
      findUnique: (...args: unknown[]) => mockFindUniqueOrg(...args),
    },
    callLead: {
      count: (...args: unknown[]) => mockCallLeadCount(...args),
      findMany: (...args: unknown[]) => mockCallLeadFindMany(...args),
      findFirst: (...args: unknown[]) => mockCallLeadFindFirst(...args),
      update: (...args: unknown[]) => mockCallLeadUpdate(...args),
    },
    callActivity: {
      create: (...args: unknown[]) => mockCallActivityCreate(...args),
    },
    $transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}));

vi.mock("@/app/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsumeRateLimit(...args),
  rateLimitKey: (...parts: Array<string | null | undefined>) => parts.join(":"),
}));

import { GET as listCustomers } from "@/app/api/v1/customers/route";
import { GET as syncCustomers } from "@/app/api/v1/customers/sync/route";
import { GET as getCustomerById } from "@/app/api/v1/customers/[unique_id]/route";
import { POST as postCallResults } from "@/app/api/v1/call-results/route";

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never);
}

describe("v1 External Voice Agent APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindUniqueOrg.mockResolvedValue({ id: "org_1", name: "MAKT Test" });
    mockConsumeRateLimit.mockResolvedValue({ allowed: true, remaining: 119, retryAfterSeconds: 0 });
    mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        callLead: { update: mockCallLeadUpdate },
        callActivity: { create: mockCallActivityCreate },
      })
    );
  });

  describe("Authentication & Rate Limiting", () => {
    it("rejects missing credentials with 401", async () => {
      const res = await listCustomers(makeReq("https://crm.example.com/api/v1/customers"));
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error.code).toBe("UNAUTHORIZED");
    });

    it("rejects invalid API key with 401", async () => {
      mockFindUniqueOrg.mockResolvedValueOnce(null);
      const res = await listCustomers(
        makeReq("https://crm.example.com/api/v1/customers", {
          headers: { Authorization: "Bearer bad-key" },
        })
      );
      expect(res.status).toBe(401);
    });
  });

  describe("GET /api/v1/customers & /sync", () => {
    it("returns paginated customers with strictly 3 fields and deduplication", async () => {
      mockCallLeadCount.mockResolvedValueOnce(2);
      mockCallLeadFindMany.mockResolvedValueOnce([
        { id: "10001", displayName: "Arun", phone: "+919876543210" },
        { id: "10001", displayName: "Arun", phone: "+919876543210" }, // duplicate guard
        { id: "10002", displayName: null, phone: "09876543211" },
      ]);

      const res = await listCustomers(
        makeReq("https://crm.example.com/api/v1/customers?page=1&limit=50", {
          headers: { "x-api-key": "valid-key" },
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.data).toEqual([
        { unique_id: "10001", name: "Arun", mobile_number: "+919876543210" },
        { unique_id: "10002", name: "", mobile_number: "09876543211" },
      ]);
      expect(Object.keys(body.data[0]).sort()).toEqual(["mobile_number", "name", "unique_id"]);
      expect(body.pagination).toEqual({ page: 1, limit: 50, total: 2, total_pages: 1 });
    });

    it("supports updated_since on /api/v1/customers/sync", async () => {
      mockCallLeadCount.mockResolvedValueOnce(1);
      mockCallLeadFindMany.mockResolvedValueOnce([
        { id: "10001", displayName: "Arun", phone: "9876543210" },
      ]);

      const res = await syncCustomers(
        makeReq("https://crm.example.com/api/v1/customers/sync?updated_since=2026-01-01T00:00:00Z", {
          headers: { Authorization: "Bearer valid-key" },
        })
      );
      expect(res.status).toBe(200);
      expect(mockCallLeadFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            updatedAt: { gte: new Date("2026-01-01T00:00:00Z") },
          }),
        })
      );
    });
  });

  describe("GET /api/v1/customers/{unique_id}", () => {
    it("returns single customer with exact 3 fields", async () => {
      mockCallLeadFindFirst.mockResolvedValueOnce({
        id: "10001",
        displayName: "Arun",
        phone: "9876543210",
      });

      const res = await getCustomerById(
        makeReq("https://crm.example.com/api/v1/customers/10001", {
          headers: { "x-api-key": "valid-key" },
        }),
        { params: Promise.resolve({ unique_id: "10001" }) }
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        unique_id: "10001",
        name: "Arun",
        mobile_number: "9876543210",
      });
    });

    it("returns 404 CUSTOMER_NOT_FOUND for unknown unique_id", async () => {
      mockCallLeadFindFirst.mockResolvedValueOnce(null);
      const res = await getCustomerById(
        makeReq("https://crm.example.com/api/v1/customers/missing", {
          headers: { "x-api-key": "valid-key" },
        }),
        { params: Promise.resolve({ unique_id: "missing" }) }
      );
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error.code).toBe("CUSTOMER_NOT_FOUND");
    });
  });

  describe("POST /api/v1/call-results", () => {
    it("updates existing customer and logs CallActivity", async () => {
      mockCallLeadFindFirst.mockResolvedValueOnce({
        id: "10001",
        phone: "+919876543210",
        displayName: "Old Name",
        city: "Madurai",
        ownershipType: null,
        status: "NEW",
      });

      const res = await postCallResults(
        makeReq("https://crm.example.com/api/v1/call-results", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer valid-key",
          },
          body: JSON.stringify({
            unique_id: "10001",
            phone_number: "9876543210",
            call_direction: "outbound",
            call_status: "completed",
            customer_name: "Arun",
            customer_place: "Chennai",
            property: "rental",
          }),
        })
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        message: "Record updated successfully",
        data: { unique_id: "10001", call_status: "completed" },
      });
      expect(mockCallLeadUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "10001" },
          data: expect.objectContaining({
            displayName: "Arun",
            city: "Chennai",
            ownershipType: "rental",
            status: "CONTACTED",
          }),
        })
      );
      expect(mockCallActivityCreate).toHaveBeenCalledTimes(1);
    });

    it("preserves existing fields when optional fields are null", async () => {
      mockCallLeadFindFirst.mockResolvedValueOnce({
        id: "10001",
        phone: "9876543210",
        displayName: "Arun",
        city: "Chennai",
        ownershipType: "own",
        status: "CONTACTED",
      });

      const res = await postCallResults(
        makeReq("https://crm.example.com/api/v1/call-results", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": "valid-key",
          },
          body: JSON.stringify({
            unique_id: "10001",
            phone_number: "9876543210",
            call_direction: "inbound",
            call_status: "no_answer",
            customer_name: null,
            customer_place: null,
            property: null,
          }),
        })
      );

      expect(res.status).toBe(200);
      const updateArg = mockCallLeadUpdate.mock.calls[0][0];
      expect(updateArg.data.displayName).toBeUndefined();
      expect(updateArg.data.city).toBeUndefined();
      expect(updateArg.data.ownershipType).toBeUndefined();
    });

    it("returns PHONE_NUMBER_MISMATCH when phone does not match", async () => {
      mockCallLeadFindFirst.mockResolvedValueOnce({
        id: "10001",
        phone: "9876543210",
        displayName: "Arun",
        city: null,
        ownershipType: null,
        status: "NEW",
      });

      const res = await postCallResults(
        makeReq("https://crm.example.com/api/v1/call-results", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": "valid-key" },
          body: JSON.stringify({
            unique_id: "10001",
            phone_number: "9999999999",
            call_direction: "outbound",
            call_status: "completed",
            customer_name: null,
            customer_place: null,
            property: null,
          }),
        })
      );

      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error.code).toBe("PHONE_NUMBER_MISMATCH");
    });

    it("returns VALIDATION_ERROR for invalid enum values or extra fields", async () => {
      const res = await postCallResults(
        makeReq("https://crm.example.com/api/v1/call-results", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": "valid-key" },
          body: JSON.stringify({
            unique_id: "10001",
            phone_number: "9876543210",
            call_direction: "sideways",
            call_status: "completed",
            customer_name: null,
            customer_place: null,
            property: "lease",
          }),
        })
      );

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
    });
  });
});
