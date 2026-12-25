import { Link } from "@tanstack/react-router";
import {
  CircleSlashIcon,
  type LucideIcon,
  QrCodeIcon,
  ReceiptTextIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@repo/ui/components/button";

import { StatusCard } from "#/components/status-card";
import { m } from "#/paraglide/messages.js";

type DeadEndCardProps = {
  title: string;
  description: string;
  icon?: LucideIcon;
  badge?: LucideIcon;
  children?: ReactNode;
  action?: ReactNode;
};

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
        <div className="flex w-full max-w-xs flex-col gap-3">
          {action}
          <Button
            size="xl"
            nativeButton={false}
            render={<Link to="/" replace />}
          >
            <QrCodeIcon />
            {m.merchant_new_charge()}
          </Button>
          <Button
            variant="secondary"
            size="xl"
            nativeButton={false}
            render={<Link to="/sales" replace />}
          >
            <ReceiptTextIcon />
            {m.merchant_sales_view()}
          </Button>
        </div>
      }
    >
      {children}
    </StatusCard>
  );
}
