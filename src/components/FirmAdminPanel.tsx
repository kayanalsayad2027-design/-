import React, { useEffect, useState } from 'react';
import {
  Shield,
  UserPlus,
  Laptop,
  FileClock,
  KeyRound,
  Building2,
  Upload,
  ImageIcon,
  Save,
  GraduationCap,
  ScrollText,
  CalendarDays,
  BarChart3,
} from 'lucide-react';
import { FirmSchedulePlannerPanel } from './FirmSchedulePlannerPanel.tsx';
import { FirmWorkRulesPanel } from './FirmWorkRulesPanel.tsx';
import { TraineeWorkspacePanel } from './TraineeWorkspacePanel.tsx';
import { FirmReportsView } from './FirmReportsView.tsx';
import {
  compressLogoImageFile,
  resolveFirmLetterhead,
  saveLocalLetterheadFallback,
} from '../lib/letterhead.ts';
import {
  createFirmInvite,
  listAuditLogs,
  listDeviceSessions,
  listFirmInvites,
  listFirmMembers,
  revokeDeviceSession,
  sha256Hex,
  updateFirmProfileAndLetterhead,
  updateMemberRoleOrStatus,
  updateUserProfile,
  type FirmCaseScheduleBundle,
} from '../services/firmService.ts';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AuditLog,
  type ClientRecord,
  type DeviceSession,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type FirmRole,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type PowerOfAttorney,
  type UserProfile,
} from '../types/legal.ts';
import { APP_OWNER_EMAILS, isAppOwnerEmail } from '../config/appOwners.ts';

