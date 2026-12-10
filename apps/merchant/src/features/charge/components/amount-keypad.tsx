import { DeleteIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";

import { Button } from "@repo/ui/components/button";

import { DIGITS, type KeypadKey } from "#/features/charge/utils/keypad";
import { DECIMAL_SEPARATOR } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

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
  onKey: (key: KeypadKey) => string;
  disabled?: boolean;
};

export function AmountKeypad({ onKey, disabled = false }: AmountKeypadProps) {
  const [announced, setAnnounced] = useState("");
  const press = (key: KeypadKey) => setAnnounced(onKey(key));

  return (
    <fieldset disabled={disabled} className="grid grid-cols-3 gap-3">
      <legend className="sr-only">{m.merchant_keypad_label()}</legend>
      <p aria-live="polite" className="sr-only">
        {announced}
      </p>
      {DIGITS.filter((digit) => digit !== 0).map((digit) => (
        <Key key={digit} onClick={() => press(`${digit}`)}>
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
