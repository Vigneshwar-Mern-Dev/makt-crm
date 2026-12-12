"use client";

import { useState } from "react";

type MediaFileInfo = {
  exists: boolean;
  sizeBytes: number;
  updatedAt: string | null;
  url: string;
};

type Props = {
  initialBrochure: MediaFileInfo;
  initialVideo: MediaFileInfo;
};

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function WhatsAppMediaManager({ initialBrochure, initialVideo }: Props) {
  const [brochure, setBrochure] = useState(initialBrochure);
  const [video, setVideo] = useState(initialVideo);
  const [uploading, setUploading] = useState<"brochure" | "video" | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function handleUpload(kind: "brochure" | "video", file: File | null) {
    if (!file) return;
    setUploading(kind);
    setFeedback(null);

    try {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);

      const res = await fetch("/api/admin/whatsapp/media", {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: "err", text: json.error || "Upload failed." });
        return;
      }

      const info: MediaFileInfo = {
        exists: true,
        sizeBytes: json.sizeBytes,
        updatedAt: json.updatedAt,
        url: json.url,
      };
      if (kind === "brochure") setBrochure(info);
      else setVideo(info);
      setFeedback({
        kind: "ok",
        text: `${kind === "brochure" ? "Brochure PDF" : "Intro Video"} updated (${formatBytes(json.sizeBytes)}).`,
      });
    } catch {
      setFeedback({ kind: "err", text: "Network error while uploading." });
    } finally {
      setUploading(null);
    }
  }

  return (
    <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
            Auto-Attach Media (Baileys Native Send)
          </p>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Brochure PDF &amp; Intro Video
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Replace your ATM Franchise PDF or MP4 anytime. Files send natively inside WhatsApp with no links.
          </p>
        </div>
        {feedback ? (
          <span
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
              feedback.kind === "ok"
                ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
                : "border-rose-400/30 bg-rose-400/10 text-rose-200"
            }`}
          >
            {feedback.text}
          </span>
        ) : null}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Brochure PDF */}
        <div className="rounded-lg border border-white/10 bg-black/25 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">Brochure PDF</p>
              <p className="mt-0.5 text-xs text-slate-400">
                {brochure.exists
                  ? `${formatBytes(brochure.sizeBytes)} · Updated ${brochure.updatedAt?.slice(0, 10) || ""}`
                  : "Not uploaded yet"}
              </p>
            </div>
            {brochure.exists ? (
              <a
                href={brochure.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-white/10 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-white/5"
              >
                Preview
              </a>
            ) : null}
          </div>
          <label className="mt-3 inline-flex h-9 cursor-pointer items-center rounded-lg bg-cyan-300 px-3 text-xs font-semibold text-slate-950 transition hover:bg-cyan-200">
            {uploading === "brochure" ? "Uploading..." : "Replace PDF"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              disabled={uploading !== null}
              onChange={(e) => handleUpload("brochure", e.target.files?.[0] || null)}
            />
          </label>
        </div>

        {/* Intro Video */}
        <div className="rounded-lg border border-white/10 bg-black/25 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">Intro Video (MP4)</p>
              <p className="mt-0.5 text-xs text-slate-400">
                {video.exists
                  ? `${formatBytes(video.sizeBytes)} · Updated ${video.updatedAt?.slice(0, 10) || ""}`
                  : "Not uploaded yet"}
              </p>
            </div>
            {video.exists ? (
              <a
                href={video.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-white/10 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-white/5"
              >
                Preview
              </a>
            ) : null}
          </div>
          <label className="mt-3 inline-flex h-9 cursor-pointer items-center rounded-lg bg-cyan-300 px-3 text-xs font-semibold text-slate-950 transition hover:bg-cyan-200">
            {uploading === "video" ? "Uploading..." : "Replace MP4"}
            <input
              type="file"
              accept="video/mp4,.mp4"
              className="hidden"
              disabled={uploading !== null}
              onChange={(e) => handleUpload("video", e.target.files?.[0] || null)}
            />
          </label>
        </div>
      </div>
    </section>
  );
}
