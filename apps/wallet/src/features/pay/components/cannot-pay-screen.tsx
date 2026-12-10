import { Link } from "@tanstack/react-router";
import { InfoIcon, ShieldAlertIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";
import { Card, CardContent } from "@repo/ui/components/card";

import { CloseButton } from "#/components/flow-screen";
import { ResultScreen } from "#/components/result-screen";
import { m } from "#/paraglide/messages.js";

type CannotPayScreenProps = {
  /** Why: the link, the charge or its merchant. */
  description: string;
  onClose: () => void;
};

/** A code or link that can't be paid: nothing was, and nothing can be. */
export function CannotPayScreen({
  description,
  onClose,
}: CannotPayScreenProps) {
  return (
    <ResultScreen
      tone="destructive"
      icon={<ShieldAlertIcon />}
      title={m.wallet_cannot_pay_title()}
      description={<p>{description}</p>}
      leading={<CloseButton onClick={onClose} />}
      alert
      actions={
        <>
          <Button
            size="xl"
            nativeButton={false}
            render={<Link to="/scan" replace />}
          >
            {m.wallet_scan_again()}
          </Button>
          <Button variant="ghost" size="xl" onClick={onClose}>
            {m.wallet_go_home()}
          </Button>
        </>
      }
    >
      <Card>
        <CardContent className="flex gap-3 text-sm text-muted-foreground">
          <InfoIcon
            aria-hidden
            className="mt-0.5 size-4.5 shrink-0 text-primary"
          />
          {m.wallet_cannot_pay_hint()}
        </CardContent>
      </Card>
    </ResultScreen>
  );
}
