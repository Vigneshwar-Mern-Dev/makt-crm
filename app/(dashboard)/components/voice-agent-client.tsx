"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { VoiceAgentCallResult, VoiceAgentSnapshot } from "@/app/lib/voice-agent-client";
import {
  syncCrmLeadsToVoiceAgentAction,
  syncVoiceAgentResultsToCrmAction,
  toggleVoiceAgentSchedulerAction,
  triggerPriorityVoiceCallAction,
} from "@/app/lib/voice-agent-actions";

function statusPillTone(value?: string) {
  if (value === "ready" || value === "ok" || value === "connected" || value === "free" || value === "completed") {
    return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
  }
  if (value === "queued" || value === "calling_enabled" || value === "outbound_calling_ready") {
    return "border-cyan-400/30 bg-cyan-400/10 text-cyan-200";
  }
  return "border-amber-400/30 bg-amber-400/10 text-amber-200";
}

function formatIstDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const mon = months[ist.getUTCMonth()];
  let h = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, "0");
  const ampm = h >= 12 ? "pm" : "am";
  h = h % 12 || 12;
  return `${dd} ${mon}, ${String(h).padStart(2, "0")}:${min} ${ampm}`;
}

function formatDuration(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "--";
  const s = Math.round(seconds);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

type GroupedVoiceContact = {
  key: string;
  phone: string;
  latest: VoiceAgentCallResult;
  calls: VoiceAgentCallResult[];
  outboundCount: number;
  inboundCount: number;
  completedCount: number;
  bestName: string | null;
  bestPlace: string | null;
  bestProperty: string | null;
};

function normalizePhoneKey(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits || phone;
}

function pickBestName(calls: VoiceAgentCallResult[]): string | null {
  const meaningful = calls.find((c) => {
    const n = (c.customer_name || "").trim();
    return n.length > 0 && n.toLowerCase() !== "customer" && n.toLowerCase() !== "unknown";
  });
  return meaningful?.customer_name?.trim() || calls.find((c) => c.customer_name?.trim())?.customer_name?.trim() || null;
}

function groupVoiceResultsByPhone(results: VoiceAgentCallResult[]): GroupedVoiceContact[] {
  const map = new Map<string, VoiceAgentCallResult[]>();
  for (const r of results) {
    const key = normalizePhoneKey(r.phone_number);
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  const groups: GroupedVoiceContact[] = [];
  for (const [key, calls] of map.entries()) {
    const sorted = [...calls].sort(
      (a, b) => new Date(b.called_at).getTime() - new Date(a.called_at).getTime(),
    );
    const latest = sorted[0];
    groups.push({
      key,
      phone: latest.phone_number,
      latest,
      calls: sorted,
      outboundCount: sorted.filter((c) => c.call_direction === "outbound").length,
      inboundCount: sorted.filter((c) => c.call_direction === "inbound").length,
      completedCount: sorted.filter((c) => c.call_status === "completed").length,
      bestName: pickBestName(sorted),
      bestPlace: sorted.find((c) => c.customer_place?.trim())?.customer_place?.trim() || null,
      bestProperty: sorted.find((c) => c.property?.trim())?.property?.trim() || null,
    });
  }
  return groups;
}

export function VoiceAgentClient({
  role,
  snapshot,
}: {
  role: "admin" | "user";
  snapshot: VoiceAgentSnapshot;
}) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const groupedResults = useMemo(() => groupVoiceResultsByPhone(snapshot.results), [snapshot.results]);

  const scheduler = snapshot.health?.outbound_scheduler;
  const readiness = snapshot.health?.readiness ?? {};
  const isPaused = Boolean(scheduler?.track_a_paused);

  async function handleToggleScheduler() {
    setBusyAction("scheduler");
    setFeedback(null);
    const nextAction = isPaused ? "start" : "stop";
    const res = await toggleVoiceAgentSchedulerAction(nextAction);
    setBusyAction(null);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else {
      setFeedback({
        ok: true,
        text: nextAction === "start" ? "Track A AI dialer started." : "Track A AI dialer paused.",
      });
      router.refresh();
    }
  }

  async function handlePushLeads() {
    setBusyAction("push");
    setFeedback(null);
    const res = await syncCrmLeadsToVoiceAgentAction(50);
    setBusyAction(null);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else if ("pushedCount" in res) {
      setFeedback({
        ok: true,
        text: `Pushed ${res.pushedCount} active CRM call lead(s) to Vobiz Track A queue.`,
      });
      router.refresh();
    }
  }

  async function handleSyncResults() {
    setBusyAction("sync");
    setFeedback(null);
    const res = await syncVoiceAgentResultsToCrmAction();
    setBusyAction(null);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else if ("updatedCount" in res) {
      setFeedback({
        ok: true,
        text: `Scanned ${res.scannedCount} Vobiz call result(s); updated ${res.updatedCount} CRM lead(s).`,
      });
      router.refresh();
    }
  }

  async function handleTriggerCall(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("trigger");
    setFeedback(null);
    const res = await triggerPriorityVoiceCallAction({ name, phone });
    setBusyAction(null);
    if ("error" in res && res.error) {
      setFeedback({ ok: false, text: res.error });
    } else if ("uniqueId" in res) {
      setName("");
      setPhone("");
      setFeedback({
        ok: true,
        text: `Priority AI call queued (${res.uniqueId} · ${res.dispatchStatus}).`,
      });
      router.refresh();
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">
            Vobiz Voice AI
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white md:text-3xl">
            Voice Agent Control Console
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Live connection to <span className="font-mono text-slate-200">{snapshot.baseUrl || "unconfigured"}</span> for priority AI dialing, Track A batch campaigns, and CRM call-result sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-3 py-1 text-xs font-bold ${
              snapshot.online
                ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
                : "border-rose-400/30 bg-rose-400/10 text-rose-200"
            }`}
          >
            {snapshot.online ? "● Vobiz Backend Online" : "● Offline / Unreachable"}
          </span>
          {snapshot.baseUrl && (
            <a
              href={`${snapshot.baseUrl}/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
            >
              API Docs
            </a>
          )}
        </div>
      </div>

      {!snapshot.configured && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
          Set <code className="font-mono text-xs">VOICE_AGENT_URL</code> and{" "}
          <code className="font-mono text-xs">VOICE_AGENT_API_KEY</code> in your server{" "}
          <code className="font-mono text-xs">.env</code> and restart <code className="font-mono text-xs">crm-next</code> to enable live dialing &amp; sync.
        </div>
      )}

      {snapshot.error && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
          Voice Agent API notice: {snapshot.error}
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            feedback.ok
              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"
              : "border-rose-400/30 bg-rose-400/10 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Telemetry & Controls */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Subsystem Readiness</h2>
            <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${statusPillTone(scheduler?.global_capacity?.state)}`}>
              Capacity: {scheduler?.global_capacity?.state || "unknown"}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
            {Object.entries(readiness).map(([key, val]) => (
              <div key={key} className="rounded-lg border border-white/10 bg-black/30 p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">{key.replace(/_/g, " ")}</p>
                <p className="mt-1 font-bold text-slate-100">{val}</p>
              </div>
            ))}
            {Object.keys(readiness).length === 0 && (
              <p className="col-span-full text-xs text-slate-500">No subsystem telemetry available yet.</p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <div className="text-xs text-slate-400">
              Track A Queued: <span className="font-bold text-white">{scheduler?.pending_track_a_count ?? 0}</span> · Mobile Priority:{" "}
              <span className="font-bold text-cyan-200">{scheduler?.pending_mobile_count ?? 0}</span>
            </div>
            {role === "admin" && snapshot.configured && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleToggleScheduler}
                  className={`h-9 rounded-lg border px-3 text-xs font-bold transition disabled:opacity-50 ${
                    isPaused
                      ? "border-emerald-400/30 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25"
                      : "border-amber-400/30 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
                  }`}
                >
                  {busyAction === "scheduler"
                    ? "Updating..."
                    : isPaused
                      ? "Resume Track A Dialer"
                      : "Pause Track A Dialer"}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handlePushLeads}
                  className="h-9 rounded-lg border border-cyan-400/30 bg-cyan-400/15 px-3 text-xs font-bold text-cyan-200 transition hover:bg-cyan-400/25 disabled:opacity-50"
                >
                  {busyAction === "push" ? "Pushing..." : "Sync 50 Leads → AI Queue"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Instant Priority Call Trigger */}
        <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
          <h2 className="text-base font-semibold text-white">Priority AI Call Trigger</h2>
          <p className="mt-1 text-xs text-slate-400">
            Queues an immediate Vobiz AI call via <code className="font-mono text-cyan-300">POST /api/mobile-triggered-contacts</code>.
          </p>
          <form className="mt-4 space-y-3" onSubmit={handleTriggerCall}>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Customer name (e.g. Arun)"
                className="h-10 rounded-lg border border-white/10 bg-black/40 px-3 text-sm text-white outline-none placeholder:text-slate-600 focus:border-cyan-400"
              />
              <input
                required
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Mobile (e.g. 9876543210)"
                className="h-10 rounded-lg border border-white/10 bg-black/40 px-3 text-sm text-white outline-none placeholder:text-slate-600 focus:border-cyan-400"
              />
            </div>
            <button
              type="submit"
              disabled={!snapshot.configured || busyAction !== null}
              className="h-10 w-full rounded-lg bg-cyan-400 px-4 text-xs font-bold text-slate-950 transition hover:bg-cyan-300 disabled:opacity-50"
            >
              {busyAction === "trigger" ? "Queueing AI Call..." : "Trigger Priority AI Call Now"}
            </button>
          </form>
        </div>
      </div>

      {/* Call Results Table */}
      <div className="rounded-2xl border border-white/10 bg-[#0b0f17] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Recent Vobiz AI Call Results</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Latest outcomes recorded by Vobiz across Inbound, Track A, and Mobile-Triggered calls.
            </p>
          </div>
          {role === "admin" && snapshot.configured && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSyncResults}
              className="h-9 rounded-lg border border-emerald-400/30 bg-emerald-400/15 px-3 text-xs font-bold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-50"
            >
              {busyAction === "sync" ? "Syncing..." : "Sync Results → CRM Leads"}
            </button>
          )}
        </div>

        <div className="mt-4 max-h-[540px] overflow-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#0b0f17] uppercase tracking-[0.12em] text-slate-500">
              <tr>
                <th className="border-b border-white/10 py-2.5">Latest ID</th>
                <th className="border-b border-white/10 py-2.5">Phone / Attempts</th>
                <th className="border-b border-white/10 py-2.5">Latest Status</th>
                <th className="border-b border-white/10 py-2.5">Duration</th>
                <th className="border-b border-white/10 py-2.5">Captured Name / Place</th>
                <th className="border-b border-white/10 py-2.5">Property</th>
                <th className="border-b border-white/10 py-2.5 text-right">Last Called</th>
                <th className="border-b border-white/10 py-2.5 text-right">History</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {groupedResults.map((g) => {
                const isExpanded = expandedKey === g.key;
                return (
                  <Fragment key={g.key}>
                    <tr
                      onClick={() => setExpandedKey(isExpanded ? null : g.key)}
                      className="cursor-pointer transition hover:bg-white/[0.03]"
                    >
                      <td className="py-2.5 font-mono text-[11px] text-cyan-300">{g.latest.unique_id}</td>
                      <td className="py-2.5">
                        <div className="font-medium text-slate-200">{g.phone}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {g.calls.length} {g.calls.length === 1 ? "call" : "calls"} ({g.outboundCount} out / {g.inboundCount} in)
                        </div>
                      </td>
                      <td className="py-2.5">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusPillTone(g.latest.call_status)}`}>
                          {g.latest.call_direction} · {g.latest.call_status}
                        </span>
                      </td>
                      <td className="py-2.5 font-mono text-slate-300">
                        {formatDuration(g.latest.duration_seconds)}
                      </td>
                      <td className="py-2.5 text-slate-300">
                        {g.bestName || "--"}
                        {g.bestPlace ? ` · ${g.bestPlace}` : ""}
                      </td>
                      <td className="py-2.5 uppercase text-slate-300">{g.bestProperty || "--"}</td>
                      <td suppressHydrationWarning className="py-2.5 text-right text-slate-400">
                        {formatIstDateTime(g.latest.called_at)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedKey(isExpanded ? null : g.key);
                          }}
                          className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
                        >
                          {isExpanded ? "Hide ▴" : `Expand (${g.calls.length}) ▾`}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={8} className="bg-black/40 p-4">
                          <div className="grid gap-4 md:grid-cols-3">
                            <div className="rounded-xl border border-white/10 bg-[#0b0f17] p-3.5">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Contact Summary
                              </p>
                              <dl className="mt-2.5 space-y-1.5 text-xs">
                                <div className="flex justify-between gap-2">
                                  <dt className="text-slate-400">Phone</dt>
                                  <dd className="font-mono text-slate-200">{g.phone}</dd>
                                </div>
                                <div className="flex justify-between gap-2">
                                  <dt className="text-slate-400">Name</dt>
                                  <dd className="font-semibold text-white">{g.bestName || "--"}</dd>
                                </div>
                                <div className="flex justify-between gap-2">
                                  <dt className="text-slate-400">Place</dt>
                                  <dd className="text-slate-200">{g.bestPlace || "--"}</dd>
                                </div>
                                <div className="flex justify-between gap-2">
                                  <dt className="text-slate-400">Property</dt>
                                  <dd className="uppercase text-slate-200">{g.bestProperty || "--"}</dd>
                                </div>
                                <div className="flex justify-between gap-2">
                                  <dt className="text-slate-400">Completed</dt>
                                  <dd className="text-emerald-300">
                                    {g.completedCount} of {g.calls.length}
                                  </dd>
                                </div>
                              </dl>
                            </div>

                            <div className="rounded-xl border border-white/10 bg-[#0b0f17] p-3.5 md:col-span-2">
                              <div className="flex items-center justify-between">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                  AI Call History
                                </p>
                                <span className="text-[10px] text-slate-400">{g.calls.length} total</span>
                              </div>
                              <div className="mt-2.5 max-h-60 divide-y divide-white/[0.06] overflow-y-auto pr-1">
                                {g.calls.map((c) => (
                                  <div key={c.unique_id} className="space-y-1.5 py-2.5 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-[11px] text-cyan-300">{c.unique_id}</span>
                                        <span
                                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusPillTone(c.call_status)}`}
                                        >
                                          {c.call_direction} · {c.call_status}
                                        </span>
                                        <span className="font-mono text-[11px] text-slate-400">
                                          {formatDuration(c.duration_seconds)}
                                        </span>
                                        <span className="text-slate-300">
                                          {c.customer_name || "--"}
                                          {c.customer_place ? ` · ${c.customer_place}` : ""}
                                          {c.property ? ` · ${c.property.toUpperCase()}` : ""}
                                        </span>
                                      </div>
                                      <span suppressHydrationWarning className="text-[11px] text-slate-400">
                                        {formatIstDateTime(c.called_at)}
                                      </span>
                                    </div>
                                    {(c.summary || c.transcript) && (
                                      <div className="rounded-lg border border-white/10 bg-black/40 p-2.5 text-[11px] leading-relaxed text-slate-300 whitespace-pre-wrap">
                                        {c.summary || c.transcript}
                                      </div>
                                    )}
                                    {c.recording_url && (
                                      <audio
                                        controls
                                        preload="none"
                                        src={c.recording_url}
                                        className="h-8 w-full max-w-md"
                                      />
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {groupedResults.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    No Vobiz call results recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
