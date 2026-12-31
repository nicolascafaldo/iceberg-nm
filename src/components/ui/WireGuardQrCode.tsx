import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

interface WireGuardQrCodeProps {
  confText: string;
  size?: number;
}

export function WireGuardQrCode({ confText, size = 196 }: WireGuardQrCodeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current || !confText) return;
    QRCode.toCanvas(
      canvasRef.current,
      confText,
      {
        width: size,
        margin: 2,
        color: {
          dark: '#14171F',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'L',
      },
      () => {
        // Render complete
      }
    );
  }, [confText, size]);

  return (
    <div className="inline-flex rounded-xl border border-[#E2E5EC] bg-white p-3 dark:border-[#2C3240]">
      <canvas ref={canvasRef} width={size} height={size} className="block rounded-md" />
    </div>
  );
}
