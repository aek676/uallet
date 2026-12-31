import { useBlocker } from "@tanstack/react-router";
import {
  FingerprintPatternIcon,
  KeyRoundIcon,
  MailXIcon,
  ReceiptTextIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";

import { isApiError } from "@repo/api-client/errors";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import { IconCircle } from "@repo/ui/components/icon-circle";
import { Spinner } from "@repo/ui/components/spinner";

import { Caption } from "#/components/caption";
import { BackLink, FlowScreen } from "#/components/flow-screen";
import { Message } from "#/components/message";
import { Rows } from "#/components/rows";
import { useDeleteAccount } from "#/features/account/hooks/use-delete-account";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import { formatEuros } from "#/lib/format";
import { PasskeyError } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { type PasskeyMessage, passkeyMessage } from "#/utils/passkey-message";
import { requestErrorText } from "#/utils/request-error-text";

/** The wallet's balance, which only the route can read. */
export type Balance = {
  amount: bigint | undefined;
  failed: boolean;
  refreshing: boolean;
  refresh: () => void;
};

/** Why the account wasn't deleted. */
function deletionMessage(error: unknown): PasskeyMessage {
  if (error instanceof PasskeyError) {
    return error.problem === "unsupported"
      ? { text: m.wallet_login_unsupported(), isError: true }
      : passkeyMessage(error);
  }
  const code = isApiError(error) ? error.code : undefined;
  switch (code) {
    case "challenge_expired":
    case "invalid_body":
      return { text: m.wallet_login_expired(), isError: true };
    case "invalid_signature":
      return { text: m.wallet_delete_other_passkey(), isError: true };
    default:
      return { text: requestErrorText(error), isError: true };
  }
}

export function DeleteAccountScreen({ balance }: { balance: Balance }) {
  const { amount, failed, refreshing, refresh } = balance;
  const empty = !failed && !refreshing && amount === 0n;
  const deletion = useDeleteAccount({
    enabled: empty,
    onBalanceNotZero: refresh,
  });
  const sending = deletion.pending && deletion.signed;
  useFocusOnMount();

  // Leaving now would hide whether the account was deleted.
  useBlocker({
    shouldBlockFn: () => {
      toast.info(m.wallet_delete_in_progress());
      return true;
    },
    enableBeforeUnload: true,
    disabled: !sending,
  });

  const { data, error: challengeError, refetch } = deletion.challenge;
  const noNonce = data === undefined && challengeError !== null;

  /** What to say and which button to offer, if any. */
  function actions() {
    // Signed: sent again whatever the balance says, as the API checks it.
    const resend = deletion.signed;
    if (!resend) {
      if (failed) {
        return (
          <>
            <Message isError>{m.wallet_balance_load_failed()}</Message>
            <Button size="xl" disabled={refreshing} onClick={refresh}>
              {refreshing && <Spinner aria-hidden />}
              {m.retry()}
            </Button>
          </>
        );
      }
      if (amount !== undefined && amount > 0n) {
        return (
          <Message isError>
            {m.wallet_delete_balance({
              amount: formatEuros(amount, PAYMENT_TOKEN.decimals),
            })}
          </Message>
        );
      }
      if (!deletion.supported) {
        return <Message isError>{m.wallet_login_unsupported()}</Message>;
      }
    }

    const message = deletion.error
      ? deletionMessage(deletion.error)
      : noNonce && empty
        ? { text: requestErrorText(challengeError), isError: true }
        : null;

    function button() {
      if (resend) {
        return (
          <Button
            variant="destructive"
            size="xl"
            disabled={deletion.pending}
            onClick={deletion.resend}
          >
            {deletion.pending && <Spinner aria-hidden />}
            {deletion.pending ? m.wallet_delete_account() : m.retry()}
          </Button>
        );
      }
      if (noNonce && empty) {
        return (
          <Button size="xl" onClick={() => void refetch()}>
            {m.retry()}
          </Button>
        );
      }
      const waiting = deletion.pending || !empty || data === undefined;
      return (
        <Button
          variant="destructive"
          size="xl"
          disabled={waiting}
          onClick={() => data && deletion.signIn(data.nonce)}
        >
          {waiting ? <Spinner aria-hidden /> : <FingerprintPatternIcon />}
          {m.wallet_delete_account()}
        </Button>
      );
    }

    return (
      <>
        {message && !deletion.pending && (
          <Message isError={message.isError}>{message.text}</Message>
        )}
        {button()}
        <Caption>{m.wallet_delete_caption()}</Caption>
      </>
    );
  }

  return (
    <FlowScreen leading={<BackLink to="/profile" />} actions={actions()}>
      <header className="flex flex-col items-center gap-3 text-center">
        <IconCircle tone="destructive" size="xl">
          <Trash2Icon />
        </IconCircle>
        <h1 className="text-2xl font-semibold tracking-tight text-balance outline-none">
          {m.wallet_delete_title()}
        </h1>
        <p className="text-pretty text-muted-foreground">
          {m.wallet_delete_intro()}
        </p>
      </header>
      <Rows
        rows={[
          {
            icon: <MailXIcon />,
            title: m.wallet_delete_erased(),
            text: m.wallet_delete_erased_text(),
          },
          {
            icon: <ReceiptTextIcon />,
            title: m.wallet_delete_payments(),
            text: m.wallet_delete_payments_text(),
          },
          {
            icon: <KeyRoundIcon />,
            title: m.wallet_delete_passkey(),
            text: m.wallet_delete_passkey_text(),
          },
        ]}
      />
    </FlowScreen>
  );
}
