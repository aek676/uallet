import { CloudOffIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { ResultScreen } from "#/components/result-screen";
import { m } from "#/paraglide/messages.js";

type LoadErrorScreenProps = {
  title?: string;
  description?: string;
};

export function LoadErrorScreen({
  title = m.wallet_load_error_title(),
  description = m.load_error_description(),
}: LoadErrorScreenProps) {
  return (
    <ResultScreen
      tone="destructive"
      icon={<CloudOffIcon />}
      title={title}
      description={<p>{description}</p>}
      announce="alert"
      actions={
        <Button size="xl" onClick={() => window.location.reload()}>
          {m.retry()}
        </Button>
      }
    />
  );
}
