// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { THEME_SCRIPT } from "@/lib/theme";

import { ThemeToggle } from "./theme-toggle";

const theme = () => document.documentElement.getAttribute("data-theme");
const button = () => screen.getByRole("button", { name: /^Theme: / });

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("ThemeToggle", () => {
  it("starts light, then moves to dark, to system and back, remembering each choice", async () => {
    render(<ThemeToggle />);
    expect(theme()).toBeNull();

    await userEvent.click(button());
    expect(theme()).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");

    await userEvent.click(button());
    expect(theme()).toBe("system");
    expect(localStorage.getItem("theme")).toBe("system");

    await userEvent.click(button());
    expect(theme()).toBeNull();
    expect(localStorage.getItem("theme")).toBeNull();
  });

  it("applies the stored theme when it mounts", () => {
    localStorage.setItem("theme", "dark");

    render(<ThemeToggle />);

    expect(theme()).toBe("dark");
  });

  it("follows a theme chosen in another tab", () => {
    render(<ThemeToggle />);

    localStorage.setItem("theme", "system");
    fireEvent(window, new StorageEvent("storage", { key: "theme", newValue: "system" }));

    expect(theme()).toBe("system");
  });

  it("names each state for screen readers", () => {
    render(<ThemeToggle />);

    for (const name of ["Theme: system", "Theme: light", "Theme: dark"]) {
      expect(screen.getByText(name)).toHaveClass("sr-only");
    }
  });

  it("registers only one window storage listener even when mounted twice", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const { unmount } = render(
      <>
        <ThemeToggle />
        <ThemeToggle labelled />
      </>,
    );

    const storageAdds = addSpy.mock.calls.filter(([type]) => type === "storage");
    expect(storageAdds).toHaveLength(1);

    unmount();
    const storageRemoves = removeSpy.mock.calls.filter(([type]) => type === "storage");
    expect(storageRemoves).toHaveLength(1);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });
});

describe("THEME_SCRIPT", () => {
  // oxlint-disable-next-line typescript/no-implied-eval -- executes the inline <script> string under test
  const run = () => new Function(THEME_SCRIPT)();

  it("applies a stored dark or system theme", () => {
    localStorage.setItem("theme", "dark");
    run();
    expect(theme()).toBe("dark");

    localStorage.setItem("theme", "system");
    run();
    expect(theme()).toBe("system");
  });

  it("leaves the default light theme for anything else", () => {
    localStorage.setItem("theme", "sepia");
    run();
    expect(theme()).toBeNull();
  });
});
