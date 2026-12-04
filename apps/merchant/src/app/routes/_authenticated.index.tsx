import { createFileRoute } from "@tanstack/react-router";

import { ChargeForm } from "#/features/charge/components/charge-form";
import { createStoredCharge } from "#/features/charge/utils/charges-api";
import { useMerchantApi } from "#/hooks/use-merchant-access";

export const Route = createFileRoute("/_authenticated/")({
  component: NewCharge,
});

function NewCharge() {
  const api = useMerchantApi();
  const navigate = Route.useNavigate();

  return (
    <ChargeForm
      onSubmit={async (input) => {
        const result = await createStoredCharge(api, input);
        if (!result.ok) return false;
        void navigate({
          to: "/charges/$reference",
          params: { reference: result.reference },
        });
        return true;
      }}
    />
  );
}
