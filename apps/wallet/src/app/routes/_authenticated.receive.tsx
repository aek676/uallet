import { createFileRoute } from "@tanstack/react-router";

import { ReceiveScreen } from "#/features/account/components/receive-screen";

export const Route = createFileRoute("/_authenticated/receive")({
  component: ReceiveScreen,
});
