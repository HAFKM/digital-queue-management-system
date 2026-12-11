import React, { useMemo, useState } from 'react';
import { Download, Database, Trash2, Calculator } from 'lucide-react';
import type { PriorityType, QueueSnapshot } from '../types';
import { calculateMmc } from '../lib/mmcMath';

interface AnalyticsDashboardProps {
  snapshot: QueueSnapshot | null;
  onAction: (
    endpoint: string,
    body: Record<string, unknown>,
    label: string
  ) => Promise<{ ok: boolean; offlineQueued: boolean; error?: string }>;
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  snapshot,
  onAction,
}) => {
  // Interactive M/M/c What-If Simulator (pre-loaded with lambda=40, mu=12)
  const [simLambda, setSimLambda] = useState(40);
  const [simMu, setSimMu] = useState(12);
  const [simCounters, setSimCounters] = useState(4);
  const [busyAction, setBusyAction] = useState(false);

  const analytics = snapshot?.analytics;

  const simCurrent = useMemo(
    () => calculateMmc(simLambda, simMu, simCounters),
    [simLambda, simMu, simCounters]
  );

  const simCurve = useMemo(() => {
    const points = [];
    for (let c = 1; c <= 8; c++) {
      points.push(calculateMmc(simLambda, simMu, c));
    }
    return points;
  }, [simLambda, simMu]);

  const maxFiniteWait = useMemo(() => {
    const finiteWaits = simCurve.filter((p) => p.stable).map((p) => p.wqMinutes);
    return Math.max(25, ...(finiteWaits.length ? finiteWaits : [25]));
  }, [simCurve]);

  const handleSeed = async () => {
    setBusyAction(true);
    await onAction('/api/camp/seed', {}, 'Seed sample camp data');
    setBusyAction(false);
  };

  const handleReset = async () => {
    setBusyAction(true);
    await onAction('/api/camp/reset', {}, 'Reset camp queue');
    setBusyAction(false);
  };

  const priorityColors: Record<PriorityType, { label: string; color: string }> = {
    urgent: { label: 'Urgent', color: '#E11D48' },
    pregnant: { label: 'Pregnant', color: '#D97706' },
    elderly: { label: 'Elderly (60+)', color: '#4F46E5' },
    standard: { label: 'Standard FIFO', color: '#334155' },
  };

  const totalPriorityCount = analytics
    ? Math.max(
        1,
        Object.values(analytics.priorityBreakdown).reduce((a, b) => a + b, 0)
      )
    : 1;

  return (
    <div className="space-y-6">
      {/* Header & Organiser Controls */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Organiser Analytics &amp; Queueing Simulator
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Live Little&apos;s Law telemetry calculated from persisted timestamps, plus M/M/c capacity planning.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="/api/export/csv"
            download="vitalqueue-camp-report.csv"
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F5C4C] text-white text-sm font-medium hover:bg-[#0c4a3d] transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export CSV Report</span>
          </a>
          <button
            type="button"
            disabled={busyAction}
            onClick={handleSeed}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900/15 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Database className="w-4 h-4 text-[#0F5C4C]" aria-hidden="true" />
            <span>Seed Demo Camp</span>
          </button>
          <button
            type="button"
            disabled={busyAction}
            onClick={handleReset}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 text-sm font-medium text-rose-700 hover:bg-rose-100 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>Reset Camp</span>
          </button>
        </div>
      </section>

      {/* 5 Live Queueing Theory KPI Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Arrival Rate (λ)</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-slate-900">
            {analytics?.lambdaPerHour ?? 0}
          </p>
          <p className="text-xs text-slate-500">patients / hour</p>
        </div>

        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Service Rate (μ)</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-slate-900">
            {analytics?.muPerHour ?? 0}
          </p>
          <p className="text-xs text-slate-500">patients / hr / counter</p>
        </div>

        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            Utilisation (ρ = λ/cμ)
          </p>
          <p
            className={`font-mono-tabular text-2xl sm:text-3xl font-bold ${
              (analytics?.utilizationRho ?? 0) >= 0.85
                ? 'text-[#E11D48]'
                : 'text-[#0F5C4C]'
            }`}
          >
            {Math.round((analytics?.utilizationRho ?? 0) * 100)}%
          </p>
          <p className="text-xs text-slate-500">
            across c = {analytics?.activeCounters ?? 0} active counters
          </p>
        </div>

        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Avg System Time (W)</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-slate-900">
            {analytics?.avgSystemMinutes ?? 0}m
          </p>
          <p className="text-xs text-slate-500">
            {analytics?.avgWaitMinutes ?? 0}m wait + {analytics?.avgServiceMinutes ?? 0}m care
          </p>
        </div>

        <div className="bento-glass p-5 space-y-1 col-span-2 sm:col-span-1">
          <p className="text-xs font-medium text-slate-500">Little&apos;s Law (L = λW)</p>
          <p className="font-mono-tabular text-2xl sm:text-3xl font-bold text-[#0F5C4C]">
            {analytics?.littlesLawL ?? 0}
          </p>
          <p className="text-xs text-slate-500">
            avg in system ({analytics?.currentInSystem ?? 0} live)
          </p>
        </div>
      </section>

      {/* Visual Charts Row: Station Footfall + Priority & Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Footfall by Station */}
        <div className="lg:col-span-7 bento-glass p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-900/[0.07] pb-3.5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Footfall &amp; Load by Clinical Station</h2>
              <p className="text-xs text-slate-500 mt-0.5">Completed visits vs active waiting queue</p>
            </div>
            <span className="font-mono-tabular text-xs font-medium text-slate-500">
              {analytics?.totalPatients ?? 0} total visits
            </span>
          </div>

          <div className="space-y-4">
            {(analytics?.stationStats || []).map((st) => {
              const totalStation = st.completed + st.called + st.waiting;
              const maxScale = Math.max(
                6,
                ...(analytics?.stationStats || []).map((x) => x.completed + x.called + x.waiting)
              );
              const completedPct = (st.completed / maxScale) * 100;
              const activePct = ((st.called + st.waiting) / maxScale) * 100;

              return (
                <div key={st.station} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{st.station}</span>
                    <span className="font-mono-tabular text-slate-500">
                      {st.completed} done · {st.waiting + st.called} active ({totalStation} total)
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-slate-900/[0.06] overflow-hidden flex">
                    <div
                      className="h-full bg-[#0F5C4C] transition-all duration-500"
                      style={{ width: `${completedPct}%` }}
                      title={`Completed: ${st.completed}`}
                    />
                    <div
                      className="h-full bg-[#10B981] transition-all duration-500"
                      style={{ width: `${activePct}%` }}
                      title={`Waiting & Serving: ${st.waiting + st.called}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-5 pt-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#0F5C4C]" aria-hidden="true" />
              Completed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" aria-hidden="true" />
              Active (Waiting + Serving)
            </span>
          </div>
        </div>

        {/* Priority Breakdown & Recent Throughput */}
        <div className="lg:col-span-5 bento-glass p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="border-b border-slate-900/[0.07] pb-3.5">
              <h2 className="text-base font-semibold text-slate-900">Triage Priority Distribution</h2>
              <p className="text-xs text-slate-500 mt-0.5">Equitable priority share across all registered visitors</p>
            </div>

            <div className="space-y-3">
              {(Object.keys(priorityColors) as PriorityType[]).map((key) => {
                const count = analytics?.priorityBreakdown[key] ?? 0;
                const pct = Math.round((count / totalPriorityCount) * 100);
                return (
                  <div key={key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{priorityColors[key].label}</span>
                      <span className="font-mono-tabular text-slate-600">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: priorityColors[key].color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 30-Minute Interval Footfall Sparkbars */}
          <div className="pt-4 border-t border-slate-900/[0.07] space-y-3">
            <p className="text-xs font-semibold text-slate-700">Recent 30-Min Window Throughput</p>
            <div className="grid grid-cols-4 gap-2 items-end h-20">
              {(analytics?.hourlyFootfall || []).map((pt) => {
                const maxVal = Math.max(
                  4,
                  ...(analytics?.hourlyFootfall || []).map((x) => Math.max(x.arrivals, x.completions))
                );
                const arrH = Math.max(8, Math.round((pt.arrivals / maxVal) * 56));
                const cmpH = Math.max(8, Math.round((pt.completions / maxVal) * 56));
                return (
                  <div key={pt.label} className="flex flex-col items-center gap-1">
                    <div className="flex items-end gap-1 h-14">
                      <div
                        className="w-3 rounded-t bg-slate-400/70"
                        style={{ height: `${arrH}px` }}
                        title={`Arrivals: ${pt.arrivals}`}
                      />
                      <div
                        className="w-3 rounded-t bg-[#0F5C4C]"
                        style={{ height: `${cmpH}px` }}
                        title={`Completed: ${pt.completions}`}
                      />
                    </div>
                    <span className="font-mono-tabular text-[10px] text-slate-500">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive M/M/c What-If Simulator */}
      <section className="bento-glass p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-900/[0.07] pb-4">
          <div className="flex items-start gap-3">
            <Calculator className="w-5 h-5 text-[#0F5C4C] mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Interactive M/M/c Queueing What-If Simulator
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Observe the non-linear drop in wait time when adding a counter near saturation (pre-loaded with λ = 40/hr, μ = 12/hr).
              </p>
            </div>
          </div>

          {analytics && analytics.lambdaPerHour > 0 && (
            <button
              type="button"
              onClick={() => {
                setSimLambda(Math.max(5, Math.round(analytics.lambdaPerHour)));
                setSimMu(Math.max(4, Math.round(analytics.muPerHour)));
                setSimCounters(Math.max(1, analytics.activeCounters));
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-900/15 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Load Live Camp Rates
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Controls */}
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium">
                <label htmlFor="sim-lambda" className="text-slate-700">
                  Arrival Rate (λ)
                </label>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {simLambda} patients/hr
                </span>
              </div>
              <input
                id="sim-lambda"
                type="range"
                min={5}
                max={90}
                value={simLambda}
                onChange={(e) => setSimLambda(Number(e.target.value))}
                className="w-full accent-[#0F5C4C]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium">
                <label htmlFor="sim-mu" className="text-slate-700">
                  Service Rate per Counter (μ)
                </label>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {simMu} patients/hr
                </span>
              </div>
              <input
                id="sim-mu"
                type="range"
                min={4}
                max={30}
                value={simMu}
                onChange={(e) => setSimMu(Number(e.target.value))}
                className="w-full accent-[#0F5C4C]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium">
                <label htmlFor="sim-c" className="text-slate-700">
                  Active Counters (c)
                </label>
                <span className="font-mono-tabular font-semibold text-[#0F5C4C]">
                  {simCounters} counter{simCounters > 1 ? 's' : ''}
                </span>
              </div>
              <input
                id="sim-c"
                type="range"
                min={1}
                max={8}
                value={simCounters}
                onChange={(e) => setSimCounters(Number(e.target.value))}
                className="w-full accent-[#0F5C4C]"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-900/[0.07]">
              <div>
                <p className="text-[11px] text-slate-500">Utilisation ρ</p>
                <p
                  className={`font-mono-tabular text-lg font-bold ${
                    !simCurrent.stable
                      ? 'text-[#E11D48]'
                      : simCurrent.rho > 0.85
                      ? 'text-amber-600'
                      : 'text-[#0F5C4C]'
                  }`}
                >
                  {Math.round(simCurrent.rho * 100)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Avg Wait (Wq)</p>
                <p className="font-mono-tabular text-lg font-bold text-slate-900">
                  {simCurrent.stable ? `${simCurrent.wqMinutes.toFixed(1)}m` : 'Unstable'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Queue Length (Lq)</p>
                <p className="font-mono-tabular text-lg font-bold text-slate-900">
                  {simCurrent.stable ? simCurrent.lq.toFixed(1) : '∞'}
                </p>
              </div>
            </div>
          </div>

          {/* Non-Linear Wait Time Curve SVG */}
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Expected Wait Time (Wq) vs Counter Count (c = 1…8)</span>
              <span className="font-mono-tabular">
                {simCurrent.stable
                  ? `Little's Law L = ${simCurrent.lTotal.toFixed(1)} patients`
                  : 'Saturated (λ ≥ cμ) — Add counters'}
              </span>
            </div>

            <div className="rounded-2xl bg-white/90 border border-slate-900/[0.08] p-4">
              <div className="grid grid-cols-8 gap-2 items-end h-44 pt-6">
                {simCurve.map((pt) => {
                  const selected = pt.c === simCounters;
                  const heightPct = pt.stable
                    ? Math.max(8, Math.min(100, (pt.wqMinutes / maxFiniteWait) * 100))
                    : 100;
                  return (
                    <button
                      key={pt.c}
                      type="button"
                      onClick={() => setSimCounters(pt.c)}
                      className="flex flex-col items-center justify-end h-full group focus:outline-none"
                    >
                      <span
                        className={`font-mono-tabular text-[11px] mb-1.5 ${
                          !pt.stable
                            ? 'text-[#E11D48] font-semibold'
                            : selected
                            ? 'text-[#0F5C4C] font-bold'
                            : 'text-slate-500'
                        }`}
                      >
                        {pt.stable ? `${pt.wqMinutes.toFixed(1)}m` : '∞'}
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          className={`w-full max-w-[36px] rounded-t-lg transition-all duration-300 ${
                            !pt.stable
                              ? 'bg-rose-400/75'
                              : selected
                              ? 'bg-[#0F5C4C]'
                              : 'bg-emerald-500/35 group-hover:bg-emerald-500/60'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span
                        className={`font-mono-tabular text-xs mt-2 ${
                          selected ? 'font-bold text-slate-900' : 'text-slate-500'
                        }`}
                      >
                        c={pt.c}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
