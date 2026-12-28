import { revalidateLogic, useForm } from "@tanstack/react-form";
import { SmartphoneIcon } from "lucide-react";
import { useId } from "react";
import { z } from "zod";

import { STUDENT_EMAIL_DOMAINS } from "@repo/accounts/student-email";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@repo/ui/components/field";
import { Input } from "@repo/ui/components/input";
import { Spinner } from "@repo/ui/components/spinner";

import { BackLink } from "#/components/flow-screen";
import { SignUpLayout } from "#/features/sign-up/components/sign-up-layout";
import { useFocusOnMount } from "#/features/sign-up/hooks/use-focus-on-mount";
import { useSendCode } from "#/features/sign-up/hooks/use-send-code";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";
import { sendCodeErrorText } from "#/features/sign-up/utils/sign-up-errors";
import {
  type SentCode,
  sentRecently,
} from "#/features/sign-up/utils/sign-up-state";
import { supportsPasskeys } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { getLocale } from "#/paraglide/runtime.js";
import { universityEmailSchema } from "#/utils/university-email";

const formSchema = z.object({ email: universityEmailSchema });

type EmailScreenProps = {
  sent: SentCode | null;
  dispatch: Dispatch;
};

export function EmailScreen({ sent, dispatch }: EmailScreenProps) {
  return supportsPasskeys() ? (
    <EmailForm sent={sent} dispatch={dispatch} />
  ) : (
    <Unsupported />
  );
}

/** Said before asking for anything: there's nothing to do on this browser. */
function Unsupported() {
  useFocusOnMount();
  return (
    <SignUpLayout
      icon={<SmartphoneIcon />}
      title={m.wallet_sign_up_unsupported_title()}
      description={<p>{m.wallet_sign_up_passkey_unsupported()}</p>}
      leading={<BackLink to="/" />}
    />
  );
}

function EmailForm({ sent, dispatch }: EmailScreenProps) {
  const id = useId();
  const formId = `${id}-form`;
  const emailId = `${id}-email`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const send = useSendCode(dispatch);
  useFocusOnMount("main input");

  const form = useForm({
    defaultValues: { email: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    // Parsed again: the form keeps what was typed, not the schema's output.
    onSubmit: ({ value }) => {
      const email = universityEmailSchema.parse(value.email);
      const now = Date.now();
      if (sentRecently(sent, email, now)) {
        dispatch({ type: "code-reused", email, now });
      } else {
        send.mutate({ email, locale: getLocale() });
      }
    },
  });

  return (
    <SignUpLayout
      step={1}
      align="start"
      title={m.wallet_sign_up_email_title()}
      description={<p>{m.wallet_sign_up_email_description()}</p>}
      leading={<BackLink to="/" />}
      actions={
        <Button type="submit" form={formId} size="xl" disabled={send.isPending}>
          {send.isPending && <Spinner aria-hidden />}
          {m.wallet_sign_up_send_code()}
        </Button>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!send.isPending) void form.handleSubmit();
        }}
      >
        <form.Field name="email">
          {(field) => {
            const invalid =
              field.state.meta.isTouched && !field.state.meta.isValid;
            const errors = invalid
              ? field.state.meta.errors
              : send.error
                ? [{ message: sendCodeErrorText(send.error) }]
                : null;
            return (
              <Field data-invalid={errors !== null}>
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
                  onChange={(event) => {
                    send.reset();
                    field.handleChange(event.target.value);
                  }}
                  onBlur={field.handleBlur}
                  aria-invalid={errors !== null}
                  aria-describedby={errors ? errorId : hintId}
                />
                {errors ? (
                  <FieldError id={errorId} errors={errors} />
                ) : (
                  <FieldDescription id={hintId}>
                    {m.wallet_sign_up_email_hint({
                      domain: STUDENT_EMAIL_DOMAINS[0],
                      other: STUDENT_EMAIL_DOMAINS[1],
                    })}
                  </FieldDescription>
                )}
              </Field>
            );
          }}
        </form.Field>
      </form>
    </SignUpLayout>
  );
}
