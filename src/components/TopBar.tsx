import React, { useState } from 'react';
import {
  QrCode,
  ClipboardPlus,
  Ticket,
  Stethoscope,
  MonitorPlay,
  BarChart3,
  Download,
  Wifi,
  WifiOff,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { ConnectionState } from '../hooks/useLiveQueue';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type AppView = 'register' | 'tracker' | 'staff' | 'doctor' | 'wall' | 'analytics';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenPoster: () => void;
  connectionState: ConnectionState;
  pendingOfflineCount: number;
  syncBanner: string | null;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'register', label: 'Check-In', shortLabel: 'Check-In', icon: <ClipboardPlus className="w-4 h-4" /> },
  { id: 'tracker', label: 'Live Tracker', shortLabel: 'Tracker', icon: <Ticket className="w-4 h-4" /> },
  { id: 'staff', label: 'Staff Console', shortLabel: 'Staff', icon: <Stethoscope className="w-4 h-4" /> },
  { id: 'doctor', label: 'Doctor Portal', shortLabel: 'Doctor', icon: <ShieldCheck className="w-4 h-4" /> },
  { id: 'wall', label: 'Wall Display', shortLabel: 'Wall', icon: <MonitorPlay className="w-4 h-4" /> },
  { id: 'analytics', label: 'Analytics', shortLabel: 'Stats', icon: <BarChart3 className="w-4 h-4" /> },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onSelectView,
  onOpenPoster,
  connectionState,
  pendingOfflineCount,
  syncBanner,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const isWall = activeView === 'wall';

  return (
    <>
      {/* Top Bar Contract: Zone 1 (Wordmark) — Zone 2 (5 single-line nav links) — Zone 3 (1 primary action) */}
      <header
        className={`sticky top-0 z-40 border-b transition-colors no-print ${
          isWall
            ? 'bg-[#090D16]/90 border-slate-800/80 text-white backdrop-blur-md'
            : 'bg-[#F6F7F4]/85 border-slate-900/[0.08] text-slate-900 backdrop-blur-md'
        }`}
      >
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => onSelectView('register')}
            className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] rounded-md"
          >
            VitalQueue
          </button>

          {/* Zone 2: 5 concise single-line nav links (desktop) */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? isWall
                        ? 'border-[#10B981] text-white'
                        : 'border-[#0F5C4C] text-[#0F5C4C]'
                      : isWall
                      ? 'border-transparent text-slate-400 hover:text-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenPoster}
              className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                isWall
                  ? 'bg-slate-800 text-slate-100 hover:bg-slate-700 border border-slate-700'
                  : 'bg-[#0F5C4C] text-white hover:bg-[#0c4a3d]'
              }`}
            >
              <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Camp QR Poster</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Status Strip (below header, keeps Top Bar strictly 3 zones) */}
      {!isWall && (
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 pt-3 pb-1 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {connectionState === 'connected' ? (
              <span className="inline-flex items-center gap-1.5 text-[#0F5C4C] font-medium">
                <span className="w-2 h-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Server Connected · Live Sync</span>
              </span>
            ) : connectionState === 'reconnecting' ? (
              <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Syncing with Server…</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-rose-700 font-medium">
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Offline · Queued Locally
                  {pendingOfflineCount > 0 ? ` (${pendingOfflineCount} pending)` : ''}
                </span>
              </span>
            )}

            {syncBanner && (
              <span className="text-xs font-medium text-[#0F5C4C] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                {syncBanner}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-900/15 bg-white/80 text-xs font-medium text-slate-800 hover:bg-white transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#0F5C4C]" aria-hidden="true" />
                <span>Install Camp App</span>
              </button>
            )}
            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-900/15 bg-white/80 text-xs font-medium text-slate-800 hover:bg-white transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#0F5C4C]" aria-hidden="true" />
                <span>Install on iOS</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (Thumb-zone navigation, compact h-16 <= 15% cap combined with h-14 header) */}
      <nav
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md pb-safe no-print ${
          isWall
            ? 'bg-[#090D16]/95 border-slate-800 text-slate-300'
            : 'bg-white/92 border-slate-900/10 text-slate-600'
        }`}
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-6 h-16 items-center">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`flex flex-col items-center justify-center min-h-[48px] text-[10px] font-medium transition-colors ${
                  active
                    ? isWall
                      ? 'text-[#10B981]'
                      : 'text-[#0F5C4C]'
                    : isWall
                    ? 'text-slate-400'
                    : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span className="mt-1 whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* iOS Safari Install Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-900/10">
            <h3 className="text-base font-semibold text-slate-900">Install VitalQueue on iPhone / iPad</h3>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
              <br />
              2. Scroll down and tap <strong>Add to Home Screen</strong> for instant offline queue access.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full min-h-[44px] rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d]"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
};
