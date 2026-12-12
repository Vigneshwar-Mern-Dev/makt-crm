"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { renameCompanyPhoneAction } from "@/app/lib/call-lead-actions";

type RenamePhoneInlineProps = {
  phoneId: string;
  currentLabel: string;
};

export function RenamePhoneInline({ phoneId, currentLabel }: RenamePhoneInlineProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(currentLabel);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-black text-white">{label}</p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setEditing(true);
          }}
          className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          Rename
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={80}
          placeholder="e.g. Office Main Sim"
          autoFocus
          className="h-8 w-56 rounded-lg border border-cyan-300/40 bg-black/40 px-2.5 text-xs font-semibold text-white outline-none focus:border-cyan-300"
        />
        <button
          type="button"
          disabled={saving || !label.trim()}
          onClick={async () => {
            setSaving(true);
            setError(null);
            const res = await renameCompanyPhoneAction(phoneId, label);
            setSaving(false);
            if ("error" in res && res.error) {
              setError(res.error);
              return;
            }
            if ("label" in res && res.label) {
              setLabel(res.label);
            }
            setEditing(false);
            router.refresh();
          }}
          className="h-8 rounded-lg bg-cyan-300 px-2.5 text-[11px] font-bold text-slate-950 transition hover:bg-cyan-200 disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setLabel(currentLabel);
            setError(null);
            setEditing(false);
          }}
          className="h-8 rounded-lg border border-white/10 px-2.5 text-[11px] font-semibold text-slate-300 transition hover:bg-white/5"
        >
          Cancel
        </button>
      </div>
      {error ? <p className="text-[11px] text-rose-300">{error}</p> : null}
    </div>
  );
}
