import { revalidateLogic, useForm } from "@tanstack/react-form";
import { useId, useState } from "react";
import { z } from "zod";

import { MAX_CHARGE_UNITS, MAX_CONCEPT_LENGTH } from "@repo/payments/charge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import { Card, CardContent } from "@repo/ui/components/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";
import { Spinner } from "@repo/ui/components/spinner";

import { AmountKeypad } from "#/features/charge/components/amount-keypad";
import { conceptSchema } from "#/features/charge/utils/concept";
import { euroAmountSchema } from "#/features/charge/utils/euro-amount";
import { pressKey } from "#/features/charge/utils/keypad";
import { DECIMAL_SEPARATOR, EURO_AFTER, formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

const chargeFormSchema = z.object({
  amount: euroAmountSchema,
  concept: conceptSchema,
});

function EuroSign() {
  return (
    <span aria-hidden className="text-3xl font-medium text-muted-foreground">
      €
    </span>
  );
}

type ChargeFormProps = {
  /** Creates the charge; `false` shows the form's error and stays here. */
  onSubmit: (input: { amount: bigint; concept?: string }) => Promise<boolean>;
};

/**
 * The amount, typed on the keypad or a keyboard, and an optional concept.
 * Side by side on large screens; on phones the keypad goes below.
 */
export function ChargeForm({ onSubmit }: ChargeFormProps) {
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const amountId = useId();
  const amountHintId = useId();
  const amountErrorId = useId();
  const conceptId = useId();
  const conceptHintId = useId();
  const conceptErrorId = useId();

  const form = useForm({
    defaultValues: {
      amount: "",
      concept: "",
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: chargeFormSchema },
    onSubmit: async ({ value }) => {
      const { amount, concept } = chargeFormSchema.parse(value);
      setSubmitting(true);
      setFailed(false);
      const created = await onSubmit({ amount, concept });
      setSubmitting(false);
      setFailed(!created);
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      className="grid gap-6 lg:grid-cols-2 lg:items-start"
    >
      <Card>
        <CardContent className="flex flex-col gap-8 sm:px-8 sm:py-4">
          <form.Field name="amount">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid;
              return (
                <Field
                  data-invalid={isInvalid}
                  className="items-center gap-3 text-center lg:items-start lg:text-left"
                >
                  <FieldLabel
                    htmlFor={amountId}
                    className="text-muted-foreground"
                  >
                    {m.merchant_charge_form_amount_label()}
                  </FieldLabel>
                  <div className="flex max-w-full items-baseline gap-2">
                    {!EURO_AFTER && <EuroSign />}
                    <Input
                      id={amountId}
                      name={field.name}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={m.merchant_charge_form_amount_placeholder()}
                      size={Math.max(field.state.value.length, 4)}
                      className="field-sizing-content size-auto max-w-full min-w-0 rounded-none border-0 border-b-2 border-transparent bg-transparent p-0 text-6xl font-semibold tracking-tight tabular-nums shadow-none focus-visible:border-primary focus-visible:ring-0 md:text-6xl"
                      value={field.state.value}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      onBlur={field.handleBlur}
                      aria-invalid={isInvalid}
                      aria-describedby={
                        isInvalid ? amountErrorId : amountHintId
                      }
                    />
                    {EURO_AFTER && <EuroSign />}
                  </div>
                  {isInvalid ? (
                    <FieldError
                      id={amountErrorId}
                      errors={field.state.meta.errors}
                    />
                  ) : (
                    <FieldDescription id={amountHintId}>
                      {m.merchant_charge_form_max({
                        max: formatEuros(
                          MAX_CHARGE_UNITS,
                          PAYMENT_TOKEN.decimals,
                        ),
                      })}
                    </FieldDescription>
                  )}
                </Field>
              );
            }}
          </form.Field>
          <form.Field name="concept">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid;
              return (
                <Field data-invalid={isInvalid}>
                  <div className="flex items-baseline justify-between gap-2">
                    <FieldLabel htmlFor={conceptId}>
                      {m.merchant_charge_form_concept_label()}
                    </FieldLabel>
                    <span
                      aria-hidden
                      className="text-xs text-muted-foreground tabular-nums"
                    >
                      {field.state.value.length}/{MAX_CONCEPT_LENGTH}
                    </span>
                  </div>
                  <Input
                    id={conceptId}
                    name={field.name}
                    autoComplete="off"
                    maxLength={MAX_CONCEPT_LENGTH}
                    placeholder={m.merchant_charge_form_concept_placeholder()}
                    className="h-12 rounded-xl"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    aria-invalid={isInvalid}
                    aria-describedby={
                      isInvalid ? conceptErrorId : conceptHintId
                    }
                  />
                  {isInvalid ? (
                    <FieldError
                      id={conceptErrorId}
                      errors={field.state.meta.errors}
                    />
                  ) : (
                    <FieldDescription id={conceptHintId}>
                      {m.merchant_charge_form_concept_hint()}
                    </FieldDescription>
                  )}
                </Field>
              );
            }}
          </form.Field>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-col gap-6 sm:px-8 sm:py-4">
          <form.Field name="amount">
            {(field) => (
              <AmountKeypad
                disabled={submitting}
                onKey={(key) =>
                  field.handleChange(
                    pressKey(field.state.value, key, DECIMAL_SEPARATOR),
                  )
                }
              />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => state.values.amount}>
            {(amount) => {
              const units = euroAmountSchema.safeParse(amount).data;
              return (
                <Button
                  type="submit"
                  size="xl"
                  className="w-full"
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <Spinner aria-hidden />
                      {m.merchant_charge_form_submitting()}
                    </>
                  ) : units === undefined ? (
                    m.merchant_charge_form_submit()
                  ) : (
                    m.merchant_charge_form_submit_amount({
                      amount: formatEuros(units, PAYMENT_TOKEN.decimals),
                    })
                  )}
                </Button>
              );
            }}
          </form.Subscribe>
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {m.merchant_charge_create_failed()}
            </p>
          )}
        </CardContent>
      </Card>
    </form>
  );
}
