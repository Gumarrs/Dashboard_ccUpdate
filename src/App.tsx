import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  FileCheck2,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  RotateCcw,
  ScrollText,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  clearWorkspaceAccessToken,
  db,
  getWorkspaceAccessToken,
  googleSignInWithWorkspace,
  handleFirestoreError,
  OperationType,
  signOutUser,
  subscribeWorkspaceToken,
} from './lib/firebase';
import type { AnalystRecap, Anomaly, DeliveryNote, Finding } from './types/costControl';
import { buildSimulationDataset, runDeterministicAnomalyScan } from './lib/anomalyEngine';
import {
  createAnomaly,
  createDeliveryNote,
  createFinding,
} from './lib/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { OverviewDashboard } from './components/OverviewDashboard';
import { DeliveryNotesView } from './components/DeliveryNotesView';
import { AnomaliesView } from './components/AnomaliesView';
import { FindingsView } from './components/FindingsView';
import { RecapAnalystView } from './components/RecapAnalystView';
import { CarModuleView } from './components/CarModuleView';
import { ArfiModuleView } from './components/ArfiModuleView';
import { SrModuleView } from './components/SrModuleView';
import { RtaModuleView } from './components/RtaModuleView';
import { PacModuleView } from './components/PacModuleView';

type TabKey = 'overview' | 'car' | 'arfi' | 'sr' | 'rta' | 'pac' | 'notes' | 'anomalies' | 'findings' | 'recap';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'overview', label: 'Welcome', icon: LayoutDashboard },
  { key: 'car', label: 'CAR — Anomaly Review', icon: FileSpreadsheet },
  { key: 'arfi', label: 'ARFI — Auto Finding', icon: FileCheck2 },
  { key: 'sr', label: 'SR — Statement Report', icon: ScrollText },
  { key: 'rta', label: 'RTA — Return Tracking', icon: RotateCcw },
  { key: 'pac', label: 'PAC — Petty Cash', icon: Wallet },
];

const TAB_TITLES: Record<TabKey, { breadcrumb: string; title: string }> = {
  overview: {
    breadcrumb: 'Cost Control Integration App (CIA) / Welcome',
    title: 'Welcome Cost Control Team',
  },
  car: {
    breadcrumb: 'Cost Control Integration App (CIA) / CAR — Comprehensive Anomaly Review',
    title: 'CAR — Anomaly Checker & Critical Finding',
  },
  arfi: {
    breadcrumb: 'Cost Control Integration App (CIA) / ARFI — Auto Recap Findings Identification',
    title: 'ARFI — Auto Recap, Highlight, Status, Lock & Quick Adjust',
  },
  sr: {
    breadcrumb: 'Cost Control Integration App (CIA) / SR — Statement Report',
    title: 'SR — Statement Cost Control Generator',
  },
  rta: {
    breadcrumb: 'Cost Control Integration App (CIA) / RTA — Return Tracking Approval',
    title: 'RTA — Return Tracking & Approval',
  },
  pac: {
    breadcrumb: 'Cost Control Integration App (CIA) / PAC — Petty Cash Analytics Control',
    title: 'PAC — Petty cash Analytics & Control',
  },
  notes: {
    breadcrumb: 'Cost Control Integration App (CIA) / Pengecekan Surat Jalan',
    title: 'Pengecekan Surat Jalan',
  },
  anomalies: {
    breadcrumb: 'Cost Control Integration App (CIA) / Deteksi Anomali',
    title: 'Deteksi Anomali Biaya',
  },
  findings: {
    breadcrumb: 'Cost Control Integration App (CIA) / Finding Audit',
    title: 'Manajemen Finding Audit',
  },
  recap: {
    breadcrumb: 'Cost Control Integration App (CIA) / Recap Data Analyst',
    title: 'Recap & Performa Data Analyst',
  },
};

function CostControlApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [visitedTabs, setVisitedTabs] = useState<Set<TabKey>>(() => new Set(['overview']));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function navigateToTab(tab: TabKey) {
    setActiveTab(tab);
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  }

  const [workspaceToken, setWorkspaceToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [connectingWorkspace, setConnectingWorkspace] = useState(false);

  const [notes, setNotes] = useState<DeliveryNote[]>([]);
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [recaps, setRecaps] = useState<AnalystRecap[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [openNewNoteTrigger, setOpenNewNoteTrigger] = useState(0);
  const [prefillFindingAnomaly, setPrefillFindingAnomaly] = useState<Anomaly | null>(null);
  const [prefillFindingNote, setPrefillFindingNote] = useState<DeliveryNote | null>(null);

  useEffect(() => {
    const unsubToken = subscribeWorkspaceToken((token) => setWorkspaceToken(token));
    return unsubToken;
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setNotes([]);
        setAnomalies([]);
        setFindings([]);
        setRecaps([]);
        setLoadingData(false);
      }
    });
    return unsub;
  }, []);

  async function handleConnectWorkspace() {
    if (connectingWorkspace) return;
    setConnectingWorkspace(true);
    try {
      await googleSignInWithWorkspace(Boolean(workspaceToken));
    } catch {
      // popup closed or cancelled by user
    } finally {
      setConnectingWorkspace(false);
    }
  }

  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!authReady || !uid) return;
    setLoadingData(true);

    const sortByCreatedDesc = <T extends { createdAt?: { seconds?: number } }>(items: T[]) =>
      items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));

    let notesLoaded = false;

    const unsubNotes = onSnapshot(
      query(collection(db, 'deliveryNotes'), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DeliveryNote, 'id'>) }));
        setNotes(sortByCreatedDesc(list));
        if (!notesLoaded) {
          notesLoaded = true;
          setLoadingData(false);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'deliveryNotes')
    );

    const unsubAnomalies = onSnapshot(
      query(collection(db, 'anomalies'), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Anomaly, 'id'>) }));
        setAnomalies(sortByCreatedDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'anomalies')
    );

    const unsubFindings = onSnapshot(
      query(collection(db, 'findings'), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Finding, 'id'>) }));
        setFindings(sortByCreatedDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'findings')
    );

    const unsubRecaps = onSnapshot(
      query(collection(db, 'analystRecaps'), where('ownerId', '==', uid), limit(30)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnalystRecap, 'id'>) }));
        setRecaps(sortByCreatedDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'analystRecaps')
    );

    return () => {
      unsubNotes();
      unsubAnomalies();
      unsubFindings();
      unsubRecaps();
    };
  }, [authReady, uid]);

  async function handleLoadSimulation() {
    if (!uid || seeding) return;
    setSeeding(true);
    try {
      const analystLabel = user?.displayName || 'Raka Pratama';
      const { notes: simNotes, findingTemplates } = buildSimulationDataset(analystLabel);

      const createdNotes: DeliveryNote[] = [];
      for (const item of simNotes) {
        const id = await createDeliveryNote(uid, item);
        const poTotal = item.poQty * item.poUnitPrice;
        const sjTotal = item.sjQty * item.sjUnitPrice;
        createdNotes.push({
          ...item,
          id,
          ownerId: uid,
          poTotal,
          sjTotal,
          varianceAmount: sjTotal - poTotal,
        });
      }

      const detected = runDeterministicAnomalyScan(createdNotes).slice(0, 6);
      for (const anom of detected) {
        const { fingerprint: _fp, ...payload } = anom;
        void _fp;
        await createAnomaly(uid, payload);
      }

      for (const tpl of findingTemplates) {
        const target = createdNotes[tpl.noteIndex];
        if (!target) continue;
        await createFinding(uid, {
          ...tpl.finding,
          deliveryNoteId: target.id,
          sjNumber: target.sjNumber,
          vendor: target.vendor,
          project: target.project,
        });
      }
    } finally {
      setSeeding(false);
    }
  }

  function handleQuickNewNote() {
    navigateToTab('notes');
    setOpenNewNoteTrigger((n) => n + 1);
  }

  function handleEscalateAnomaly(anomaly: Anomaly) {
    setPrefillFindingNote(null);
    setPrefillFindingAnomaly(anomaly);
    navigateToTab('findings');
  }

  function handleCreateFindingFromNote(note: DeliveryNote) {
    setPrefillFindingAnomaly(null);
    setPrefillFindingNote(note);
    navigateToTab('findings');
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-500">
          Memuat ruang kerja Cost Control Integration App (CIA)...
        </p>
      </div>
    );
  }

  if (!user || !uid) {
    return <AuthGate />;
  }

  const defaultAnalyst = user.displayName || user.email?.split('@')[0] || 'Tim Cost Control';
  const activeAnomalyCount = anomalies.filter(
    (a) => a.status === 'Terdeteksi' || a.status === 'Ditinjau'
  ).length;
  const openFindingCount = findings.filter((f) => f.status !== 'Selesai').length;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar (248px) */}
      <aside className="no-print hidden lg:flex lg:flex-col w-[248px] shrink-0 bg-slate-900 text-slate-200 border-r border-slate-800 sticky top-0 h-screen">
        <div className="px-6 py-5 border-b border-slate-800">
          <span className="block text-base font-bold tracking-tight text-white font-display leading-snug">
            Cost Control Integration App (CIA)
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            const countLabel =
              item.key === 'anomalies' && activeAnomalyCount > 0
                ? String(activeAnomalyCount)
                : item.key === 'findings' && openFindingCount > 0
                ? String(openFindingCount)
                : null;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigateToTab(item.key)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {countLabel && (
                  <span className="font-mono text-xs text-slate-300 tabular-nums">{countLabel}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="mb-3">
            <p className="text-xs font-medium text-white truncate">{defaultAnalyst}</p>
            <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar Akun
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-slate-900 text-slate-200 flex flex-col h-full">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-white font-display leading-snug">
                Cost Control Integration App (CIA)
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      navigateToTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md ${
                      active ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => signOutUser()}
                className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Akun
              </button>
            </div>
          </div>
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-30">
          <div className="px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-md"
                aria-label="Buka menu navigasi"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 truncate">
                  {TAB_TITLES[activeTab].breadcrumb}
                </p>
                <h1 className="text-base font-bold text-slate-900 truncate">
                  {TAB_TITLES[activeTab].title}
                </h1>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {visitedTabs.has('overview') && (
            <div className={activeTab === 'overview' ? '' : 'hidden no-print'}>
              <OverviewDashboard
                userName={defaultAnalyst}
                workspaceConnected={Boolean(workspaceToken)}
                connectingWorkspace={connectingWorkspace}
                onConnectWorkspace={handleConnectWorkspace}
                onNavigate={navigateToTab}
              />
            </div>
          )}

          {visitedTabs.has('car') && (
            <div className={activeTab === 'car' ? '' : 'hidden no-print'}>
              <CarModuleView
                workspaceToken={workspaceToken}
                onConnectWorkspace={handleConnectWorkspace}
                connectingWorkspace={connectingWorkspace}
                onTokenExpired={clearWorkspaceAccessToken}
              />
            </div>
          )}

          {visitedTabs.has('arfi') && (
            <div className={activeTab === 'arfi' ? '' : 'hidden no-print'}>
              <ArfiModuleView
                workspaceToken={workspaceToken}
                userEmail={user.email}
                onConnectWorkspace={handleConnectWorkspace}
                connectingWorkspace={connectingWorkspace}
                onTokenExpired={clearWorkspaceAccessToken}
                isActive={activeTab === 'arfi'}
              />
            </div>
          )}

          {visitedTabs.has('sr') && (
            <div className={activeTab === 'sr' ? '' : 'hidden no-print'}>
              <SrModuleView
                workspaceToken={workspaceToken}
                onConnectWorkspace={handleConnectWorkspace}
                connectingWorkspace={connectingWorkspace}
                onTokenExpired={clearWorkspaceAccessToken}
              />
            </div>
          )}

          {visitedTabs.has('rta') && (
            <div className={activeTab === 'rta' ? '' : 'hidden no-print'}>
              <RtaModuleView
                workspaceToken={workspaceToken}
                onConnectWorkspace={handleConnectWorkspace}
                connectingWorkspace={connectingWorkspace}
                onTokenExpired={clearWorkspaceAccessToken}
                isActive={activeTab === 'rta'}
              />
            </div>
          )}

          {visitedTabs.has('pac') && (
            <div className={activeTab === 'pac' ? '' : 'hidden no-print'}>
              <PacModuleView
                workspaceToken={workspaceToken}
                onConnectWorkspace={handleConnectWorkspace}
                connectingWorkspace={connectingWorkspace}
                onTokenExpired={clearWorkspaceAccessToken}
                isActive={activeTab === 'pac'}
              />
            </div>
          )}

          {visitedTabs.has('notes') && (
            <div className={activeTab === 'notes' ? '' : 'hidden no-print'}>
              <DeliveryNotesView
                ownerId={uid}
                defaultAnalyst={defaultAnalyst}
                notes={notes}
                externalOpenFormTrigger={openNewNoteTrigger}
                onCreateFindingFromNote={handleCreateFindingFromNote}
              />
            </div>
          )}

          {visitedTabs.has('anomalies') && (
            <div className={activeTab === 'anomalies' ? '' : 'hidden no-print'}>
              <AnomaliesView
                ownerId={uid}
                notes={notes}
                anomalies={anomalies}
                onEscalateToFinding={handleEscalateAnomaly}
              />
            </div>
          )}

          {visitedTabs.has('findings') && (
            <div className={activeTab === 'findings' ? '' : 'hidden no-print'}>
              <FindingsView
                ownerId={uid}
                defaultAnalyst={defaultAnalyst}
                notes={notes}
                findings={findings}
                prefillFromAnomaly={prefillFindingAnomaly}
                prefillFromNote={prefillFindingNote}
                onClearPrefill={() => {
                  setPrefillFindingAnomaly(null);
                  setPrefillFindingNote(null);
                }}
              />
            </div>
          )}

          {visitedTabs.has('recap') && (
            <div className={activeTab === 'recap' ? '' : 'hidden no-print'}>
              <RecapAnalystView
                ownerId={uid}
                notes={notes}
                anomalies={anomalies}
                findings={findings}
                recaps={recaps}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CostControlApp />
    </ErrorBoundary>
  );
}
