import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Maximize2, Minimize2, Bell } from 'lucide-react';
import type { QueueSnapshot } from '../types';
import { playClinicalChime } from '../lib/audioChime';
import { PriorityBadge } from './PriorityBadge';

interface WallDisplayProps {
  snapshot: QueueSnapshot | null;
  lastCallEvent: { token: string; ts: number } | null;
}

export const WallDisplay: React.FC<WallDisplayProps> = ({ snapshot, lastCallEvent }) => {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [highlightedToken, setHighlightedToken] = useState<string | null>(null);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastHandledTs = useRef<number>(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!lastCallEvent || lastCallEvent.ts === lastHandledTs.current) return;
    lastHandledTs.current = lastCallEvent.ts;
    setHighlightedToken(lastCallEvent.token);
    if (soundEnabled) {
      playClinicalChime();
    }
    const timer = window.setTimeout(() => setHighlightedToken(null), 6500);
    return () => window.clearTimeout(timer);
  }, [lastCallEvent, soundEnabled]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement && containerRef.current) {
      await containerRef.current.requestFullscreen().catch(() => {});
    } else if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
  };

  const counters = snapshot?.counters || [];
  const tokens = snapshot?.tokens || [];
  const upNext = tokens.filter((t) => t.status === 'waiting').slice(0, 8);
  const stationStats = snapshot?.analytics.stationStats || [];

  return (
    <div
      ref={containerRef}
      className="dark rounded-[26px] bg-[#090D16] text-slate-100 border border-slate-800/90 p-5 sm:p-8 space-y-6 shadow-2xl"
    >
      {/* OLED Display Top Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#10B981]">
            Public Wall Display · Live OLED Telemetry
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mt-0.5">
            Now Serving &amp; Next in Queue
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono-tabular text-xl sm:text-2xl font-semibold text-slate-200 mr-2">
            {clock}
          </span>
          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playClinicalChime();
            }}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
            )}
            <span>{soundEnabled ? 'Chime On' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => playClinicalChime()}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <Bell className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
            <span>Test Chime</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0F5C4C] text-white text-xs font-medium hover:bg-[#13725f] transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'TV Fullscreen'}</span>
          </button>
        </div>
      </div>

      {/* Main Split: Now Serving Counters (8 cols) + Up Next (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Now Serving Grid */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-wide text-slate-400">
              Now Serving by Counter
            </h2>
            <span className="font-mono-tabular text-xs text-slate-400">
              {counters.filter((c) => c.status === 'active').length} active counters
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {counters.map((c) => {
              const token = c.current_token_code
                ? tokens.find((t) => t.token_code === c.current_token_code)
                : null;
              const isHighlighted = token && highlightedToken === token.token_code;

              return (
                <div
                  key={c.id}
                  className={`rounded-2xl p-5 border transition-all duration-300 ${
                    isHighlighted
                      ? 'bg-[#0F5C4C]/35 border-[#10B981] ring-2 ring-[#10B981]/50'
                      : c.status === 'paused'
                      ? 'bg-slate-900/50 border-slate-800/80 opacity-65'
                      : 'bg-slate-900/90 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-400 truncate">{c.station}</p>
                    <span
                      className={`text-[11px] font-semibold ${
                        c.status === 'active' ? 'text-[#10B981]' : 'text-amber-400'
                      }`}
                    >
                      {c.status === 'active' ? 'Open' : 'Paused'}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-white mt-0.5 truncate">{c.name}</p>

                  <div className="mt-4 pt-3 border-t border-slate-800 flex items-end justify-between gap-3">
                    {token ? (
                      <>
                        <div>
                          <span className="font-mono-tabular text-4xl font-bold tracking-tight text-[#10B981]">
                            {token.token_code}
                          </span>
                          <p className="text-sm font-medium text-slate-200 mt-1 truncate">
                            {token.patient_name}
                          </p>
                        </div>
                        <PriorityBadge priority={token.priority_type} darkSurface />
                      </>
                    ) : (
                      <div className="py-2">
                        <span className="font-mono-tabular text-2xl font-semibold text-slate-600">
                          — — —
                        </span>
                        <p className="text-xs text-slate-500 mt-1">Ready for next call</p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Up Next Priority Queue */}
        <div className="lg:col-span-4 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold tracking-wide text-slate-300">Up Next</h2>
              <span className="font-mono-tabular text-xs text-slate-400">
                {snapshot?.analytics.waitingCount ?? 0} waiting total
              </span>
            </div>

            {upNext.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">Queue is currently clear.</p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {upNext.map((t) => (
                  <div key={t.token_code} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular text-lg font-bold text-white">
                          {t.token_code}
                        </span>
                        <PriorityBadge priority={t.priority_type} darkSurface />
                      </div>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {t.patient_name} · {t.station}
                      </p>
                    </div>
                    <span className="font-mono-tabular text-xs font-semibold text-[#10B981] shrink-0">
                      ~{t.estimated_wait_minutes}m
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-500 border-t border-slate-800 pt-3">
            Please proceed to your counter bay when your token turns green or when alerted via SMS/WhatsApp.
          </p>
        </div>
      </div>

      {/* Station Counter Load Bars */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-800">
        {stationStats.map((st) => {
          const loadPct = Math.min(100, Math.round((st.waiting / 8) * 100));
          return (
            <div key={st.station} className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-300 truncate">{st.station}</p>
                <span className="font-mono-tabular text-xs font-semibold text-white shrink-0">
                  {st.waiting}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    loadPct > 75 ? 'bg-rose-500' : loadPct > 45 ? 'bg-amber-400' : 'bg-[#10B981]'
                  }`}
                  style={{ width: `${Math.max(8, loadPct)}%` }}
                />
              </div>
              <p className="font-mono-tabular text-[11px] text-slate-500">
                {st.activeCounters} counter{st.activeCounters === 1 ? '' : 's'} · ~{Math.round(st.avgWaitMinutes)}m wait
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
