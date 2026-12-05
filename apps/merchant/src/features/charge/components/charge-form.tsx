import { revalidateLogic, useForm } from "@tanstack/react-form";
import { LoaderCircleIcon } from "lucide-react";
import { useId, useState } from "react";
import { z } from "zod";

import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";

import { conceptSchema } from "#/features/charge/utils/concept";
import { euroAmountSchema } from "#/features/charge/utils/euro-amount";
import { m } from "#/paraglide/messages.js";

const chargeFormSchema = z.object({
  amount: euroAmountSchema,
  concept: conceptSchema,
});

type ChargeFormProps = {
  /** Creates the charge; `false` shows the form's error and stays here. */
  onSubmit: (input: { amount: bigint; concept?: string }) => Promise<boolean>;
};

export function ChargeForm({ onSubmit }: ChargeFormProps) {
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const amountId = useId();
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
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{m.merchant_charge_form_title()}</CardTitle>
        <CardDescription>
          {m.merchant_charge_form_description()}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
          className="flex flex-col gap-4"
        >
          <form.Field name="amount">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid;
              return (
                <Field data-invalid={isInvalid}>
                  <FieldLabel htmlFor={amountId}>
                    {m.merchant_charge_form_amount_label()}
                  </FieldLabel>
                  <Input
                    id={amountId}
                    name={field.name}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={m.merchant_charge_form_amount_placeholder()}
                    className="h-14 text-right text-3xl tabular-nums md:text-3xl"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    aria-invalid={isInvalid}
                    aria-describedby={isInvalid ? amountErrorId : undefined}
                  />
                  {isInvalid && (
                    <FieldError
                      id={amountErrorId}
                      errors={field.state.meta.errors}
                    />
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
                  <FieldLabel htmlFor={conceptId}>
                    {m.merchant_charge_form_concept_label()}
                  </FieldLabel>
                  <Input
                    id={conceptId}
                    name={field.name}
                    autoComplete="off"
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
          <Button type="submit" size="lg" disabled={submitting}>
            {submitting ? (
              <>
                <LoaderCircleIcon className="animate-spin" />
                {m.merchant_charge_form_submitting()}
              </>
            ) : (
              m.merchant_charge_form_submit()
            )}
          </Button>
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {m.merchant_charge_create_failed()}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
