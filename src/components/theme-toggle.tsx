"use client";

import { useEffect } from "react";

import { applyTheme, nextTheme, saveTheme, storedTheme, THEME_STORAGE_KEY } from "@/lib/theme";

const svg = { "aria-hidden": true, viewBox: "0 0 24 24", width: 20, height: 20 } as const;
const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

let storageSubscribers = 0;

function onThemeStorage(event: StorageEvent) {
  if (event.key === THEME_STORAGE_KEY || event.key === null) applyTheme(storedTheme());
}

/**
 * Cycles the colour theme: light, dark, system. It renders all three states and globals.css shows
 * the one matching <html>'s data-theme, so the right one shows before React loads. `labelled` shows
 * the state's name beside its icon, as in the narrow-screen menu.
 */
export function ThemeToggle({ labelled = false }: { labelled?: boolean }) {
  const label = labelled ? "theme-label" : "sr-only";
  useEffect(() => {
    // Re-applies the stored theme after React's development remount clears <html>'s attributes.
    applyTheme(storedTheme());
    // ThemeToggle is mounted in both the header and the mobile nav menu; share one window listener.
    if (storageSubscribers === 0) {
      window.addEventListener("storage", onThemeStorage);
    }
    storageSubscribers += 1;
    return () => {
      storageSubscribers -= 1;
      if (storageSubscribers === 0) {
        window.removeEventListener("storage", onThemeStorage);
      }
    };
  }, []);

  return (
    <button type="button" className="theme-toggle" onClick={() => saveTheme(nextTheme(storedTheme()))}>
      <span className="theme-system">
        <svg {...svg}>
          <rect x="3" y="4" width="18" height="12" rx="2" {...stroke} />
          <path d="M8 20h8M12 16v4" {...stroke} />
        </svg>
        <span className={label}>Theme: system</span>
      </span>
      <span className="theme-light">
        <svg {...svg}>
          <circle cx="12" cy="12" r="4" {...stroke} />
          <path
            d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            {...stroke}
          />
        </svg>
        <span className={label}>Theme: light</span>
      </span>
      <span className="theme-dark">
        <svg {...svg}>
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" {...stroke} />
        </svg>
        <span className={label}>Theme: dark</span>
      </span>
    </button>
  );
}
