import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  BookOpen,
  Bot,
  FilePenLine,
  Building2,
  Scale,
  LogOut,
  Menu,
  X,
  WifiOff,
  CalendarDays,
  FileCheck,
  MessageSquareQuote,
  Settings,
  LifeBuoy,
  Zap,
  DollarSign,
  MessageSquare,
  Calculator,
  Shield,
  Wand2,
  Wallet,
  FileBadge,
  GitCompare,
  Search,
} from 'lucide-react';
import { getUpcoming48HourHearings, type CaseHealthLevel } from './lib/caseAnalytics.ts';
import {
  CriticalAlertBanner,
  CriticalAlertBellMenu,
  useCritical24hAlerts,
} from './components/CriticalAlertsCenter.tsx';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  auth,
  firebaseClientConfig,
  setGoogleCalendarAccessToken,
} from './lib/firebase.ts';
import { isFirebaseConfigComplete } from './config/firebaseConfig.ts';
import { isAppOwnerEmail } from './config/appOwners.ts';
import {
  ensureCoOwnerMembership,
  getFirmDetails,
  getOrCreateUserProfile,
  getOwnedFirms,
  getPendingInvitesForEmail,
  listAgentTrainings,
  listAppOwnerAccessibleFirms,
  listAppointments,
  listAuditLogs,
  listCases,
  listClientPortalLinks,
  listClients,
  listCustomClauses,
  listCustomLaws,
  listDrafts,
  listFeeAgreements,
  listFeePayments,
  listFirmMembers,
  listPowersOfAttorney,
  loadFirmCaseSchedules,
  makeId,
  registerDeviceSession,
  updateUserProfile,
  type FirmCaseScheduleBundle,
} from './services/firmService.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AppearanceControls } from './components/AppearanceControls.tsx';
import { UiPreferencesProvider } from './lib/uiPreferences.tsx';
import { FirmOnboarding, MfaGate, SignInScreen } from './components/AuthAndOnboarding.tsx';
import { DashboardView, type NavTab } from './components/DashboardView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';

const ClientsView = lazy(() =>
  import('./components/ClientsView.tsx').then((m) => ({ default: m.ClientsView }))
);
const CasesView = lazy(() =>
  import('./components/CasesView.tsx').then((m) => ({ default: m.CasesView }))
);
const CalendarDiaryView = lazy(() =>
  import('./components/CalendarDiaryView.tsx').then((m) => ({ default: m.CalendarDiaryView }))
);
const LegalLibraryView = lazy(() =>
  import('./components/LegalLibraryView.tsx').then((m) => ({ default: m.LegalLibraryView }))
);
const MultiAgentStudio = lazy(() =>
  import('./components/MultiAgentStudio.tsx').then((m) => ({ default: m.MultiAgentStudio }))
);
const DraftEditorView = lazy(() =>
  import('./components/DraftEditorView.tsx').then((m) => ({ default: m.DraftEditorView }))
);
const ContractBuilderView = lazy(() =>
  import('./components/ContractBuilderView.tsx').then((m) => ({ default: m.ContractBuilderView }))
);
const ConsultationsLibraryView = lazy(() =>
  import('./components/ConsultationsLibraryView.tsx').then((m) => ({
    default: m.ConsultationsLibraryView,
  }))
);
const FirmAdminPanel = lazy(() =>
  import('./components/FirmAdminPanel.tsx').then((m) => ({ default: m.FirmAdminPanel }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView }))
);
const HelpSupportView = lazy(() =>
  import('./components/HelpSupportView.tsx').then((m) => ({ default: m.HelpSupportView }))
);
const JudicialPrecedentsView = lazy(() =>
  import('./components/JudicialPrecedentsView.tsx').then((m) => ({
    default: m.JudicialPrecedentsView,
  }))
);
const FirmExpensesPanel = lazy(() =>
  import('./components/FirmExpensesPanel.tsx').then((m) => ({ default: m.FirmExpensesPanel }))
);
const WhatsAppRemindersPanel = lazy(() =>
  import('./components/WhatsAppRemindersPanel.tsx').then((m) => ({
    default: m.WhatsAppRemindersPanel,
  }))
);
const CourtFeesCalculatorView = lazy(() =>
  import('./components/CourtFeesCalculatorView.tsx').then((m) => ({
    default: m.CourtFeesCalculatorView,
  }))
);
const ClientPortalView = lazy(() =>
  import('./components/ClientPortalView.tsx').then((m) => ({ default: m.ClientPortalView }))
);
const PublicClientPortalPage = lazy(() =>
  import('./components/ClientPortalView.tsx').then((m) => ({ default: m.PublicClientPortalPage }))
);
const InteractiveDraftWizardView = lazy(() =>
  import('./components/InteractiveDraftWizardView.tsx').then((m) => ({
    default: m.InteractiveDraftWizardView,
  }))
);
const BillingAndFeesView = lazy(() =>
  import('./components/BillingAndFeesView.tsx').then((m) => ({ default: m.BillingAndFeesView }))
);
const PowersOfAttorneyView = lazy(() =>
  import('./components/PowersOfAttorneyView.tsx').then((m) => ({
    default: m.PowersOfAttorneyView,
  }))
);
const DocumentDiffView = lazy(() =>
  import('./components/DocumentDiffView.tsx').then((m) => ({ default: m.DocumentDiffView }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal.tsx').then((m) => ({ default: m.GlobalSearchModal }))
);
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AgentTrainingEntry,
  type AuditLog,
  type ClientPortalLink,
  type ClientRecord,
  type CustomClause,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type LegalAppointment,
  type LegalBookmark,
  type LegalCase,
  type LegalDraft,
  type LegalSearchResult,
  type PowerOfAttorney,
  type UserProfile,
  type YemeniLegislation,
} from './types/legal.ts';

function getOrCreateDeviceSessionId(): string {
  const key = 'yla_device_session_id';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = makeId('sess');
    sessionStorage.setItem(key, id);
  }
  return id;
}

