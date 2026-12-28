import { useEffect } from "react";

/**
 * Moves the focus to the screen that just appeared: its field, or its heading,
 * so a screen reader announces where the student is.
 */
export function useFocusOnMount(selector = "main h1") {
  useEffect(() => {
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) return;
    if (target.tagName === "H1") target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [selector]);
}
