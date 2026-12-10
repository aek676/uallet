import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

export function useFocusOnNavigation() {
  const router = useRouter();

  useEffect(
    () =>
      router.subscribe("onRendered", ({ fromLocation, pathChanged }) => {
        if (!fromLocation || !pathChanged) return;
        const target =
          document.querySelector<HTMLElement>("main h1") ??
          document.querySelector<HTMLElement>("main");
        if (!target) return;
        if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }),
    [router],
  );
}
