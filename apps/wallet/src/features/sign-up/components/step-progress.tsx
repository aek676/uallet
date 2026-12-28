import { cn } from "@repo/ui/lib/utils";

import { m } from "#/paraglide/messages.js";

const STEPS = [1, 2, 3] as const;

export type Step = (typeof STEPS)[number];

/** Where the student is: email, code, passkey. */
export function StepProgress({ step }: { step: Step }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      {/* The text below says the same. */}
      <div aria-hidden className="flex w-32 gap-1.5">
        {STEPS.map((segment) => (
          <span
            key={segment}
            className={cn(
              "h-1 flex-1 rounded-full",
              segment <= step ? "bg-primary" : "bg-muted",
            )}
          />
        ))}
      </div>
      <span className="text-xs font-medium text-muted-foreground">
        {m.wallet_sign_up_step({ step })}
      </span>
    </div>
  );
}
