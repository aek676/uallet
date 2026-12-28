import type { ReactNode } from "react";

import { IconCircle } from "@repo/ui/components/icon-circle";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";
import { cn } from "@repo/ui/lib/utils";

export type Row = {
  icon: ReactNode;
  title: string;
  text?: string;
  /** Green and round: something that's done. */
  done?: boolean;
};

/** A card of rows that explain something, each with its icon. */
export function Rows({ title, rows }: { title?: string; rows: Row[] }) {
  return (
    <section className="rounded-xl bg-card p-2 ring-1 ring-foreground/10">
      {title && <h2 className="px-3 pt-3 pb-1 text-sm font-medium">{title}</h2>}
      <ItemGroup className="gap-0">
        {rows.map((row) => (
          <li key={row.title}>
            <Item>
              <ItemMedia>
                <IconCircle
                  tone={row.done ? "success" : "primary"}
                  shape={row.done ? "circle" : "square"}
                  size="sm"
                >
                  {row.icon}
                </IconCircle>
              </ItemMedia>
              <ItemContent>
                <ItemTitle className={cn(!row.text && "font-normal")}>
                  {row.title}
                </ItemTitle>
                {row.text && <ItemDescription>{row.text}</ItemDescription>}
              </ItemContent>
            </Item>
          </li>
        ))}
      </ItemGroup>
    </section>
  );
}
