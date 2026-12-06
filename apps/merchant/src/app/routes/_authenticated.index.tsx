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
      onSubmit={async (input) => {
        const result = await createCharge(input);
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
