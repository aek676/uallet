import type { Address } from "@solana/kit";
import { LoaderCircleIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";

import {
  type QrScannerError,
  useQrScanner,
} from "#/features/pay/hooks/use-qr-scanner";
import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import { createPaymentLinkSchema } from "#/features/pay/utils/payment-link";
import { m } from "#/paraglide/messages.js";

const ERROR_MESSAGES: Record<QrScannerError, () => string> = {
  "insecure-context": m.wallet_scan_error_insecure_context,
  "permission-denied": m.wallet_scan_error_permission_denied,
  "no-camera": m.wallet_scan_error_no_camera,
  failed: m.wallet_scan_error_failed,
};

type QrScannerProps = {
  payer: Address;
  onLink: (link: PaymentLink) => void;
  onCancel: () => void;
};

export function QrScanner({ payer, onLink, onCancel }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [rejection, setRejection] = useState<string | null>(null);
  const schema = createPaymentLinkSchema(payer);

  const { error, scanning } = useQrScanner(videoRef, (values) => {
    const results = [...new Set(values)].map((value) =>
      schema.safeParse(value),
    );
    const links = results.flatMap((result) =>
      result.success ? [result.data] : [],
    );
    const [link] = links;
    // Keeps scanning in both rejections: the student can point at another code.
    if (links.length > 1) {
      // Choosing one could pay the wrong code: a sticker next to the real one.
      setRejection(m.wallet_scan_multiple_codes());
    } else if (link) {
      onLink(link);
    } else {
      setRejection(results[0]?.error?.issues[0]?.message ?? null);
    }
  });

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{m.wallet_scan_title()}</CardTitle>
        <CardDescription>{m.wallet_scan_description()}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {ERROR_MESSAGES[error]()}
          </p>
        ) : (
          <div className="relative aspect-square overflow-hidden rounded-xl bg-muted">
            <video
              ref={videoRef}
              muted
              playsInline
              className="size-full object-cover"
            />
            {!scanning && (
              <output className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                <LoaderCircleIcon className="size-6 animate-spin" />
              </output>
            )}
          </div>
        )}
        {rejection && !error && (
          <p role="alert" className="text-sm text-destructive">
            {rejection}
          </p>
        )}
      </CardContent>
      <CardFooter>
        <Button variant="outline" className="w-full" onClick={onCancel}>
          {error ? m.wallet_back() : m.cancel()}
        </Button>
      </CardFooter>
    </Card>
  );
}
