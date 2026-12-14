import { CheckIcon, CopyIcon } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "#components/button";

type CopyButtonProps = Omit<ComponentProps<typeof Button>, "onClick"> & {
  value: string;
  /**
   * What the button copies ("Copy address"), already translated: the name of
   * an icon-only button. With `children`, they name it instead.
   */
  label: string;
  copied: string;
  failed: string;
};

/**
 * Copies a value, confirming it with a check and a toast. Icon-only unless it
 * has `children`, the visible text after the icon.
 */
function CopyButton({
  value,
  label,
  copied,
  failed,
  children,
  variant = "ghost",
  size = children ? "default" : "icon-sm",
  ...props
}: CopyButtonProps) {
  const [done, setDone] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      toast.success(copied);
      // Restarted on each copy: an earlier one mustn't end this one's check.
      clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setDone(false), 1800);
    } catch {
      toast.error(failed);
    }
  }

  return (
    <Button
      variant={variant}
      size={size}
      aria-label={children ? undefined : label}
      onClick={() => void copy()}
      {...props}
    >
      {done ? <CheckIcon /> : <CopyIcon />}
      {children}
    </Button>
  );
}

export { CopyButton };
