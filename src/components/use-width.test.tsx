// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useWidth } from "./use-width";

afterEach(() => vi.unstubAllGlobals());

function ConditionalChart({ visible }: { visible: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>(300);
  return visible ? <div ref={ref}>{width}</div> : <p>Hidden</p>;
}

describe("useWidth", () => {
  it("attaches ResizeObserver when the target element mounts conditionally and updates width", () => {
    let observerCallback: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    }

    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    const { rerender, unmount } = render(<ConditionalChart visible={false} />);
    expect(observe).not.toHaveBeenCalled();

    rerender(<ConditionalChart visible={true} />);
    expect(observe).toHaveBeenCalledTimes(1);
    expect(screen.getByText("300")).toBeInTheDocument();

    act(() => {
      observerCallback?.([{ contentRect: { width: 512.4 } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    expect(screen.getByText("512")).toBeInTheDocument();

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
