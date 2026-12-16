import "server-only";

export type VoiceAgentHealth = {
  status: string;
  readiness?: Record<string, string>;
  outbound_scheduler?: {
    scheduler_enabled?: boolean;
    calling_enabled?: boolean;
    track_a_paused?: boolean;
    mode?: string;
    listener_state?: string;
    running?: boolean;
    status?: string;
    pending_mobile_count?: number;
    pending_track_a_count?: number;
    global_capacity?: {
      state?: string;
      call_source?: string | null;
      call_direction?: string | null;
    };
  };
};

export type VoiceAgentCallResult = {
  unique_id: string;
  phone_number: string;
  call_direction: string;
  call_status: string;
  customer_name: string | null;
  customer_place: string | null;
  property: string | null;
  called_at: string;
  duration_seconds?: number | null;
  transcript?: string | null;
  summary?: string | null;
  recording_url?: string | null;
};

export type VoiceAgentSnapshot = {
  configured: boolean;
  baseUrl: string | null;
  online: boolean;
  error: string | null;
  health: VoiceAgentHealth | null;
  results: VoiceAgentCallResult[];
};

export function getVoiceAgentConfig() {
  const baseUrl = (process.env.VOICE_AGENT_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.VOICE_AGENT_API_KEY || "").trim();
  return { baseUrl, apiKey, configured: Boolean(baseUrl && apiKey) };
}

async function voiceFetch<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; auth?: boolean; timeoutMs?: number } = {},
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; error: string }> {
  const { baseUrl, apiKey } = getVoiceAgentConfig();
  if (!baseUrl) {
    return { ok: false, status: 0, error: "VOICE_AGENT_URL is not configured." };
  }
  if (options.auth !== false && !apiKey) {
    return { ok: false, status: 0, error: "VOICE_AGENT_API_KEY is not configured." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(options.auth !== false ? { "X-API-Key": apiKey } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
      signal: controller.signal,
    });

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const msg =
        typeof parsed === "object" && parsed && "detail" in parsed
          ? String((parsed as { detail: unknown }).detail)
          : `HTTP ${res.status}`;
      return { ok: false, status: res.status, error: msg };
    }

    return { ok: true, status: res.status, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Failed to reach Voice Agent backend.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchVoiceAgentSnapshot(resultsLimit = 20): Promise<VoiceAgentSnapshot> {
  const { baseUrl, configured } = getVoiceAgentConfig();
  if (!baseUrl) {
    return {
      configured: false,
      baseUrl: null,
      online: false,
      error: null,
      health: null,
      results: [],
    };
  }

  const [healthRes, resultsRes] = await Promise.all([
    voiceFetch<VoiceAgentHealth>("/health", { auth: false, timeoutMs: 5000 }),
    configured
      ? voiceFetch<{ results?: VoiceAgentCallResult[] }>(
          `/api/call-results?limit=${Math.min(100, Math.max(1, resultsLimit))}`,
          { timeoutMs: 6000 },
        )
      : Promise.resolve({ ok: false as const, status: 0, error: "VOICE_AGENT_API_KEY is not configured." }),
  ]);

  if (!healthRes.ok) {
    return {
      configured,
      baseUrl,
      online: false,
      error: healthRes.error,
      health: null,
      results: [],
    };
  }

  return {
    configured,
    baseUrl,
    online: healthRes.data?.status === "ok",
    error: !resultsRes.ok ? resultsRes.error : null,
    health: healthRes.data,
    results: resultsRes.ok && Array.isArray(resultsRes.data?.results) ? resultsRes.data.results : [],
  };
}

export async function setVoiceAgentScheduler(action: "start" | "stop") {
  return voiceFetch<Record<string, unknown>>(`/api/outbound-scheduler/${action}`, {
    method: "POST",
  });
}

export async function pushOutboundContactsToVoiceAgent(
  contacts: Array<{ unique_id: string; name: string; mobile_number: string }>,
) {
  return voiceFetch<Record<string, unknown>>("/api/outbound-contacts", {
    method: "POST",
    body: { contacts },
    timeoutMs: 12000,
  });
}

export async function triggerMobilePriorityCall(payload: {
  name: string;
  mobile_number: string;
  triggered_at: string;
}) {
  // Strict 3-field schema required by Vobiz backend (extra fields return 422)
  return voiceFetch<{
    unique_id: string;
    contact_status: string;
    dispatch_status: string;
    call_status: string;
  }>("/api/mobile-triggered-contacts", {
    method: "POST",
    body: {
      name: payload.name,
      mobile_number: payload.mobile_number,
      triggered_at: payload.triggered_at,
    },
  });
}

export async function fetchVoiceAgentCallResults(limit = 50) {
  return voiceFetch<{ results?: VoiceAgentCallResult[]; count?: number }>(
    `/api/call-results?limit=${Math.min(100, Math.max(1, limit))}`,
  );
}
