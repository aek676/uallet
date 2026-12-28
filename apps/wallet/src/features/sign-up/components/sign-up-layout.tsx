import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@repo/ui/components/button";
import { IconCircle } from "@repo/ui/components/icon-circle";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";

import { FlowScreen } from "#/components/flow-screen";
import {
  type Step,
  StepProgress,
} from "#/features/sign-up/components/step-progress";
import { m } from "#/paraglide/messages.js";

type SignUpLayoutProps = {
  /** Shows the progress in the top bar. */
  step?: Step;
  /** The top bar's left button. */
  leading?: ReactNode;
  /** Forms read from the start; the rest is centered under an icon. */
  align?: "start" | "center";
  /** Over the icon: what was just done. */
  badge?: ReactNode;
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  /** The buttons at the bottom, and what's said about them. */
  actions?: ReactNode;
  children?: ReactNode;
};

/** A step of the sign-up: what it's about, its content and its buttons. */
export function SignUpLayout({
  step,
  leading,
  align = "center",
  badge,
  icon,
  title,
  description,
  actions,
  children,
}: SignUpLayoutProps) {
  return (
    <FlowScreen
      leading={leading}
      center={step && <StepProgress step={step} />}
      actions={actions}
      spacing="gap-6 pt-4"
    >
      <header
        className={cn(
          "flex flex-col gap-3",
          align === "center" && "items-center text-center",
        )}
      >
        {badge}
        {icon && <IconCircle size="xl">{icon}</IconCircle>}
        <h1 className="text-2xl font-semibold tracking-tight text-balance outline-none">
          {title}
        </h1>
        {description && (
          <div
            className={cn(
              "flex flex-col gap-1 text-pretty text-muted-foreground",
              align === "start" && "items-start",
            )}
          >
            {description}
          </div>
        )}
      </header>
      {children}
    </FlowScreen>
  );
}

/** A back button that isn't a link: to another step, or disabled. */
export function BackButton({
  onClick,
  disabled,
}: {
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={m.wallet_back()}
      disabled={disabled}
      onClick={onClick}
    >
      <ArrowLeftIcon className="size-6" />
    </Button>
  );
}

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

/** Something went wrong (announced at once) or just didn't happen. */
export function Message({
  isError,
  children,
}: {
  isError: boolean;
  children: ReactNode;
}) {
  return isError ? (
    <p role="alert" className="text-center text-sm text-destructive">
      {children}
    </p>
  ) : (
    <output className="block text-center text-sm text-muted-foreground">
      {children}
    </output>
  );
}

/** Under a button: what tapping it leads to. */
export function Caption({ children }: { children: ReactNode }) {
  return (
    <p className="pt-1 text-center text-xs text-muted-foreground">{children}</p>
  );
}

/** Something that takes a while. */
export function Progress({ children }: { children: ReactNode }) {
  return (
    <output className="flex flex-col items-center gap-3 text-center text-sm text-pretty text-muted-foreground">
      <Spinner aria-hidden className="size-7 text-primary" />
      {children}
    </output>
  );
}
