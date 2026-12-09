import React, { useCallback, useEffect, useState } from 'react';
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
  Receipt,
  WifiOff,
  CalendarDays,
  Bell,
  FileCheck,
  MessageSquareQuote,
  Settings,
  LifeBuoy,
} from 'lucide-react';
import { getUpcoming48HourHearings, type CaseHealthLevel } from './lib/caseAnalytics.ts';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth, setGoogleCalendarAccessToken } from './lib/firebase.ts';
import {
  getFirmDetails,
  getOrCreateUserProfile,
  getOwnedFirms,
  getPendingInvitesForEmail,
  listAgentTrainings,
  listAppointments,
  listAuditLogs,
  listCases,
  listClients,
  listCustomClauses,
  listCustomLaws,
  listDrafts,
  listFirmMembers,
  listInvoices,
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
import { ClientsView } from './components/ClientsView.tsx';
import { CasesView } from './components/CasesView.tsx';
import { CalendarDiaryView } from './components/CalendarDiaryView.tsx';
import { LegalLibraryView } from './components/LegalLibraryView.tsx';
import { MultiAgentStudio } from './components/MultiAgentStudio.tsx';
import { DraftEditorView } from './components/DraftEditorView.tsx';
import { ContractBuilderView } from './components/ContractBuilderView.tsx';
import { ConsultationsLibraryView } from './components/ConsultationsLibraryView.tsx';
import { FirmAdminPanel } from './components/FirmAdminPanel.tsx';
import { BillingView } from './components/BillingView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { HelpSupportView } from './components/HelpSupportView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AgentTrainingEntry,
  type AuditLog,
  type ClientRecord,
  type CustomClause,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type LegalInvoice,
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

function AppWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [mfaVerified, setMfaVerified] = useState(false);

  const [pendingInvites, setPendingInvites] = useState<FirmInvite[]>([]);
  const [activeFirm, setActiveFirm] = useState<Firm | null>(null);
  const [currentMember, setCurrentMember] = useState<FirmMember | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedCaseForJump, setSelectedCaseForJump] = useState<string | null>(null);
  const [caseHealthFilterJump, setCaseHealthFilterJump] = useState<'all' | CaseHealthLevel>('all');
  const [editorSeed, setEditorSeed] = useState<{
    title: string;
    content: string;
    caseId?: string;
    citation?: string;
    citations?: string[];
  } | null>(null);

  // Live Firm Data
  const [members, setMembers] = useState<FirmMember[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [cases, setCases] = useState<LegalCase[]>([]);
  const [drafts, setDrafts] = useState<LegalDraft[]>([]);
  const [customLaws, setCustomLaws] = useState<YemeniLegislation[]>([]);
  const [customClauses, setCustomClauses] = useState<CustomClause[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [invoices, setInvoices] = useState<LegalInvoice[]>([]);
  const [appointments, setAppointments] = useState<LegalAppointment[]>([]);
  const [agentTrainings, setAgentTrainings] = useState<AgentTrainingEntry[]>([]);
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

  const upcoming48h = React.useMemo(() => {
    return getUpcoming48HourHearings({
      hearings: caseSchedules.hearings,
      appointments,
    });
  }, [caseSchedules.hearings, appointments]);

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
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

        const schedules = await loadFirmCaseSchedules(firmId, firmCases);
        setCaseSchedules(schedules);

        if (me.role === 'owner' || me.role === 'partner') {
          const logs = await listAuditLogs(firmId);
          setAuditLogs(logs);
        } else {
          setAuditLogs([]);
        }

        if (me.role === 'owner' || me.role === 'partner' || me.role === 'billing') {
          const invs = await listInvoices(firmId);
          setInvoices(invs);
        } else {
          setInvoices([]);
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
        if (!firmId) {
          const owned = await getOwnedFirms(user.uid);
          if (owned.length > 0) {
            firmId = owned[0].id;
            await updateUserProfile(user.uid, { activeFirmId: firmId });
          }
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

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8F7F4] dark:bg-slate-950 flex items-center justify-center text-sm text-slate-600 dark:text-slate-300"
      >
        جارٍ تهيئة منصة المساعد القانوني اليمني...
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
    { id: 'calendar', label: 'التقويم والمفكرة', icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'library', label: 'المكتبة والبحث', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'consultations', label: 'الاستشارات القانونية', icon: <MessageSquareQuote className="w-4 h-4" /> },
    { id: 'agents', label: 'الوكلاء الذكيون', icon: <Bot className="w-4 h-4" /> },
    { id: 'editor', label: 'محرر العرائض', icon: <FilePenLine className="w-4 h-4" /> },
    { id: 'contracts', label: 'مولد العقود الذكي', icon: <FileCheck className="w-4 h-4" /> },
    ...(perms.canManageBillingView
      ? [{ id: 'billing' as NavTab, label: 'الفوترة والأتعاب', icon: <Receipt className="w-4 h-4" /> }]
      : []),
    { id: 'firm', label: 'إدارة المكتب', icon: <Building2 className="w-4 h-4" /> },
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
            المساعد القانوني اليمني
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
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">المساعد القانوني اليمني</span>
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
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-2 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center"
                title="تنبيهات الجلسات والمدد خلال 48 ساعة"
              >
                <Bell className="w-4 h-4" />
                {upcoming48h.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-600 text-white text-[10px] font-mono-num font-bold rounded-full flex items-center justify-center">
                    {upcoming48h.length}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute left-0 top-full mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-3 z-50 space-y-2.5">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      الجلسات والمدد القادمة (48 ساعة)
                    </span>
                    <span className="font-mono-num text-amber-800 dark:text-amber-400">
                      {upcoming48h.length} تنبيه
                    </span>
                  </div>
                  {upcoming48h.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                      لا توجد جلسات أو مواعيد في الـ 48 ساعة القادمة.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {upcoming48h.map((h) => (
                        <div
                          key={h.id}
                          onClick={() => {
                            setShowNotifications(false);
                            if (h.caseId) {
                              setSelectedCaseForJump(h.caseId);
                              setActiveTab('cases');
                            } else {
                              setActiveTab('calendar');
                            }
                          }}
                          className="p-2.5 bg-amber-50/50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 rounded-lg text-xs space-y-1 cursor-pointer hover:bg-amber-100/60 dark:hover:bg-amber-950/60 transition-colors"
                        >
                          <div className="flex items-center justify-between font-bold text-slate-900 dark:text-slate-100">
                            <span className="truncate">{h.title}</span>
                            <span className="font-mono-num text-amber-900 dark:text-amber-300 text-[11px]">
                              {h.time}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-400">
                            {h.court} {h.caseNumber ? `· قضية ${h.caseNumber}` : ''}
                          </p>
                          <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-400">
                            {h.urgencyLabel}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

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

          {activeTab === 'dashboard' && (
            <DashboardView
              firm={activeFirm}
              clients={clients}
              cases={cases}
              drafts={drafts}
              auditLogs={auditLogs}
              invoices={invoices}
              appointments={appointments}
              caseSchedules={caseSchedules}
              currentMember={currentMember}
              canManageBilling={perms.canManageBillingView}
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

          {activeTab === 'billing' && (
            <BillingView
              firm={activeFirm}
              currentMember={currentMember}
              clients={clients}
              cases={cases}
              invoices={invoices}
              onRefresh={() => loadFirmWorkspace(activeFirm.id, firebaseUser.uid)}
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
              invoices={invoices}
              appointments={appointments}
              customLaws={customLaws}
              customClauses={customClauses}
              agentTrainings={agentTrainings}
              onProfileUpdated={setUserProfile}
              onNavigate={setActiveTab}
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
        </main>

        {/* Mobile Thumb-Zone Bottom Tab Bar */}
        <nav
          aria-label="التنقل السريع للهاتف"
          className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe no-print"
        >
          <div className="grid grid-cols-5 h-14">
            <button
              type="button"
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
              onClick={() => setActiveTab('cases')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'cases'
                  ? 'text-amber-800 dark:text-amber-400 font-bold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Briefcase className="w-5 h-5" />
              <span>القضايا</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('calendar')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                activeTab === 'calendar'
                  ? 'text-amber-800 dark:text-amber-400 font-bold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <CalendarDays className="w-5 h-5" />
              <span>التقويم</span>
            </button>
            <button
              type="button"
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
