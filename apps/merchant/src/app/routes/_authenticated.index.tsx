import { createFileRoute } from "@tanstack/react-router";

import { ChargeForm } from "#/features/charge/components/charge-form";
import { toChargeSearch } from "#/features/charge/utils/charge-search";
import { useMerchant } from "#/hooks/use-merchant-access";

export const Route = createFileRoute("/_authenticated/")({
  component: NewCharge,
});

function NewCharge() {
  const merchant = useMerchant();
  const navigate = Route.useNavigate();

  return (
    <ChargeForm
      merchant={merchant}
      onCharge={(charge) => {
        void navigate({
          to: "/charges/$reference",
          params: { reference: charge.reference },
          search: toChargeSearch(charge),
        });
      }}
    />
  );
}
