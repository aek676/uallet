import { revalidateLogic, useForm } from "@tanstack/react-form";
import { LinkIcon } from "lucide-react";
import { useId } from "react";
import { z } from "zod";

import { Button } from "@repo/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@repo/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";

import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import { createPaymentLinkSchema } from "#/features/pay/utils/payment-link";
import { m } from "#/paraglide/messages.js";

type PaymentLinkDialogProps = {
  onLink: (link: PaymentLink) => void;
  /** `outline` on the scanner's sheet; a quiet link elsewhere. */
  variant?: "ghost" | "outline";
  onOpenChange?: (open: boolean) => void;
};

/** For a charge the merchant shared as a link instead of showing its QR. */
export function PaymentLinkDialog({
  onLink,
  variant = "ghost",
  onOpenChange,
}: PaymentLinkDialogProps) {
  const id = useId();
  const linkId = `${id}-link`;
  const linkErrorId = `${id}-link-error`;

  const schema = z.object({ link: createPaymentLinkSchema() });

  const form = useForm({
    defaultValues: { link: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: schema },
    onSubmit: ({ value }) => {
      onLink(schema.parse(value).link);
    },
  });

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) form.reset();
        onOpenChange?.(open);
      }}
    >
      <DialogTrigger
        render={
          variant === "ghost" ? (
            <Button variant="ghost" className="mx-auto text-primary" />
          ) : (
            <Button variant="outline" size="xl" className="w-full" />
          )
        }
      >
        {variant === "outline" && <LinkIcon className="text-primary" />}
        {m.wallet_pay_paste_link()}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>{m.wallet_pay_link_label()}</DialogTitle>
            <DialogDescription>
              {m.wallet_pay_link_description()}
            </DialogDescription>
          </DialogHeader>
          <form.Field name="link">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid;
              return (
                <Field data-invalid={isInvalid}>
                  <FieldLabel htmlFor={linkId} className="sr-only">
                    {m.wallet_pay_link_label()}
                  </FieldLabel>
                  <Input
                    id={linkId}
                    name={field.name}
                    autoComplete="off"
                    placeholder="solana:…"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    aria-invalid={isInvalid}
                    aria-describedby={isInvalid ? linkErrorId : undefined}
                  />
                  {isInvalid && (
                    <FieldError
                      id={linkErrorId}
                      errors={field.state.meta.errors}
                    />
                  )}
                </Field>
              );
            }}
          </form.Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {m.cancel()}
            </DialogClose>
            <Button type="submit">{m.continue()}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
