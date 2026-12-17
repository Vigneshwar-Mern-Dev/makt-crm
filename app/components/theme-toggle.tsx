"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "crm-color-scheme";
const THEME_EVENT = "crm-color-scheme-change";

function getSnapshot(): "light" | "dark" {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = meta?.getAttribute("content");
  if (content === "light" || content === "dark") return content;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage errors
  }
  return "dark";
}

function getServerSnapshot(): "light" | "dark" {
  return "dark";
}

function subscribe(callback: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && (e.newValue === "light" || e.newValue === "dark")) {
      const meta = document.querySelector('meta[name="color-scheme"]');
      meta?.setAttribute("content", e.newValue);
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function applyScheme(scheme: "light" | "dark") {
  const meta = document.querySelector('meta[name="color-scheme"]');
  meta?.setAttribute("content", scheme);
  try {
    window.localStorage.setItem(STORAGE_KEY, scheme);
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function ThemeToggle() {
  const scheme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = () => {
    applyScheme(scheme === "dark" ? "light" : "dark");
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={scheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={scheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
    >
      <span aria-hidden="true">{scheme === "dark" ? "☀️" : "🌙"}</span>
      <span className="hidden sm:inline">{scheme === "dark" ? "Light" : "Dark"}</span>
    </button>
  );
}
