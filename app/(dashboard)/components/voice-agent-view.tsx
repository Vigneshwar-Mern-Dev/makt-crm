type VoiceAgentViewProps = {
  role: "admin" | "user";
  externalUrl?: string | null;
};

/**
 * Shared Voice Agent dashboard view for Admin and User consoles.
 * Supports launching or embedding an external Voice Agent app via VOICE_AGENT_URL.
 */
export function VoiceAgentView({ role, externalUrl }: VoiceAgentViewProps) {
  const normalizedUrl = externalUrl?.trim() || null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">
            Voice Agent
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white md:text-3xl">
            External Voice Agent Console
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Connect your external Voice Agent application to sync customer records and push call
            outcomes back into the CRM.
          </p>
        </div>

        {normalizedUrl ? (
          <a
            href={normalizedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-cyan-300 px-4 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200"
          >
            Open Voice Agent
            <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none">
              <path
                d="M14 5h5v5M10 14 19 5M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
        ) : null}
      </div>

      {normalizedUrl ? (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b0f17]">
          <iframe
            src={normalizedUrl}
            title="External Voice Agent"
            className="h-[70vh] w-full border-0"
            allow="microphone; autoplay"
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
            <h2 className="text-base font-semibold text-white">External App Connection</h2>
            <p className="mt-2 text-sm text-slate-400">
              Your Voice Agent runs outside the CRM. Set{" "}
              <code className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-cyan-300">
                VOICE_AGENT_URL
              </code>{" "}
              in your environment variables to embed or launch it directly from this page.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
            <h2 className="text-base font-semibold text-white">CRM Sync Endpoints</h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-400">
              <li>
                <code className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-emerald-300">
                  GET /api/v1/customers
                </code>{" "}
                — Fetch customer IDs, names, and phone numbers
              </li>
              <li>
                <code className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-amber-300">
                  POST /api/v1/call-results
                </code>{" "}
                — Submit completed call outcomes back to CRM
              </li>
            </ul>
            {role === "admin" ? (
              <p className="mt-3 text-xs text-slate-500">
                Manage API credentials and webhooks in Admin Settings → API &amp; Webhooks.
              </p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