function getInitialPortalToken(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const t = params.get('portalToken');
  return t && t.trim().length >= 20 ? t.trim() : null;
}

function AppWorkspace() {
  const [portalToken, setPortalToken] = useState<string | null>(getInitialPortalToken);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [mfaVerified, setMfaVerified] = useState(false);

  const [pendingInvites, setPendingInvites] = useState<FirmInvite[]>([]);
  const [activeFirm, setActiveFirm] = useState<Firm | null>(null);
  const [currentMember, setCurrentMember] = useState<FirmMember | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMobileQuickMenu, setShowMobileQuickMenu] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [selectedCaseForJump, setSelectedCaseForJump] = useState<string | null>(null);
  const [caseHealthFilterJump, setCaseHealthFilterJump] = useState<'all' | CaseHealthLevel>('all');
  const [editorSeed, setEditorSeed] = useState<{
    title: string;
    content: string;
    caseId?: string;
    citation?: string;
    citations?: string[];
  } | null>(null);
  const [libraryFocusCitation, setLibraryFocusCitation] = useState<LegalSearchResult | null>(null);

  // Live Firm Data
  const [members, setMembers] = useState<FirmMember[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [cases, setCases] = useState<LegalCase[]>([]);
  const [drafts, setDrafts] = useState<LegalDraft[]>([]);
  const [customLaws, setCustomLaws] = useState<YemeniLegislation[]>([]);
  const [customClauses, setCustomClauses] = useState<CustomClause[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [appointments, setAppointments] = useState<LegalAppointment[]>([]);
  const [agentTrainings, setAgentTrainings] = useState<AgentTrainingEntry[]>([]);
  const [feeAgreements, setFeeAgreements] = useState<FeeAgreement[]>([]);
  const [feePayments, setFeePayments] = useState<FeePayment[]>([]);
  const [powersOfAttorney, setPowersOfAttorney] = useState<PowerOfAttorney[]>([]);
  const [clientPortalLinks, setClientPortalLinks] = useState<ClientPortalLink[]>([]);
  const [caseSchedules, setCaseSchedules] = useState<FirmCaseScheduleBundle>({
    hearings: [],
    tasks: [],
    timelineEvents: [],
  });
  const [calendarTokenVersion, setCalendarTokenVersion] = useState(0);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const [loadingFirm, setLoadingFirm] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [sessionId] = useState(getOrCreateDeviceSessionId);
  const [showNotifications, setShowNotifications] = useState(false);
  const [alertMenuTab, setAlertMenuTab] = useState<'critical24h' | 'upcoming48h' | 'settings'>(
    'critical24h'
  );

  const upcoming48h = React.useMemo(() => {
    return getUpcoming48HourHearings({
      hearings: caseSchedules.hearings,
      appointments,
    });
  }, [caseSchedules.hearings, appointments]);

  const criticalAlertsController = useCritical24hAlerts({
    hearings: caseSchedules.hearings,
    tasks: caseSchedules.tasks,
    appointments,
    cases,
  });

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const loadFirmWorkspace = useCallback(
    async (firmId: string, uid: string) => {
      setLoadingFirm(true);
      setGlobalError('');
      try {
        await registerDeviceSession(
          firmId,
          uid,
          sessionId,
          navigator.userAgent.slice(0, 120) || 'متصفح ويب'
        );

        const [
          firmDoc,
          firmMembers,
          firmClients,
          firmCases,
          firmDrafts,
          firmLaws,
          firmClauses,
          firmAppointments,
          firmTrainings,
          firmAgreements,
          firmPayments,
          firmPoas,
          firmPortalLinks,
        ] = await Promise.all([
          getFirmDetails(firmId),
          listFirmMembers(firmId),
          listClients(firmId),
          listCases(firmId),
          listDrafts(firmId),
          listCustomLaws(firmId),
          listCustomClauses(firmId),
          listAppointments(firmId),
          listAgentTrainings(firmId),
          listFeeAgreements(firmId).catch(() => [] as FeeAgreement[]),
          listFeePayments(firmId).catch(() => [] as FeePayment[]),
          listPowersOfAttorney(firmId).catch(() => [] as PowerOfAttorney[]),
          listClientPortalLinks(firmId).catch(() => [] as ClientPortalLink[]),
        ]);

        if (!firmDoc) {
          setActiveFirm(null);
          return;
        }
        const me = firmMembers.find((m) => m.uid === uid) || null;
        if (!me || me.status !== 'active') {
          setActiveFirm(null);
          setCurrentMember(null);
          return;
        }

        setActiveFirm(firmDoc);
        setCurrentMember(me);
        setMembers(firmMembers);
        setClients(firmClients);
        setCases(firmCases);
        setDrafts(firmDrafts);
        setCustomLaws(firmLaws);
        setCustomClauses(firmClauses);
        setAppointments(firmAppointments);
        setAgentTrainings(firmTrainings);
        setFeeAgreements(firmAgreements);
        setFeePayments(firmPayments);
        setPowersOfAttorney(firmPoas);
        setClientPortalLinks(firmPortalLinks);

        const schedules = await loadFirmCaseSchedules(firmId, firmCases);
        setCaseSchedules(schedules);

        if (me.role === 'owner' || me.role === 'partner') {
          const logs = await listAuditLogs(firmId);
          setAuditLogs(logs);
        } else {
          setAuditLogs([]);
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'SESSION_REVOKED') {
          setGlobalError('تم إبطال هذه الجلسة عن بُعد من إدارة المكتب. يرجى تسجيل الدخول مجدداً.');
          await signOut(auth);
          return;
        }
        setGlobalError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المكتب.');
      } finally {
        setLoadingFirm(false);
      }
    },
    [sessionId]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user || !user.email) {
        setGoogleCalendarAccessToken(null);
        setCalendarTokenVersion((v) => v + 1);
        setUserProfile(null);
        setActiveFirm(null);
        setCurrentMember(null);
        setAuthReady(true);
        return;
      }

      try {
        const profile = await getOrCreateUserProfile({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || user.email.split('@')[0],
        });
        setUserProfile(profile);
        setMfaVerified(!profile.mfaEnabled);

        const invites = await getPendingInvitesForEmail(user.email);
        setPendingInvites(invites);

        let firmId = profile.activeFirmId;
        const userIsAppOwner = isAppOwnerEmail(user.email);
        if (!firmId) {
          const owned = await getOwnedFirms(user.uid);
          if (owned.length > 0) {
            firmId = owned[0].id;
            await updateUserProfile(user.uid, { activeFirmId: firmId });
          } else if (userIsAppOwner) {
            const accessibleFirms = await listAppOwnerAccessibleFirms();
            if (accessibleFirms.length > 0) {
              firmId = accessibleFirms[0].id;
              await ensureCoOwnerMembership({
                firmId,
                uid: user.uid,
                email: user.email,
                displayName: profile.displayName || user.displayName || user.email.split('@')[0],
              });
            }
          }
        } else if (userIsAppOwner) {
          await ensureCoOwnerMembership({
            firmId,
            uid: user.uid,
            email: user.email,
            displayName: profile.displayName || user.displayName || user.email.split('@')[0],
          });
        }
        if (firmId) {
          await loadFirmWorkspace(firmId, user.uid);
        }
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'تعذر تحميل ملف المستخدم.');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadFirmWorkspace]);

  const handleSignOut = async () => {
    setGoogleCalendarAccessToken(null);
    setCalendarTokenVersion((v) => v + 1);
    sessionStorage.removeItem('yla_device_session_id');
    await signOut(auth);
  };

  const firebaseReady = isFirebaseConfigComplete(firebaseClientConfig);

  if (!firebaseReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center p-6 text-slate-900 dark:text-slate-100"
      >
        <div className="max-w-xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 space-y-4 shadow-sm">
          <div className="flex items-center gap-3">
            <Scale className="w-7 h-7 text-amber-700" />
            <h1 className="text-lg font-bold">تهيئة إعدادات Firebase Spark</h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            لم يتم ربط بيانات مشروع Firebase العامة بعد. انسخ ملف{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
              firebase-config.example.json
            </code>{' '}
            إلى{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
              firebase-applet-config.json
            </code>{' '}
            أو اضبط متغيرات{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
              VITE_FIREBASE_*
            </code>{' '}
            ثم أعد البناء والنشر على الخطة المجانية.
          </p>
        </div>
      </div>
    );
  }

  if (portalToken) {
    return (
      <Suspense
        fallback={
          <div
            dir="rtl"
            className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
          >
            جارٍ تحميل بوابة الموكل...
          </div>
        }
      >
        <PublicClientPortalPage
          token={portalToken}
          onExitPortal={() => {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.delete('portalToken');
            window.history.replaceState({}, '', nextUrl.toString());
            setPortalToken(null);
          }}
        />
      </Suspense>
    );
  }

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
      >
        جارٍ تهيئة منصة المحامي الشاطر...
      </div>
    );
  }

  if (!firebaseUser || !userProfile) {
    return <SignInScreen externalError={globalError} onError={setGlobalError} />;
  }

  if (userProfile.mfaEnabled && !mfaVerified) {
    return (
      <MfaGate
        profile={userProfile}
        onVerified={() => setMfaVerified(true)}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!activeFirm || !currentMember) {
    if (loadingFirm) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
        >
          جارٍ تحميل مكتب المحاماة...
        </div>
      );
    }
    return (
      <FirmOnboarding
        uid={firebaseUser.uid}
        email={userProfile.email}
        displayName={userProfile.displayName}
        pendingInvites={pendingInvites}
        onFirmReady={(fid) => void loadFirmWorkspace(fid, firebaseUser.uid)}
        onSignOut={handleSignOut}
      />
    );
  }

  const perms = ROLE_PERMISSIONS[currentMember.role];
  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'clients', label: 'الموكلون', icon: <Users className="w-4 h-4" /> },
    { id: 'cases', label: 'القضايا', icon: <Briefcase className="w-4 h-4" /> },
    { id: 'poa_registry', label: 'سجل الوكالات', icon: <FileBadge className="w-4 h-4" /> },
    { id: 'calendar', label: 'التقويم والمفكرة', icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'library', label: 'المكتبة والبحث', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'consultations', label: 'الاستشارات القانونية', icon: <MessageSquareQuote className="w-4 h-4" /> },
    { id: 'agents', label: 'الوكلاء الذكيون', icon: <Bot className="w-4 h-4" /> },
    { id: 'editor', label: 'محرر العرائض', icon: <FilePenLine className="w-4 h-4" /> },
    { id: 'contracts', label: 'مولد العقود الذكي', icon: <FileCheck className="w-4 h-4" /> },
    { id: 'diff_compare', label: 'المقارنة الذكية', icon: <GitCompare className="w-4 h-4" /> },
    { id: 'fee_management', label: 'أتعاب المحاماة والفواتير', icon: <Wallet className="w-4 h-4" /> },
    { id: 'firm', label: 'إدارة المكتب', icon: <Building2 className="w-4 h-4" /> },
    { id: 'precedents', label: 'السوابق القضائية', icon: <Scale className="w-4 h-4" /> },
    { id: 'expenses', label: 'المصروفات القضائية', icon: <DollarSign className="w-4 h-4" /> },
    { id: 'whatsapp', label: 'تنبيهات الواتساب', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'court_fees', label: 'حاسبة الرسوم', icon: <Calculator className="w-4 h-4" /> },
    { id: 'client_portal', label: 'بوابة الموكلين', icon: <Shield className="w-4 h-4" /> },
    { id: 'wizard', label: 'معالج العرائض الذكي', icon: <Wand2 className="w-4 h-4" /> },
    { id: 'settings', label: 'الإعدادات', icon: <Settings className="w-4 h-4" /> },
    { id: 'support', label: 'المساعدة والدعم', icon: <LifeBuoy className="w-4 h-4" /> },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || '';

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex transition-colors duration-150">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shrink-0 no-print">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <Scale className="w-6 h-6 text-amber-800 dark:text-amber-400 shrink-0" />
          <span className="text-base font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            المحامي الشاطر
          </span>
        </div>

        <div className="p-4 border-b border-slate-100 dark:border-slate-800/80 space-y-0.5 text-xs">
          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{activeFirm.name}</p>
          <p className="text-slate-500 dark:text-slate-400 truncate">
            {currentMember.displayName} · {ROLE_LABELS_AR[currentMember.role]}
          </p>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === item.id
                  ? 'bg-slate-900 text-white dark:bg-amber-700 dark:text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 bg-white dark:bg-slate-900 h-full border-l border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between">
            <div className="space-y-4 overflow-y-auto flex-1">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">المحامي الشاطر</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-slate-600 dark:text-slate-300"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg ${
                      activeTab === item.id
                        ? 'bg-slate-900 text-white dark:bg-amber-700 dark:text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>
            <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
              <PWAInstallButton />
              <AppearanceControls compact />
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                تسجيل الخروج
              </button>
            </div>
          </div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 lg:h-auto bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 lg:py-3.5 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة الجانبية"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 sm:gap-2 truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{activeFirm.name}</span>
              <span className="hidden sm:inline">/</span>
              <span className="hidden sm:inline truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              title="بحث شامل فوري (Ctrl + K)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden md:inline">بحث شامل</span>
              <span className="hidden xl:inline font-mono-num text-[10px] text-slate-400 px-1 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                Ctrl+K
              </span>
            </button>
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <CriticalAlertBellMenu
              controller={criticalAlertsController}
              upcoming48h={upcoming48h}
              isOpen={showNotifications}
              setIsOpen={(open) => {
                if (open && criticalAlertsController.activeAlerts.length === 0 && upcoming48h.length > 0) {
                  setAlertMenuTab('upcoming48h');
                }
                setShowNotifications(open);
              }}
              activeMenuTab={alertMenuTab}
              setActiveMenuTab={setAlertMenuTab}
              onOpenCase={(caseId) => {
                setSelectedCaseForJump(caseId);
                setActiveTab('cases');
              }}
              onOpenCalendar={() => setActiveTab('calendar')}
            />

            <AppearanceControls />
            <button
              type="button"
              onClick={() => setActiveTab('cases')}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-700 dark:hover:bg-amber-600 rounded-lg whitespace-nowrap"
            >
              قضية جديدة
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-5 md:p-8 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {!isOnline && (
            <div className="mb-4 p-3 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg flex items-center gap-2 no-print">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                وضع عدم الاتصال نشط: يمكنك متابعة تحرير المسودات وحفظها محلياً بتشفير AES-GCM
                وستتم المزامنة مع حل التعارضات عند عودة الإنترنت.
              </span>
            </div>
          )}

          {globalError && (
            <div className="mb-4 p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg no-print">
              {globalError}
            </div>
          )}

          <CriticalAlertBanner
            controller={criticalAlertsController}
            onOpenCase={(cid) => {
              setCaseHealthFilterJump('all');
              setSelectedCaseForJump(cid);
              setActiveTab('cases');
            }}
            onOpenCalendar={() => setActiveTab('calendar')}
            onOpenAlertSettings={() => {
              setAlertMenuTab('settings');
              setShowNotifications(true);
            }}
          />

          <Suspense
            fallback={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                جارٍ تحميل مساحة العمل...
              </div>
            }
          >
          {activeTab === 'dashboard' && (
            <DashboardView
              firm={activeFirm}
              clients={clients}
              cases={cases}
              drafts={drafts}
              auditLogs={auditLogs}
              appointments={appointments}
              caseSchedules={caseSchedules}
              currentMember={currentMember}
              onNavigate={setActiveTab}
              onOpenCase={(cid) => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
              onOpenCasesByHealth={(level) => {
                setSelectedCaseForJump(null);
                setCaseHealthFilterJump(level);
                setActiveTab('cases');
              }}
            />
          )}

          {activeTab === 'clients' && (
            <ClientsView
              firm={activeFirm}
              firmId={activeFirm.id}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenCase={(cid) => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
            />
          )}

          {activeTab === 'cases' && (
            <CasesView
              firm={activeFirm}
              firmId={activeFirm.id}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              members={members}
              poas={powersOfAttorney}
              caseSchedules={caseSchedules}
              appointments={appointments}
              initialSelectedCaseId={selectedCaseForJump}
              initialHealthFilter={caseHealthFilterJump}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendToDraftEditor={(c, bundle) => {
                const partiesBlock =
                  c.parties && c.parties.length > 0 ? `\nالأطراف: ${c.parties.join(' · ')}` : '';
                const scheduledHearings = (bundle?.hearings || []).filter(
                  (h) => h.status === 'scheduled'
                );
                const hearingsBlock =
                  scheduledHearings.length > 0
                    ? `\n\nالجلسات المجدولة:\n${scheduledHearings
                        .slice(0, 4)
                        .map(
                          (h) =>
                            `- ${h.hearingDate}${h.nextAction ? `: ${h.nextAction}` : ''}`
                        )
                        .join('\n')}`
                    : '';
                const docsWithText = (bundle?.documents || []).filter(
                  (d) => d.extractedText && d.extractedText.trim()
                );
                const docsBlock =
                  docsWithText.length > 0
                    ? `\n\nمقتطفات من مستندات القضية المرفقة:\n${docsWithText
                        .slice(0, 3)
                        .map(
                          (d) =>
                            `• ${d.title} (${d.fileName}):\n${(d.extractedText || '').trim().slice(0, 1200)}`
                        )
                        .join('\n\n')}`
                    : '';

                const trackingDetails = [
                  c.judgeName ? `القاضي ناظر القضية: ${c.judgeName}` : '',
                  c.followUpByName
                    ? `المتابعة من قبل (${c.followUpMode === 'trainee' ? 'متدرب' : 'المحامي'}): ${c.followUpByName}`
                    : '',
                  c.nextHearingDate ? `موعد الجلسة القادمة: ${c.nextHearingDate}` : '',
                  c.requiredLawyerAction ? `الإجراء المطلوب من المحامي: ${c.requiredLawyerAction}` : '',
                ]
                  .filter(Boolean)
                  .join('\n');

                setEditorSeed({
                  title: `مذكرة في القضية رقم ${c.caseNumber}`,
                  content: `الموضوع: مذكرة بشأن القضية رقم (${c.caseNumber}) - ${c.title}\nالمحكمة: ${
                    c.court
                  }${c.circuit ? ` (${c.circuit})` : ''}\nالموكل: ${
                    c.clientName
                  }${partiesBlock}${trackingDetails ? `\n${trackingDetails}` : ''}\n\nالوقائع:\n${
                    c.factsSummary || ''
                  }${hearingsBlock}${docsBlock}\n\nالطلبات:\n`,
                  caseId: c.id,
                });
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarDiaryView
              firm={activeFirm}
              currentMember={currentMember}
              members={members}
              clients={clients}
              cases={cases}
              appointments={appointments}
              caseSchedules={caseSchedules}
              calendarTokenVersion={calendarTokenVersion}
              onCalendarTokenChanged={() => setCalendarTokenVersion((v) => v + 1)}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenCase={(cid) => {
                setSelectedCaseForJump(cid);
                setActiveTab('cases');
              }}
            />
          )}

          {activeTab === 'library' && (
            <LegalLibraryView
              firmId={activeFirm.id}
              currentMember={currentMember}
              customLaws={customLaws}
              onRefreshCustomLaws={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onInsertCitationToEditor={(cit) => {
                setEditorSeed({
                  title: 'مسودة مستندة لمراجع قانونية',
                  content: `الاستناد القانوني المرجعي:\n${cit}\n\n`,
                  citation: cit,
                });
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'agents' && (
            <MultiAgentStudio
              firmId={activeFirm.id}
              firm={activeFirm}
              currentMember={currentMember}
              cases={cases}
              customLaws={customLaws}
              agentTrainings={agentTrainings}
              onRefreshTrainings={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendOutputToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'editor' && (
            <DraftEditorView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              drafts={drafts}
              customLaws={customLaws}
              customClauses={customClauses}
              initialDraftSeed={editorSeed}
              agentTrainings={agentTrainings}
              onNavigateToAgents={() => setActiveTab('agents')}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
            />
          )}

          {activeTab === 'contracts' && (
            <ContractBuilderView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              customLaws={customLaws}
              agentTrainings={agentTrainings}
              onNavigateToAgents={() => setActiveTab('agents')}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'consultations' && (
            <ConsultationsLibraryView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              customLaws={customLaws}
              onSendToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'firm' && (
            <FirmAdminPanel
              firm={activeFirm}
              currentMember={currentMember}
              userProfile={userProfile}
              currentSessionId={sessionId}
              cases={cases}
              drafts={drafts}
              appointments={appointments}
              clients={clients}
              caseSchedules={caseSchedules}
              powersOfAttorney={powersOfAttorney}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              onProfileUpdated={setUserProfile}
              onFirmUpdated={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onOpenDraftInEditor={(draftId) => {
                const found = drafts.find((d) => d.id === draftId);
                if (found) {
                  setEditorSeed({
                    title: found.title,
                    content: found.content,
                    caseId: found.caseId,
                    citations: found.citations,
                  });
                }
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              firm={activeFirm}
              currentMember={currentMember}
              userProfile={userProfile}
              clients={clients}
              cases={cases}
              drafts={drafts}
              appointments={appointments}
              customLaws={customLaws}
              customClauses={customClauses}
              agentTrainings={agentTrainings}
              powersOfAttorney={powersOfAttorney}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              onProfileUpdated={setUserProfile}
              onNavigate={setActiveTab}
              onRefreshWorkspace={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
            />
          )}

          {activeTab === 'support' && (
            <HelpSupportView
              firm={activeFirm}
              currentMember={currentMember}
              userProfile={userProfile}
              clients={clients}
              cases={cases}
              drafts={drafts}
              agentTrainings={agentTrainings}
              onNavigate={setActiveTab}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
              onSendToEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
            />
          )}

          {activeTab === 'precedents' && (
            <JudicialPrecedentsView
              currentMember={currentMember}
              onInsertCitationToEditor={(citation) => {
                setEditorSeed({
                  title: 'مذكرة مستندة إلى مبدأ المحكمة العليا',
                  content: `الاستناد إلى مبدأ المحكمة العليا:\n${citation}\n\n`,
                  citation,
                  citations: [citation],
                });
                setActiveTab('editor');
              }}
            />
          )}
          {activeTab === 'expenses' && (
            <FirmExpensesPanel
              firmId={activeFirm.id}
              firm={activeFirm}
              currentMember={currentMember}
              cases={cases}
            />
          )}
          {activeTab === 'whatsapp' && (
            <WhatsAppRemindersPanel
              firmName={activeFirm.name}
              clients={clients}
              cases={cases}
              appointments={appointments}
            />
          )}
          {activeTab === 'court_fees' && (
            <CourtFeesCalculatorView
              clients={clients}
              cases={cases}
              firmId={activeFirm.id}
              firm={activeFirm}
            />
          )}
          {activeTab === 'client_portal' && (
            <ClientPortalView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              hearings={caseSchedules.hearings}
              portalLinks={clientPortalLinks}
              feeAgreements={feeAgreements}
              feePayments={feePayments}
              poas={powersOfAttorney}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
            />
          )}
          {activeTab === 'fee_management' && (
            <BillingAndFeesView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              agreements={feeAgreements}
              payments={feePayments}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
            />
          )}
          {activeTab === 'poa_registry' && (
            <PowersOfAttorneyView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              poas={powersOfAttorney}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
            />
          )}
          {activeTab === 'diff_compare' && (
            <DocumentDiffView
              firm={activeFirm}
              drafts={drafts}
              agentTrainings={agentTrainings}
              onSendToDraftEditor={(seed) => {
                setEditorSeed(seed);
                setActiveTab('editor');
              }}
            />
          )}
          {activeTab === 'wizard' && (
            <InteractiveDraftWizardView
              firm={activeFirm}
              clients={clients}
              onSendToDrafts={(title, content) => {
                setEditorSeed({ title, content });
                setActiveTab('editor');
              }}
            />
          )}
          </Suspense>
        </main>

        {globalSearchOpen && (
          <Suspense fallback={null}>
            <GlobalSearchModal
              isOpen={globalSearchOpen}
              onClose={() => setGlobalSearchOpen(false)}
              cases={cases}
              clients={clients}
              drafts={drafts}
              poas={powersOfAttorney}
              feeAgreements={feeAgreements}
              appointments={appointments}
              hearings={caseSchedules.hearings}
              customLaws={customLaws}
              onSelectResult={(item) => {
                if (item.caseId) {
                  setCaseHealthFilterJump('all');
                  setSelectedCaseForJump(item.caseId);
                }
                if (item.draftId) {
                  const found = drafts.find((d) => d.id === item.draftId);
                  if (found) {
                    setEditorSeed({
                      title: found.title,
                      content: found.content,
                      caseId: found.caseId,
                      citations: found.citations,
                    });
                  }
                }
                setActiveTab(item.targetTab);
              }}
            />
          </Suspense>
        )}

        {/* Mobile Quick Actions Popup Menu */}
        {showMobileQuickMenu && (
          <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end no-print">
            <div
              className="absolute inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setShowMobileQuickMenu(false)}
            />
            <div className="relative bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 rounded-t-2xl p-5 space-y-4 shadow-2xl animate-in slide-in-from-bottom duration-200">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Zap className="w-5 h-5 text-amber-800 dark:text-amber-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    اختصارات الإجراءات السريعة
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileQuickMenu(false)}
                  className="p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setCaseHealthFilterJump('all');
                    setSelectedCaseForJump(null);
                    setActiveTab('cases');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex flex-col items-center text-center gap-2 text-amber-950 dark:text-amber-200 hover:bg-amber-100 transition-colors"
                >
                  <Briefcase className="w-5 h-5 text-amber-800 dark:text-amber-400" />
                  <span className="font-bold">قضية جديدة</span>
                  <span className="text-[10px] text-amber-700/80 dark:text-amber-400/80">
                    تسجيل ملف قضية ومتابعة جلساتها
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditorSeed(null);
                    setActiveTab('editor');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl flex flex-col items-center text-center gap-2 text-emerald-950 dark:text-emerald-200 hover:bg-emerald-100 transition-colors"
                >
                  <FilePenLine className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  <span className="font-bold">مذكرة أو عريضة</span>
                  <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                    صياغة مذكرة بذكاء اصطناعي
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('calendar');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-xl flex flex-col items-center text-center gap-2 text-blue-950 dark:text-blue-200 hover:bg-blue-100 transition-colors"
                >
                  <CalendarDays className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                  <span className="font-bold">جلسة / موعد</span>
                  <span className="text-[10px] text-blue-700/80 dark:text-blue-400/80">
                    جدولة جلسة محكمة أو موعد
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('consultations');
                    setShowMobileQuickMenu(false);
                  }}
                  className="p-3 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60 rounded-xl flex flex-col items-center text-center gap-2 text-purple-950 dark:text-purple-200 hover:bg-purple-100 transition-colors"
                >
                  <MessageSquareQuote className="w-5 h-5 text-purple-700 dark:text-purple-400" />
                  <span className="font-bold">استشارة ذكية</span>
                  <span className="text-[10px] text-purple-700/80 dark:text-purple-400/80">
                    استشارة قانونية فورية بالذكاء
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Thumb-Zone Bottom Tab Bar */}
        <nav
          aria-label="التنقل السريع للهاتف واختصارات الإجراءات"
          className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe no-print"
        >
          <div className="grid grid-cols-5 h-14 relative">
            <button
              type="button"
              title="الرئيسية ومؤشرات المكتب"
              onClick={() => setActiveTab('dashboard')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'dashboard'
                  ? 'text-amber-800 dark:text-amber-400 font-bold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span>الرئيسية</span>
            </button>
            <button
              type="button"
              title="إدارة القضايا ومتابعة الجلسات"
              onClick={() => {
                setCaseHealthFilterJump('all');
                setSelectedCaseForJump(null);
                setActiveTab('cases');
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'cases'
                  ? 'text-amber-800 dark:text-amber-400 font-bold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Briefcase className="w-5 h-5" />
              <span>القضايا</span>
            </button>
            {/* Central Quick Actions Button */}
            <div className="flex items-center justify-center -mt-3">
              <button
                type="button"
                title="اختصارات سريعة (إنشاء قضية ومذكرة)"
                onClick={() => setShowMobileQuickMenu((prev) => !prev)}
                className="w-12 h-12 bg-amber-800 hover:bg-amber-900 dark:bg-amber-600 dark:hover:bg-amber-700 text-white rounded-full shadow-lg flex items-center justify-center transition-transform active:scale-95 ring-4 ring-[#F8F7F4] dark:ring-slate-950"
              >
                <Zap className="w-6 h-6 animate-pulse" />
              </button>
            </div>
            <button
              type="button"
              title="محرر العرائض والمذكرات القانونية"
              onClick={() => setActiveTab('editor')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'editor'
                  ? 'text-amber-800 dark:text-amber-400 font-bold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FilePenLine className="w-5 h-5" />
              <span>المحرر</span>
            </button>
            <button
              type="button"
              title="القائمة والإعدادات والمزيد"
              onClick={() => setMobileMenuOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                mobileMenuOpen
                  ? 'text-amber-800 dark:text-amber-400 font-bold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span>المزيد</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <UiPreferencesProvider>
      <ErrorBoundary>
        <AppWorkspace />
      </ErrorBoundary>
    </UiPreferencesProvider>
  );
}
