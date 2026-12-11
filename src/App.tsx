import { useCallback, useEffect, useState } from 'react';
import { useLiveQueue } from './hooks/useLiveQueue';
import { TopBar, type AppView } from './components/TopBar';
import { RegistrationPortal, type PrefillData } from './components/RegistrationPortal';
import { PatientTracker } from './components/PatientTracker';
import { StaffConsole } from './components/StaffConsole';
import { DoctorPortal, type DoctorSession } from './components/DoctorPortal';
import { WallDisplay } from './components/WallDisplay';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { QrScannerModal, type ScanResultPayload } from './components/QrScannerModal';
import { CampPosterModal } from './components/CampPosterModal';
import type { QueueToken, ServiceStation } from './types';

function resolveInitialRoute(): {
  view: AppView;
  tokenCode: string | null;
  viaQr: boolean;
  prefill: PrefillData | null;
} {
  if (typeof window === 'undefined') {
    return { view: 'register', tokenCode: null, viaQr: false, prefill: null };
  }
  const params = new URLSearchParams(window.location.search);
  const tokenParam = params.get('token');
  if (tokenParam) {
    return {
      view: 'tracker',
      tokenCode: tokenParam.trim().toUpperCase(),
      viaQr: false,
      prefill: null,
    };
  }

  const scanParam = params.get('scan');
  if (scanParam === 'register') {
    return {
      view: 'register',
      tokenCode: null,
      viaQr: true,
      prefill: {
        name: params.get('name') || undefined,
        phone: params.get('phone') || undefined,
        abhaId: params.get('abha') || undefined,
      },
    };
  }

  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/tracker')) return { view: 'tracker', tokenCode: null, viaQr: false, prefill: null };
  if (path.startsWith('/staff')) return { view: 'staff', tokenCode: null, viaQr: false, prefill: null };
  if (path.startsWith('/doctor')) return { view: 'doctor', tokenCode: null, viaQr: false, prefill: null };
  if (path.startsWith('/wall')) return { view: 'wall', tokenCode: null, viaQr: false, prefill: null };
  if (path.startsWith('/analytics')) return { view: 'analytics', tokenCode: null, viaQr: false, prefill: null };

  return { view: 'register', tokenCode: null, viaQr: false, prefill: null };
}

export default function App() {
  const initial = resolveInitialRoute();
  const [activeView, setActiveView] = useState<AppView>(initial.view);
  const [selectedTokenCode, setSelectedTokenCode] = useState<string | null>(initial.tokenCode);
  const [openedViaQrScan, setOpenedViaQrScan] = useState<boolean>(initial.viaQr);
  const [prefill, setPrefill] = useState<PrefillData | null>(initial.prefill);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [doctorSession, setDoctorSession] = useState<DoctorSession | null>(null);

  const {
    snapshot,
    serverInfo,
    connectionState,
    pendingOfflineCount,
    lastCallEvent,
    syncBanner,
    mutateWithOfflineSupport,
  } = useLiveQueue();

  useEffect(() => {
    if (activeView === 'wall') {
      document.body.style.backgroundColor = '#090D16';
    } else {
      document.body.style.backgroundColor = '#F6F7F4';
    }
  }, [activeView]);

  const handleOpenToken = useCallback((tokenCode: string) => {
    setSelectedTokenCode(tokenCode.toUpperCase());
    setActiveView('tracker');
  }, []);

  const handleScanResolved = useCallback((result: ScanResultPayload) => {
    if (result.kind === 'token') {
      setSelectedTokenCode(result.tokenCode);
      setActiveView('tracker');
      return;
    }
    setOpenedViaQrScan(true);
    setPrefill({
      name: result.prefill?.name,
      age: result.prefill?.age,
      phone: result.prefill?.phone,
      abhaId: result.prefill?.abhaId,
      station: result.prefill?.station as ServiceStation | undefined,
    });
    setActiveView('register');
  }, []);

  const handleRegisterSubmit = useCallback(
    async (payload: {
      name: string;
      age: number;
      phone: string;
      complaint: string;
      abhaId: string;
      station: ServiceStation;
      priority_type: 'urgent' | 'pregnant' | 'elderly' | 'standard';
      consent_given: boolean;
    }) => {
      const res = await mutateWithOfflineSupport<{ token?: QueueToken }>(
        '/api/patients/register',
        payload,
        `Register ${payload.name}`
      );
      return {
        ok: res.ok,
        offlineQueued: res.offlineQueued,
        token: res.data?.token,
        error: res.error,
      };
    },
    [mutateWithOfflineSupport]
  );

  const sampleTokenForScanner =
    snapshot?.tokens.find((t) => t.status === 'waiting')?.token_code ||
    snapshot?.tokens[0]?.token_code ||
    'A-006';

  return (
    <div
      className={`min-h-screen transition-colors ${
        activeView === 'wall' ? 'bg-[#090D16] text-slate-100' : 'text-slate-900'
      }`}
    >
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenPoster={() => setPosterOpen(true)}
        connectionState={connectionState}
        pendingOfflineCount={pendingOfflineCount}
        syncBanner={syncBanner}
      />

      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-12">
        {activeView === 'register' && (
          <RegistrationPortal
            snapshot={snapshot}
            prefill={prefill}
            openedViaQrScan={openedViaQrScan}
            onOpenScanner={() => setScannerOpen(true)}
            onRegisterSubmit={handleRegisterSubmit}
            onOpenToken={handleOpenToken}
          />
        )}

        {activeView === 'tracker' && (
          <PatientTracker
            snapshot={snapshot}
            serverInfo={serverInfo}
            selectedTokenCode={selectedTokenCode}
            onSelectToken={handleOpenToken}
            onOpenScanner={() => setScannerOpen(true)}
          />
        )}

        {activeView === 'staff' && (
          <StaffConsole
            snapshot={snapshot}
            onAction={mutateWithOfflineSupport}
            onOpenScanner={() => setScannerOpen(true)}
            onTrackToken={handleOpenToken}
          />
        )}

        {activeView === 'doctor' && (
          <DoctorPortal
            session={doctorSession}
            onAuthenticated={setDoctorSession}
            onSignOut={() => setDoctorSession(null)}
            liveSyncTrigger={snapshot?.serverTime}
            onTrackToken={handleOpenToken}
          />
        )}

        {activeView === 'wall' && (
          <WallDisplay snapshot={snapshot} lastCallEvent={lastCallEvent} />
        )}

        {activeView === 'analytics' && (
          <AnalyticsDashboard
            snapshot={snapshot}
            onAction={mutateWithOfflineSupport}
          />
        )}
      </main>

      <QrScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanResolved={handleScanResolved}
        sampleTokenCode={sampleTokenForScanner}
      />

      <CampPosterModal
        isOpen={posterOpen}
        onClose={() => setPosterOpen(false)}
        serverInfo={serverInfo}
      />
    </div>
  );
}
