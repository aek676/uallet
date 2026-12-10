import { createFileRoute } from "@tanstack/react-router";

import { PageTitle } from "#/components/page-title";
import { useCreateCharge } from "#/features/charge/api/create-charge";
import { ChargeForm } from "#/features/charge/components/charge-form";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/_shell/")({
  component: NewCharge,
});

function NewCharge() {
  const { mutateAsync: createCharge } = useCreateCharge();
  const navigate = Route.useNavigate();

  return (
    <>
      <PageTitle>{m.merchant_new_charge()}</PageTitle>
      <ChargeForm
        onSubmit={(input) =>
          createCharge(input).then(
            ({ reference }) => {
              void navigate({
                to: "/charges/$reference",
                params: { reference },
              });
              return true;
            },
            () => false,
          )
        }
      />
    </>
  );
}
