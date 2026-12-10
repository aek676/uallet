import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Card, CardContent } from "@repo/ui/components/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@repo/ui/components/empty";
import { IconCircle } from "@repo/ui/components/icon-circle";

type StatusCardProps = {
  tone: "success" | "destructive" | "muted";
  icon: LucideIcon;
  /** A small icon on the big one's corner: a lock, a magnifier. */
  badge?: LucideIcon;
  title: string;
  /** Under the title: what happened and what to do. */
  description?: ReactNode;
  /** Between the description and the actions. */
  children?: ReactNode;
  actions?: ReactNode;
  /** The title and description are a problem to announce. */
  alert?: boolean;
};

/**
 * A card in the middle of the screen for a state with little to do: not a
 * merchant, an error, a charge that's closed or doesn't exist.
 */
export function StatusCard({
  tone,
  icon: Icon,
  badge: Badge,
  title,
  description,
  children,
  actions,
  alert = false,
}: StatusCardProps) {
  return (
    <Card className="m-auto w-full max-w-md">
      <CardContent>
        <Empty className="gap-6 p-2 sm:p-4">
          <EmptyHeader
            role={alert ? "alert" : undefined}
            className="max-w-none gap-3"
          >
            <EmptyMedia className="relative mb-1">
              <IconCircle tone={tone} size="lg">
                <Icon />
              </IconCircle>
              {Badge && (
                <IconCircle
                  tone="muted"
                  className="absolute -right-1 -bottom-1 size-7 border bg-card"
                >
                  <Badge className="size-3.5" />
                </IconCircle>
              )}
            </EmptyMedia>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">
              {title}
            </h1>
            {description && (
              <EmptyDescription className="text-base text-pretty">
                {description}
              </EmptyDescription>
            )}
          </EmptyHeader>
          {children}
          {actions && (
            <EmptyContent className="max-w-none gap-3">{actions}</EmptyContent>
          )}
        </Empty>
      </CardContent>
    </Card>
  );
}
