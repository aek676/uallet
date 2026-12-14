import { type ReactNode, useId } from "react";

import { Card } from "#components/card";

type SettingsSectionProps = {
  title: string;
  /** `false` for content that is already a card, such as a metrics card. */
  card?: boolean;
  children: ReactNode;
};

/** A titled group of settings rows: each child is a row of one card. */
function SettingsSection({
  title,
  card = true,
  children,
}: SettingsSectionProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2
        id={headingId}
        className="px-1 text-xs font-medium text-muted-foreground"
      >
        {title}
      </h2>
      {card ? (
        <Card className="gap-0 divide-y py-0">{children}</Card>
      ) : (
        children
      )}
    </section>
  );
}

export { SettingsSection };
