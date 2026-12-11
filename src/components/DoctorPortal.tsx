import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Lock,
  LogOut,
  Search,
  ShieldCheck,
  Download,
  RefreshCw,
  Eye,
  EyeOff,
  UserCheck,
  Phone,
  FileText,
  Clock,
} from 'lucide-react';
import type {
  DoctorPatientRecord,
  DoctorRosterResponse,
  ServiceStation,
  TokenStatus,
} from '../types';
import { SERVICE_STATIONS } from '../types';
import { PriorityBadge } from './PriorityBadge';

export interface DoctorSession {
  token: string;
  username: string;
}

interface DoctorPortalProps {
  session: DoctorSession | null;
  onAuthenticated: (session: DoctorSession) => void;
  onSignOut: () => void;
  liveSyncTrigger: string | undefined;
  onTrackToken: (tokenCode: string) => void;
}

export const DoctorPortal: React.FC<DoctorPortalProps> = ({
  session,
  onAuthenticated,
  onSignOut,
  liveSyncTrigger,
  onTrackToken,
}) => {
  const [statusLoading, setStatusLoading] = useState(true);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [envManaged, setEnvManaged] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [roster, setRoster] = useState<DoctorRosterResponse | null>(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [stationFilter, setStationFilter] = useState<'all' | ServiceStation>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TokenStatus>('all');
  const [selectedPatient, setSelectedPatient] = useState<DoctorPatientRecord | null>(null);

  const fetchPortalStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/doctor/status');
      if (res.ok) {
        const data = (await res.json()) as { requiresSetup: boolean; envManaged: boolean };
        setRequiresSetup(data.requiresSetup);
        setEnvManaged(data.envManaged);
      }
    } catch {
      // ignore transient network issue
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session) {
      fetchPortalStatus();
    }
  }, [session, fetchPortalStatus]);

  const fetchPatients = useCallback(async () => {
    if (!session) return;
    setRosterLoading(true);
    setRosterError(null);
    try {
      const res = await fetch('/api/doctor/patients', {
        headers: {
          Authorization: `Bearer ${session.token}`,
        },
      });
      if (res.status === 401) {
        onSignOut();
        setAuthError('Your doctor session has expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to load patient registrations.');
      }
      const data = (await res.json()) as DoctorRosterResponse;
      setRoster(data);
      setSelectedPatient((prev) =>
        prev ? data.patients.find((p) => p.patient_id === prev.patient_id) || data.patients[0] || null : data.patients[0] || null
      );
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : 'Unable to load roster.');
    } finally {
      setRosterLoading(false);
    }
  }, [session, onSignOut]);

  useEffect(() => {
    if (session) {
      fetchPatients();
    }
  }, [session, liveSyncTrigger, fetchPatients]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!username.trim() || !password) {
      setAuthError('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = requiresSetup ? '/api/doctor/setup' : '/api/doctor/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || 'Authentication failed.');
        if (res.status === 409) {
          await fetchPortalStatus();
        }
        return;
      }
      setPassword('');
      onAuthenticated({
        token: json.token,
        username: json.doctor?.username || username.trim(),
      });
    } catch {
      setAuthError('Network error while connecting to doctor portal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (session) {
      try {
        await fetch('/api/doctor/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.token}` },
        });
      } catch {
        // ignore network failure on sign out
      }
    }
    setRoster(null);
    onSignOut();
  };

  const handleExportRosterCsv = async () => {
    if (!session) return;
    try {
      const res = await fetch('/api/doctor/export/csv', {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.status === 401) {
        onSignOut();
        setAuthError('Your doctor session has expired. Please sign in again.');
        return;
      }
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'doctor-patient-roster.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore export failure
    }
  };

  const filteredPatients = useMemo(() => {
    const list = roster?.patients || [];
    return list.filter((p) => {
      if (stationFilter !== 'all' && p.station !== stationFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          (p.token_code || '').toLowerCase().includes(q) ||
          (p.abha_id || '').toLowerCase().includes(q) ||
          (p.complaint || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [roster, stationFilter, statusFilter, search]);

  // Unauthenticated View: First-Run Setup OR Doctor Login
  if (!session) {
    return (
      <div className="max-w-lg mx-auto py-8 sm:py-14">
        <div className="bento-glass-elevated p-6 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-slate-900/[0.08] pb-5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5C4C]">
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>Private Clinical Access</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {requiresSetup ? 'Initialize Doctor Portal Account' : 'Doctor Portal Sign-In'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {requiresSetup
                ? 'First-run setup: create the attending doctor login credentials. Once claimed, credentials are encrypted on the server and this setup locks automatically.'
                : 'Sign in with your doctor credentials to inspect private patient registrations, complaints, contact records, and DPDP consent logs.'}
            </p>
          </div>

          {statusLoading ? (
            <div className="py-8 text-center text-sm text-slate-500">Checking portal security status…</div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800" role="alert">
                  {authError}
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="doc-username" className="block text-xs font-medium text-slate-700">
                  Doctor Username
                </label>
                <input
                  id="doc-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter doctor username"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="doc-password" className="block text-xs font-medium text-slate-700">
                  {requiresSetup ? 'Create Password (min 6 characters)' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="doc-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={requiresSetup ? 'new-password' : 'current-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={requiresSetup ? 'Choose doctor password' : 'Enter password'}
                    className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#0F5C4C] text-white text-sm font-semibold hover:bg-[#0c4a3d] transition-colors disabled:opacity-60"
              >
                {submitting
                  ? 'Verifying…'
                  : requiresSetup
                  ? 'Claim Doctor Account & Enter'
                  : 'Sign In to Patient Roster'}
              </button>

              <p className="text-[11px] text-slate-500 text-center pt-1">
                {envManaged
                  ? 'Credentials verified against server environment secrets.'
                  : 'Passwords are salted and hashed with scrypt on the server. Session tokens stay strictly in memory.'}
              </p>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Authenticated Doctor Roster View
  const summary = roster?.summary;

  return (
    <div className="space-y-6">
      {/* Doctor Header */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C4C]">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Authenticated Session · Dr. {session.username}</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-0.5">
            Private Patient Registration Roster
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Protected clinical view of all registered patients, complaints, mobile contacts, and consent records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={fetchPatients}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-900/15 bg-white text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 text-[#0F5C4C] ${rosterLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportRosterCsv}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F5C4C] text-white text-xs sm:text-sm font-medium hover:bg-[#0c4a3d] transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export Roster CSV</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs sm:text-sm font-medium text-rose-700 hover:bg-rose-100 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>

      {rosterError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {rosterError}
        </div>
      )}

      {/* Summary Metrics */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Registered Patients</p>
          <p className="font-mono-tabular text-2xl font-bold text-slate-900">{summary?.total ?? 0}</p>
        </div>
        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">DPDP Consented</p>
          <p className="font-mono-tabular text-2xl font-bold text-[#0F5C4C]">{summary?.consented ?? 0}</p>
        </div>
        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Waiting / Serving</p>
          <p className="font-mono-tabular text-2xl font-bold text-slate-900">
            {(summary?.waiting ?? 0) + (summary?.called ?? 0)}
          </p>
        </div>
        <div className="bento-glass p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Consultations Done</p>
          <p className="font-mono-tabular text-2xl font-bold text-slate-900">{summary?.completed ?? 0}</p>
        </div>
      </section>

      {/* Main Split: Patient Table (8 cols) + Selected Clinical Record Drawer (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bento-glass p-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, mobile, ABHA ID, token, or complaint"
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-900/15 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5C4C]"
              />
            </div>

            <select
              value={stationFilter}
              onChange={(e) => setStationFilter(e.target.value as 'all' | ServiceStation)}
              className="min-h-[42px] px-3 rounded-xl border border-slate-900/15 bg-white text-xs sm:text-sm text-slate-800"
              aria-label="Filter by station"
            >
              <option value="all">All Stations</option>
              {SERVICE_STATIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | TokenStatus)}
              className="min-h-[42px] px-3 rounded-xl border border-slate-900/15 bg-white text-xs sm:text-sm text-slate-800"
              aria-label="Filter by status"
            >
              <option value="all">All Statuses</option>
              <option value="waiting">Waiting</option>
              <option value="called">Called</option>
              <option value="completed">Completed</option>
              <option value="skipped">Skipped</option>
            </select>
          </div>

          {filteredPatients.length === 0 ? (
            <div className="py-12 text-center border-t border-slate-900/[0.06] space-y-1">
              <p className="text-sm font-semibold text-slate-900">No matching registered patients</p>
              <p className="text-xs text-slate-500">Adjust search terms or register patients in Check-In.</p>
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-900/[0.07]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-900/[0.08] text-xs font-medium text-slate-500">
                    <th className="py-3 pr-3">Token</th>
                    <th className="py-3 pr-3">Patient</th>
                    <th className="py-3 pr-3">Station</th>
                    <th className="py-3 pr-3">Priority</th>
                    <th className="py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/[0.06] text-sm">
                  {filteredPatients.map((p) => {
                    const isSelected = selectedPatient?.patient_id === p.patient_id;
                    return (
                      <tr
                        key={p.patient_id}
                        onClick={() => setSelectedPatient(p)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#0F5C4C]/[0.06]' : 'hover:bg-slate-900/[0.025]'
                        }`}
                      >
                        <td className="py-3.5 pr-3 whitespace-nowrap">
                          <span className="font-mono-tabular font-bold text-[#0F5C4C]">
                            {p.token_code || `#${p.patient_id}`}
                          </span>
                        </td>
                        <td className="py-3.5 pr-3">
                          <p className="font-semibold text-slate-900">{p.name}</p>
                          <p className="font-mono-tabular text-xs text-slate-500">
                            Age {p.age} · {p.phone}
                          </p>
                        </td>
                        <td className="py-3.5 pr-3 whitespace-nowrap text-xs text-slate-700">
                          {p.station || 'Unassigned'}
                        </td>
                        <td className="py-3.5 pr-3 whitespace-nowrap">
                          <PriorityBadge priority={p.priority_type} />
                        </td>
                        <td className="py-3.5 text-right whitespace-nowrap font-mono-tabular text-xs font-semibold capitalize text-slate-700">
                          {p.status || 'registered'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Clinical Patient Detail Card */}
        <aside className="lg:col-span-4 bento-glass-elevated p-6 space-y-5">
          {selectedPatient ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-slate-900/[0.08] pb-4">
                <div>
                  <p className="font-mono-tabular text-xs font-semibold text-[#0F5C4C]">
                    Patient #{selectedPatient.patient_id} · {selectedPatient.token_code || 'No Token'}
                  </p>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">{selectedPatient.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Age {selectedPatient.age} · Registered{' '}
                    {new Date(selectedPatient.registered_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
                <PriorityBadge priority={selectedPatient.priority_type} size="md" />
              </div>

              <div className="space-y-3.5 text-sm">
                <div className="flex items-start gap-2.5">
                  <Phone className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs text-slate-500">Mobile Contact</p>
                    <p className="font-mono-tabular font-medium text-slate-900">{selectedPatient.phone}</p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <FileText className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs text-slate-500">Chief Complaint / Notes</p>
                    <p className="text-slate-800 leading-relaxed">
                      {selectedPatient.complaint || 'No symptoms recorded at intake.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <UserCheck className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs text-slate-500">ABHA Health ID &amp; Consent</p>
                    <p className="font-mono-tabular text-xs text-slate-800 mt-0.5">
                      {selectedPatient.abha_id || 'Not linked'}
                    </p>
                    <p className="text-xs text-[#0F5C4C] font-medium mt-0.5">
                      {selectedPatient.consent_given ? 'DPDP Act 2023 Explicit Consent Verified' : 'Consent Pending'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs text-slate-500">Station &amp; Turn Metrics</p>
                    <p className="text-slate-800 font-medium">
                      {selectedPatient.station}
                      {selectedPatient.counter_name ? ` · ${selectedPatient.counter_name}` : ''}
                    </p>
                    <p className="font-mono-tabular text-xs text-slate-500 mt-0.5">
                      Wait: {selectedPatient.wait_minutes !== null ? `${selectedPatient.wait_minutes}m` : '—'} · Service:{' '}
                      {selectedPatient.service_minutes !== null ? `${selectedPatient.service_minutes}m` : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {selectedPatient.token_code && (
                <button
                  type="button"
                  onClick={() => onTrackToken(selectedPatient.token_code!)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-900/15 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                >
                  Open Live Token Pass ({selectedPatient.token_code})
                </button>
              )}
            </>
          ) : (
            <div className="py-10 text-center text-sm text-slate-500">
              Select a patient row to view full clinical registration details.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
