import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";

import { m } from "#/paraglide/messages.js";

type DeadEndCardProps = {
  title: string;
  description: string;
  /** An extra footer action, before "New charge". */
  action?: ReactNode;
};

/**
 * A screen with nothing left to do (unknown page, broken charge link): it
 * leads to a new charge, with an optional extra action before it. `replace`,
 * so back doesn't return here.
 */
export function DeadEndCard({ title, description, action }: DeadEndCardProps) {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardFooter className="flex gap-2">
        {action}
        <Button
          size="lg"
          className="flex-1"
          nativeButton={false}
          render={<Link to="/" replace />}
        >
          {m.merchant_new_charge()}
        </Button>
      </CardFooter>
    </Card>
  );
}
