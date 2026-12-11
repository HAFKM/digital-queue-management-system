import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ShieldCheck,
  UserCheck,
  Smartphone,
  ArrowRight,
  Clock,
  Users,
} from 'lucide-react';
import type { PriorityType, QueueSnapshot, QueueToken, ServiceStation } from '../types';
import { PRIORITY_LABELS, SERVICE_STATIONS } from '../types';
import { PriorityBadge } from './PriorityBadge';

export interface PrefillData {
  name?: string;
  age?: number;
  phone?: string;
  abhaId?: string;
  station?: ServiceStation;
}

interface RegistrationPortalProps {
  snapshot: QueueSnapshot | null;
  prefill: PrefillData | null;
  openedViaQrScan: boolean;
  onOpenScanner: () => void;
  onRegisterSubmit: (payload: {
    name: string;
    age: number;
    phone: string;
    complaint: string;
    abhaId: string;
    station: ServiceStation;
    priority_type: PriorityType;
    consent_given: boolean;
  }) => Promise<{ ok: boolean; offlineQueued: boolean; token?: QueueToken; error?: string }>;
  onOpenToken: (tokenCode: string) => void;
}

export const RegistrationPortal: React.FC<RegistrationPortalProps> = ({
  snapshot,
  prefill,
  openedViaQrScan,
  onOpenScanner,
  onRegisterSubmit,
  onOpenToken,
}) => {
  const [kioskMode, setKioskMode] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [abhaId, setAbhaId] = useState('');
  const [complaint, setComplaint] = useState('');
  const [station, setStation] = useState<ServiceStation>('General Consultation');
  const [priority, setPriority] = useState<PriorityType>('standard');
  const [elderlySuggested, setElderlySuggested] = useState(false);
  const [consentGiven, setConsentGiven] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [offlineSuccessMsg, setOfflineSuccessMsg] = useState<string | null>(null);
  const [quickTokenCode, setQuickTokenCode] = useState('');

  useEffect(() => {
    if (!prefill) return;
    if (prefill.name) setName(prefill.name);
    if (prefill.age !== undefined) setAge(String(prefill.age));
    if (prefill.phone) setPhone(prefill.phone);
    if (prefill.abhaId) setAbhaId(prefill.abhaId);
    if (prefill.station) setStation(prefill.station);
  }, [prefill]);

  // Auto-suggest Elderly priority when age >= 60
  const handleAgeChange = (val: string) => {
    setAge(val);
    const num = Number(val);
    if (Number.isFinite(num) && num >= 60) {
      if (priority === 'standard') {
        setPriority('elderly');
        setElderlySuggested(true);
      }
    } else {
      setElderlySuggested(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setOfflineSuccessMsg(null);

    const parsedAge = Number(age);
    if (!name.trim()) {
      setFormError('Please enter the patient’s full name.');
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      setFormError('Please enter a valid age between 0 and 120.');
      return;
    }
    if (!phone.trim() || phone.trim().length < 6) {
      setFormError('Please enter a valid mobile number for SMS / WhatsApp turn alerts.');
      return;
    }
    if (!consentGiven) {
      setFormError('Please confirm the DPDP Act 2023 consent checkbox to proceed.');
      return;
    }

    setSubmitting(true);
    const result = await onRegisterSubmit({
      name: name.trim(),
      age: Math.round(parsedAge),
      phone: phone.trim(),
      complaint: complaint.trim(),
      abhaId: abhaId.trim(),
      station,
      priority_type: priority,
      consent_given: consentGiven,
    });
    setSubmitting(false);

    if (!result.ok) {
      setFormError(result.error || 'Unable to complete registration.');
      return;
    }

    if (result.offlineQueued) {
      setOfflineSuccessMsg(
        `Saved offline for ${name.trim()}. Your registration will sync automatically and issue a token as soon as connectivity returns.`
      );
      setName('');
      setAge('');
      setPhone('');
      setComplaint('');
      setAbhaId('');
      setConsentGiven(false);
      return;
    }

    if (result.token) {
      onOpenToken(result.token.token_code);
    }
  };

  const stationMetrics = snapshot?.analytics.stationStats || [];

  return (
    <div className="space-y-6">
      {/* Hero Header & Mode Switcher */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pt-2">
        <div className="space-y-2 max-w-2xl">
          {openedViaQrScan && (
            <p className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5C4C]">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Camp Entrance QR Verified — Complete check-in below</span>
            </p>
          )}
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
            Virtual Health Camp Check-In
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Skip physical lines. Register once to receive a priority-aware digital token and live SMS/WhatsApp turn alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Segmented Mode Control */}
          <div
            className="inline-flex items-center p-1 rounded-xl bg-slate-900/[0.06] border border-slate-900/[0.06]"
            role="group"
            aria-label="Registration interface mode"
          >
            <button
              type="button"
              onClick={() => setKioskMode(false)}
              className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                !kioskMode
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-4 h-4" aria-hidden="true" />
              <span>Self-Service Mobile</span>
            </button>
            <button
              type="button"
              onClick={() => setKioskMode(true)}
              className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                kioskMode
                  ? 'bg-white text-[#0F5C4C] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              <span>Assisted Help Desk</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenScanner}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900/15 bg-white/90 text-sm font-medium text-slate-800 hover:bg-white transition-colors whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-[#0F5C4C]" aria-hidden="true" />
            <span>Scan QR Code</span>
          </button>
        </div>
      </section>

      {/* Main 12-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left 7 Cols: Registration Form */}
        <form
          onSubmit={handleSubmit}
          className={`lg:col-span-7 bento-glass p-6 sm:p-8 flex flex-col justify-between space-y-6 ${
            kioskMode ? 'ring-2 ring-[#0F5C4C]/25' : ''
          }`}
        >
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-900/[0.07]">
              <div>
                <h2 className={`font-semibold text-slate-900 ${kioskMode ? 'text-xl' : 'text-lg'}`}>
                  {kioskMode ? 'Volunteer Assisted Intake Form' : 'Patient Registration'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {kioskMode
                    ? 'Enlarged layout for help-desk volunteers assisting elderly or non-smartphone visitors.'
                    : 'Takes under 20 seconds. Your token updates automatically in real time.'}
                </p>
              </div>
              {abhaId && (
                <span className="font-mono-tabular text-xs font-medium text-[#0F5C4C]">
                  ABHA Linked · {abhaId}
                </span>
              )}
            </div>

            {formError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800" role="alert">
                {formError}
              </div>
            )}

            {offlineSuccessMsg && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900" role="status">
                {offlineSuccessMsg}
              </div>
            )}

            {/* Personal Details */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-6 space-y-1.5">
                <label htmlFor="reg-name" className={`block font-medium text-slate-700 ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                  Full Name *
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ramesh Kulkarni"
                  className={`w-full rounded-xl border border-slate-900/15 bg-white/95 px-3.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C] ${
                    kioskMode ? 'min-h-[52px] text-base' : 'min-h-[44px] text-sm'
                  }`}
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="reg-age" className={`block font-medium text-slate-700 ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                  Age *
                </label>
                <input
                  id="reg-age"
                  type="number"
                  min={0}
                  max={120}
                  required
                  value={age}
                  onChange={(e) => handleAgeChange(e.target.value)}
                  placeholder="45"
                  className={`w-full font-mono-tabular rounded-xl border border-slate-900/15 bg-white/95 px-3.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C] ${
                    kioskMode ? 'min-h-[52px] text-base' : 'min-h-[44px] text-sm'
                  }`}
                />
              </div>

              <div className="sm:col-span-4 space-y-1.5">
                <label htmlFor="reg-phone" className={`block font-medium text-slate-700 ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                  Mobile Number *
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98200 11223"
                  className={`w-full font-mono-tabular rounded-xl border border-slate-900/15 bg-white/95 px-3.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C] ${
                    kioskMode ? 'min-h-[52px] text-base' : 'min-h-[44px] text-sm'
                  }`}
                />
              </div>
            </div>

            {/* Service Station Selection */}
            <div className="space-y-2">
              <span className={`block font-medium text-slate-700 ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                Service Station *
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SERVICE_STATIONS.map((st) => {
                  const selected = station === st;
                  const metric = stationMetrics.find((m) => m.station === st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStation(st)}
                      className={`text-left px-3.5 py-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                        kioskMode ? 'min-h-[56px]' : 'min-h-[48px]'
                      } ${
                        selected
                          ? 'bg-[#0F5C4C] text-white border-[#0F5C4C]'
                          : 'bg-white/80 text-slate-800 border-slate-900/12 hover:bg-white'
                      }`}
                    >
                      <span className={`font-medium leading-snug ${kioskMode ? 'text-sm' : 'text-xs sm:text-sm'}`}>
                        {st}
                      </span>
                      <span
                        className={`font-mono-tabular text-xs shrink-0 ${
                          selected ? 'text-emerald-100' : 'text-slate-500'
                        }`}
                      >
                        {metric ? `${metric.waiting} waiting` : 'Open'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Priority Triage Category */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`font-medium text-slate-700 ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                  Priority Triage Category
                </span>
                {elderlySuggested && (
                  <span className="text-xs font-medium text-[#4F46E5]">
                    Age 60+ detected — Elderly priority auto-selected
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(['standard', 'elderly', 'pregnant', 'urgent'] as PriorityType[]).map((p) => {
                  const active = priority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setPriority(p);
                        setElderlySuggested(false);
                      }}
                      className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-1.5 ${
                        active
                          ? 'bg-slate-900/[0.04] border-[#0F5C4C] ring-1 ring-[#0F5C4C]'
                          : 'bg-white/75 border-slate-900/12 hover:bg-white'
                      }`}
                    >
                      <PriorityBadge priority={p} />
                      <span className="text-[11px] text-slate-600 leading-tight">
                        {p === 'urgent'
                          ? 'Immediate medical care'
                          : p === 'pregnant'
                          ? 'Maternal priority'
                          : p === 'elderly'
                          ? 'Senior citizen (60+)'
                          : 'Fair FIFO queue'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Symptoms / Complaint */}
            <div className="space-y-1.5">
              <label htmlFor="reg-complaint" className={`block font-medium text-slate-700 ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                Chief Complaint or Visit Purpose (Optional)
              </label>
              <input
                id="reg-complaint"
                type="text"
                value={complaint}
                onChange={(e) => setComplaint(e.target.value)}
                placeholder="e.g. Fever since 2 days, routine BP check, vaccine dose"
                className={`w-full rounded-xl border border-slate-900/15 bg-white/95 px-3.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C] ${
                  kioskMode ? 'min-h-[52px] text-base' : 'min-h-[44px] text-sm'
                }`}
              />
            </div>

            {/* DPDP Act 2023 Explicit Consent */}
            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-900/[0.03] border border-slate-900/[0.08] cursor-pointer">
              <input
                type="checkbox"
                checked={consentGiven}
                onChange={(e) => setConsentGiven(e.target.checked)}
                className="mt-0.5 w-5 h-5 rounded border-slate-300 text-[#0F5C4C] focus:ring-[#0F5C4C] shrink-0"
              />
              <span className="text-xs text-slate-600 leading-relaxed">
                <strong className="text-slate-800 font-semibold">DPDP Act 2023 Explicit Consent:</strong> I consent to VitalQueue processing my name, age, mobile number, and clinical station solely for queue token management and SMS/WhatsApp turn alerts during today&apos;s health camp.
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className={`w-full rounded-xl bg-[#0F5C4C] text-white font-semibold hover:bg-[#0c4a3d] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 ${
              kioskMode ? 'min-h-[56px] text-base' : 'min-h-[48px] text-sm'
            }`}
          >
            <span>{submitting ? 'Issuing Digital Token…' : 'Issue Digital Queue Token'}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>

        {/* Right 5 Cols: Live Station Capacity & Quick Token Lookup */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="bento-glass p-6 flex-1 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-900/[0.07] pb-3.5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Live Station Wait Snapshot</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Real-time queue depth & estimated wait across desks</p>
                </div>
                <span className="font-mono-tabular text-xs font-semibold text-[#0F5C4C]">
                  {snapshot?.analytics.activeCounters ?? 0} Counters Open
                </span>
              </div>

              <div className="divide-y divide-slate-900/[0.06]">
                {SERVICE_STATIONS.map((st) => {
                  const m = stationMetrics.find((x) => x.station === st);
                  const waiting = m?.waiting ?? 0;
                  const estWait = m?.avgWaitMinutes ?? 0;
                  const activeC = m?.activeCounters ?? 0;

                  return (
                    <div key={st} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{st}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          <span>{activeC} active counter{activeC === 1 ? '' : 's'}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{m?.completed ?? 0} served today</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-tabular text-sm font-semibold text-slate-900">
                          {waiting} waiting
                        </p>
                        <p className="font-mono-tabular text-xs text-[#0F5C4C]">
                          {waiting === 0 ? 'Immediate' : `~${Math.round(estWait)} min`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-900/[0.07] grid grid-cols-3 gap-3">
              <div>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>In Queue</span>
                </p>
                <p className="font-mono-tabular text-lg font-bold text-slate-900 mt-0.5">
                  {snapshot?.analytics.waitingCount ?? 0}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Avg Wait</span>
                </p>
                <p className="font-mono-tabular text-lg font-bold text-slate-900 mt-0.5">
                  {snapshot?.analytics.avgWaitMinutes ?? 0}m
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Priority</span>
                </p>
                <p className="text-xs font-semibold text-[#0F5C4C] mt-1.5">
                  FIFO + Triage
                </p>
              </div>
            </div>
          </div>

          {/* Returning Patient Token Lookup */}
          <div className="bento-glass p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Already Have a Token?</h3>
            <p className="text-xs text-slate-500">
              Enter your token code (e.g. <span className="font-mono-tabular">A-006</span>) or scan your digital pass to open your live tracker.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (quickTokenCode.trim()) {
                  onOpenToken(quickTokenCode.trim().toUpperCase());
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={quickTokenCode}
                onChange={(e) => setQuickTokenCode(e.target.value)}
                placeholder="Enter Token ID (e.g. A-006)"
                className="flex-1 min-h-[44px] font-mono-tabular uppercase px-3.5 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Track
              </button>
            </form>
            <p className="text-[11px] text-slate-400">
              Active triage tier order: {PRIORITY_LABELS.urgent} &gt; {PRIORITY_LABELS.pregnant} &gt; {PRIORITY_LABELS.elderly} &gt; {PRIORITY_LABELS.standard}.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
