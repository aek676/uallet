import { cn } from "cn";
import { QRCodeSVG } from "qrcode.react";

type QrCodeProps = {
  value: string;
  /** The QR's accessible name, already translated. */
  title: string;
  /** Places and sizes the box; the QR fills it. */
  className?: string;
};

/** A QR code in a white box. */
function QrCode({ value, title, className }: QrCodeProps) {
  return (
    // Always black on white: many phone cameras can't read an inverted QR.
    <div
      data-slot="qr-code"
      className={cn("rounded-xl bg-white p-2", className)}
    >
      <QRCodeSVG
        value={value}
        title={title}
        level="M"
        marginSize={2}
        bgColor="#ffffff"
        fgColor="#000000"
        className="size-full"
      />
    </div>
  );
}

export { QrCode };
