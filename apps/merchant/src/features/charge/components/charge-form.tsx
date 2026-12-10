import { revalidateLogic, useForm } from "@tanstack/react-form";
import { CircleAlertIcon } from "lucide-react";
import { useId, useState } from "react";
import { z } from "zod";

import { MAX_CHARGE_UNITS, MAX_CONCEPT_LENGTH } from "@repo/payments/charge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Alert, AlertDescription } from "@repo/ui/components/alert";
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

import { AmountInput } from "#/features/charge/components/amount-input";
import { AmountKeypad } from "#/features/charge/components/amount-keypad";
import { conceptSchema } from "#/features/charge/utils/concept";
import { euroAmountSchema } from "#/features/charge/utils/euro-amount";
import { fitsDecimals, pressKey } from "#/features/charge/utils/keypad";
import { DECIMAL_SEPARATOR, formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

const chargeFormSchema = z.object({
  amount: euroAmountSchema,
  concept: conceptSchema,
});

type ChargeFormProps = {
  onSubmit: (input: { amount: bigint; concept?: string }) => Promise<boolean>;
};

export function ChargeForm({ onSubmit }: ChargeFormProps) {
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();
  const amountId = `${id}-amount`;
  const amountHintId = `${id}-amount-hint`;
  const amountErrorId = `${id}-amount-error`;
  const conceptId = `${id}-concept`;
  const conceptHintId = `${id}-concept-hint`;
  const conceptErrorId = `${id}-concept-error`;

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
                  <AmountInput
                    id={amountId}
                    name={field.name}
                    placeholder={m.merchant_charge_form_amount_placeholder()}
                    value={field.state.value}
                    onChange={(event) => {
                      if (fitsDecimals(event.target.value)) {
                        field.handleChange(event.target.value);
                      }
                    }}
                    onBlur={field.handleBlur}
                    aria-invalid={isInvalid}
                    aria-describedby={isInvalid ? amountErrorId : amountHintId}
                  />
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
                onKey={(key) => {
                  const amount = pressKey(
                    field.state.value,
                    key,
                    DECIMAL_SEPARATOR,
                  );
                  field.handleChange(amount);
                  return amount;
                }}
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
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>
                {m.merchant_charge_create_failed()}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </form>
  );
}
