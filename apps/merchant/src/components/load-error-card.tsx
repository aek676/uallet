import { CloudOffIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { StatusCard } from "#/components/status-card";
import { m } from "#/paraglide/messages.js";

type LoadErrorCardProps = {
  title?: string;
  description?: string;
};

export function LoadErrorCard({
  title = m.merchant_load_error_title(),
  description = m.load_error_description(),
}: LoadErrorCardProps) {
  return (
    <StatusCard
      tone="destructive"
      icon={CloudOffIcon}
      title={title}
      description={description}
      alert
      actions={
        <Button size="xl" onClick={() => window.location.reload()}>
          {m.retry()}
        </Button>
      }
    />
  );
}
