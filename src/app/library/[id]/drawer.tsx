"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

import { CloseIcon } from "@/components/icons";

/**
 * A native `<dialog>` drawer's state. `open(value)` shows it with `value` (what to show in it), and
 * `onClosed(value)` runs once it has closed, to return focus to whatever opened it. Spread
 * `dialogProps` onto the `<dialog>`; it closes on Esc, from `close()` and from a click on the backdrop.
 */
export function useDrawer<T>(onClosed: (value: T) => void) {
  // A new object on every open, so reopening straight after closing reruns the effect even if a late `close` is pending.
  const [opened, setOpened] = useState<{ value: T } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdrop = useRef(false);

  useEffect(() => {
    if (opened && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
    }
  }, [opened]);

  return {
    value: opened?.value ?? null,
    open: (value: T) => setOpened({ value }),
    close: () => dialog.current?.close(),
    dialogProps: {
      ref: dialog,
      onClose() {
        pointerDownOnBackdrop.current = false;
        // Browsers fire `close` after a task, so it can arrive once the drawer has already been reopened.
        if (dialog.current?.open) return;
        if (opened) onClosed(opened.value);
        setOpened(null);
      },
      onPointerDown(event: PointerEvent<HTMLDialogElement>) {
        pointerDownOnBackdrop.current = event.target === event.currentTarget;
      },
      // Only close on backdrop click when the pointer gesture both started and ended on the backdrop,
      // so dragging a text selection from inside the drawer onto the backdrop doesn't discard edits.
      onClick(event: MouseEvent<HTMLDialogElement>) {
        const startedOnBackdrop = pointerDownOnBackdrop.current;
        pointerDownOnBackdrop.current = false;
        if (startedOnBackdrop && event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      },
    },
  };
}

export function DrawerCloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="drawer-close" aria-label="Close" onClick={onClick}>
      <CloseIcon size={20} />
    </button>
  );
}
