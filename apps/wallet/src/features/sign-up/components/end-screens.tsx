import type { Address } from "@solana/kit";
import { useNavigate } from "@tanstack/react-router";
import { CheckIcon, ClockIcon, WalletIcon } from "lucide-react";

import { SOLANA_NETWORK } from "@repo/payments/config";
import { CopyButton } from "@repo/ui/components/copy-button";

import { CloseButton, HomeLink } from "#/components/flow-screen";
import { ResultScreen } from "#/components/result-screen";
import { Rows } from "#/components/rows";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import { m } from "#/paraglide/messages.js";

export function ReadyScreen({ address }: { address: Address }) {
  useFocusOnMount();
  return (
    <ResultScreen
      tone="success"
      icon={<CheckIcon />}
      title={m.wallet_sign_up_ready_title()}
      description={<p>{m.wallet_sign_up_ready_description()}</p>}
      actions={<HomeLink>{m.wallet_go_home()}</HomeLink>}
    >
      <Rows
        rows={[
          {
            icon: <CheckIcon />,
            done: true,
            title: m.wallet_sign_up_passkey_created(),
            text: m.wallet_sign_up_ready_passkey_text(),
          },
          {
            icon: <CheckIcon />,
            done: true,
            title: m.wallet_sign_up_ready_recovery_title(),
            text: m.wallet_sign_up_ready_recovery_text(),
          },
        ]}
      />
      <section className="flex flex-col items-center gap-3 rounded-xl bg-card p-4 text-center ring-1 ring-foreground/10">
        <h2 className="text-sm text-muted-foreground">
          {m.address_on({ network: SOLANA_NETWORK.name })}
        </h2>
        <p className="font-mono text-sm break-all">{address}</p>
        <CopyButton
          variant="outline"
          value={address}
          label={m.copy_address()}
          copied={m.address_copied()}
          failed={m.address_copy_failed()}
        >
          {m.copy_address()}
        </CopyButton>
      </section>
    </ResultScreen>
  );
}

export function WalletExistsScreen({ email }: { email: string }) {
  const navigate = useNavigate();
  useFocusOnMount();
  return (
    <ResultScreen
      tone="primary"
      icon={<WalletIcon />}
      title={m.wallet_sign_up_exists_title()}
      leading={
        <CloseButton
          onClick={() => void navigate({ to: "/", replace: true })}
        />
      }
      description={
        <>
          <p>
            <span className="font-medium wrap-anywhere text-foreground">
              {email}
            </span>{" "}
            {m.wallet_sign_up_exists_linked()}
          </p>
          <p>{m.wallet_sign_up_exists_description()}</p>
        </>
      }
      actions={<HomeLink>{m.wallet_sign_up_log_in()}</HomeLink>}
    />
  );
}

export function DailyLimitScreen() {
  useFocusOnMount();
  return (
    <ResultScreen
      tone="warning"
      icon={<ClockIcon />}
      title={m.wallet_sign_up_daily_limit_title()}
      description={<p>{m.wallet_sign_up_daily_limit_description()}</p>}
      actions={<HomeLink>{m.wallet_go_home()}</HomeLink>}
    />
  );
}
