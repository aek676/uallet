import { revalidateLogic, useForm } from "@tanstack/react-form";
import { useId } from "react";
import { z } from "zod";

import { Button } from "@repo/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";
import { Spinner } from "@repo/ui/components/spinner";

import {
  UNIVERSITY_EMAIL_DOMAINS,
  universityEmailSchema,
} from "#/features/auth/utils/university-email";
import { m } from "#/paraglide/messages.js";

const emailLoginSchema = z.object({ email: universityEmailSchema });

type EmailLoginProps = {
  onSubmit: (email: string) => Promise<void>;
  disabled: boolean;
  pending: boolean;
};

export function EmailLogin({ onSubmit, disabled, pending }: EmailLoginProps) {
  const emailId = useId();
  const emailHintId = useId();
  const emailErrorId = useId();

  const form = useForm({
    defaultValues: {
      email: "",
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: emailLoginSchema },
    onSubmit: ({ value }) => {
      const { email } = emailLoginSchema.parse(value);
      return onSubmit(email);
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-4"
    >
      <form.Field name="email">
        {(field) => {
          const isInvalid =
            field.state.meta.isTouched && !field.state.meta.isValid;
          return (
            <Field data-invalid={isInvalid}>
              <FieldLabel htmlFor={emailId}>
                {m.wallet_login_email_label()}
              </FieldLabel>
              <Input
                id={emailId}
                name={field.name}
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder={m.wallet_login_email_placeholder()}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                disabled={disabled}
                aria-invalid={isInvalid}
                aria-describedby={isInvalid ? emailErrorId : emailHintId}
                className="h-12 rounded-xl px-3.5 text-base"
              />
              {isInvalid ? (
                <FieldError
                  id={emailErrorId}
                  errors={field.state.meta.errors}
                />
              ) : (
                <FieldDescription id={emailHintId}>
                  {m.wallet_login_email_hint({
                    domain: UNIVERSITY_EMAIL_DOMAINS[0],
                  })}
                </FieldDescription>
              )}
            </Field>
          );
        }}
      </form.Field>
      <Button type="submit" size="xl" disabled={disabled}>
        {pending && <Spinner aria-hidden />}
        {m.wallet_login_continue_email()}
      </Button>
    </form>
  );
}
