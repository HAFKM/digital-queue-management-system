import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, QrCode, ScanLine, X, AlertCircle } from 'lucide-react';

export type ScanResultPayload =
  | { kind: 'register'; prefill?: { name?: string; age?: number; phone?: string; abhaId?: string; station?: string } }
  | { kind: 'token'; tokenCode: string };

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanResolved: (result: ScanResultPayload) => void;
  sampleTokenCode?: string;
}

export function parseScannedQrText(rawText: string): ScanResultPayload {
  const text = rawText.trim();
  try {
    const url = new URL(text);
    const tokenParam = url.searchParams.get('token');
    if (tokenParam) {
      return { kind: 'token', tokenCode: tokenParam.toUpperCase() };
    }
    const scanParam = url.searchParams.get('scan');
    if (scanParam === 'register') {
      return {
        kind: 'register',
        prefill: {
          name: url.searchParams.get('name') || undefined,
          phone: url.searchParams.get('phone') || undefined,
          abhaId: url.searchParams.get('abha') || undefined,
        },
      };
    }
  } catch {
    // Not a URL; check structured ABHA JSON or raw token pattern
  }

  if (/^[A-Z]-\d{3,4}$/i.test(text)) {
    return { kind: 'token', tokenCode: text.toUpperCase() };
  }

  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (typeof parsed.token === 'string') {
        return { kind: 'token', tokenCode: parsed.token.toUpperCase() };
      }
      return {
        kind: 'register',
        prefill: {
          name: typeof parsed.name === 'string' ? parsed.name : undefined,
          age: typeof parsed.age === 'number' ? parsed.age : undefined,
          phone: typeof parsed.phone === 'string' ? parsed.phone : undefined,
          abhaId: typeof parsed.abhaId === 'string' ? parsed.abhaId : undefined,
        },
      };
    } catch {
      // ignore invalid JSON
    }
  }

  return { kind: 'register' };
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onScanResolved,
  sampleTokenCode = 'A-006',
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [manualInput, setManualInput] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);

    const startCamera = async () => {
      try {
        const scanner = new Html5Qrcode('vitalqueue-qr-reader');
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (cancelled) return;
            const resolved = parseScannedQrText(decodedText);
            scanner.stop().catch(() => {});
            onScanResolved(resolved);
            onClose();
          },
          () => {
            // ignore frame decode misses
          }
        );
        if (!cancelled) setCameraReady(true);
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error
              ? 'Camera unavailable or permission denied. Use manual entry or simulated QR scan below.'
              : 'Camera unavailable. Use manual entry or simulated QR scan below.'
          );
        }
      }
    };

    const timer = window.setTimeout(startCamera, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (scannerRef.current) {
        const inst = scannerRef.current;
        scannerRef.current = null;
        if (inst.isScanning) {
          inst.stop().catch(() => {});
        }
      }
    };
  }, [isOpen, onClose, onScanResolved]);

  if (!isOpen) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    onScanResolved(parseScannedQrText(manualInput));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-title"
    >
      <div className="w-full max-w-lg rounded-[24px] bg-white border border-slate-900/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-900/10">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-[#0F5C4C]" aria-hidden="true" />
            <h2 id="qr-scanner-title" className="text-base font-semibold text-slate-900">
              Scan Camp Entry or Token QR
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="Close scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Animated Viewfinder Container */}
          <div className="relative rounded-2xl bg-slate-950 overflow-hidden aspect-[4/3] flex items-center justify-center border border-slate-800">
            <div id="vitalqueue-qr-reader" className="w-full h-full" />

            {/* Viewfinder Corner Frame */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative w-52 h-52">
                <span className="absolute top-0 left-0 w-7 h-7 border-t-3 border-l-3 border-[#10B981] rounded-tl-xl" />
                <span className="absolute top-0 right-0 w-7 h-7 border-t-3 border-r-3 border-[#10B981] rounded-tr-xl" />
                <span className="absolute bottom-0 left-0 w-7 h-7 border-b-3 border-l-3 border-[#10B981] rounded-bl-xl" />
                <span className="absolute bottom-0 right-0 w-7 h-7 border-b-3 border-r-3 border-[#10B981] rounded-br-xl" />
                {cameraReady && (
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-[#10B981]/80 shadow-[0_0_12px_#10B981] animate-pulse" />
                )}
              </div>
            </div>

            {cameraError && (
              <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center p-6 text-center">
                <AlertCircle className="w-8 h-8 text-amber-400 mb-2.5" aria-hidden="true" />
                <p className="text-sm text-slate-200 max-w-xs leading-relaxed">{cameraError}</p>
              </div>
            )}
          </div>

          {/* Instant QR Simulation Controls */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500">
              Instant QR Simulation (for desktop or camera-less testing)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onScanResolved({
                    kind: 'register',
                    prefill: {
                      name: 'Priya Deshpande',
                      age: 34,
                      phone: '+91 98220 45190',
                      abhaId: 'ABHA-91-7842-19',
                    },
                  });
                  onClose();
                }}
                className="min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d] transition-colors whitespace-nowrap"
              >
                <ScanLine className="w-4 h-4 shrink-0" />
                Simulate ABHA Check-In QR
              </button>
              <button
                type="button"
                onClick={() => {
                  onScanResolved({ kind: 'token', tokenCode: sampleTokenCode });
                  onClose();
                }}
                className="min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-900/15 bg-slate-50 text-slate-800 text-sm font-medium hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 shrink-0 text-[#0F5C4C]" />
                Simulate Token QR ({sampleTokenCode})
              </button>
            </div>
          </div>

          {/* Manual Token / URL Input */}
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Paste QR URL or token code (e.g. A-006)"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Open
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
