// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({
  Bricolage_Grotesque: () => ({ variable: "--font-display" }),
  Figtree: () => ({ variable: "--font-body" }),
  Schibsted_Grotesk: () => ({ variable: "--font-landing" }),
}));
vi.mock("@/components/site-nav", () => ({ SiteNav: () => null }));

import { metadata } from "@/app/layout";
import { DIMENSION_KEYS, DIMENSIONS } from "@/lib/assessment/dimensions";

import { Landing } from "./landing";
import { FIRST_ATTEMPT, RETAKE } from "./sample-answer";

describe("Landing", () => {
  it("presents Chittle as an interview practice and story-rehearsal platform", () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? "";

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/interview/i);
    expect(text).toMatch(/Target Roles/i);
    expect(text).toMatch(/Story Bank/i);
    expect(text).toMatch(/Behavioural/);
    expect(text).toMatch(/Intro & Pitch/);
    expect(text).toMatch(/Opinion \/ Case/);
    expect(text).toMatch(/Project \/ Technical Walkthrough/);
    expect(text).toMatch(/cue cards/i);
    expect(text).toMatch(/follow-up/i);
    expect(text).toMatch(/Role Brief/i);
    expect(screen.getAllByRole("link", { name: "Get started with email" })).toHaveLength(2);
  });

  it("has the sections the header links to", () => {
    const { container } = render(<Landing />);
    for (const id of ["how-it-works", "scoring", "questions"]) {
      expect(container.querySelector(`#${id}`)).toBeInTheDocument();
    }
  });

  it("shows a sample answer whose retake scores higher, within each dimension's maximum", () => {
    for (const key of DIMENSION_KEYS) {
      expect(FIRST_ATTEMPT[key]).toBeLessThan(RETAKE[key]);
      expect(RETAKE[key]).toBeLessThanOrEqual(DIMENSIONS[key].max);
    }
  });

  it("removes all leftover general impromptu-speaking references", () => {
    const { container } = render(<Landing />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/impromptu/i);
    expect(text).not.toMatch(/Everyday life/i);
    expect(text).not.toMatch(/Storytelling/i);
    expect(text).not.toMatch(/Work & presentations/i);
    expect(text).not.toMatch(/random topic/i);
  });
});

describe("Root metadata", () => {
  it("describes Chittle as an interview practice and story-rehearsal platform", () => {
    expect(metadata.title).toEqual(expect.stringMatching(/interview/i));
    expect(metadata.description).toEqual(expect.stringMatching(/interview/i));
    expect(metadata.description).toEqual(expect.stringMatching(/Story Bank/i));
    expect(metadata.description).not.toEqual(expect.stringMatching(/random topic/i));
  });
});
