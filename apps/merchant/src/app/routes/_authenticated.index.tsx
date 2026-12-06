import { createFileRoute } from "@tanstack/react-router";

import { useCreateCharge } from "#/features/charge/api/create-charge";
import { ChargeForm } from "#/features/charge/components/charge-form";

export const Route = createFileRoute("/_authenticated/")({
  component: NewCharge,
});

function NewCharge() {
  const { mutateAsync: createCharge } = useCreateCharge();
  const navigate = Route.useNavigate();

  return (
    <ChargeForm
      // The form shows one message for any failure.
      onSubmit={(input) =>
        createCharge(input).then(
          ({ reference }) => {
            void navigate({ to: "/charges/$reference", params: { reference } });
            return true;
          },
          () => false,
        )
      }
    />
  );
}
