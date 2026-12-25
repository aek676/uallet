import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import type * as React from "react";

/**
 * The app's sections at the bottom of a phone's screen. Its items share the
 * width; pad the page's bottom (`pb-28`) so nothing hides behind it.
 */
function BottomNav({
  className,
  children,
  ...props
}: React.ComponentProps<"nav">) {
  return (
    <nav
      data-slot="bottom-nav"
      className={cn(
        "fixed inset-x-0 bottom-0 z-10 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur",
        className,
      )}
      {...props}
    >
      <div className="mx-auto grid h-20 max-w-md auto-cols-fr grid-flow-col items-center gap-2 px-3">
        {children}
      </div>
    </nav>
  );
}

/**
 * A section: an icon over its name. Render it as the router's link
 * (`render={<Link to="/" />}`); the current page (`aria-current="page"`, as
 * router links set it) is highlighted.
 */
function BottomNavItem({
  className,
  render,
  ...props
}: useRender.ComponentProps<"a">) {
  return useRender({
    defaultTagName: "a",
    props: mergeProps<"a">(
      {
        className: cn(
          "flex flex-col items-center gap-1 rounded-2xl px-1 py-2 text-center text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-secondary aria-[current=page]:text-secondary-foreground [&_svg:not([class*='size-'])]:size-6",
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: "bottom-nav-item" },
  });
}

export { BottomNav, BottomNavItem };
