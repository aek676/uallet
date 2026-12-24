import { CameraOffIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";

import { PaymentLinkDialog } from "#/features/pay/components/payment-link-dialog";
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

const CORNERS = [
  "-top-0.5 -left-0.5 rounded-tl-xl border-t-4 border-l-4",
  "-top-0.5 -right-0.5 rounded-tr-xl border-t-4 border-r-4",
  "-bottom-0.5 -left-0.5 rounded-bl-xl border-b-4 border-l-4",
  "-right-0.5 -bottom-0.5 rounded-br-xl border-r-4 border-b-4",
];

type QrScannerProps = {
  /** A code, or in development a pasted link, that is a charge. */
  onLink: (link: PaymentLink) => void;
  onCancel: () => void;
};

/**
 * The camera, full screen, until it sees a charge's QR code. In development
 * the sheet below also takes a pasted link, to pay without a camera.
 */
export function QrScanner({ onLink, onCancel }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [rejection, setRejection] = useState<string | null>(null);
  const [typingLink, setTypingLink] = useState(false);
  const schema = createPaymentLinkSchema();

  const { error, scanning } = useQrScanner(videoRef, (values) => {
    // A code seen behind the dialog would throw away the link being typed.
    if (typingLink) return;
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

  const problem = error ? ERROR_MESSAGES[error]() : rejection;

  return (
    // Scrolls on a short screen: the sheet below says why the camera can't
    // start, and must stay reachable.
    <main className="fixed inset-0 flex flex-col overflow-x-hidden overflow-y-auto bg-foreground text-primary-foreground">
      {!error && (
        <video
          ref={videoRef}
          muted
          playsInline
          className="fixed inset-0 size-full object-cover"
        />
      )}
      <header className="relative z-20 grid grid-cols-[2.75rem_1fr_2.75rem] items-center bg-linear-to-b from-foreground/60 to-transparent px-4 pt-5 pb-3">
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={m.wallet_close()}
          className="size-11 rounded-full bg-foreground/30 text-primary-foreground backdrop-blur-md hover:bg-foreground/50 hover:text-primary-foreground"
          onClick={onCancel}
        >
          <XIcon className="size-6" />
        </Button>
        <h1 className="text-center text-lg font-semibold tracking-tight">
          {m.wallet_pay_scan_qr()}
        </h1>
      </header>
      <section className="relative z-10 flex flex-1 flex-col items-center justify-center gap-7 overflow-hidden px-6 pb-8">
        <div
          aria-hidden
          className="relative size-[min(16rem,45svh)] shrink-0 rounded-xl ring-[100vmax] ring-foreground/60"
        >
          {CORNERS.map((corner) => (
            <div
              key={corner}
              className={cn(
                "absolute size-8 border-primary-foreground",
                corner,
              )}
            />
          ))}
          {error ? (
            <div className="flex size-full items-center justify-center text-primary-foreground/70">
              <CameraOffIcon className="size-10" />
            </div>
          ) : scanning ? (
            <div className="animate-scan absolute inset-x-3 h-0.5 rounded-full bg-secondary motion-reduce:animate-none" />
          ) : (
            <div className="flex size-full items-center justify-center">
              <Spinner className="size-7" />
            </div>
          )}
        </div>
        <p className="text-center text-sm font-medium drop-shadow-sm">
          {m.wallet_scan_description()}
        </p>
      </section>
      <section className="relative z-20 flex flex-col gap-3.5 rounded-t-2xl bg-card px-6 pt-6 pb-8 text-card-foreground shadow-lg">
        <div
          aria-hidden
          className="mx-auto mb-1 h-1 w-10 rounded-full bg-input"
        />
        {problem && (
          <Alert variant="destructive">
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        )}
        {import.meta.env.DEV && (
          <PaymentLinkDialog
            variant="outline"
            onLink={onLink}
            onOpenChange={setTypingLink}
          />
        )}
        <p className="text-center text-xs font-medium text-muted-foreground">
          {m.wallet_scan_hint()}
        </p>
      </section>
    </main>
  );
}
