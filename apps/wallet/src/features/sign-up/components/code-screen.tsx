import { useId, useState } from "react";

import {
  EMAIL_CODE_LENGTH,
  EMAIL_CODE_RESEND_MS,
} from "@repo/accounts/email-code";
import { isApiError } from "@repo/api-client/errors";
import { Button } from "@repo/ui/components/button";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@repo/ui/components/input-otp";
import { Spinner } from "@repo/ui/components/spinner";

import { BackButton } from "#/components/flow-screen";
import { Message } from "#/components/message";
import { useCheckEmailCode } from "#/features/sign-up/api/check-email-code";
import { SignUpLayout } from "#/features/sign-up/components/sign-up-layout";
import { useSecondsUntil } from "#/features/sign-up/hooks/use-seconds-until";
import { useSendCode } from "#/features/sign-up/hooks/use-send-code";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";
import {
  checkCodeErrorText,
  sendCodeErrorText,
} from "#/features/sign-up/utils/sign-up-errors";
import type { CodeScreen as CodeScreenState } from "#/features/sign-up/utils/sign-up-state";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import { formatCountdown } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { getLocale } from "#/paraglide/runtime.js";

type CodeScreenProps = {
  screen: CodeScreenState;
  dispatch: Dispatch;
};

export function CodeScreen({ screen, dispatch }: CodeScreenProps) {
  return screen.codeSentAt === null ? (
    <NewCode screen={screen} dispatch={dispatch} />
  ) : (
    <TypeCode
      screen={screen}
      codeSentAt={screen.codeSentAt}
      dispatch={dispatch}
    />
  );
}

const changeEmail = (dispatch: Dispatch) => () =>
  dispatch({ type: "email-changed" });

/** Where the code goes, and the way to another address. */
function SentTo({
  text,
  email,
  dispatch,
}: {
  text: string;
  email: string;
  dispatch: Dispatch;
}) {
  return (
    <>
      <p>
        {text}{" "}
        <span className="font-medium wrap-anywhere text-foreground">
          {email}
        </span>
      </p>
      <Button variant="link" className="px-0" onClick={changeEmail(dispatch)}>
        {m.wallet_sign_up_change_email()}
      </Button>
    </>
  );
}

/** After a reload or an expired proof: no code is waiting to be typed. */
function NewCode({ screen, dispatch }: CodeScreenProps) {
  const send = useSendCode(dispatch);
  useFocusOnMount();

  return (
    <SignUpLayout
      step={2}
      leading={<BackButton onClick={changeEmail(dispatch)} />}
      align="start"
      title={m.wallet_sign_up_new_code_title()}
      description={
        <SentTo
          text={
            screen.notice === "proof-expired"
              ? m.wallet_sign_up_proof_expired()
              : m.wallet_sign_up_check_again()
          }
          email={screen.email}
          dispatch={dispatch}
        />
      }
      actions={
        <>
          {send.error && (
            <Message isError>{sendCodeErrorText(send.error)}</Message>
          )}
          <Button
            size="xl"
            disabled={send.isPending}
            onClick={() =>
              send.mutate({ email: screen.email, locale: getLocale() })
            }
          >
            {send.isPending && <Spinner aria-hidden />}
            {m.wallet_sign_up_send_new_code()}
          </Button>
        </>
      }
    />
  );
}

function TypeCode({
  screen: { email },
  codeSentAt,
  dispatch,
}: CodeScreenProps & { codeSentAt: number }) {
  const id = useId();
  const formId = `${id}-form`;
  const codeId = `${id}-code`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const [code, setCode] = useState("");
  const send = useSendCode(dispatch);
  const wait = useSecondsUntil(codeSentAt + EMAIL_CODE_RESEND_MS);
  const check = useCheckEmailCode({
    onSuccess: ({ token }) => dispatch({ type: "code-accepted", proof: token }),
    // A wrong code is typed again; on anything else it may be the right one.
    onError: (failure) => {
      if (isApiError(failure) && failure.code === "wrong_code") setCode("");
    },
  });
  useFocusOnMount("main input");

  function submit(typed: string) {
    if (typed.length !== EMAIL_CODE_LENGTH || check.isPending) return;
    send.reset();
    check.mutate({ email, code: typed });
  }

  const error = check.error && checkCodeErrorText(check.error);

  return (
    <SignUpLayout
      step={2}
      leading={<BackButton onClick={changeEmail(dispatch)} />}
      align="start"
      title={m.wallet_sign_up_code_title()}
      description={
        <SentTo
          text={m.wallet_sign_up_code_description()}
          email={email}
          dispatch={dispatch}
        />
      }
      actions={
        <Button
          type="submit"
          form={formId}
          size="xl"
          disabled={code.length !== EMAIL_CODE_LENGTH || check.isPending}
        >
          {check.isPending && <Spinner aria-hidden />}
          {m.continue()}
        </Button>
      }
    >
      <form
        id={formId}
        className="flex flex-col items-start gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(code);
        }}
      >
        <label htmlFor={codeId} className="sr-only">
          {m.wallet_sign_up_code_label()}
        </label>
        <InputOTP
          id={codeId}
          maxLength={EMAIL_CODE_LENGTH}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="^[0-9]*$"
          // "123 456" or "123-456", as some mail apps copy it.
          pasteTransformer={(pasted) => pasted.replaceAll(/[^0-9]/g, "")}
          value={code}
          onChange={(typed) => {
            // The error was about the code before.
            if (check.isError) check.reset();
            setCode(typed);
          }}
          onComplete={submit}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : hintId}
        >
          <InputOTPGroup>
            {Array.from({ length: EMAIL_CODE_LENGTH }, (_, index) => (
              <InputOTPSlot
                key={index}
                index={index}
                aria-invalid={error !== null}
              />
            ))}
          </InputOTPGroup>
        </InputOTP>
        {error ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : (
          <p id={hintId} className="text-sm text-muted-foreground">
            {m.wallet_sign_up_code_expiry()}
          </p>
        )}
        <Button
          variant="link"
          className="mt-3 px-0 disabled:text-muted-foreground"
          disabled={wait > 0 || send.isPending}
          onClick={() => {
            check.reset();
            setCode("");
            send.mutate({ email, locale: getLocale() });
          }}
        >
          {send.isPending && <Spinner aria-hidden />}
          {wait > 0
            ? m.wallet_sign_up_resend_in({ time: formatCountdown(wait * 1000) })
            : m.wallet_sign_up_resend()}
        </Button>
        {send.error && (
          <Message isError>{sendCodeErrorText(send.error)}</Message>
        )}
      </form>
    </SignUpLayout>
  );
}
