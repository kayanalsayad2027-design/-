import React, { useMemo, useState } from 'react';
import { Plus, Search, Archive, RotateCcw, Edit3, FolderOpen, Copy, Check, MessageSquare } from 'lucide-react';
import { buildClientCaseFollowUpMessage, resolveFirmLetterhead } from '../lib/letterhead.ts';
import { saveClient } from '../services/firmService.ts';
import {
  CASE_STATUS_LABELS_AR,
  ROLE_PERMISSIONS,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalCase,
} from '../types/legal.ts';

interface ClientsViewProps {
  firm?: Firm;
  firmId: string;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  onRefresh: () => Promise<void>;
  onOpenCase: (caseId: string) => void;
}

export const ClientsView: React.FC<ClientsViewProps> = ({
  firm,
  firmId,
  currentMember,
  clients,
  cases,
  onRefresh,
  onOpenCase,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'individual' | 'organization'>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ClientRecord | null>(null);
  const [selectedClient, setSelectedClient] = useState<ClientRecord | null>(null);
  const [copiedFollowUp, setCopiedFollowUp] = useState(false);

  const [clientNumber, setClientNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [clientType, setClientType] = useState<'individual' | 'organization'>('individual');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (typeFilter !== 'all' && c.clientType !== typeFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.clientNumber.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    });
  }, [clients, searchQuery, typeFilter, statusFilter]);

  const openNewForm = () => {
    setEditing(null);
    setClientNumber(`CL-${String(clients.length + 1).padStart(4, '0')}`);
    setFullName('');
    setClientType('individual');
    setPhone('');
    setEmail('');
    setAddress('');
    setNotes('');
    setError('');
    setShowForm(true);
  };

  const openEditForm = (c: ClientRecord) => {
    setEditing(c);
    setClientNumber(c.clientNumber);
    setFullName(c.fullName);
    setClientType(c.clientType);
    setPhone(c.phone || '');
    setEmail(c.email || '');
    setAddress(c.address || '');
    setNotes(c.notes || '');
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !clientNumber.trim()) {
      setError('يرجى إدخال رقم الموكل والاسم الكامل.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveClient(
        firmId,
        {
          id: editing?.id,
          clientNumber: clientNumber.trim(),
          fullName: fullName.trim(),
          clientType,
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          notes: notes.trim(),
          status: editing?.status || 'active',
          createdByUid: editing?.createdByUid || currentMember.uid,
        },
        currentMember.email
      );
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الموكل.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleArchive = async (c: ClientRecord) => {
    try {
      await saveClient(
        firmId,
        {
          ...c,
          status: c.status === 'active' ? 'archived' : 'active',
        },
        currentMember.email
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الموكل.');
    }
  };

  const linkedCases = useMemo(() => {
    if (!selectedClient) return [];
    return cases.filter((cs) => cs.clientId === selectedClient.id);
  }, [cases, selectedClient]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">إدارة الموكلين</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            سجل موكلي المكتب (أفراد ومؤسسات) مع ربط مباشر بملفات القضايا
          </p>
        </div>
        {perms.canManageClients && (
          <button
            type="button"
            onClick={openNewForm}
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة موكل جديد</span>
          </button>
        )}
      </div>

      {/* Filters Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالاسم، رقم الموكل، الهاتف أو البريد..."
            className="w-full pr-9 pl-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['active', 'archived', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {st === 'active' ? 'النشطون' : st === 'archived' ? 'المؤرشفون' : 'الكل'}
            </button>
          ))}
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
          className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="all">جميع الأنواع</option>
          <option value="individual">أفراد</option>
          <option value="organization">مؤسسات وشركات</option>
        </select>
      </div>

      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {error}
        </div>
      )}

      {/* Client Create/Edit Modal */}
      {showForm && (
        <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {editing ? `تعديل بيانات الموكل: ${editing.fullName}` : 'إضافة موكل جديد'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              إلغاء
            </button>
          </div>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الموكل *</label>
                <input
                  type="text"
                  required
                  value={clientNumber}
                  onChange={(e) => setClientNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الاسم الكامل *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">نوع الموكل *</label>
                <select
                  value={clientType}
                  onChange={(e) => setClientType(e.target.value as 'individual' | 'organization')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="individual">فرد</option>
                  <option value="organization">مؤسسة / شركة</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">العنوان</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">ملاحظات</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ بيانات الموكل'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Clients Table */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredClients.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">لا يوجد موكلون مطابقون</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أضف أول موكل للمكتب لربطه بالقضايا والمذكرات القانونية.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">رقم الموكل</th>
                    <th className="py-3 px-4">الاسم</th>
                    <th className="py-3 px-4">النوع</th>
                    <th className="py-3 px-4">الهاتف</th>
                    <th className="py-3 px-4">القضايا</th>
                    <th className="py-3 px-4">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClients.map((c) => {
                    const count = cases.filter((cs) => cs.clientId === c.id).length;
                    return (
                      <tr
                        key={c.id}
                        className={`border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                          selectedClient?.id === c.id ? 'bg-amber-50/40 dark:bg-amber-950/30' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-400">{c.clientNumber}</td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          <button
                            type="button"
                            onClick={() => setSelectedClient(c)}
                            className="hover:underline text-right"
                          >
                            {c.fullName}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {c.clientType === 'individual' ? 'فرد' : 'مؤسسة'}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-300">
                          {c.phone || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-slate-800 dark:text-slate-200">{count}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedClient(c)}
                              title="عرض الملف"
                              className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                            </button>
                            {perms.canManageClients && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(c)}
                                  title="تعديل"
                                  className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleArchive(c)}
                                  title={c.status === 'active' ? 'أرشفة' : 'استعادة'}
                                  className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  {c.status === 'active' ? (
                                    <Archive className="w-3.5 h-3.5" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Client Profile Sidebar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          {selectedClient ? (
            <>
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1">
                <p className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                  {selectedClient.clientNumber} ·{' '}
                  {selectedClient.clientType === 'individual' ? 'فرد' : 'مؤسسة'}
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{selectedClient.fullName}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  الحالة: {selectedClient.status === 'active' ? 'نشط' : 'مؤرشف'}
                </p>
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <p>الهاتف: {selectedClient.phone || 'غير مسجل'}</p>
                <p>البريد: {selectedClient.email || 'غير مسجل'}</p>
                <p>العنوان: {selectedClient.address || 'غير مسجل'}</p>
                {selectedClient.notes && (
                  <div className="pt-2">
                    <p className="font-medium text-slate-900 dark:text-slate-100 mb-1">ملاحظات:</p>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{selectedClient.notes}</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!navigator.clipboard) return;
                      const activeCases = linkedCases.filter(
                        (cs) => cs.status !== 'closed' && cs.status !== 'archived'
                      );
                      const firstActive = activeCases[0];
                      const msgText = buildClientCaseFollowUpMessage({
                        firmName: firm?.name || resolveFirmLetterhead(firm).firmName,
                        clientName: selectedClient.fullName,
                        activeCasesCount: activeCases.length,
                        nextCaseNumber: firstActive?.caseNumber,
                        nextHearingDate: firstActive?.nextHearingDate,
                      });
                      await navigator.clipboard.writeText(msgText);
                      setCopiedFollowUp(true);
                      window.setTimeout(() => setCopiedFollowUp(false), 2500);
                    }}
                    className="flex-1 px-3 py-2 text-xs font-medium border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/70 flex items-center justify-center gap-1.5"
                  >
                    {copiedFollowUp ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>تم نسخ الرسالة</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ رسالة المتابعة</span>
                      </>
                    )}
                  </button>
                  {selectedClient.phone && (
                    <a
                      href={`https://api.whatsapp.com/send?phone=${(() => {
                        const raw = selectedClient.phone.replace(/[^0-9]/g, '');
                        if (raw.startsWith('967')) return raw;
                        if (raw.startsWith('7') && raw.length === 9) return '967' + raw;
                        return raw;
                      })()}&text=${encodeURIComponent(
                        buildClientCaseFollowUpMessage({
                          firmName: firm?.name || resolveFirmLetterhead(firm).firmName,
                          clientName: selectedClient.fullName,
                          activeCasesCount: linkedCases.filter(
                            (cs) => cs.status !== 'closed' && cs.status !== 'archived'
                          ).length,
                          nextCaseNumber: linkedCases.filter(
                            (cs) => cs.status !== 'closed' && cs.status !== 'archived'
                          )[0]?.caseNumber,
                          nextHearingDate: linkedCases.filter(
                            (cs) => cs.status !== 'closed' && cs.status !== 'archived'
                          )[0]?.nextHearingDate,
                        })
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm"
                      title="مراسلة الموكل مباشرة بمستجدات قضاياه عبر واتساب"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>واتساب</span>
                    </a>
                  )}
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  القضايا المرتبطة ({linkedCases.length})
                </h4>
                {linkedCases.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد قضايا مسجلة لهذا الموكل.</p>
                ) : (
                  <div className="space-y-2">
                    {linkedCases.map((cs) => (
                      <button
                        key={cs.id}
                        type="button"
                        onClick={() => onOpenCase(cs.id)}
                        className="w-full text-right p-2.5 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-xs space-y-0.5 transition-colors"
                      >
                        <p className="font-medium text-slate-900 dark:text-slate-100">{cs.title}</p>
                        <p className="text-slate-500 dark:text-slate-400 font-mono-num">
                          {cs.caseNumber} · {CASE_STATUS_LABELS_AR[cs.status]}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              اختر موكلاً من القائمة لعرض ملفه الكامل والقضايا المرتبطة به.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
