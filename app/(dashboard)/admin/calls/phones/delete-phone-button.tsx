"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteCompanyPhoneAction } from "@/app/lib/call-lead-actions";

export function DeletePhoneButton({ phoneId, phoneLabel }: { phoneId: string; phoneLabel: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    const res = await deleteCompanyPhoneAction(phoneId);
    setDeleting(false);
    if (res?.error) {
      setError(res.error);
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  if (confirming) {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={deleting}
            onClick={handleDelete}
            className="rounded border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-200 transition hover:bg-rose-500/35 disabled:opacity-50"
            title={`Confirm delete ${phoneLabel}`}
          >
            {deleting ? "Deleting..." : "Confirm"}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => {
              setConfirming(false);
              setError(null);
            }}
            className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition hover:bg-white/10"
          >
            Cancel
          </button>
        </div>
        {error && <p className="text-[10px] text-rose-300">{error}</p>}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      className="rounded border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/20"
      title={`Remove ${phoneLabel}`}
    >
      Delete
    </button>
  );
}
