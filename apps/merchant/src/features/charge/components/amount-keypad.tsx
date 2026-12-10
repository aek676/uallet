import { DeleteIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";

import { Button } from "@repo/ui/components/button";

import type { KeypadKey } from "#/features/charge/utils/keypad";
import { DECIMAL_SEPARATOR } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

function Key(props: ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="outline"
      size="xl"
      className="h-16 text-2xl font-medium tabular-nums"
      {...props}
    />
  );
}

type AmountKeypadProps = {
  /** Applies the key and returns the amount it leaves. */
  onKey: (key: KeypadKey) => string;
  disabled?: boolean;
};

/** Types the amount on a touch screen, like a card terminal. */
export function AmountKeypad({ onKey, disabled = false }: AmountKeypadProps) {
  // The focus stays on the key: this says what the amount became. Only for
  // the keypad: typing in the field is already read out.
  const [announced, setAnnounced] = useState("");
  const press = (key: KeypadKey) => setAnnounced(onKey(key));

  return (
    <fieldset disabled={disabled} className="grid grid-cols-3 gap-3">
      <legend className="sr-only">{m.merchant_keypad_label()}</legend>
      <p aria-live="polite" className="sr-only">
        {announced}
      </p>
      {DIGITS.map((digit) => (
        <Key key={digit} onClick={() => press(digit)}>
          {digit}
        </Key>
      ))}
      <Key
        aria-label={m.merchant_keypad_decimal()}
        onClick={() => press("separator")}
      >
        {DECIMAL_SEPARATOR}
      </Key>
      <Key onClick={() => press("0")}>0</Key>
      <Key
        aria-label={m.merchant_keypad_delete()}
        onClick={() => press("delete")}
      >
        <DeleteIcon className="size-6" />
      </Key>
    </fieldset>
  );
}
