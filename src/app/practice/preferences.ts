import { isMode, type Mode } from "@/lib/practice";

export const MODE_KEY = "chittle:practice-mode";
export const VIRTUAL_INTERVIEWER_KEY = "chittle:virtual-interviewer";

// Browser storage can be unavailable (private windows, blocked site data), so every access is
// guarded and callers fall back to defaults.
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered; the choice still applies to this session.
  }
}

/** The last recording mode remembered in this browser, or null when unset/unavailable. */
export function readStoredMode(): Mode | null {
  const value = readStorage(MODE_KEY);
  return isMode(value) ? value : null;
}

/** Remembers the speaker's recording mode in this browser, ignoring storage errors. */
export function storeMode(mode: Mode): void {
  writeStorage(MODE_KEY, mode);
}

/** The last Virtual Interviewer choice remembered in this browser, or null when unset/unavailable. */
export function readStoredInterviewer(): boolean | null {
  const value = readStorage(VIRTUAL_INTERVIEWER_KEY);
  if (value === "1") return true;
  if (value === "0") return false;
  return null;
}

/** Remembers the speaker's Virtual Interviewer choice in this browser, ignoring storage errors. */
export function storeInterviewer(enabled: boolean): void {
  writeStorage(VIRTUAL_INTERVIEWER_KEY, enabled ? "1" : "0");
}

/** Subscribes to cross-tab `storage` events for `useSyncExternalStore`. */
export function subscribeToStorage(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}
