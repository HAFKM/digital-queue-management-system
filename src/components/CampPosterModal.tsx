import React, { useState } from 'react';
import { Copy, Check, Printer, Download, X, Wifi } from 'lucide-react';
import QRCode from 'qrcode';
import { QrCodeDisplay } from './QrCodeDisplay';
import type { ServerInfo } from '../types';

interface CampPosterModalProps {
  isOpen: boolean;
  onClose: () => void;
  serverInfo: ServerInfo | null;
}

export const CampPosterModal: React.FC<CampPosterModalProps> = ({
  isOpen,
  onClose,
  serverInfo,
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const fallbackOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const registerUrl = serverInfo?.registerUrl || `${fallbackOrigin}/?scan=register`;
  const lanUrls = serverInfo?.lanUrls || [];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(registerUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQr = async () => {
    try {
      const dataUrl = await QRCode.toDataURL(registerUrl, {
        width: 800,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = 'vitalqueue-camp-entrance-qr.png';
      link.click();
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="poster-modal-title"
    >
      <div className="w-full max-w-xl rounded-[24px] bg-white border border-slate-900/10 shadow-2xl overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-900/10 no-print">
          <h2 id="poster-modal-title" className="text-base font-semibold text-slate-900">
            Camp Entrance QR Poster
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="Close poster modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Printable Poster Canvas */}
        <div className="p-8 text-center space-y-6 bg-[#F6F7F4]">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wide text-[#0F5C4C]">
              VitalQueue Health Camp · Self-Service Virtual Token
            </p>
            <h3 className="text-2xl font-bold text-slate-900 tracking-tight">
              Scan to Join the Queue from Your Phone
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Point your phone camera at this QR code to register once, receive your digital token, and track live wait times.
            </p>
          </div>

          <div className="inline-flex flex-col items-center p-6 rounded-[22px] bg-white border border-slate-900/10 shadow-sm">
            <QrCodeDisplay value={registerUrl} size={220} alt="Camp Entrance Registration QR Code" />
            <div className="mt-4 pt-3 border-t border-slate-100 w-full text-center">
              <p className="text-xs font-medium text-slate-500">Camp Check-In URL</p>
              <p className="font-mono-tabular text-xs text-slate-800 mt-0.5 break-all">{registerUrl}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-left max-w-md mx-auto pt-1">
            <div className="p-3 rounded-xl bg-white/80 border border-slate-900/10">
              <p className="font-mono-tabular text-xs font-semibold text-[#0F5C4C]">01. Scan</p>
              <p className="text-xs text-slate-600 mt-0.5">Open native phone camera on camp Wi-Fi</p>
            </div>
            <div className="p-3 rounded-xl bg-white/80 border border-slate-900/10">
              <p className="font-mono-tabular text-xs font-semibold text-[#0F5C4C]">02. Check In</p>
              <p className="text-xs text-slate-600 mt-0.5">Select clinic station & priority need</p>
            </div>
            <div className="p-3 rounded-xl bg-white/80 border border-slate-900/10">
              <p className="font-mono-tabular text-xs font-semibold text-[#0F5C4C]">03. Wait Comfortably</p>
              <p className="text-xs text-slate-600 mt-0.5">Get SMS/WhatsApp alert 2 turns ahead</p>
            </div>
          </div>

          {lanUrls.length > 0 && (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-600 no-print">
              <Wifi className="w-3.5 h-3.5 text-[#0F5C4C]" aria-hidden="true" />
              <span>Detected LAN URL: <span className="font-mono-tabular font-medium text-slate-900">{lanUrls[0]}</span></span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-white border-t border-slate-900/10 no-print">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900/15 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-[#10B981]" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied URL' : 'Copy Check-In Link'}
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadQr}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900/15 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download PNG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d] transition-colors"
            >
              <Printer className="w-4 h-4" />
              Print Poster
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
