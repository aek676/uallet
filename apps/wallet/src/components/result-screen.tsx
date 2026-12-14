import type { ComponentProps, ReactNode } from "react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
} from "@repo/ui/components/empty";
import { IconCircle } from "@repo/ui/components/icon-circle";
import { cn } from "@repo/ui/lib/utils";

import { FlowScreen } from "#/components/flow-screen";

type ResultScreenProps = {
  tone: NonNullable<ComponentProps<typeof IconCircle>["tone"]>;
  icon: ReactNode;
  title: string;
  titleClassName?: string;
  /** Under the title: what happened and what to do. */
  description?: ReactNode;
  /** The top bar's left button. */
  leading?: ReactNode;
  topBarTitle?: string;
  actions?: ReactNode;
  /** Below the description: the details (a `DetailList`) or anything else. */
  children?: ReactNode;
  /**
   * Read out as it appears, for a screen that replaces another without
   * moving the focus: `alert` interrupts (a problem), `status` waits (good
   * news).
   */
  announce?: "alert" | "status";
};

/**
 * How something ended (a payment, a charge that can't be paid, a page that
 * doesn't exist): an icon, a heading, what it means and the way on.
 */
export function ResultScreen({
  tone,
  icon,
  title,
  titleClassName,
  description,
  leading,
  topBarTitle,
  actions,
  children,
  announce,
}: ResultScreenProps) {
  // The top bar's title, when there is one, is the screen's heading.
  const Heading = topBarTitle ? "h2" : "h1";

  return (
    <FlowScreen leading={leading} title={topBarTitle} actions={actions}>
      <Empty role={announce} className="flex-none gap-4 p-0 pt-6">
        <EmptyHeader className="max-w-none gap-3">
          <IconCircle tone={tone} size="xl" className="mb-1">
            {icon}
          </IconCircle>
          <Heading
            className={cn(
              "text-2xl font-semibold tracking-tight text-balance",
              titleClassName,
            )}
          >
            {title}
          </Heading>
          {description && (
            <EmptyDescription className="flex flex-col gap-1 text-base text-pretty">
              {description}
            </EmptyDescription>
          )}
        </EmptyHeader>
      </Empty>
      {children}
    </FlowScreen>
  );
}
