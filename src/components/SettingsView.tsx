import React, { useMemo, useState } from 'react';
import {
  User,
  Palette,
  Sliders,
  Database,
  Save,
  KeyRound,
  Sun,
  Moon,
  Check,
  Download,
  Trash2,
  RefreshCw,
  Building2,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Laptop,
  Smartphone,
  Wifi,
  Shield,
  Lock,
} from 'lucide-react';
import {
  FONT_PRESET_OPTIONS,
  useUiPreferences,
  WORKSPACE_PREFS_STORAGE_KEY,
} from '../lib/uiPreferences.tsx';
import { sha256Hex, updateUserProfile } from '../services/firmService.ts';
import { probeExpressBackend } from '../services/sparkPlatformClient.ts';
import type { NavTab } from './DashboardView.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { FirmDatabaseBackupModal } from './FirmDatabaseBackupModal.tsx';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AgentTrainingEntry,
  type ClientRecord,
  type CustomClause,
  type Firm,
  type FirmMember,
  type FeeAgreement,
  type FeePayment,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type PowerOfAttorney,
  type UserProfile,
  type YemeniLegislation,
} from '../types/legal.ts';

type SettingsTab = 'profile' | 'appearance' | 'workflow' | 'data' | 'sync';

interface SettingsViewProps {
  firm: Firm;
  currentMember: FirmMember;
  userProfile: UserProfile;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  customLaws: YemeniLegislation[];
  customClauses: CustomClause[];
  agentTrainings: AgentTrainingEntry[];
  powersOfAttorney?: PowerOfAttorney[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  onProfileUpdated: (p: UserProfile) => void;
  onNavigate: (tab: NavTab) => void;
  onRefreshWorkspace?: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  firm,
  currentMember,
  userProfile,
  clients,
  cases,
  drafts,
  appointments,
  customLaws,
  customClauses,
  agentTrainings,
  powersOfAttorney = [],
  feeAgreements = [],
  feePayments = [],
  onProfileUpdated,
  onNavigate,
  onRefreshWorkspace,
}) => {
  const {
    theme,
    setTheme,
    fontPreset,
    setFontPreset,
    workspacePrefs,
    updateWorkspacePrefs,
    resetAllPreferences,
  } = useUiPreferences();

  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');

  // Profile Form State
  const [displayName, setDisplayName] = useState(userProfile.displayName || currentMember.displayName);
  const [phone, setPhone] = useState(userProfile.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // MFA PIN Form State
  const [mfaPin, setMfaPin] = useState('');
  const [confirmMfaPin, setConfirmMfaPin] = useState('');
  const [savingMfa, setSavingMfa] = useState(false);

  // Workflow Draft City Input
  const [defaultCityInput, setDefaultCityInput] = useState(
    workspacePrefs.defaultCity || firm.city || 'صنعاء'
  );

  // Data & Diagnostics State
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [serverHealthStatus, setServerHealthStatus] = useState<{
    checked: boolean;
    ok: boolean;
    latencyMs?: number;
    message: string;
  } | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  // Feedback
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const clearFeedback = () => {
    setStatusMsg('');
    setErrorMsg('');
  };

  const storageInspection = useMemo(() => {
    const entries: Array<{ key: string; labelAr: string; bytes: number; isProtected: boolean }> = [];
    const labelMap: Record<string, string> = {
      yla_theme_mode: 'وضع العرض (نهاري/ليلي)',
      yla_font_preset: 'تفضيل الخط العربي',
      [WORKSPACE_PREFS_STORAGE_KEY]: 'إعدادات سير العمل والتنبيهات',
      yla_letterhead_fallback: 'نسخة احتياطية للترويسة المحلية',
    };
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const val = localStorage.getItem(key) || '';
        const bytes = new Blob([key + val]).size;
        const isProtected =
          key.includes('offline') ||
          key.includes('mutation') ||
          key.includes('support_tickets') ||
          key.includes('firebase');
        let labelAr = labelMap[key] || key;
        if (key.includes('offline')) labelAr = 'مسودات محلية مشفرة (Offline)';
        if (key.includes('support_tickets')) labelAr = 'سجل تذاكر الدعم الفني';
        entries.push({ key, labelAr, bytes, isProtected });
      }
    } catch {
      // ignore storage read error
    }
    const totalBytes = entries.reduce((acc, item) => acc + item.bytes, 0);
    return { entries, totalBytes };
  }, [theme, fontPreset, workspacePrefs, statusMsg]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (displayName.trim().length < 2) {
      setErrorMsg('يجب أن لا يقل الاسم الظاهر عن حرفين.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateUserProfile(userProfile.uid, {
        displayName: displayName.trim(),
        phone: phone.trim(),
      });
      onProfileUpdated({
        ...userProfile,
        displayName: displayName.trim(),
        phone: phone.trim(),
      });
      setStatusMsg('تم حفظ وتحديث بيانات ملفك الشخصي بنجاح.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث بيانات الملف الشخصي.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleOrUpdateMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSavingMfa(true);
    try {
      if (userProfile.mfaEnabled && !mfaPin.trim()) {
        await updateUserProfile(userProfile.uid, { mfaEnabled: false, mfaPinHash: '' });
        onProfileUpdated({ ...userProfile, mfaEnabled: false, mfaPinHash: '' });
        setStatusMsg('تم تعطيل قفل التحقق الثنائي (PIN).');
      } else {
        if (mfaPin.trim().length < 4) {
          setErrorMsg('يجب أن يتكون رمز PIN من 4 أرقام أو رموز على الأقل.');
          setSavingMfa(false);
          return;
        }
        if (mfaPin.trim() !== confirmMfaPin.trim()) {
          setErrorMsg('رمز PIN وتأكيده غير متطابقين.');
          setSavingMfa(false);
          return;
        }
        const mfaPinHash = await sha256Hex(`${userProfile.uid}:${mfaPin.trim()}`);
        await updateUserProfile(userProfile.uid, { mfaEnabled: true, mfaPinHash });
        onProfileUpdated({ ...userProfile, mfaEnabled: true, mfaPinHash });
        setMfaPin('');
        setConfirmMfaPin('');
        setStatusMsg('تم تفعيل وتحديث رمز التحقق الثنائي (PIN) بنجاح.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث إعدادات الأمان.');
    } finally {
      setSavingMfa(false);
    }
  };

  const handleSaveWorkflowPrefs = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    updateWorkspacePrefs({ defaultCity: defaultCityInput.trim() || firm.city });
    setStatusMsg('تم حفظ تفضيلات العمل القانوني والتنبيهات.');
  };

  const handleExportFirmBackupJson = () => {
    clearFeedback();
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        exportedBy: userProfile.email,
        firm: {
          id: firm.id,
          name: firm.name,
          city: firm.city,
          licenseNumber: firm.licenseNumber || null,
        },
        summary: {
          clientsCount: clients.length,
          casesCount: cases.length,
          draftsCount: drafts.length,
          appointmentsCount: appointments.length,
          customLawsCount: customLaws.length,
          customClausesCount: customClauses.length,
          agentTrainingsCount: agentTrainings.length,
          powersOfAttorneyCount: powersOfAttorney.length,
          feeAgreementsCount: feeAgreements.length,
          feePaymentsCount: feePayments.length,
        },
        data: {
          clients,
          cases,
          drafts,
          appointments,
          customLaws,
          customClauses,
          agentTrainings,
          powersOfAttorney,
          feeAgreements,
          feePayments,
        },
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `نسخة-احتياطية-${firm.name.replace(/\s+/g, '-')}-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatusMsg('تم تنزيل النسخة الاحتياطية الكاملة للمكتب بصيغة JSON بنجاح.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية.');
    }
  };

  const handleCheckServerHealth = async () => {
    clearFeedback();
    setCheckingHealth(true);
    try {
      const probe = await probeExpressBackend(true);
      if (probe.available) {
        setServerHealthStatus({
          checked: true,
          ok: true,
          latencyMs: probe.latencyMs,
          message: 'الخادم الخلفي وخدمات الوكلاء تعمل بشكل طبيعي.',
        });
      } else {
        setServerHealthStatus({
          checked: true,
          ok: true,
          latencyMs: probe.latencyMs,
          message:
            'العمل بوضع Firebase Spark المجاني المستقل: قاعدة Firestore والمصادقة وتصدير Word/Excel/PDF والبحث التشريعي تعمل مباشرة من المتصفح دون خادم خلفي.',
        });
      }
    } catch {
      setServerHealthStatus({
        checked: true,
        ok: false,
        message: 'تعذر التحقق من حالة الخادم حالياً.',
      });
    } finally {
      setCheckingHealth(false);
    }
  };

  const handleClearNonProtectedPrefs = () => {
    clearFeedback();
    resetAllPreferences();
    setDefaultCityInput(firm.city || 'صنعاء');
    setConfirmClearCache(false);
    setStatusMsg('تمت استعادة تفضيلات الواجهة الافتراضية دون المساس بالمسودات المحفوظة.');
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: 'الحساب والأمان', icon: <User className="w-4 h-4 shrink-0" /> },
    { id: 'appearance', label: 'المظهر والخطوط', icon: <Palette className="w-4 h-4 shrink-0" /> },
    { id: 'workflow', label: 'العمل والتنبيهات', icon: <Sliders className="w-4 h-4 shrink-0" /> },
    { id: 'data', label: 'النسخ الاحتياطي والبيانات', icon: <Database className="w-4 h-4 shrink-0" /> },
    { id: 'sync', label: 'مزامنة الأجهزة (كمبيوتر وهاتف)', icon: <Laptop className="w-4 h-4 shrink-0" /> },
  ];

  const permissionItems: Array<{ label: string; allowed: boolean }> = [
    { label: 'إدارة بيانات المكتب والهوية', allowed: perms.canManageFirm },
    { label: 'إدارة الموكلين والقضايا', allowed: perms.canManageCases },
    { label: 'إنشاء وتعديل العرائض والعقود', allowed: perms.canCreateDrafts },
    { label: 'اعتماد المحررات النهائية', allowed: perms.canApproveDrafts },
    { label: 'تشغيل وتدريب الوكلاء الذكيين', allowed: perms.canRunAiAgents },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            الإعدادات وتفضيلات المنصة
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>{userProfile.displayName}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>{ROLE_LABELS_AR[currentMember.role]}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>{firm.name}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PWAInstallButton showAlwaysInSettings />
          <button
            type="button"
            onClick={() => onNavigate('firm')}
            className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Building2 className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
            <span>إعدادات المكتب والترويسة والأعضاء</span>
          </button>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                clearFeedback();
                setActiveTab(tab.id);
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-amber-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="p-3.5 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: Profile & Security */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                بيانات الحساب الشخصي
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                الاسم الظاهر في العرائض والمحاضر وسجل المراجعة
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الاسم الكامل
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  رقم الهاتف المهني
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="مثال: 770000000"
                  className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  البريد الإلكتروني المسجل
                </label>
                <input
                  type="email"
                  disabled
                  value={userProfile.email}
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-100 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الصفة الوظيفية في المكتب
                </label>
                <input
                  type="text"
                  disabled
                  value={ROLE_LABELS_AR[currentMember.role]}
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-100 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 shrink-0" />
                <span>{savingProfile ? 'جارٍ الحفظ...' : 'حفظ بيانات الحساب'}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 space-y-6">
            {/* MFA PIN Control */}
            <form
              onSubmit={handleToggleOrUpdateMfa}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    التحقق الثنائي لحماية الحساب (PIN)
                  </h2>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    userProfile.mfaEnabled
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {userProfile.mfaEnabled ? 'مفعل' : 'غير مفعل'}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {userProfile.mfaEnabled ? 'رمز PIN جديد (اختياري للتحديث)' : 'إدخال رمز PIN جديد'}
                  </label>
                  <input
                    type="password"
                    value={mfaPin}
                    onChange={(e) => setMfaPin(e.target.value)}
                    placeholder="4 أرقام على الأقل"
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    تأكيد رمز PIN
                  </label>
                  <input
                    type="password"
                    value={confirmMfaPin}
                    onChange={(e) => setConfirmMfaPin(e.target.value)}
                    placeholder="أعد إدخال الرمز"
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {userProfile.mfaEnabled && !mfaPin.trim() ? (
                  <button
                    type="submit"
                    disabled={savingMfa}
                    className="px-4 py-2 text-xs font-medium border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                  >
                    تعطيل التحقق الثنائي
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={savingMfa}
                    className="px-4 py-2 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 whitespace-nowrap"
                  >
                    {userProfile.mfaEnabled ? 'تحديث رمز PIN' : 'تفعيل قفل PIN'}
                  </button>
                )}
              </div>
            </form>

            {/* Permissions Summary */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <ShieldCheck className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ملخص صلاحيات دورك الحالي
                </h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {permissionItems.map((item) => (
                  <div key={item.label} className="py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                    <span
                      className={`font-medium ${
                        item.allowed
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {item.allowed ? 'مسموح' : 'مقيد'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Appearance & Typography */}
      {activeTab === 'appearance' && (
        <div className="space-y-6">
          {/* Light / Dark Mode Switcher */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  وضع العرض والألوان
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  اختر النمط البصري المريح لجلسات العمل والمطالعة القانونية الطويلة
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetAllPreferences();
                  setStatusMsg('تمت استعادة المظهر والخطوط الافتراضية.');
                }}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة الافتراضي</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`p-4 rounded-xl border text-right transition-colors flex items-start justify-between gap-3 ${
                  theme === 'light'
                    ? 'border-amber-700 bg-amber-50/40 dark:bg-amber-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <Sun className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    <span>الوضع النهاري الكلاسيكي</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    خلفية ورقية مريحة (#F8F7F4) وتباين عالٍ للمراجعة والطباعة الرسمية
                  </p>
                </div>
                {theme === 'light' && <Check className="w-4 h-4 text-amber-700 shrink-0 mt-1" />}
              </button>

              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`p-4 rounded-xl border text-right transition-colors flex items-start justify-between gap-3 ${
                  theme === 'dark'
                    ? 'border-amber-500 bg-slate-900 dark:bg-amber-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="space-y-1">
                  <div
                    className={`flex items-center gap-2 text-sm font-bold ${
                      theme === 'dark' ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <Moon className="w-4 h-4 text-amber-400" />
                    <span>الوضع الليلي الداكن</span>
                  </div>
                  <p
                    className={`text-xs ${
                      theme === 'dark' ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    يقلل إجهاد العين أثناء العمل المسائي وإعداد المذكرات القضائية
                  </p>
                </div>
                {theme === 'dark' && <Check className="w-4 h-4 text-amber-400 shrink-0 mt-1" />}
              </button>
            </div>
          </div>

          {/* Arabic Typography Presets */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                اختيار الخط العربي للمنصة والمحررات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يتغير خط القوائم والعرائض ومعاينة العقود فوراً عند الاختيار
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {FONT_PRESET_OPTIONS.map((opt) => {
                const active = fontPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFontPreset(opt.id)}
                    style={{ fontFamily: opt.cssFamily }}
                    className={`p-4 rounded-xl border text-right transition-colors flex items-start justify-between gap-3 ${
                      active
                        ? 'border-amber-700 dark:border-amber-500 bg-amber-50/40 dark:bg-amber-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {opt.labelAr}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{opt.subtitleAr}</p>
                      <p className="text-sm pt-1 text-amber-900 dark:text-amber-300">
                        {opt.sampleAr}
                      </p>
                    </div>
                    {active && <Check className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-1" />}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 text-xs">
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  كثافة عرض الجداول والقوائم
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  تفعيل الوضع المضغوط لعرض عدد أكبر من الصفوف في شاشات المتابعة
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={workspacePrefs.compactTables}
                  onChange={(e) => updateWorkspacePrefs({ compactTables: e.target.checked })}
                  className="rounded text-amber-700 focus:ring-amber-600"
                />
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {workspacePrefs.compactTables ? 'مضغوط' : 'قياسي'}
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Workflow & Notification Preferences */}
      {activeTab === 'workflow' && (
        <form
          onSubmit={handleSaveWorkflowPrefs}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
        >
          <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              تفضيلات العمل القانوني والتنبيهات
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تخصيص تنبيهات الجلسات ومواعيد الطعون والإعدادات الافتراضية للصياغة والعقود
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-4">
              <div>
                <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  نافذة التنبيه المسبق للجلسات والمواعيد
                </label>
                <select
                  value={workspacePrefs.hearingReminderHours}
                  onChange={(e) =>
                    updateWorkspacePrefs({
                      hearingReminderHours: Number(e.target.value) as 24 | 48 | 72 | 168,
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value={24}>قبل 24 ساعة (يوم واحد)</option>
                  <option value={48}>قبل 48 ساعة (الافتراضي)</option>
                  <option value={72}>قبل 72 ساعة (3 أيام)</option>
                  <option value={168}>قبل أسبوع كامل (7 أيام)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  المدينة الافتراضية للمرافعات والعقود
                </label>
                <input
                  type="text"
                  value={defaultCityInput}
                  onChange={(e) => setDefaultCityInput(e.target.value)}
                  placeholder="صنعاء / عدن / تعز..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-3.5">
              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <input
                  type="checkbox"
                  checked={workspacePrefs.appealAlertsEnabled}
                  onChange={(e) => updateWorkspacePrefs({ appealAlertsEnabled: e.target.checked })}
                  className="mt-0.5 rounded text-amber-700 focus:ring-amber-600"
                />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    تفعيل تنبيهات مواعيد الطعن والاستئناف
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    إظهار تنبيهات المواعيد الإجرائية (60 يوماً مدني م.279، 15 يوماً جزائي م.417)
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <input
                  type="checkbox"
                  checked={workspacePrefs.includeBasmalahByDefault}
                  onChange={(e) =>
                    updateWorkspacePrefs({ includeBasmalahByDefault: e.target.checked })
                  }
                  className="mt-0.5 rounded text-amber-700 focus:ring-amber-600"
                />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    تضمين البسملة والديباجة الشرعية تلقائياً
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    تُضاف تلقائياً عند بدء عريضة أو عقد جديد في المحرر
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <input
                  type="checkbox"
                  checked={workspacePrefs.includeLetterheadOnPrint}
                  onChange={(e) =>
                    updateWorkspacePrefs({ includeLetterheadOnPrint: e.target.checked })
                  }
                  className="mt-0.5 rounded text-amber-700 focus:ring-amber-600"
                />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    إدراج الترويسة والختم عند الطباعة الرسمية
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    تطبيق ترويسة المكتب المعتمدة في ملفات PDF وملفات القضايا
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <input
                  type="checkbox"
                  checked={workspacePrefs.autoSaveOfflineDrafts}
                  onChange={(e) =>
                    updateWorkspacePrefs({ autoSaveOfflineDrafts: e.target.checked })
                  }
                  className="mt-0.5 rounded text-amber-700 focus:ring-amber-600"
                />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    الحفظ المحلي المشفر (AES-GCM) عند انقطاع الشبكة
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    حفظ المسودات مؤقتاً في المتصفح ومزامنتها فور عودة الاتصال
                  </p>
                </div>
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 shrink-0" />
              <span>حفظ تفضيلات سير العمل</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: Data Backup & Local Storage Management */}
      {activeTab === 'data' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                النسخ الاحتياطي السحابي والمحلي للمكتب
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تنزيل نسخة أرشيفية كاملة لبيانات المكتب بصيغة JSON للاحتفاظ المحلي أو المراجعة
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500 dark:text-slate-400">الموكلون</p>
                <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                  {clients.length}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500 dark:text-slate-400">القضايا</p>
                <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                  {cases.length}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500 dark:text-slate-400">المسودات</p>
                <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                  {drafts.length}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500 dark:text-slate-400">توجيهات الوكلاء</p>
                <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                  {agentTrainings.length}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleExportFirmBackupJson}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>تصدير نسخة احتياطية كاملة (JSON)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBackupModal(true)}
                className="px-4 py-2 text-xs font-medium bg-amber-800 hover:bg-amber-900 text-white rounded-lg flex items-center gap-2 whitespace-nowrap shadow-sm transition-colors"
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>إدارة النسخة الاحتياطية المشفرة (تصدير واستعادة .yla-enc)</span>
              </button>
              <button
                type="button"
                onClick={handleCheckServerHealth}
                disabled={checkingHealth}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${checkingHealth ? 'animate-spin' : ''}`} />
                <span>فحص اتصال الخادم</span>
              </button>
            </div>

            {serverHealthStatus && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                  serverHealthStatus.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                }`}
              >
                <span>{serverHealthStatus.message}</span>
                {typeof serverHealthStatus.latencyMs === 'number' && (
                  <span className="font-mono-num shrink-0">{serverHealthStatus.latencyMs} ms</span>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  التخزين المحلي للمتصفح
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  المساحة المستخدمة حالياً:{' '}
                  <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                    {(storageInspection.totalBytes / 1024).toFixed(2)} KB
                  </span>
                </p>
              </div>
            </div>

            {storageInspection.entries.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                لا توجد بيانات مخزنة محلياً في المتصفح حالياً.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-60 overflow-y-auto">
                {storageInspection.entries.map((entry) => (
                  <div key={entry.key} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {entry.labelAr}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-num truncate">
                        {entry.key} {entry.isProtected ? '· محمي' : ''}
                      </p>
                    </div>
                    <span className="font-mono-num text-slate-600 dark:text-slate-300 shrink-0">
                      {(entry.bytes / 1024).toFixed(2)} KB
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              {!confirmClearCache ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearCache(true)}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                  <span>إعادة ضبط تفضيلات الواجهة المحلية</span>
                </button>
              ) : (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-amber-900 dark:text-amber-200">
                    هل تؤكد استعادة التفضيلات الافتراضية؟ لن تتأثر بيانات القضايا أو المسودات.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClearCache(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleClearNonProtectedPrefs}
                      className="px-3 py-1.5 rounded-lg bg-red-700 text-white hover:bg-red-800"
                    >
                      تأكيد الضبط
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Cross-Device Sync */}
      {activeTab === 'sync' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 flex items-center justify-center text-amber-800 dark:text-amber-400">
                  <Laptop className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    مزامنة الأجهزة الفورية بين الكمبيوتر والهاتف
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    البيانات متزامنة سحابياً عبر خوادم Google Cloud / Firebase Firestore في الوقت الفعلي
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  clearFeedback();
                  if (onRefreshWorkspace) {
                    await onRefreshWorkspace();
                    setStatusMsg('تمت مزامنة وتحديث بيانات المكتب من السحابة بنجاح.');
                  }
                }}
                className="px-4 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-xl hover:bg-amber-900 flex items-center gap-2 shadow-sm transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>مزامنة وتحديث البيانات الآن</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                  <Laptop className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>ربط الكمبيوتر واللابتوب</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  افتح رابط التطبيق على متصفح الكمبيوتر وسجل الدخول بنفس حساب Google الخاص بك ({userProfile.email}) لتظهر جميع القضايا والمستندات فوراً.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                  <Smartphone className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>ربط الهاتف المحمول (PWA)</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  ثبت التطبيق على هاتفك المحمول عبر زر تثبيت التطبيق (PWA)، وسجل الدخول بنفس الحساب لتتابع الجلسات والقضايا أثناء التنقل وفي المحاكم.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                  <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>الوضع المزدوج والاتصال</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  عند انقطاع الإنترنت، يعمل التطبيق محلياً بتشفير آمن (AES-GCM) وتتم المزامنة التلقائية مع السحابة فور عودة الاتصال دون أي فقدان للبيانات.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0" />
                <div>
                  <p className="font-bold text-amber-950 dark:text-amber-200">حالة الاتصال السحابي للمكتب</p>
                  <p className="text-amber-900/80 dark:text-amber-300/80 mt-0.5">
                    المكتب الحالي: <span className="font-semibold">{firm.name}</span> · معرف الجلسة: <span className="font-mono-num">{firm.id.slice(0, 8)}...</span>
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 bg-emerald-700 text-white font-semibold rounded-full text-[11px] whitespace-nowrap">
                متصل ومزامن
              </span>
            </div>
          </div>
        </div>
      )}

      <FirmDatabaseBackupModal
        isOpen={showBackupModal}
        onClose={() => setShowBackupModal(false)}
        firm={firm}
        currentUserUid={userProfile.uid}
        currentUserName={userProfile.displayName || currentMember.displayName}
        currentUserEmail={userProfile.email}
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
        onRestored={onRefreshWorkspace}
      />
    </div>
  );
};
