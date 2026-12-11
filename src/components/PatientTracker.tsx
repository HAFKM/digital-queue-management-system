import React, { useEffect, useState } from 'react';
import {
  Search,
  MessageSquareText,
  CheckCircle2,
  Clock,
  Camera,
  BellRing,
  Sparkles,
} from 'lucide-react';
import type { CampNotification, QueueSnapshot, QueueToken, ServerInfo } from '../types';
import { PriorityBadge } from './PriorityBadge';
import { QrCodeDisplay } from './QrCodeDisplay';

interface PatientTrackerProps {
  snapshot: QueueSnapshot | null;
  serverInfo: ServerInfo | null;
  selectedTokenCode: string | null;
  onSelectToken: (code: string) => void;
  onOpenScanner: () => void;
}

const STEPS = [
  { id: 1, label: 'Checked In' },
  { id: 2, label: 'Priority Queued' },
  { id: 3, label: 'Called to Counter' },
  { id: 4, label: 'Visit Complete' },
];

export const PatientTracker: React.FC<PatientTrackerProps> = ({
  snapshot,
  serverInfo,
  selectedTokenCode,
  onSelectToken,
  onOpenScanner,
}) => {
  const [searchCode, setSearchCode] = useState(selectedTokenCode || '');
  const [fetchedToken, setFetchedToken] = useState<QueueToken | null>(null);
  const [fetchedNotifications, setFetchedNotifications] = useState<CampNotification[]>([]);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const tokens = snapshot?.tokens || [];
  const activeSampleTokens = tokens.filter((t) => t.status === 'called' || t.status === 'waiting').slice(0, 6);

  // Resolve active token from live WebSocket snapshot first, or fallback fetch
  const resolvedCode =
    selectedTokenCode ||
    tokens.find((t) => t.status === 'waiting')?.token_code ||
    tokens.find((t) => t.status === 'called')?.token_code ||
    tokens[0]?.token_code ||
    null;

  const liveToken =
    (resolvedCode ? tokens.find((t) => t.token_code.toUpperCase() === resolvedCode.toUpperCase()) : null) ||
    fetchedToken;

  useEffect(() => {
    if (selectedTokenCode) {
      setSearchCode(selectedTokenCode);
    }
  }, [selectedTokenCode]);

  useEffect(() => {
    if (!resolvedCode) return;
    let active = true;
    fetch(`/api/tokens/${encodeURIComponent(resolvedCode)}`)
      .then(async (res) => {
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || 'Token not found');
        }
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setFetchedToken(data.token);
        setFetchedNotifications(data.notifications || []);
        setLookupError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLookupError(err instanceof Error ? err.message : 'Unable to find token');
      });

    return () => {
      active = false;
    };
  }, [resolvedCode, snapshot?.serverTime]);

  const tokenNotifications = liveToken
    ? (snapshot?.notifications || []).filter((n) => n.token_code === liveToken.token_code)
    : fetchedNotifications;

  const displayNotifications =
    tokenNotifications.length > 0 ? tokenNotifications : fetchedNotifications;

  const baseOrigin =
    serverInfo?.recommendedBaseUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
  const tokenQrUrl = liveToken ? `${baseOrigin}/?token=${encodeURIComponent(liveToken.token_code)}` : baseOrigin;

  // Stepper calculation
  const currentStep = !liveToken
    ? 1
    : liveToken.status === 'completed'
    ? 4
    : liveToken.status === 'called'
    ? 3
    : 2;

  // Progress Ring Percentage
  const progressPct = !liveToken
    ? 0
    : liveToken.status === 'completed'
    ? 100
    : liveToken.status === 'called'
    ? 88
    : liveToken.status === 'skipped'
    ? 15
    : Math.max(18, Math.min(82, 82 - liveToken.patients_ahead * 14));

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (progressPct / 100) * ringCircumference;

  return (
    <div className="space-y-6">
      {/* Tracker Search & Quick Select Bar */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Patient Live Token Tracker
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Real-time queue position, radial countdown, and automated SMS/WhatsApp turn alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchCode.trim()) {
                onSelectToken(searchCode.trim().toUpperCase());
              }
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={searchCode}
                onChange={(e) => setSearchCode(e.target.value)}
                placeholder="Token ID (e.g. A-006)"
                className="min-h-[44px] w-44 sm:w-52 font-mono-tabular uppercase pl-9 pr-3 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d] transition-colors whitespace-nowrap"
            >
              Lookup
            </button>
          </form>

          <button
            type="button"
            onClick={onOpenScanner}
            className="min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-xl border border-slate-900/15 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-[#0F5C4C]" aria-hidden="true" />
            <span>Scan Token QR</span>
          </button>
        </div>
      </section>

      {/* Quick Switcher for Active Tokens */}
      {activeSampleTokens.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 mr-1">Active tokens:</span>
          {activeSampleTokens.map((t) => {
            const active = liveToken?.token_code === t.token_code;
            return (
              <button
                key={t.token_code}
                type="button"
                onClick={() => onSelectToken(t.token_code)}
                className={`min-h-[36px] px-3 py-1 rounded-lg font-mono-tabular text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-[#0F5C4C] text-white border-[#0F5C4C]'
                    : 'bg-white/80 text-slate-700 border-slate-900/12 hover:bg-white'
                }`}
              >
                {t.token_code} · {t.status === 'called' ? 'Serving' : `#${t.patients_ahead + 1}`}
              </button>
            );
          })}
        </div>
      )}

      {lookupError && !liveToken && (
        <div className="bento-glass p-8 text-center space-y-2">
          <p className="text-base font-semibold text-slate-900">{lookupError}</p>
          <p className="text-sm text-slate-500">
            Check the token number or select one of the active tokens above.
          </p>
        </div>
      )}

      {liveToken ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Tactile Perforated Digital Boarding Pass */}
          <div className="lg:col-span-7 bento-glass-elevated p-6 sm:p-8 overflow-hidden flex flex-col justify-between">
            {/* Top Boarding Pass Section */}
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {liveToken.station}
                    {liveToken.counter_name ? ` · ${liveToken.counter_name}` : ''}
                  </p>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="font-mono-tabular text-4xl sm:text-5xl font-bold tracking-tight text-slate-900">
                      {liveToken.token_code}
                    </span>
                    <PriorityBadge priority={liveToken.priority_type} size="md" />
                  </div>
                  <p className="text-sm font-medium text-slate-700 mt-2">
                    {liveToken.patient_name} · Age {liveToken.age}
                    {liveToken.complaint ? ` · ${liveToken.complaint}` : ''}
                  </p>
                </div>

                {/* Animated Radial Progress Ring */}
                <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
                  <svg className="w-28 h-28 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
                    <circle
                      cx="56"
                      cy="56"
                      r={ringRadius}
                      fill="none"
                      stroke="rgba(15, 23, 42, 0.08)"
                      strokeWidth="8"
                    />
                    <circle
                      cx="56"
                      cy="56"
                      r={ringRadius}
                      fill="none"
                      stroke={
                        liveToken.status === 'called'
                          ? '#10B981'
                          : liveToken.status === 'skipped'
                          ? '#E11D48'
                          : '#0F5C4C'
                      }
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono-tabular text-xl font-bold text-slate-900">
                      {liveToken.status === 'called'
                        ? 'NOW'
                        : liveToken.status === 'completed'
                        ? 'DONE'
                        : liveToken.status === 'skipped'
                        ? 'HOLD'
                        : `#${liveToken.patients_ahead + 1}`}
                    </span>
                    <span className="text-[10px] font-medium text-slate-500">
                      {liveToken.status === 'waiting' ? 'In Queue' : liveToken.status.toUpperCase()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Status Banner */}
              {liveToken.status === 'called' && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3">
                  <BellRing className="w-5 h-5 text-[#0F5C4C] shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-[#0F5C4C]">
                      Now Serving — Please proceed to {liveToken.counter_name || liveToken.station}
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Show this digital boarding pass or token code {liveToken.token_code} at the desk.
                    </p>
                  </div>
                </div>
              )}

              {liveToken.status === 'completed' && (
                <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-[#0F5C4C] shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Consultation Completed</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Thank you for visiting VitalQueue Health Camp. Follow-up summary logged.
                    </p>
                  </div>
                </div>
              )}

              {liveToken.status === 'waiting' && (
                <div className="grid grid-cols-3 gap-4 py-3 border-y border-slate-900/[0.07]">
                  <div>
                    <p className="text-xs text-slate-500">Patients Ahead</p>
                    <p className="font-mono-tabular text-2xl font-bold text-slate-900 mt-0.5">
                      {liveToken.patients_ahead}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Est. Wait</span>
                    </p>
                    <p className="font-mono-tabular text-2xl font-bold text-[#0F5C4C] mt-0.5">
                      ~{liveToken.estimated_wait_minutes}m
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Checked In</p>
                    <p className="font-mono-tabular text-base font-semibold text-slate-800 mt-1.5">
                      {new Date(liveToken.issued_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>
              )}

              {/* 4-Step Animated Clinical Progress Stepper */}
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-slate-500">Live Journey Progress</p>
                <div className="grid grid-cols-4 gap-2">
                  {STEPS.map((s) => {
                    const done = currentStep > s.id || (currentStep === 4 && s.id === 4);
                    const current = currentStep === s.id && currentStep !== 4;
                    return (
                      <div key={s.id} className="space-y-1.5">
                        <div
                          className={`h-2 rounded-full transition-all duration-500 ${
                            done
                              ? 'bg-[#10B981]'
                              : current
                              ? 'bg-[#0F5C4C]'
                              : 'bg-slate-200'
                          }`}
                        />
                        <p
                          className={`text-[11px] font-medium leading-tight ${
                            done || current ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {s.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Perforated Boarding Pass Divider + Embedded Token QR */}
            <div className="boarding-pass-divider mt-8 pt-6 flex flex-col sm:flex-row items-center justify-between gap-5">
              <div className="space-y-1.5 text-center sm:text-left">
                <p className="text-xs font-semibold text-[#0F5C4C] flex items-center justify-center sm:justify-start gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Digital Token QR Pass</span>
                </p>
                <p className="text-xs text-slate-600 max-w-xs leading-relaxed">
                  Staff can scan this QR code at any camp desk to pull up your visit immediately, or bookmark this link on your phone.
                </p>
                <p className="font-mono-tabular text-[11px] text-slate-400 break-all">
                  {tokenQrUrl}
                </p>
              </div>
              <div className="p-2.5 rounded-2xl bg-white border border-slate-900/10 shrink-0">
                <QrCodeDisplay
                  value={tokenQrUrl}
                  size={104}
                  alt={`QR Pass for token ${liveToken.token_code}`}
                />
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Real-Time SMS / WhatsApp Notification Center */}
          <div className="lg:col-span-5 bento-glass p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-900/[0.07] pb-3.5">
                <div className="flex items-center gap-2">
                  <MessageSquareText className="w-4 h-4 text-[#0F5C4C]" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-900">
                    SMS &amp; WhatsApp Alert Center
                  </h2>
                </div>
                <span className="font-mono-tabular text-xs text-slate-500">
                  {liveToken.phone}
                </span>
              </div>

              {displayNotifications.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  No alerts dispatched yet for {liveToken.token_code}. You will receive an automatic alert 2 turns before your call.
                </div>
              ) : (
                <div className="space-y-3">
                  {displayNotifications.map((n) => (
                    <div
                      key={n.id}
                      className="p-4 rounded-2xl bg-white/90 border border-slate-900/[0.08] space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#0F5C4C]">
                          {n.channel} · {n.delivery_status === 'webhook_sent' ? 'Webhook Sent' : 'Delivered'}
                        </span>
                        <span className="font-mono-tabular text-slate-400">
                          {new Date(n.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 leading-relaxed">{n.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-900/[0.07] text-xs text-slate-500 leading-relaxed">
              Known, visible waits reduce perceived anxiety. Automated alerts trigger at check-in, 2 turns ahead, and when called to a counter.
            </div>
          </div>
        </div>
      ) : (
        <div className="bento-glass p-12 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">No active tokens in camp yet</p>
          <p className="text-sm text-slate-500">
            Register a patient in Check-In to issue a digital boarding pass token.
          </p>
        </div>
      )}
    </div>
  );
};
