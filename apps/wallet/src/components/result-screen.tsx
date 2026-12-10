import type { ReactNode } from "react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@repo/ui/components/empty";

import { FlowScreen } from "#/components/flow-screen";

const TONES = {
  primary: "bg-secondary text-primary",
  success: "bg-success-muted text-success",
  warning: "bg-warning-muted text-warning",
  destructive: "bg-destructive-muted text-destructive",
  muted: "bg-muted text-muted-foreground",
} as const;

type ResultScreenProps = {
  tone: keyof typeof TONES;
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
  /** An alert: a problem the student should hear about. */
  alert?: boolean;
};

/**
 * How something ended (a payment, a charge that can't be paid, a page that
 * doesn't exist): an icon, a heading, what it means and the way on.
 */
export function ResultScreen({
  tone,
  icon,
  title,
  titleClassName = "",
  description,
  leading,
  topBarTitle,
  actions,
  children,
  alert = false,
}: ResultScreenProps) {
  // The top bar's title, when there is one, is the screen's heading.
  const Heading = topBarTitle ? "h2" : "h1";

  return (
    <FlowScreen leading={leading} title={topBarTitle} actions={actions}>
      <Empty
        role={alert ? "alert" : undefined}
        className="flex-none gap-4 p-0 pt-6"
      >
        <EmptyHeader className="max-w-none gap-3">
          <EmptyMedia
            variant="icon"
            aria-hidden
            className={`mb-1 size-20 rounded-full [&_svg:not([class*='size-'])]:size-9 ${TONES[tone]}`}
          >
            {icon}
          </EmptyMedia>
          <Heading
            className={`text-2xl font-semibold tracking-tight text-balance ${titleClassName}`}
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
