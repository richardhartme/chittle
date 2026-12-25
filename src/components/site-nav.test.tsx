// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/auth/actions", () => ({ logout: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: vi.fn() }));

import { getCurrentUser } from "@/lib/auth/session";

import { SiteNav } from "./site-nav";

describe("SiteNav", () => {
  it("links to the landing page's sections and sign-in when signed out", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    render(await SiteNav());

    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["How it works", "/#how-it-works"],
      ["Scoring", "/#scoring"],
      ["Questions", "/#questions"],
      ["Sign in", "/login"],
    ]);
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Theme: / })).toBeInTheDocument();
  });

  it("links to the interview-focused signed-in pages and offers the theme and sign-out", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: "u",
      email: "a@example.com",
      llmProvider: null,
      createdAt: new Date(),
    });
    render(await SiteNav());

    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Home", "/"],
      ["Practise", "/practice"],
      ["Stories", "/stories"],
      ["Roles", "/roles"],
      ["Library", "/library"],
      ["Account", "/account"],
    ]);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Theme: / })).toBeInTheDocument();
  });
});
