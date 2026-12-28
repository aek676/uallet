import type { ReactNode } from "react";

import { IconCircle } from "@repo/ui/components/icon-circle";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";

import { FlowScreen } from "#/components/flow-screen";
import {
  type Step,
  StepProgress,
} from "#/features/sign-up/components/step-progress";

type SignUpLayoutProps = {
  /** Shows the progress in the top bar. */
  step?: Step;
  /** The top bar's left button. */
  leading?: ReactNode;
  /** Forms read from the start; the rest is centered under an icon. */
  align?: "start" | "center";
  /** Over the icon: what was just done. */
  badge?: ReactNode;
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  /** The buttons at the bottom, and what's said about them. */
  actions?: ReactNode;
  children?: ReactNode;
};

/** A step of the sign-up: what it's about, its content and its buttons. */
export function SignUpLayout({
  step,
  leading,
  align = "center",
  badge,
  icon,
  title,
  description,
  actions,
  children,
}: SignUpLayoutProps) {
  return (
    <FlowScreen
      leading={leading}
      center={step && <StepProgress step={step} />}
      actions={actions}
      spacing="gap-6 pt-4"
    >
      <header
        className={cn(
          "flex flex-col gap-3",
          align === "center" && "items-center text-center",
        )}
      >
        {badge}
        {icon && <IconCircle size="xl">{icon}</IconCircle>}
        <h1 className="text-2xl font-semibold tracking-tight text-balance outline-none">
          {title}
        </h1>
        {description && (
          <div
            className={cn(
              "flex flex-col gap-1 text-pretty text-muted-foreground",
              align === "start" && "items-start",
            )}
          >
            {description}
          </div>
        )}
      </header>
      {children}
    </FlowScreen>
  );
}

/** Something that takes a while. */
export function Progress({ children }: { children: ReactNode }) {
  return (
    <output className="flex flex-col items-center gap-3 text-center text-sm text-pretty text-muted-foreground">
      <Spinner aria-hidden className="size-7 text-primary" />
      {children}
    </output>
  );
}
