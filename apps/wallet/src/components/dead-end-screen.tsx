import { Link } from "@tanstack/react-router";
import { CircleSlashIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { ResultScreen } from "#/components/result-screen";
import { m } from "#/paraglide/messages.js";

type DeadEndScreenProps = {
  title: string;
  description: string;
};

/**
 * A screen with nothing to do (unknown page, a link that can't be paid): it
 * only leads home. `replace`, so back doesn't return here.
 */
export function DeadEndScreen({ title, description }: DeadEndScreenProps) {
  return (
    <ResultScreen
      tone="muted"
      icon={<CircleSlashIcon />}
      title={title}
      description={<p>{description}</p>}
      actions={
        <Button size="xl" nativeButton={false} render={<Link to="/" replace />}>
          {m.wallet_go_home()}
        </Button>
      }
    />
  );
}
