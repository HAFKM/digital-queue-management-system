import React, { useState } from 'react';
import {
  PhoneCall,
  CheckCircle2,
  UserX,
  RotateCcw,
  ArrowRightLeft,
  Pause,
  Play,
  Plus,
  Camera,
  Search,
} from 'lucide-react';
import type {
  Counter,
  QueueSnapshot,
  QueueToken,
  ServiceStation,
  TokenStatus,
} from '../types';
import { SERVICE_STATIONS } from '../types';
import { PriorityBadge } from './PriorityBadge';

interface StaffConsoleProps {
  snapshot: QueueSnapshot | null;
  onAction: (
    endpoint: string,
    body: Record<string, unknown>,
    label: string
  ) => Promise<{ ok: boolean; offlineQueued: boolean; error?: string }>;
  onOpenScanner: () => void;
  onTrackToken: (code: string) => void;
}

export const StaffConsole: React.FC<StaffConsoleProps> = ({
  snapshot,
  onAction,
  onOpenScanner,
  onTrackToken,
}) => {
  const [stationFilter, setStationFilter] = useState<'all' | ServiceStation>('all');
  const [statusTab, setStatusTab] = useState<TokenStatus>('waiting');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddCounter, setShowAddCounter] = useState(false);
  const [newCounterName, setNewCounterName] = useState('');
  const [newCounterStation, setNewCounterStation] = useState<ServiceStation>('General Consultation');
  const [transferringToken, setTransferringToken] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<ServiceStation>('General Consultation');
  const [feedback, setFeedback] = useState<string | null>(null);

  const counters = snapshot?.counters || [];
  const tokens = snapshot?.tokens || [];

  const filteredCounters =
    stationFilter === 'all' ? counters : counters.filter((c) => c.station === stationFilter);

  const filteredTokens = tokens.filter((t) => {
    if (stationFilter !== 'all' && t.station !== stationFilter) return false;
    if (t.status !== statusTab) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        t.token_code.toLowerCase().includes(q) ||
        t.patient_name.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const notifyFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const handleCallNext = async (counter: Counter) => {
    const res = await onAction(
      '/api/staff/call-next',
      { counterId: counter.id },
      `Call next at ${counter.name}`
    );
    if (!res.ok) {
      notifyFeedback(res.error || 'Unable to call next patient.');
    } else if (res.offlineQueued) {
      notifyFeedback(`Queued "Call Next" for ${counter.name} offline.`);
    }
  };

  const handleAddCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCounterName.trim()) return;
    const res = await onAction(
      '/api/counters',
      { action: 'create', name: newCounterName.trim(), station: newCounterStation },
      `Add counter ${newCounterName.trim()}`
    );
    if (res.ok) {
      setNewCounterName('');
      setShowAddCounter(false);
      notifyFeedback('New service counter added and synced live.');
    } else {
      notifyFeedback(res.error || 'Failed to add counter.');
    }
  };

  const handleConfirmTransfer = async (token: QueueToken) => {
    const res = await onAction(
      '/api/staff/transfer',
      { tokenCode: token.token_code, station: transferTarget },
      `Transfer ${token.token_code} to ${transferTarget}`
    );
    if (res.ok) {
      setTransferringToken(null);
      notifyFeedback(`Transferred ${token.token_code} to ${transferTarget}.`);
    }
  };

  const statusCounts: Record<TokenStatus, number> = {
    waiting: tokens.filter((t) => (stationFilter === 'all' || t.station === stationFilter) && t.status === 'waiting').length,
    called: tokens.filter((t) => (stationFilter === 'all' || t.station === stationFilter) && t.status === 'called').length,
    skipped: tokens.filter((t) => (stationFilter === 'all' || t.station === stationFilter) && t.status === 'skipped').length,
    completed: tokens.filter((t) => (stationFilter === 'all' || t.station === stationFilter) && t.status === 'completed').length,
  };

  return (
    <div className="space-y-6">
      {/* Header & Station Filter */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Staff Operations Console
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Priority-aware queue control across counters, live call-next dispatch, and station transfers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenScanner}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900/15 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-[#0F5C4C]" aria-hidden="true" />
            <span>Scan Patient Pass</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddCounter((v) => !v)}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d] transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Counter</span>
          </button>
        </div>
      </section>

      {feedback && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-[#0F5C4C] font-medium">
          {feedback}
        </div>
      )}

      {/* Add Counter Inline Form */}
      {showAddCounter && (
        <form
          onSubmit={handleAddCounter}
          className="bento-glass p-5 flex flex-col sm:flex-row items-end gap-3"
        >
          <div className="w-full sm:flex-1 space-y-1">
            <label htmlFor="new-counter-name" className="block text-xs font-medium text-slate-700">
              Counter / Doctor Name
            </label>
            <input
              id="new-counter-name"
              type="text"
              required
              value={newCounterName}
              onChange={(e) => setNewCounterName(e.target.value)}
              placeholder="e.g. Counter 7 · Dr. Sen"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900"
            />
          </div>
          <div className="w-full sm:w-64 space-y-1">
            <label htmlFor="new-counter-station" className="block text-xs font-medium text-slate-700">
              Assigned Station
            </label>
            <select
              id="new-counter-station"
              value={newCounterStation}
              onChange={(e) => setNewCounterStation(e.target.value as ServiceStation)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900"
            >
              {SERVICE_STATIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d] whitespace-nowrap"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setShowAddCounter(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-900/15 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Station Filter Segmented Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setStationFilter('all')}
          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
            stationFilter === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white/80 text-slate-600 border-slate-900/10 hover:text-slate-900'
          }`}
        >
          All Stations
        </button>
        {SERVICE_STATIONS.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStationFilter(st)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
              stationFilter === st
                ? 'bg-[#0F5C4C] text-white border-[#0F5C4C]'
                : 'bg-white/80 text-slate-600 border-slate-900/10 hover:text-slate-900'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {/* Active Counters Control Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredCounters.map((counter) => {
          const servingToken = counter.current_token_code
            ? tokens.find((t) => t.token_code === counter.current_token_code)
            : null;
          const waitingAtStation = tokens.filter(
            (t) => t.station === counter.station && t.status === 'waiting'
          ).length;

          return (
            <div
              key={counter.id}
              className="bento-glass p-5 flex flex-col justify-between space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 truncate">{counter.station}</p>
                  <h2 className="text-base font-semibold text-slate-900 truncate mt-0.5">
                    {counter.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onAction(
                      '/api/counters',
                      { action: 'toggle', counterId: counter.id },
                      `${counter.status === 'active' ? 'Pause' : 'Resume'} ${counter.name}`
                    )
                  }
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    counter.status === 'active'
                      ? 'bg-emerald-50 text-[#0F5C4C] border-emerald-200 hover:bg-emerald-100'
                      : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  {counter.status === 'active' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Active</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Paused</span>
                    </>
                  )}
                </button>
              </div>

              {/* Current Serving Slot */}
              <div className="py-3 border-y border-slate-900/[0.07] flex items-center justify-between gap-3">
                {servingToken ? (
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-2xl font-bold text-slate-900">
                        {servingToken.token_code}
                      </span>
                      <PriorityBadge priority={servingToken.priority_type} />
                    </div>
                    <p className="text-xs text-slate-600 truncate mt-1">
                      {servingToken.patient_name} · Age {servingToken.age}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-medium text-slate-500">Counter Idle</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {waitingAtStation} waiting at {counter.station}
                    </p>
                  </div>
                )}

                <div className="text-right shrink-0">
                  <p className="font-mono-tabular text-sm font-semibold text-slate-800">
                    {counter.served_today}
                  </p>
                  <p className="text-[11px] text-slate-400">served</p>
                </div>
              </div>

              {/* Counter Quick Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={counter.status !== 'active' || waitingAtStation === 0}
                  onClick={() => handleCallNext(counter)}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F5C4C] text-white text-xs font-semibold hover:bg-[#0c4a3d] disabled:opacity-45 transition-colors whitespace-nowrap"
                >
                  <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Call Next ({waitingAtStation})</span>
                </button>

                {servingToken && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onAction(
                          '/api/staff/complete',
                          { tokenCode: servingToken.token_code },
                          `Complete ${servingToken.token_code}`
                        )
                      }
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-[#0F5C4C] text-xs font-semibold hover:bg-emerald-100 transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Complete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onAction(
                          '/api/staff/skip',
                          { tokenCode: servingToken.token_code },
                          `Skip ${servingToken.token_code}`
                        )
                      }
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 transition-colors whitespace-nowrap"
                    >
                      <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Skip</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Priority-Ordered Queue Table */}
      <section className="bento-glass p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/[0.05] w-fit overflow-x-auto">
            {(['waiting', 'called', 'skipped', 'completed'] as TokenStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusTab(st)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                  statusTab === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st} ({statusCounts[st]})
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by token, name, phone"
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
            />
          </div>
        </div>

        {filteredTokens.length === 0 ? (
          <div className="py-12 text-center space-y-1.5 border-t border-slate-900/[0.06]">
            <p className="text-sm font-semibold text-slate-900">
              No {statusTab} tokens matching the current filter
            </p>
            <p className="text-xs text-slate-500">
              Switch tabs or register a new patient in Check-In.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-900/[0.07]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-900/[0.08] text-xs font-medium text-slate-500">
                  <th className="py-3 pr-4">Token</th>
                  <th className="py-3 pr-4">Patient</th>
                  <th className="py-3 pr-4">Station</th>
                  <th className="py-3 pr-4">Priority</th>
                  <th className="py-3 pr-4 text-right">Wait / Est.</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.06] text-sm">
                {filteredTokens.map((t) => {
                  const isTransferring = transferringToken === t.token_code;
                  return (
                    <tr key={t.token_code} className="hover:bg-slate-900/[0.02] transition-colors">
                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onTrackToken(t.token_code)}
                          className="font-mono-tabular font-bold text-[#0F5C4C] hover:underline"
                        >
                          {t.token_code}
                        </button>
                      </td>
                      <td className="py-3.5 pr-4">
                        <p className="font-medium text-slate-900">{t.patient_name}</p>
                        <p className="text-xs text-slate-500 font-mono-tabular">
                          Age {t.age} · {t.phone}
                        </p>
                      </td>
                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        <p className="text-slate-800">{t.station}</p>
                        {t.counter_name && (
                          <p className="text-xs text-slate-500">{t.counter_name}</p>
                        )}
                      </td>
                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        <PriorityBadge priority={t.priority_type} />
                      </td>
                      <td className="py-3.5 pr-4 text-right font-mono-tabular whitespace-nowrap text-slate-700">
                        {t.status === 'waiting' ? `~${t.estimated_wait_minutes}m (${t.patients_ahead} ahead)` : t.status}
                      </td>
                      <td className="py-3.5 text-right whitespace-nowrap">
                        {isTransferring ? (
                          <div className="inline-flex items-center gap-1.5">
                            <select
                              value={transferTarget}
                              onChange={(e) => setTransferTarget(e.target.value as ServiceStation)}
                              className="min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs"
                            >
                              {SERVICE_STATIONS.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleConfirmTransfer(t)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[#0F5C4C] text-white text-xs font-medium"
                            >
                              Move
                            </button>
                            <button
                              type="button"
                              onClick={() => setTransferringToken(null)}
                              className="min-h-[36px] px-2 rounded-lg border border-slate-200 text-xs text-slate-600"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {t.status === 'called' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onAction('/api/staff/complete', { tokenCode: t.token_code }, `Complete ${t.token_code}`)
                                }
                                className="min-h-[36px] px-2.5 rounded-lg bg-emerald-50 text-[#0F5C4C] border border-emerald-200 text-xs font-medium hover:bg-emerald-100"
                              >
                                Complete
                              </button>
                            )}
                            {(t.status === 'waiting' || t.status === 'called') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTransferringToken(t.token_code);
                                    setTransferTarget(t.station);
                                  }}
                                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <ArrowRightLeft className="w-3 h-3" aria-hidden="true" />
                                  <span>Transfer</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAction('/api/staff/skip', { tokenCode: t.token_code }, `Skip ${t.token_code}`)
                                  }
                                  className="min-h-[36px] px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
                                >
                                  Skip
                                </button>
                              </>
                            )}
                            {t.status === 'skipped' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onAction('/api/staff/requeue', { tokenCode: t.token_code }, `Re-queue ${t.token_code}`)
                                }
                                className="min-h-[36px] inline-flex items-center gap-1 px-3 rounded-lg bg-[#0F5C4C] text-white text-xs font-medium hover:bg-[#0c4a3d]"
                              >
                                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                <span>Re-queue</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