interface FirmAdminPanelProps {
  firm: Firm;
  currentMember: FirmMember;
  userProfile: UserProfile;
  currentSessionId: string;
  cases?: LegalCase[];
  drafts?: LegalDraft[];
  appointments?: LegalAppointment[];
  clients?: ClientRecord[];
  caseSchedules?: FirmCaseScheduleBundle;
  powersOfAttorney?: PowerOfAttorney[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  onProfileUpdated: (p: UserProfile) => void;
  onFirmUpdated?: () => Promise<void>;
  onOpenDraftInEditor?: (draftId: string) => void;
}

export const FirmAdminPanel: React.FC<FirmAdminPanelProps> = ({
  firm,
  currentMember,
  userProfile,
  currentSessionId,
  cases = [],
  drafts = [],
  appointments = [],
  clients = [],
  caseSchedules = { hearings: [], tasks: [], timelineEvents: [] },
  powersOfAttorney = [],
  feeAgreements = [],
  feePayments = [],
  onProfileUpdated,
  onFirmUpdated,
  onOpenDraftInEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [activeAdminTab, setActiveAdminTab] = useState<
    'general' | 'schedules' | 'trainees' | 'rules' | 'reports'
  >(
    currentMember.role === 'trainee' || currentMember.role === 'paralegal'
      ? 'trainees'
      : 'general'
  );
  const resolvedLh = resolveFirmLetterhead(firm);
  const [members, setMembers] = useState<FirmMember[]>([]);
  const [invites, setInvites] = useState<FirmInvite[]>([]);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<FirmRole>('lawyer');
  const [mfaPin, setMfaPin] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Cloud Firm Profile & Unified Letterhead State
  const [firmName, setFirmName] = useState(firm.name);
  const [firmCity, setFirmCity] = useState(firm.city);
  const [firmLicense, setFirmLicense] = useState(firm.licenseNumber || '');
  const [firmAddress, setFirmAddress] = useState(firm.address || '');
  const [firmPhone, setFirmPhone] = useState(firm.phone || '');
  const [lhSubtitle, setLhSubtitle] = useState(resolvedLh.subtitle);
  const [lhStampText, setLhStampText] = useState(resolvedLh.stampText);
  const [lhFooterNote, setLhFooterNote] = useState(resolvedLh.footerNote);
  const [lhLogoBase64, setLhLogoBase64] = useState(resolvedLh.logoBase64);
  const [savingBranding, setSavingBranding] = useState(false);

  useEffect(() => {
    const nextLh = resolveFirmLetterhead(firm);
    setFirmName(firm.name);
    setFirmCity(firm.city);
    setFirmLicense(firm.licenseNumber || '');
    setFirmAddress(firm.address || '');
    setFirmPhone(firm.phone || '');
    setLhSubtitle(nextLh.subtitle);
    setLhStampText(nextLh.stampText);
    setLhFooterNote(nextLh.footerNote);
    setLhLogoBase64(nextLh.logoBase64);
  }, [firm]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [m, i, s, a] = await Promise.all([
        listFirmMembers(firm.id),
        listFirmInvites(firm.id),
        listDeviceSessions(firm.id),
        perms.canViewAuditLogs ? listAuditLogs(firm.id) : Promise.resolve([]),
      ]);
      setMembers(m);
      setInvites(i);
      setSessions(s);
      setAuditLogs(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المكتب.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [firm.id]);

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setError('');
    setStatusMsg('');
    try {
      const inv = await createFirmInvite({
        firmId: firm.id,
        firmName: firm.name,
        email: inviteEmail,
        role: inviteRole,
        invitedByUid: currentMember.uid,
        invitedByEmail: currentMember.email,
      });
      setInviteEmail('');
      setStatusMsg(`تم إنشاء الدعوة بنجاح. رمز الدعوة: ${inv.inviteCode}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الدعوة.');
    }
  };

  const handleUpdateMember = async (
    target: FirmMember,
    role: FirmRole,
    status: 'active' | 'suspended'
  ) => {
    setError('');
    try {
      await updateMemberRoleOrStatus({
        firmId: firm.id,
        memberUid: target.uid,
        role,
        status,
        displayName: target.displayName,
        actorUid: currentMember.uid,
        actorEmail: currentMember.email,
      });
      setStatusMsg(`تم تحديث صلاحيات ${target.displayName}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث العضو.');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setError('');
    try {
      await revokeDeviceSession(firm.id, sessionId, currentMember.uid, currentMember.email);
      setStatusMsg('تم إبطال الجلسة عن بُعد.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إبطال الجلسة.');
    }
  };

  const handleToggleMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (userProfile.mfaEnabled) {
        await updateUserProfile(userProfile.uid, { mfaEnabled: false, mfaPinHash: '' });
        onProfileUpdated({ ...userProfile, mfaEnabled: false, mfaPinHash: '' });
        setStatusMsg('تم تعطيل التحقق الثنائي PIN.');
      } else {
        if (mfaPin.trim().length < 4) {
          setError('يجب أن يتكون رمز PIN من 4 أرقام على الأقل.');
          return;
        }
        const mfaPinHash = await sha256Hex(`${userProfile.uid}:${mfaPin.trim()}`);
        await updateUserProfile(userProfile.uid, { mfaEnabled: true, mfaPinHash });
        onProfileUpdated({ ...userProfile, mfaEnabled: true, mfaPinHash });
        setMfaPin('');
        setStatusMsg('تم تفعيل التحقق الثنائي بنجاح.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث إعدادات MFA.');
    }
  };

  const handleFirmLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const compressed = await compressLogoImageFile(file);
      setLhLogoBase64(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الشعار.');
    }
  };

  const handleSaveFirmBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManageFirm) return;
    if (firmName.trim().length < 2 || firmCity.trim().length < 2) {
      setError('اسم المكتب والمدينة مطلوبان.');
      return;
    }
    setSavingBranding(true);
    setError('');
    setStatusMsg('');
    try {
      await updateFirmProfileAndLetterhead(
        firm.id,
        {
          name: firmName.trim(),
          city: firmCity.trim(),
          licenseNumber: firmLicense.trim(),
          address: firmAddress.trim(),
          phone: firmPhone.trim(),
          letterheadSubtitle: lhSubtitle.trim(),
          letterheadStampText: lhStampText.trim(),
          letterheadFooterNote: lhFooterNote.trim(),
          letterheadLogoBase64: lhLogoBase64,
        },
        currentMember.uid,
        currentMember.email
      );
      saveLocalLetterheadFallback({
        firmName: firmName.trim(),
        subtitle: lhSubtitle.trim(),
        stampText: lhStampText.trim(),
        footerNote: lhFooterNote.trim(),
        logoBase64: lhLogoBase64,
      });
      setStatusMsg(
        'تم حفظ بيانات المكتب والترويسة والشعار سحابياً وتطبيقها على المحرر والعقود وملفات القضايا.'
      );
      if (onFirmUpdated) {
        await onFirmUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات المكتب.');
    } finally {
      setSavingBranding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">إدارة المكتب والصلاحيات والأمان</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {firm.name} · {firm.city} {firm.licenseNumber ? `· قيد رقم ${firm.licenseNumber}` : ''}
          </p>
        </div>
        <div className="text-xs text-slate-600 dark:text-slate-400">
          صلاحيتك الحالية: <strong className="text-slate-900 dark:text-slate-100">{ROLE_LABELS_AR[currentMember.role]}</strong>
        </div>
      </div>

      {/* Section Tabs: General Firm Admin vs Trainee Supervision Workspace */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveAdminTab('general')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeAdminTab === 'general'
              ? 'bg-slate-900 dark:bg-amber-700 text-white shadow-sm'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>إدارة المكتب والأعضاء والأمان</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveAdminTab('schedules')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeAdminTab === 'schedules'
              ? 'bg-blue-700 dark:bg-blue-600 text-white shadow-sm'
              : 'bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 text-blue-950 dark:text-blue-200 hover:bg-blue-100/80 dark:hover:bg-blue-950/60'
          }`}
        >
          <CalendarDays className="w-4 h-4" />
          <span>جدول الأعمال والجلسات</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveAdminTab('trainees')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeAdminTab === 'trainees'
              ? 'bg-amber-800 dark:bg-amber-600 text-white shadow-sm'
              : 'bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-950/60'
          }`}
        >
          <GraduationCap className="w-4 h-4" />
          <span>مساحة متابعة المتدربين والتواصل</span>
          <span className="px-1.5 py-0.5 text-[10px] font-mono-num rounded-full bg-black/15 dark:bg-white/15">
            {members.filter((m) => m.status === 'active' && (m.role === 'trainee' || m.role === 'paralegal')).length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveAdminTab('rules')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeAdminTab === 'rules'
              ? 'bg-emerald-800 dark:bg-emerald-700 text-white shadow-sm'
              : 'bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-200 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60'
          }`}
        >
          <ScrollText className="w-4 h-4" />
          <span>قواعد العمل والتعليمات</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveAdminTab('reports')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeAdminTab === 'reports'
              ? 'bg-purple-800 dark:bg-purple-700 text-white shadow-sm'
              : 'bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 text-purple-950 dark:text-purple-200 hover:bg-purple-100/80 dark:hover:bg-purple-950/60'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>التقارير التنفيذية والأداء</span>
        </button>
      </div>

      {activeAdminTab === 'schedules' ? (
        <FirmSchedulePlannerPanel
          firm={firm}
          currentMember={currentMember}
          members={members}
          cases={cases}
        />
      ) : activeAdminTab === 'trainees' ? (
        <TraineeWorkspacePanel
          firm={firm}
          currentMember={currentMember}
          members={members}
          cases={cases}
          drafts={drafts}
          appointments={appointments}
          onRefreshFirmMembers={loadAll}
          onOpenDraftInEditor={onOpenDraftInEditor}
        />
      ) : activeAdminTab === 'rules' ? (
        <FirmWorkRulesPanel firm={firm} currentMember={currentMember} />
      ) : activeAdminTab === 'reports' ? (
        <FirmReportsView
          firm={firm}
          currentMember={currentMember}
          members={members}
          clients={clients}
          cases={cases}
          drafts={drafts}
          auditLogs={auditLogs}
          appointments={appointments}
          caseSchedules={caseSchedules}
          powersOfAttorney={powersOfAttorney}
          feeAgreements={feeAgreements}
          feePayments={feePayments}
        />
      ) : (
        <>
      {statusMsg && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {error}
        </div>
      )}

      {/* Cloud Firm Profile & Unified Letterhead Settings */}
      {perms.canManageFirm && (
        <form
          onSubmit={handleSaveFirmBranding}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-amber-800 dark:text-amber-400" />
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  بيانات المكتب والهوية الرسمية السحابية (الترويسة والشعار)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  تُزامَن تلقائياً على مستوى المكتب وتُعتمد في العرائض والعقود وملفات القضايا.
                </p>
              </div>
            </div>
            <button
              type="submit"
              disabled={savingBranding}
              className="px-4 py-2 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingBranding ? 'جارٍ الحفظ السحابي...' : 'حفظ ومزامنة الهوية الرسمية'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">اسم المكتب</label>
              <input
                type="text"
                required
                value={firmName}
                onChange={(e) => setFirmName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">المدينة</label>
              <input
                type="text"
                required
                value={firmCity}
                onChange={(e) => setFirmCity(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الترخيص</label>
              <input
                type="text"
                value={firmLicense}
                onChange={(e) => setFirmLicense(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">العنوان</label>
              <input
                type="text"
                value={firmAddress}
                onChange={(e) => setFirmAddress(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الهاتف</label>
              <input
                type="text"
                value={firmPhone}
                onChange={(e) => setFirmPhone(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">الترويسة الفرعية الرسمية</label>
              <input
                type="text"
                value={lhSubtitle}
                onChange={(e) => setLhSubtitle(e.target.value)}
                placeholder="مثال: للمحاماة والتحكيم والاستشارات القانونية..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">نص الختم / التوقيع</label>
              <input
                type="text"
                value={lhStampText}
                onChange={(e) => setLhStampText(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">تذييل الصفحة الرسمي (Footer)</label>
              <input
                type="text"
                value={lhFooterNote}
                onChange={(e) => setLhFooterNote(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <ImageIcon className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
              {lhLogoBase64 ? (
                <img
                  src={lhLogoBase64}
                  alt="شعار المكتب"
                  className="h-12 max-w-[130px] object-contain bg-white border border-slate-200 rounded p-1"
                />
              ) : (
                <span className="text-slate-500 dark:text-slate-400">لم يتم رفع شعار للمكتب بعد.</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                <Upload className="w-3.5 h-3.5" />
                <span>{lhLogoBase64 ? 'تغيير الشعار' : 'رفع شعار المكتب'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFirmLogoSelect}
                  className="hidden"
                />
              </label>
              {lhLogoBase64 && (
                <button
                  type="button"
                  onClick={() => setLhLogoBase64('')}
                  className="px-2.5 py-1.5 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  حذف الشعار
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {/* MFA Settings & Current User Security */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-slate-700 dark:text-slate-300" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">التحقق الثنائي الشخصي (MFA)</h2>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          الحالة الحالية: {userProfile.mfaEnabled ? 'مفعّل لحسابك' : 'غير مفعّل'} · يُطلب رمز PIN عند
          فتح جلسة جديدة.
        </p>
        <form onSubmit={handleToggleMfa} className="flex flex-wrap items-center gap-3">
          {!userProfile.mfaEnabled && (
            <input
              type="password"
              inputMode="numeric"
              value={mfaPin}
              onChange={(e) => setMfaPin(e.target.value)}
              placeholder="رمز PIN (4-8 أرقام)"
              className="px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          )}
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
          >
            {userProfile.mfaEnabled ? 'تعطيل التحقق الثنائي' : 'تفعيل التحقق الثنائي'}
          </button>
        </form>
      </div>

      {/* Invite New Member */}
      {perms.canManageMembers && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">دعوة محامين أو موظفين للمكتب</h2>
          </div>
          <form onSubmit={handleSendInvite} className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="البريد الإلكتروني (Google) للعضو المدعو"
              className="px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as FirmRole)}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {currentMember.role === 'owner' && (
                <option value="owner">مالك مشارك (صلاحيات كاملة)</option>
              )}
              <option value="partner">الشريك</option>
              <option value="lawyer">المحامي</option>
              <option value="paralegal">المساعد القانوني</option>
              <option value="trainee">متدرب قانوني</option>
              <option value="admin_staff">الموظف الإداري</option>
            </select>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              إصدار دعوة انضمام
            </button>
          </form>

          {invites.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">سجل الدعوات الصادرة:</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2">البريد</th>
                      <th className="py-2">الدور</th>
                      <th className="py-2">رمز الدعوة</th>
                      <th className="py-2">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invites.map((inv) => (
                      <tr key={inv.id} className="border-b border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <td className="py-2">{inv.email}</td>
                        <td className="py-2">{ROLE_LABELS_AR[inv.role]}</td>
                        <td className="py-2 font-mono-num">{inv.inviteCode}</td>
                        <td className="py-2">
                          {inv.status === 'pending'
                            ? 'معلقة'
                            : inv.status === 'accepted'
                            ? 'مقبولة'
                            : 'ملغاة'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Firm Members & RBAC */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">أعضاء المكتب والأدوار الوظيفية</h2>
          </div>
          {perms.canManageMembers && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              مالكو التطبيق المعتمدون:{' '}
              <span dir="ltr" className="font-mono-num text-slate-700 dark:text-slate-300">
                {APP_OWNER_EMAILS.join(' · ')}
              </span>
            </p>
          )}
        </div>
        {loading ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">جارٍ التحميل...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5">الاسم</th>
                  <th className="py-2.5">البريد الإلكتروني</th>
                  <th className="py-2.5">الدور</th>
                  <th className="py-2.5">الحالة</th>
                  {perms.canManageMembers && <th className="py-2.5">إدارة الصلاحية</th>}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const isPrimaryOwner = m.uid === firm.ownerUid;
                  const isCoOwner = m.role === 'owner' && !isPrimaryOwner;
                  const canEditTarget =
                    !isPrimaryOwner &&
                    m.uid !== currentMember.uid &&
                    (currentMember.role === 'owner' || m.role !== 'owner');
                  return (
                    <tr key={m.uid} className="border-b border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{m.displayName}</td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-400" dir="ltr">
                        {m.email}
                      </td>
                      <td className="py-2.5">
                        {isPrimaryOwner
                          ? 'مالك رئيسي'
                          : isCoOwner
                          ? 'مالك مشارك'
                          : ROLE_LABELS_AR[m.role]}
                        {isAppOwnerEmail(m.email) && !isPrimaryOwner && !isCoOwner && ' (مالك تطبيق)'}
                      </td>
                      <td className="py-2.5">{m.status === 'active' ? 'نشط' : 'موقوف'}</td>
                      {perms.canManageMembers && (
                        <td className="py-2.5">
                          {isPrimaryOwner ? (
                            <span className="text-slate-400 dark:text-slate-500">مالك رئيسي</span>
                          ) : !canEditTarget ? (
                            <span className="text-slate-400 dark:text-slate-500">
                              {isCoOwner ? 'مالك مشارك' : 'حسابك الحالي'}
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <select
                                value={m.role}
                                onChange={(e) =>
                                  handleUpdateMember(
                                    m,
                                    e.target.value as FirmRole,
                                    m.status
                                  )
                                }
                                className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                              >
                                {currentMember.role === 'owner' && (
                                  <option value="owner">مالك مشارك</option>
                                )}
                                <option value="partner">الشريك</option>
                                <option value="lawyer">المحامي</option>
                                <option value="paralegal">المساعد القانوني</option>
                                <option value="trainee">متدرب قانوني</option>
                                <option value="admin_staff">الموظف الإداري</option>
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateMember(
                                    m,
                                    m.role,
                                    m.status === 'active' ? 'suspended' : 'active'
                                  )
                                }
                                className="px-2.5 py-1 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                {m.status === 'active' ? 'تعليق' : 'تفعيل'}
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active Sessions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Laptop className="w-5 h-5 text-slate-700 dark:text-slate-300" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">إدارة الجلسات والأجهزة المتصلة</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2">الجهاز / المتصفح</th>
                <th className="py-2">معرف الجلسة</th>
                <th className="py-2">الحالة</th>
                <th className="py-2">إجراء</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  <td className="py-2">
                    {s.deviceName}
                    {s.id === currentSessionId ? ' (الجلسة الحالية)' : ''}
                  </td>
                  <td className="py-2 font-mono-num text-slate-500 dark:text-slate-400">{s.id}</td>
                  <td className="py-2">{s.status === 'active' ? 'نشطة' : 'مُبطلة'}</td>
                  <td className="py-2">
                    {s.status === 'active' && (perms.canManageMembers || s.uid === currentMember.uid) && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
                        className="px-2.5 py-1 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/60 rounded hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        إبطال الجلسة
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Logs */}
      {perms.canViewAuditLogs && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FileClock className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">سجل التدقيق الأمني (Audit Logs)</h2>
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد أحداث مسجلة بعد.</p>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-xs"
                >
                  <div>
                    <span className="font-medium text-slate-900 dark:text-slate-100">{log.action}</span>
                    <span className="text-slate-400 dark:text-slate-500 mx-2">·</span>
                    <span className="text-slate-600 dark:text-slate-300">{log.details}</span>
                  </div>
                  <span className="text-slate-500 dark:text-slate-400">{log.actorEmail || log.actorUid}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
