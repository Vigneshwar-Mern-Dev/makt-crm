"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

type OnboardingWelcomeModalProps = {
  orgName: string;
  orgSlug: string;
  phoneCount: number;
  waConnectedCount: number;
  isSetupIncomplete: boolean;
};

export function OnboardingWelcomeModal({
  orgName,
  orgSlug,
  phoneCount,
  waConnectedCount,
  isSetupIncomplete,
}: OnboardingWelcomeModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [flipping, setFlipping] = useState(false);

  const storageKey = `planle_onboarding_seen_${orgSlug}`;

  const openModal = (initialStep: 1 | 2 = 1) => {
    setStep(initialStep);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  };

  const closeModal = () => {
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // Ignore storage errors in private browsing
    }
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
  };

  useEffect(() => {
    if (!isSetupIncomplete) return;
    try {
      if (window.localStorage.getItem(storageKey) === "1") return;
    } catch {
      // Continue if localStorage unavailable
    }
    const timer = window.setTimeout(() => {
      openModal(phoneCount === 0 ? 1 : 2);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSetupIncomplete, storageKey]);

  const switchStep = (nextStep: 1 | 2) => {
    if (nextStep === step) return;
    setFlipping(true);
    window.setTimeout(() => {
      setStep(nextStep);
      setFlipping(false);
    }, 180);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => openModal(1)}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-400/15 px-3 text-xs font-bold text-cyan-200 transition hover:bg-cyan-400/25"
      >
        ✨ Setup Guide
      </button>

      <style jsx>{`
        dialog.onboarding-dialog:modal {
          overscroll-behavior: contain;
          background: transparent;
          border: none;
          padding: 0;
          max-width: 40rem;
          width: calc(100% - 1.5rem);
          max-height: calc(100dvh - 2rem);
          margin: auto;
          overflow-y: auto;
        }
        @media (prefers-reduced-motion: reduce) {
          .onboarding-card-enter {
            animation: none !important;
          }
          .onboarding-card-flip {
            transition: none !important;
          }
        }
        dialog.onboarding-dialog::backdrop {
          background: rgba(2, 6, 23, 0.78);
          backdrop-filter: blur(8px);
          overflow: hidden;
          overscroll-behavior: contain;
        }
        @keyframes cardCelebrateIn {
          0% {
            opacity: 0;
            transform: perspective(1200px) translateY(36px) rotateX(18deg) rotateY(-20deg) scale(0.84);
          }
          65% {
            opacity: 1;
            transform: perspective(1200px) translateY(-4px) rotateX(-2deg) rotateY(4deg) scale(1.015);
          }
          100% {
            opacity: 1;
            transform: perspective(1200px) translateY(0) rotateX(0deg) rotateY(0deg) scale(1);
          }
        }
        .onboarding-card-enter {
          animation: cardCelebrateIn 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards;
          transform-style: preserve-3d;
        }
        .onboarding-card-flip {
          transition: transform 0.22s ease, opacity 0.18s ease;
          transform-style: preserve-3d;
        }
        .onboarding-card-flipping {
          transform: perspective(1200px) rotateY(16deg) scale(0.95);
          opacity: 0.35;
        }
      `}</style>

      <dialog
        ref={dialogRef}
        aria-labelledby="onboarding-modal-title"
        {...({ closedby: "any" } as Record<string, string>)}
        onClose={closeModal}
        className="onboarding-dialog"
      >
        <div
          className={`onboarding-card-enter onboarding-card-flip relative rounded-2xl border border-cyan-400/30 bg-[#0b1220] p-4 text-slate-100 shadow-[0_25px_80px_rgba(6,182,212,0.22)] sm:p-6 md:p-7 ${
            flipping ? "onboarding-card-flipping" : ""
          }`}
        >
          {/* Celebration Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="inline-flex max-w-full items-center gap-2 truncate rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                <span>🎉</span>
                <span className="truncate">Welcome to {orgName}</span>
              </div>
              <h1 id="onboarding-modal-title" className="mt-3 text-xl font-extrabold text-white md:text-2xl">
                {step === 1
                  ? "Step 1: Install & Pair Mobile Call Tracker"
                  : "Step 2: Connect WhatsApp Automation"}
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                {step === 1
                  ? "Download the Android companion app to sync live calls, missed leads, and AI Voice handoff."
                  : "Link your business WhatsApp via QR scan to send instant multi-language replies & forms."}
              </p>
            </div>

            <button
              type="button"
              onClick={closeModal}
              aria-label="Close setup guide"
              className="shrink-0 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-300 transition hover:bg-white/10"
            >
              ✕
            </button>
          </div>

          {/* Step Indicator Pills */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => switchStep(1)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                step === 1
                  ? "bg-cyan-400 text-slate-950"
                  : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              1. Mobile App {phoneCount > 0 ? "✓" : ""}
            </button>
            <button
              type="button"
              onClick={() => switchStep(2)}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                step === 2
                  ? "bg-emerald-400 text-slate-950"
                  : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              2. WhatsApp QR {waConnectedCount > 0 ? "✓" : ""}
            </button>
          </div>

          {/* Step Content */}
          {step === 1 ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-xl border border-cyan-400/20 bg-cyan-950/25 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-white">Planle CRM Call Tracker (Android)</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Required on your sales/company phone to track incoming &amp; missed calls.
                    </p>
                  </div>
                  <a
                    href="/downloads/makt-tracker.apk"
                    download="makt-tracker.apk"
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-cyan-400 px-4 text-xs font-extrabold text-slate-950 transition hover:bg-cyan-300"
                  >
                    📲 Download Android APK
                  </a>
                </div>
              </div>

              <ol className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-4 text-xs text-slate-300">
                <li>
                  <span className="font-bold text-cyan-300">1. Install APK:</span> Download and open{" "}
                  <code className="rounded bg-white/10 px-1 py-0.5 text-[11px]">makt-tracker.apk</code> on your
                  Android phone (allow <em>Install unknown apps</em> if prompted).
                </li>
                <li>
                  <span className="font-bold text-cyan-300">2. Grant Permissions:</span> Allow Call Log, Phone State,
                  Contacts, and tap <strong>Allow Call Control</strong> + <strong>Enable Overlay</strong>.
                </li>
                <li>
                  <span className="font-bold text-cyan-300">3. Generate Pairing Code:</span> Open{" "}
                  <strong>Call Center → Company Phones</strong> and click{" "}
                  <strong>Enroll New Phone (Pairing Code)</strong>.
                </li>
                <li>
                  <span className="font-bold text-cyan-300">4. Pair &amp; Connect:</span> Open{" "}
                  <strong>CRM Setup</strong> in the app, enter your 6-digit Pairing Code, and tap{" "}
                  <strong>Pair &amp; Connect</strong>.
                </li>
              </ol>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <Link
                  href="/admin/calls/phones"
                  onClick={closeModal}
                  className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-white transition hover:bg-white/10 sm:w-auto"
                >
                  Open Company Phones →
                </Link>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="h-10 rounded-xl px-3 text-xs font-semibold text-slate-400 hover:text-white"
                  >
                    Skip for now
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => switchStep(2)}
                    className="h-10 rounded-xl bg-emerald-400 px-4 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-300"
                  >
                    Next: WhatsApp Setup →
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-950/25 p-4">
                <p className="text-sm font-bold text-white">WhatsApp Automation &amp; QR Link</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Automatically send welcome greetings, language options, intro videos, and application form links after missed or answered calls.
                </p>
              </div>

              <ol className="space-y-2.5 rounded-xl border border-white/10 bg-black/30 p-4 text-xs text-slate-300">
                <li>
                  <span className="font-bold text-emerald-300">1. Open WhatsApp Console:</span> Go to{" "}
                  <strong>WhatsApp → Overview</strong> and click <strong>Generate QR</strong>.
                </li>
                <li>
                  <span className="font-bold text-emerald-300">2. Open Linked Devices:</span> On your business phone,
                  open <strong>WhatsApp → ⋮ / Settings → Linked Devices → Link a Device</strong>.
                </li>
                <li>
                  <span className="font-bold text-emerald-300">3. Scan QR Code:</span> Point your phone camera at the
                  QR code in CRM until the account status turns <strong>CONNECTED</strong>.
                </li>
                <li>
                  <span className="font-bold text-emerald-300">4. Map &amp; Customize:</span> Link your Company Phone to
                  your WhatsApp sender and customize templates in <strong>WhatsApp → Settings</strong>.
                </li>
              </ol>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => switchStep(1)}
                  className="h-10 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-slate-200 transition hover:bg-white/10"
                >
                  ← Back
                </button>
                <div className="flex items-center gap-2">
                  <Link
                    href="/admin/whatsapp"
                    onClick={closeModal}
                    className="inline-flex h-10 items-center rounded-xl bg-emerald-400 px-4 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-300"
                  >
                    Open WhatsApp QR Setup →
                  </Link>
                  <button
                    type="button"
                    onClick={closeModal}
                    className="h-10 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-white transition hover:bg-white/10"
                  >
                    Done ✓
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
