import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowLeftIcon, XIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@repo/ui/components/button";
import { TopBar } from "@repo/ui/components/top-bar";
import { cn } from "@repo/ui/lib/utils";

import { m } from "#/paraglide/messages.js";

type FlowScreenProps = {
  /** Centered in the top bar; omit when the screen has its own heading. */
  title?: string;
  /** What the top bar's middle holds instead of a title. */
  center?: ReactNode;
  /** The top bar's left button: `CloseButton` or `BackLink`. */
  leading?: ReactNode;
  /** The screen's buttons, at the bottom. */
  actions?: ReactNode;
  /** The content's gap and top padding, in place of `gap-6 pt-4`. */
  spacing?: string;
  children: ReactNode;
};

/**
 * A screen outside the tabs (paying, a result, a payment): a top bar, the
 * content and its buttons at the bottom, within a phone's width.
 */
export function FlowScreen({
  title,
  center,
  leading,
  actions,
  spacing = "gap-6 pt-4",
  children,
}: FlowScreenProps) {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-md flex-col px-5 pb-8">
      <TopBar
        variant="plain"
        start={leading}
        center={
          center ??
          (title && (
            <h1 className="truncate text-center text-base font-semibold">
              {title}
            </h1>
          ))
        }
      />
      <main className={cn("flex flex-1 flex-col", spacing)}>{children}</main>
      {actions && <div className="flex flex-col gap-2 pt-8">{actions}</div>}
    </div>
  );
}

type CloseButtonProps = {
  onClick: () => void;
  disabled?: boolean;
};

export function CloseButton({ onClick, disabled }: CloseButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={m.wallet_close()}
      disabled={disabled}
      onClick={onClick}
    >
      <XIcon className="size-6" />
    </Button>
  );
}

/**
 * The way home from a screen outside the tabs: a link, so it opens in a new
 * tab too, that replaces this screen (back doesn't return here).
 */
export function HomeLink(
  props: Omit<ComponentProps<typeof Button>, "render" | "nativeButton">,
) {
  return (
    <Button
      size="xl"
      nativeButton={false}
      render={<Link to="/" replace />}
      {...props}
    />
  );
}

/** A back button that isn't a link: to another step, or disabled. */
export function BackButton({
  onClick,
  disabled,
}: {
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={m.wallet_back()}
      disabled={disabled}
      onClick={onClick}
    >
      <ArrowLeftIcon className="size-6" />
    </Button>
  );
}

/** Goes back to a fixed place (`replace`, so back doesn't return here). */
export function BackLink({ to }: { to: LinkProps["to"] }) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={m.wallet_back()}
      nativeButton={false}
      render={<Link to={to} replace />}
    >
      <ArrowLeftIcon className="size-6" />
    </Button>
  );
}
