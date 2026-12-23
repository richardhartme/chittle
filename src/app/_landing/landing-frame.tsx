"use client";

import type { ReactNode } from "react";

function trackVisibility(element: HTMLDivElement | null) {
  if (!element) return;
  element.dataset.active = "";
  return () => {
    delete element.dataset.active;
  };
}

/**
 * Wraps the landing page in `.landing` and removes `data-active` while Next.js's `<Activity>`
 * route cache hides it, so `body:has(.landing[data-active])` doesn't leak onto other routes.
 */
export function LandingFrame({ children }: { children: ReactNode }) {
  return (
    <div className="landing" data-active="" ref={trackVisibility}>
      {children}
    </div>
  );
}
