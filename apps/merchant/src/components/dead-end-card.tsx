import { Link } from "@tanstack/react-router";
import { CircleSlashIcon, type LucideIcon, QrCodeIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@repo/ui/components/button";

import { StatusCard } from "#/components/status-card";
import { m } from "#/paraglide/messages.js";

type DeadEndCardProps = {
  title: string;
  description: string;
  icon?: LucideIcon;
  badge?: LucideIcon;
  /** Between the description and the actions: what's left of a charge. */
  children?: ReactNode;
  /** An extra action before "New charge". */
  action?: ReactNode;
};

/**
 * A screen with nothing left to do (unknown page, broken or closed charge):
 * it leads to a new charge, with an optional extra action before it.
 * `replace`, so back doesn't return here.
 */
export function DeadEndCard({
  title,
  description,
  icon = CircleSlashIcon,
  badge,
  children,
  action,
}: DeadEndCardProps) {
  return (
    <StatusCard
      tone="muted"
      icon={icon}
      badge={badge}
      title={title}
      description={description}
      actions={
        <>
          {action}
          <Button
            size="xl"
            nativeButton={false}
            render={<Link to="/" replace />}
          >
            <QrCodeIcon />
            {m.merchant_new_charge()}
          </Button>
        </>
      }
    >
      {children}
    </StatusCard>
  );
}
