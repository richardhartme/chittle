import { within } from "@testing-library/dom";
import { JSDOM } from "jsdom";
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";

/**
 * Prerenders an async Server Component tree and parses the resulting HTML into a JSDOM document
 * so tests can assert with semantic Testing Library queries (`getByRole`, `getByText`, etc.)
 * instead of brittle raw HTML string matching.
 */
export async function renderServerComponent(element: ReactNode) {
  const { prelude } = await prerender(element, { onError: () => {} });
  const html = await new Response(prelude).text();
  const dom = new JSDOM(html);
  return {
    html,
    document: dom.window.document,
    ...within(dom.window.document.body),
  };
}
