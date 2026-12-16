"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VoiceAgentSnapshot } from "@/app/lib/voice-agent-client";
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

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="uppercase tracking-[0.12em] text-slate-500">
              <tr>
                <th className="border-b border-white/10 py-2.5">ID</th>
                <th className="border-b border-white/10 py-2.5">Phone</th>
                <th className="border-b border-white/10 py-2.5">Direction / Status</th>
                <th className="border-b border-white/10 py-2.5">Captured Name / Place</th>
                <th className="border-b border-white/10 py-2.5">Property</th>
                <th className="border-b border-white/10 py-2.5 text-right">Called At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {snapshot.results.map((r) => (
                <tr key={r.unique_id}>
                  <td className="py-2.5 font-mono text-[11px] text-cyan-300">{r.unique_id}</td>
                  <td className="py-2.5 font-medium text-slate-200">{r.phone_number}</td>
                  <td className="py-2.5">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusPillTone(r.call_status)}`}>
                      {r.call_direction} · {r.call_status}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-300">
                    {r.customer_name || "--"}
                    {r.customer_place ? ` · ${r.customer_place}` : ""}
                  </td>
                  <td className="py-2.5 uppercase text-slate-300">{r.property || "--"}</td>
                  <td suppressHydrationWarning className="py-2.5 text-right text-slate-400">
                    {formatIstDateTime(r.called_at)}
                  </td>
                </tr>
              ))}
              {snapshot.results.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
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
