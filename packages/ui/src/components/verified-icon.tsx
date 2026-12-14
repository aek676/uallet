import { cn } from "cn";
import { BadgeCheckIcon } from "lucide-react";

type VerifiedIconProps = {
  /** Accessible name, already translated by the app ("Verified merchant"). */
  label: string;
  className?: string;
};

/** The filled check badge next to a name the university's registry verified. */
function VerifiedIcon({ label, className }: VerifiedIconProps) {
  return (
    <>
      <BadgeCheckIcon
        aria-hidden
        data-slot="verified-icon"
        className={cn(
          "size-5 shrink-0 fill-primary text-primary-foreground",
          className,
        )}
      />
      <span className="sr-only">{label}</span>
    </>
  );
}

export { VerifiedIcon };
