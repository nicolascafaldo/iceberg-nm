import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check } from 'lucide-react';
import type { SecurityType } from '../../types/network';
import { buildWifiQrPayload } from '../../utils/macUtils';

interface WifiQrCodeProps {
  ssid: string;
  passphrase: string;
  security: SecurityType;
  hidden?: boolean;
  size?: number;
}

export function WifiQrCode({
  ssid,
  passphrase,
  security,
  hidden = false,
  size = 164,
}: WifiQrCodeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const payload = buildWifiQrPayload(ssid, passphrase, security, hidden);

  useEffect(() => {
    if (!canvasRef.current) return;
    QRCode.toCanvas(
      canvasRef.current,
      payload,
      {
        width: size,
        margin: 2,
        color: {
          dark: '#14171F',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      },
      () => {
        // Render complete
      }
    );
  }, [payload, size]);

  const handleCopyPayload = () => {
    navigator.clipboard?.writeText(payload).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-col items-center gap-2.5">
      <div className="rounded-xl border border-[#E2E5EC] bg-white p-2.5 dark:border-[#2C3240]">
        <canvas ref={canvasRef} width={size} height={size} className="block rounded-md" />
      </div>
      <div className="flex items-center gap-2 text-xs text-[#616977] dark:text-[#8E97A6]">
        <span>Scan with iOS or Android camera</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={handleCopyPayload}
          className="inline-flex items-center gap-1 font-medium text-[#3584E4] hover:underline whitespace-nowrap"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy URI'}
        </button>
      </div>
    </div>
  );
}
