import React, { useEffect, useState } from 'react';
import { Shield, UserPlus, Laptop, FileClock, KeyRound } from 'lucide-react';
import {
  createFirmInvite,
  listAuditLogs,
  listDeviceSessions,
  listFirmInvites,
  listFirmMembers,
  revokeDeviceSession,
  sha256Hex,
  updateMemberRoleOrStatus,
  updateUserProfile,
} from '../services/firmService.ts';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AuditLog,
  type DeviceSession,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type FirmRole,
  type UserProfile,
} from '../types/legal.ts';

interface FirmAdminPanelProps {
  firm: Firm;
  currentMember: FirmMember;
  userProfile: UserProfile;
  currentSessionId: string;
  onProfileUpdated: (p: UserProfile) => void;
}

export const FirmAdminPanel: React.FC<FirmAdminPanelProps> = ({
  firm,
  currentMember,
  userProfile,
  currentSessionId,
  onProfileUpdated,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [members, setMembers] = useState<FirmMember[]>([]);
  const [invites, setInvites] = useState<FirmInvite[]>([]);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<FirmRole, 'owner'>>('lawyer');
  const [mfaPin, setMfaPin] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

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
    role: Exclude<FirmRole, 'owner'>,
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
              onChange={(e) => setInviteRole(e.target.value as Exclude<FirmRole, 'owner'>)}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="partner">الشريك</option>
              <option value="lawyer">المحامي</option>
              <option value="paralegal">المساعد القانوني</option>
              <option value="admin_staff">الموظف الإداري</option>
              <option value="billing">مسؤول الفوترة</option>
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
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-slate-700 dark:text-slate-300" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">أعضاء المكتب والأدوار الوظيفية</h2>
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
                {members.map((m) => (
                  <tr key={m.uid} className="border-b border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                    <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{m.displayName}</td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-400">{m.email}</td>
                    <td className="py-2.5">{ROLE_LABELS_AR[m.role]}</td>
                    <td className="py-2.5">{m.status === 'active' ? 'نشط' : 'موقوف'}</td>
                    {perms.canManageMembers && (
                      <td className="py-2.5">
                        {m.role === 'owner' ? (
                          <span className="text-slate-400 dark:text-slate-500">مالك رئيسي</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              value={m.role}
                              onChange={(e) =>
                                handleUpdateMember(
                                  m,
                                  e.target.value as Exclude<FirmRole, 'owner'>,
                                  m.status
                                )
                              }
                              className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            >
                              <option value="partner">الشريك</option>
                              <option value="lawyer">المحامي</option>
                              <option value="paralegal">المساعد القانوني</option>
                              <option value="admin_staff">الموظف الإداري</option>
                              <option value="billing">مسؤول الفوترة</option>
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateMember(
                                  m,
                                  m.role as Exclude<FirmRole, 'owner'>,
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
                ))}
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
    </div>
  );
};
