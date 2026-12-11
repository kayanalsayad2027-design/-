import React, { useMemo, useState } from 'react';
import {
  FileBadge,
  Plus,
  Search,
  ShieldCheck,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Edit3,
  Trash2,
  FileText,
  X,
} from 'lucide-react';
import {
  POA_AUTHORITY_LABELS_AR,
  POA_TYPE_LABELS_AR,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalCase,
  type PowerOfAttorney,
  type PowerOfAttorneyAuthority,
  type PowerOfAttorneyType,
} from '../types/legal.ts';
import { buildPoaRegistryWordExport, getPoaValidity, type PoaValidityState } from '../lib/poaUtils.ts';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import { deletePowerOfAttorney, savePowerOfAttorney } from '../services/firmService.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';

interface PowersOfAttorneyViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  poas: PowerOfAttorney[];
  onRefresh: () => Promise<void>;
}

const VALIDITY_STYLE: Record<PoaValidityState, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800',
  expiring_soon: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800',
  expired: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800',
  revoked: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
};

const ALL_AUTHORITIES = Object.keys(POA_AUTHORITY_LABELS_AR) as PowerOfAttorneyAuthority[];

export const PowersOfAttorneyView: React.FC<PowersOfAttorneyViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  poas,
  onRefresh,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [validityFilter, setValidityFilter] = useState<'all' | PoaValidityState>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingPoa, setEditingPoa] = useState<PowerOfAttorney | null>(null);
  const [showWordModal, setShowWordModal] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Form fields
  const [poaNumber, setPoaNumber] = useState('');
  const [poaType, setPoaType] = useState<PowerOfAttorneyType>('general');
  const [clientId, setClientId] = useState('');
  const [attorneyNames, setAttorneyNames] = useState(currentMember.displayName);
  const [issuingAuthority, setIssuingAuthority] = useState('قلم التوثيق — محكمة غرب الأمانة الابتدائية');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState('');
  const [status, setStatus] = useState<'active' | 'revoked'>('active');
  const [authorities, setAuthorities] = useState<PowerOfAttorneyAuthority[]>(['litigation', 'appeal']);
  const [caseId, setCaseId] = useState('');
  const [notes, setNotes] = useState('');

  const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const enrichedPoas = useMemo(
    () =>
      poas.map((poa) => ({
        poa,
        validity: getPoaValidity(poa),
      })),
    [poas]
  );

  const counts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expiredOrRevoked = 0;
    for (const item of enrichedPoas) {
      if (item.validity.state === 'active') active += 1;
      else if (item.validity.state === 'expiring_soon') expiringSoon += 1;
      else expiredOrRevoked += 1;
    }
    return { total: poas.length, active, expiringSoon, expiredOrRevoked };
  }, [enrichedPoas, poas.length]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedPoas.filter(({ poa, validity }) => {
      if (validityFilter !== 'all' && validity.state !== validityFilter) return false;
      if (!q) return true;
      return (
        poa.poaNumber.toLowerCase().includes(q) ||
        poa.clientName.toLowerCase().includes(q) ||
        poa.attorneyNames.toLowerCase().includes(q) ||
        poa.issuingAuthority.toLowerCase().includes(q) ||
        (poa.caseNumber || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedPoas, validityFilter, searchQuery]);

  const openNewModal = () => {
    setEditingPoa(null);
    setPoaNumber('');
    setPoaType('general');
    setClientId(clients[0]?.id || '');
    setAttorneyNames(currentMember.displayName);
    setIssuingAuthority('قلم التوثيق — محكمة غرب الأمانة الابتدائية');
    setIssueDate(new Date().toISOString().slice(0, 10));
    setExpiryDate('');
    setStatus('active');
    setAuthorities(['litigation', 'appeal']);
    setCaseId('');
    setNotes('');
    setShowModal(true);
  };

  const openEditModal = (poa: PowerOfAttorney) => {
    setEditingPoa(poa);
    setPoaNumber(poa.poaNumber);
    setPoaType(poa.poaType);
    setClientId(poa.clientId);
    setAttorneyNames(poa.attorneyNames);
    setIssuingAuthority(poa.issuingAuthority);
    setIssueDate(poa.issueDate);
    setExpiryDate(poa.expiryDate || '');
    setStatus(poa.status);
    setAuthorities(poa.authorities);
    setCaseId(poa.caseId || '');
    setNotes(poa.notes || '');
    setShowModal(true);
  };

  const toggleAuthority = (auth: PowerOfAttorneyAuthority) => {
    setAuthorities((prev) =>
      prev.includes(auth) ? prev.filter((item) => item !== auth) : [...prev, auth]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clients.find((c) => c.id === clientId);
    if (!client || !poaNumber.trim() || !attorneyNames.trim() || !issuingAuthority.trim()) {
      setFeedback({ type: 'err', text: 'يرجى استكمال رقم الوكالة، الموكل، الوكلاء، وجهة التوثيق.' });
      return;
    }

    const linkedCase = cases.find((c) => c.id === caseId);
    setBusy(true);
    setFeedback(null);
    try {
      await savePowerOfAttorney(
        firm.id,
        {
          ...(editingPoa ? { id: editingPoa.id } : {}),
          poaNumber,
          poaType,
          clientId: client.id,
          clientName: client.fullName,
          attorneyNames,
          issuingAuthority,
          issueDate,
          expiryDate: expiryDate || undefined,
          status,
          authorities,
          ...(linkedCase ? { caseId: linkedCase.id, caseNumber: linkedCase.caseNumber } : {}),
          notes: notes || undefined,
          createdByUid: editingPoa?.createdByUid || currentMember.uid,
          createdByName: editingPoa?.createdByName || currentMember.displayName,
        },
        currentMember.email
      );
      setShowModal(false);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: editingPoa ? 'تم تحديث بيانات الوكالة الشرعية.' : 'تم تسجيل الوكالة الشرعية في سجل المكتب.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ بيانات الوكالة.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (poa: PowerOfAttorney) => {
    setBusy(true);
    try {
      await deletePowerOfAttorney(firm.id, poa.id);
      await onRefresh();
      setFeedback({ type: 'ok', text: `تم حذف الوكالة رقم ${poa.poaNumber}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف الوكالة.',
      });
    } finally {
      setBusy(false);
    }
  };

  const wordData = useMemo(() => buildPoaRegistryWordExport(poas), [poas]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-300">
            <FileBadge className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              سجل الوكالات الشرعية والتحقق من الصلاحيات
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              توثيق أرقام الوكالات ومراقبة تواريخ انتهائها وصلاحيات المرافعة والصلح والقبض والطعن بالنقض.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowWordModal(true)}
            disabled={poas.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-sky-600" />
            تصدير كشف Word
          </button>
          <button
            type="button"
            onClick={openNewModal}
            disabled={clients.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-amber-600 text-white text-xs font-bold hover:bg-slate-800 dark:hover:bg-amber-500 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            قيد وكالة جديدة
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي الوكالات</div>
          <div className="text-2xl font-black text-slate-900 dark:text-slate-100 font-mono-num tabular-nums mt-1">
            {counts.total}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl p-4">
          <div className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> سارية المفعول
          </div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300 font-mono-num tabular-nums mt-1">
            {counts.active}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 rounded-2xl p-4">
          <div className="text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> قريبة الانتهاء (&le; 30 يوم)
          </div>
          <div className="text-2xl font-black text-amber-700 dark:text-amber-300 font-mono-num tabular-nums mt-1">
            {counts.expiringSoon}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl p-4">
          <div className="text-xs text-rose-700 dark:text-rose-400 flex items-center gap-1">
            <XCircle className="w-3.5 h-3.5" /> منتهية أو مفسوخة
          </div>
          <div className="text-2xl font-black text-rose-700 dark:text-rose-300 font-mono-num tabular-nums mt-1">
            {counts.expiredOrRevoked}
          </div>
        </div>
      </div>

      {/* Filters & Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث برقم الوكالة، الموكل، الوكيل، أو جهة التوثيق..."
              className="pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 w-72"
            />
          </div>

          <select
            value={validityFilter}
            onChange={(e) => setValidityFilter(e.target.value as 'all' | PoaValidityState)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">جميع الحالات</option>
            <option value="active">سارية المفعول</option>
            <option value="expiring_soon">قريبة الانتهاء</option>
            <option value="expired">منتهية الصلاحية</option>
            <option value="revoked">ملغاة / مفسوخة</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-12 text-xs text-slate-500 dark:text-slate-400">
            {clients.length === 0
              ? 'أضف موكلاً أولاً لتتمكن من توثيق وكالة شرعية له.'
              : 'لا توجد وكالات مسجلة مطابقة للبحث الحالي.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filtered.map(({ poa, validity }) => (
              <div
                key={poa.id}
                className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-800/30 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold text-amber-700 dark:text-amber-400">
                        وكالة #{poa.poaNumber}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {POA_TYPE_LABELS_AR[poa.poaType]}
                      </span>
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                      الموكل: {poa.clientName}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      الوكلاء: {poa.attorneyNames}
                    </p>
                  </div>

                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${VALIDITY_STYLE[validity.state]}`}
                  >
                    {validity.label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-lg p-2.5">
                  <div>
                    <span className="text-slate-400">جهة التوثيق: </span>
                    {poa.issuingAuthority}
                  </div>
                  <div>
                    <span className="text-slate-400">تاريخ الإصدار: </span>
                    <span className="font-mono-num">{poa.issueDate}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">تاريخ الانتهاء: </span>
                    <span className="font-mono-num">{poa.expiryDate || 'مفتوحة'}</span>
                  </div>
                  {poa.caseNumber && (
                    <div>
                      <span className="text-slate-400">مرتبطة بالقضية: </span>
                      <span className="font-mono-num">{poa.caseNumber}</span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                    الصلاحيات المخولة ({poa.authorities.length}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {poa.authorities.map((auth) => (
                      <span
                        key={auth}
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        {POA_AUTHORITY_LABELS_AR[auth] || auth}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                  <button
                    type="button"
                    onClick={() => openEditModal(poa)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-bold hover:bg-slate-100"
                  >
                    <Edit3 className="w-3 h-3" />
                    تعديل / تجديد
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDelete(poa)}
                      disabled={busy}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                      title="حذف الوكالة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {editingPoa ? 'تعديل الوكالة الشرعية' : 'قيد وكالة شرعية جديدة'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رقم الوكالة *</label>
                  <input
                    type="text"
                    required
                    value={poaNumber}
                    onChange={(e) => setPoaNumber(e.target.value)}
                    placeholder="مثال: 412/2026"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">نوع الوكالة</label>
                  <select
                    value={poaType}
                    onChange={(e) => setPoaType(e.target.value as PowerOfAttorneyType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(POA_TYPE_LABELS_AR) as PowerOfAttorneyType[]).map((t) => (
                      <option key={t} value={t}>
                        {POA_TYPE_LABELS_AR[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">الحالة القانونية</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'active' | 'revoked')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="active">سارية</option>
                    <option value="revoked">مفسوخة / ملغاة</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">الموكل *</label>
                  <select
                    required
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">أسماء الوكلاء *</label>
                  <input
                    type="text"
                    required
                    value={attorneyNames}
                    onChange={(e) => setAttorneyNames(e.target.value)}
                    placeholder="المحامي ... والمحامي ..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">جهة التوثيق *</label>
                  <input
                    type="text"
                    required
                    value={issuingAuthority}
                    onChange={(e) => setIssuingAuthority(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">تاريخ الإصدار *</label>
                  <input
                    type="date"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    تاريخ الانتهاء (إن وجد)
                  </label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ربط بقضية محددة (للوكالات الخاصة)
                </label>
                <select
                  value={caseId}
                  onChange={(e) => setCaseId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="">وكالة شاملة / غير مقيدة بقضية معينة</option>
                  {cases
                    .filter((cs) => !clientId || cs.clientId === clientId)
                    .map((cs) => (
                      <option key={cs.id} value={cs.id}>
                        {cs.caseNumber} — {cs.title}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-2">
                  الصلاحيات المخولة صراحةً في نص الوكالة
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_AUTHORITIES.map((auth) => {
                    const checked = authorities.includes(auth);
                    return (
                      <label
                        key={auth}
                        className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition ${
                          checked
                            ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAuthority(auth)}
                          className="accent-amber-600"
                        />
                        <span>{POA_AUTHORITY_LABELS_AR[auth]}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">ملاحظات وقيود إضافية</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="أي قيود أو استثناءات واردة في صك الوكالة..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-600 text-white font-bold hover:bg-slate-800 disabled:opacity-50"
                >
                  {busy ? 'جاري الحفظ...' : 'حفظ الوكالة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <WordDocumentPreviewEditorModal
        isOpen={showWordModal}
        onClose={() => setShowWordModal(false)}
        initialTitle={wordData.title}
        initialDocType="سجل الوكالات الشرعية"
        initialContent={wordData.content}
        initialStatus="approved"
        statusLabel="سجل رسمي معتمد بالمكتب"
        initialHideDraftBanner={true}
        summaryRows={wordData.summaryRows}
        tableColumns={wordData.tableColumns}
        tableRows={wordData.tableRows}
        letterhead={letterhead}
        fileNamePrefix="poa_registry"
      />
    </div>
  );
};
