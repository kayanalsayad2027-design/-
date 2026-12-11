import React, { useEffect, useMemo, useState } from 'react';
import {
  Shield,
  Calendar,
  FileText,
  Lock,
  ExternalLink,
  Link2,
  Copy,
  Check,
  RefreshCw,
  Ban,
  MessageCircle,
  KeyRound,
  Plus,
  FileBadge,
  Wallet,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  CASE_STATUS_LABELS_AR,
  POA_TYPE_LABELS_AR,
  type CaseHearing,
  type ClientPortalLink,
  type ClientRecord,
  type FeeAgreement,
  type FeeCurrency,
  type FeePayment,
  type Firm,
  type FirmMember,
  type LegalCase,
  type PowerOfAttorney,
  type PublicClientPortalPayload,
  type PublicClientPortalRecord,
} from '../types/legal.ts';
import {
  decryptPortalPayload,
  encryptPortalPayload,
  generatePortalTokenId,
  generateRandomPin,
} from '../lib/portalCrypto.ts';
import { formatCurrencyAmount } from '../lib/billingAnalytics.ts';
import { getPoaValidity } from '../lib/poaUtils.ts';
import {
  fetchPublicClientPortalRecord,
  revokeClientPortalLink,
  saveClientPortalLink,
} from '../services/firmService.ts';

interface Props {
  firm?: Firm;
  currentMember?: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  hearings: CaseHearing[];
  portalLinks?: ClientPortalLink[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  poas?: PowerOfAttorney[];
  onRefresh?: () => Promise<void>;
}

function buildPortalPayload(params: {
  firm?: Firm;
  client: ClientRecord;
  cases: LegalCase[];
  hearings: CaseHearing[];
  poas: PowerOfAttorney[];
  feeAgreements: FeeAgreement[];
  feePayments: FeePayment[];
  includePoa: boolean;
  includeFees: boolean;
  expiresAt: string;
}): PublicClientPortalPayload {
  const { firm, client, cases, hearings, poas, feeAgreements, feePayments, includePoa, includeFees, expiresAt } =
    params;

  const clientCases = cases.filter((c) => c.clientId === client.id && c.status !== 'archived');
  const caseById = new Map(clientCases.map((c) => [c.id, c]));
  const clientHearings = hearings.filter((h) => caseById.has(h.caseId));

  const payload: PublicClientPortalPayload = {
    firmName: firm?.name || 'مكتب المحاماة والاستشارات القانونية',
    firmCity: firm?.city || 'الجمهورية اليمنية',
    firmPhone: firm?.phone || undefined,
    clientName: client.fullName,
    clientNumber: client.clientNumber,
    generatedAtIso: new Date().toISOString(),
    expiresAt,
    cases: clientCases.map((c) => ({
      caseNumber: c.caseNumber,
      title: c.title,
      caseType: c.caseType,
      court: c.court,
      circuit: c.circuit,
      statusLabel: CASE_STATUS_LABELS_AR[c.status] || c.status,
      leadLawyerName: c.leadLawyerName,
      nextHearingDate: c.nextHearingDate,
      requiredLawyerAction: c.requiredLawyerAction,
    })),
    hearings: clientHearings.map((h) => ({
      caseNumber: caseById.get(h.caseId)?.caseNumber,
      hearingDate: h.hearingDate,
      court: h.court,
      notes: h.notes,
      status: h.status === 'scheduled' ? 'مجدولة' : h.status === 'completed' ? 'منعقدة' : 'مؤجلة',
    })),
  };

  if (includePoa) {
    payload.poas = poas
      .filter((p) => p.clientId === client.id)
      .map((p) => ({
        poaNumber: p.poaNumber,
        poaTypeLabel: POA_TYPE_LABELS_AR[p.poaType] || p.poaType,
        issuingAuthority: p.issuingAuthority,
        expiryDate: p.expiryDate,
        validityLabel: getPoaValidity(p).label,
      }));
  }

  if (includeFees) {
    const currencies: FeeCurrency[] = ['YER', 'USD', 'SAR'];
    const byCurrency = currencies
      .map((currency) => {
        const agreed = feeAgreements
          .filter((a) => a.clientId === client.id && a.currency === currency && a.status !== 'cancelled')
          .reduce((s, a) => s + (Number(a.totalAmount) || 0), 0);
        const paid = feePayments
          .filter((p) => p.clientId === client.id && p.currency === currency)
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        return {
          currency,
          totalAgreed: agreed,
          totalPaid: paid,
          remaining: Math.max(0, agreed - paid),
        };
      })
      .filter((row) => row.totalAgreed > 0 || row.totalPaid > 0);
    payload.feeSummary = { byCurrency };
  }

  return payload;
}

export const ClientPortalView: React.FC<Props> = ({
  firm,
  currentMember,
  clients,
  cases,
  hearings,
  portalLinks = [],
  feeAgreements = [],
  feePayments = [],
  poas = [],
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'share_links' | 'preview'>(
    firm && currentMember ? 'share_links' : 'preview'
  );

  // Share Links Manager state
  const [linkClientId, setLinkClientId] = useState<string>(clients[0]?.id || '');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkPin, setLinkPin] = useState(() => generateRandomPin(6));
  const [expiryDays, setExpiryDays] = useState<number>(30);
  const [includeFees, setIncludeFees] = useState(true);
  const [includePoa, setIncludePoa] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Local Interactive Preview state
  const [selectedClientId, setSelectedClientId] = useState<string>(clients[0]?.id || '');
  const [pinInput, setPinInput] = useState('');
  const [authenticated, setAuthenticated] = useState(false);

  const currentClient = clients.find((c) => c.id === selectedClientId);
  const clientCases = cases.filter((c) => c.clientId === selectedClientId);
  const clientCaseIds = new Set(clientCases.map((c) => c.id));
  const clientHearings = hearings.filter((h) => clientCaseIds.has(h.caseId));

  const buildShareUrl = (tokenId: string) => {
    if (typeof window === 'undefined') return `?portalToken=${tokenId}`;
    return `${window.location.origin}/?portalToken=${tokenId}`;
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firm || !currentMember) return;
    const client = clients.find((c) => c.id === linkClientId);
    if (!client) {
      setFeedback({ type: 'err', text: 'يرجى اختيار الموكل أولاً.' });
      return;
    }

    const cleanPin = linkPin.trim();
    if (cleanPin.length < 4) {
      setFeedback({ type: 'err', text: 'يجب أن يكون رمز الدخول (PIN) 4 أرقام أو أحرف على الأقل.' });
      return;
    }

    const tokenId = generatePortalTokenId();
    const expiresDate = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const finalLabel = linkLabel.trim() || `رابط متابعة قضايا ${client.fullName}`;

    setBusyId('create');
    setFeedback(null);
    try {
      const payload = buildPortalPayload({
        firm,
        client,
        cases,
        hearings,
        poas,
        feeAgreements,
        feePayments,
        includePoa,
        includeFees,
        expiresAt: expiresDate,
      });
      const encrypted = await encryptPortalPayload(payload, cleanPin, tokenId);

      await saveClientPortalLink({
        firmId: firm.id,
        firmName: firm.name,
        link: {
          id: tokenId,
          clientId: client.id,
          clientName: client.fullName,
          label: finalLabel,
          pinCode: cleanPin,
          includeFees,
          includePoa,
          expiresAt: expiresDate,
          isActive: true,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
        },
        encrypted,
        isNew: true,
        actorEmail: currentMember.email,
      });

      setLinkLabel('');
      setLinkPin(generateRandomPin(6));
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: `تم إنشاء رابط المتابعة المشفر للموكل ${client.fullName} بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إنشاء رابط البوابة.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncLink = async (link: ClientPortalLink) => {
    if (!firm || !currentMember) return;
    const client = clients.find((c) => c.id === link.clientId);
    if (!client) return;

    setBusyId(link.id);
    setFeedback(null);
    try {
      const payload = buildPortalPayload({
        firm,
        client,
        cases,
        hearings,
        poas,
        feeAgreements,
        feePayments,
        includePoa: link.includePoa,
        includeFees: link.includeFees,
        expiresAt: link.expiresAt,
      });
      const encrypted = await encryptPortalPayload(payload, link.pinCode, link.id);
      await saveClientPortalLink({
        firmId: firm.id,
        firmName: firm.name,
        link,
        encrypted,
        isNew: false,
        actorEmail: currentMember.email,
      });
      if (onRefresh) await onRefresh();
      setFeedback({
        type: 'ok',
        text: `تمت مزامنة أحدث القضايا والجلسات والأتعاب في رابط (${link.label}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحديث بيانات الرابط.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeLink = async (link: ClientPortalLink) => {
    if (!firm || !currentMember) return;
    setBusyId(link.id);
    setFeedback(null);
    try {
      await revokeClientPortalLink(firm.id, link.id, currentMember.uid, currentMember.email);
      if (onRefresh) await onRefresh();
      setFeedback({ type: 'ok', text: `تم إيقاف وتعطيل الرابط (${link.label}).` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تعطيل الرابط.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyCredentials = async (link: ClientPortalLink) => {
    const url = buildShareUrl(link.id);
    const message = `بوابة المتابعة الآمنة — ${firm?.name || 'مكتب المحاماة'}\nالموكل: ${link.clientName}\nرابط المتابعة: ${url}\nرمز الدخول (PIN): ${link.pinCode}\nصالح حتى: ${link.expiresAt}`;
    try {
      await navigator.clipboard.writeText(message);
      setCopiedId(link.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const getWhatsAppShareUrl = (link: ClientPortalLink) => {
    const client = clients.find((c) => c.id === link.clientId);
    const url = buildShareUrl(link.id);
    const text = `السلام عليكم ${link.clientName}،\nيمكنكم متابعة مستجدات قضاياكم ومواعيد الجلسات لدى ${firm?.name || 'مكتبنا'} عبر الرابط المشفر التالي:\n${url}\nرمز الدخول السري (PIN): ${link.pinCode}\n(يرجى عدم مشاركة الرمز مع أي طرف آخر).`;
    const phoneDigits = (client?.phone || '').replace(/[^\d]/g, '');
    return phoneDigits
      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) return;
    setAuthenticated(true);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-slate-900 border border-slate-800 p-6 md:p-7 rounded-2xl text-white shadow-sm">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-amber-400 font-semibold text-xs">
              <Shield className="w-4 h-4" />
              <span>بوابة الموكلين المشفرة والروابط المؤمنة</span>
            </div>
            <h2 className="text-xl md:text-2xl font-extrabold">
              متابعة قضايا الموكلين عبر روابط مشفرة بالرمز السري (AES-GCM)
            </h2>
            <p className="text-slate-300 text-xs max-w-2xl leading-relaxed">
              أنشئ رابط متابعة خاص لكل موكل يفتح القضايا والجلسات والوكالات وملخص الأتعاب للقراءة فقط بعد إدخال رمز الدخول (PIN)، دون حاجة الموكل لتسجيل الدخول.
            </p>
          </div>

          {firm && currentMember && (
            <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl text-xs shrink-0">
              <button
                type="button"
                onClick={() => setSubTab('share_links')}
                className={`px-3.5 py-2 rounded-lg font-bold transition ${
                  subTab === 'share_links' ? 'bg-amber-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                روابط المشاركة ({portalLinks.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('preview')}
                className={`px-3.5 py-2 rounded-lg font-bold transition ${
                  subTab === 'preview' ? 'bg-amber-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                معاينة داخل المكتب
              </button>
            </div>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {subTab === 'share_links' && firm && currentMember ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Link Card */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-amber-600" />
              إصدار رابط متابعة مؤمن لموكل
            </h3>

            <form onSubmit={handleCreateLink} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">الموكل *</label>
                <select
                  required
                  value={linkClientId}
                  onChange={(e) => setLinkClientId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.clientNumber})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">تسمية الرابط (اختياري)</label>
                <input
                  type="text"
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                  placeholder="مثال: متابعة قضايا الربع الأول..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    رمز الدخول السري (PIN)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      minLength={4}
                      maxLength={16}
                      value={linkPin}
                      onChange={(e) => setLinkPin(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setLinkPin(generateRandomPin(6))}
                      className="px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="توليد رمز عشوائي"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">مدة الصلاحية</label>
                  <select
                    value={expiryDays}
                    onChange={(e) => setExpiryDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value={7}>7 أيام</option>
                    <option value={30}>30 يوماً</option>
                    <option value={90}>90 يوماً</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePoa}
                    onChange={(e) => setIncludePoa(e.target.checked)}
                    className="accent-amber-600"
                  />
                  <span>عرض حالة الوكالات الشرعية السارية في البوابة</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeFees}
                    onChange={(e) => setIncludeFees(e.target.checked)}
                    className="accent-amber-600"
                  />
                  <span>عرض ملخص الأتعاب والرصيد المتبقي في البوابة</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busyId === 'create' || clients.length === 0}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-amber-600 text-white font-bold hover:bg-slate-800 dark:hover:bg-amber-500 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busyId === 'create' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                <span>توليد وتشفير رابط المتابعة</span>
              </button>
            </form>
          </div>

          {/* Active & Historical Links List */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              الروابط المُصدرة للموكلين ({portalLinks.length})
            </h3>

            {portalLinks.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500 dark:text-slate-400">
                لم يتم إصدار أي روابط مشاركة مشفرة بعد.
              </div>
            ) : (
              <div className="space-y-3">
                {portalLinks.map((link) => {
                  const isExpired = link.expiresAt < new Date().toISOString().slice(0, 10);
                  const active = link.isActive && !isExpired;
                  const shareUrl = buildShareUrl(link.id);

                  return (
                    <div
                      key={link.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/50 dark:bg-slate-800/30 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-extrabold text-slate-900 dark:text-slate-100 text-sm">
                            {link.clientName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {link.label} · ينتهي في <span className="font-mono-num">{link.expiresAt}</span>
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${
                            active
                              ? 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {!link.isActive ? 'معطّل / ملغى' : isExpired ? 'منتهي الصلاحية' : 'نشط ومشفر'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono-num text-[11px]">
                        <span className="truncate max-w-[280px] text-slate-600 dark:text-slate-300" dir="ltr">
                          {shareUrl}
                        </span>
                        <span className="font-bold text-amber-700 dark:text-amber-400">
                          PIN: {link.pinCode}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopyCredentials(link)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-100"
                        >
                          {copiedId === link.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === link.id ? 'تم النسخ' : 'نسخ الرابط والرمز'}</span>
                        </button>

                        {active ? (
                          <a
                            href={getWhatsAppShareUrl(link)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>إرسال عبر واتساب</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/40 text-white font-bold cursor-not-allowed">
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>إرسال عبر واتساب</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleSyncLink(link)}
                          disabled={!link.isActive || busyId === link.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 font-bold hover:bg-sky-100 disabled:opacity-40"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busyId === link.id ? 'animate-spin' : ''}`} />
                          <span>مزامنة أحدث البيانات</span>
                        </button>

                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-100"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح</span>
                        </a>

                        {link.isActive && (
                          <button
                            type="button"
                            onClick={() => handleRevokeLink(link)}
                            disabled={busyId === link.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 font-bold"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>إيقاف الرابط</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : !authenticated ? (
        <div className="max-w-md mx-auto bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">معاينة دخول الموكل</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اختر اسم الموكل لاستعراض ما يظهر له في البوابة
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                اختر الموكل
              </label>
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.clientNumber})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                رمز المرور (للمعاينة)
              </label>
              <input
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="أدخل رمز التحقق..."
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3.5 bg-slate-900 dark:bg-amber-600 hover:bg-slate-800 text-white font-medium rounded-xl shadow-sm transition-colors text-sm"
            >
              معاينة البوابة
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center font-bold text-lg">
                {currentClient?.fullName?.slice(0, 1) || 'م'}
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  مرحباً بكم، {currentClient?.fullName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  رقم الملف: {currentClient?.clientNumber} | هاتف: {currentClient?.phone || 'غير مسجل'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setAuthenticated(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-xl transition-colors"
            >
              تبديل الموكل / خروج
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h4 className="font-bold text-slate-900 dark:text-white text-base flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-600" />
                  <span>قضايا الموكل الجارية ({clientCases.length})</span>
                </h4>
              </div>
              <div className="space-y-3">
                {clientCases.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4 text-center">
                    لا توجد قضايا مسجلة لهذا الموكل حالياً.
                  </p>
                ) : (
                  clientCases.map((c) => (
                    <div
                      key={c.id}
                      className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl space-y-2 border border-slate-200/60 dark:border-slate-700/60"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                          {c.title}
                        </span>
                        <span className="px-2.5 py-0.5 bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-semibold text-xs rounded-lg font-mono-num">
                          {c.caseNumber}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        المحكمة: {c.court} {c.circuit ? `— الدائرة ${c.circuit}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">المحامي المسؤول: {c.leadLawyerName}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h4 className="font-bold text-slate-900 dark:text-white text-base flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-600" />
                  <span>الجلسات والمواعيد القادمة ({clientHearings.length})</span>
                </h4>
              </div>
              <div className="space-y-3">
                {clientHearings.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4 text-center">
                    لا توجد جلسات مسجلة للموكل حالياً.
                  </p>
                ) : (
                  clientHearings.map((h) => (
                    <div
                      key={h.id}
                      className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl space-y-1 border border-slate-200/60 dark:border-slate-700/60"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm font-mono-num">
                          {h.hearingDate}
                        </span>
                        <span className="text-xs text-slate-500">{h.court || 'المحكمة المختصة'}</span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        {h.notes || 'جلسة مرافعة ونظر في الدعوى'}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// --- External Unauthenticated Shareable Portal Page ---
export const PublicClientPortalPage: React.FC<{
  token: string;
  onExitPortal: () => void;
}> = ({ token, onExitPortal }) => {
  const [record, setRecord] = useState<PublicClientPortalRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [payload, setPayload] = useState<PublicClientPortalPayload | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    fetchPublicClientPortalRecord(token)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setLoadError('رابط المتابعة غير موجود أو تم إيقاف صلاحيته.');
          return;
        }
        const today = new Date().toISOString().slice(0, 10);
        if (!res.isActive || res.expiresAt < today) {
          setLoadError('انتهت صلاحية هذا الرابط أو تم إلغاؤه من قبل مكتب المحاماة.');
          return;
        }
        setRecord(res);
      })
      .catch(() => {
        if (active) setLoadError('تعذر الوصول إلى رابط المتابعة أو انتهت صلاحيته.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!record) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const decrypted = await decryptPortalPayload({
        encryptedPayload: record.encryptedPayload,
        saltHex: record.saltHex,
        ivHex: record.ivHex,
        pinCode: pin,
        tokenId: record.id,
      });
      setPayload(decrypted);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'رمز الدخول غير صحيح.');
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white p-5 rounded-2xl border border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base md:text-lg font-extrabold">
                {payload?.firmName || record?.firmName || 'بوابة متابعة الموكل الآمنة'}
              </h1>
              <p className="text-[11px] text-slate-300">
                بوابة قراءة مشفرة لعرض حالة القضايا ومواعيد الجلسات
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitPortal}
            className="text-xs px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            بوابة المحامين
          </button>
        </div>

        {loading ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
            <Loader2 className="w-7 h-7 animate-spin text-amber-600 mx-auto" />
            <p className="text-xs text-slate-500">جاري التحقق من رابط المتابعة...</p>
          </div>
        ) : loadError ? (
          <div className="max-w-md mx-auto bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-2xl p-8 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">تعذر فتح الرابط</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">{loadError}</p>
          </div>
        ) : !payload ? (
          <div className="max-w-md mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-7 shadow-sm space-y-5">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-extrabold">أدخل رمز الدخول السري (PIN)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                البيانات مشفرة بالكامل؛ أدخل الرمز المرسل إليك من مكتب المحاماة لفك التشفير.
              </p>
            </div>

            {unlockError && (
              <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {unlockError}
              </div>
            )}

            <form onSubmit={handleUnlock} className="space-y-4">
              <input
                type="password"
                required
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="رمز الدخول (PIN)..."
                className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center text-base font-mono-num tracking-widest"
              />
              <button
                type="submit"
                disabled={unlocking}
                className="w-full py-3 rounded-xl bg-slate-900 dark:bg-amber-600 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50"
              >
                {unlocking ? 'جاري فك التشفير...' : 'فتح ملف المتابعة'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-extrabold">مرحباً بكم، {payload.clientName}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  رقم الملف: <span className="font-mono-num">{payload.clientNumber}</span> · آخر تحديث:{' '}
                  <span className="font-mono-num">{payload.generatedAtIso.slice(0, 10)}</span>
                </p>
              </div>
              {payload.firmPhone && (
                <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-num">
                  هاتف المكتب: {payload.firmPhone}
                </div>
              )}
            </div>

            {/* Cases & Hearings */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-extrabold flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <FileText className="w-4 h-4 text-amber-600" />
                  <span>القضايا الجارية ({payload.cases.length})</span>
                </h3>
                {payload.cases.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">لا توجد قضايا نشطة حالياً.</p>
                ) : (
                  payload.cases.map((c, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{c.title}</span>
                        <span className="font-mono-num px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-bold">
                          {c.caseNumber}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">
                        {c.court} {c.circuit ? `— ${c.circuit}` : ''} · الحالة: <strong>{c.statusLabel}</strong>
                      </p>
                      <p className="text-slate-500">المحامي: {c.leadLawyerName}</p>
                      {c.nextHearingDate && (
                        <p className="text-emerald-700 dark:text-emerald-400 font-mono-num">
                          الجلسة القادمة: {c.nextHearingDate}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-extrabold flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <Calendar className="w-4 h-4 text-amber-600" />
                  <span>سجل الجلسات ({payload.hearings.length})</span>
                </h3>
                {payload.hearings.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">لا توجد جلسات مسجلة.</p>
                ) : (
                  payload.hearings.map((h, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                          {h.hearingDate}
                        </span>
                        <span className="text-slate-500">{h.status}{h.caseNumber ? ` · ${h.caseNumber}` : ''}</span>
                      </div>
                      {h.court && <p className="text-slate-500">{h.court}</p>}
                      {h.notes && <p className="text-slate-700 dark:text-slate-300">{h.notes}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Optional POA & Fees sections */}
            {(payload.poas || payload.feeSummary) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {payload.poas && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-extrabold flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                      <FileBadge className="w-4 h-4 text-amber-600" />
                      <span>الوكالات الشرعية ({payload.poas.length})</span>
                    </h3>
                    {payload.poas.length === 0 ? (
                      <p className="text-xs text-slate-500">لا توجد وكالات مدرجة.</p>
                    ) : (
                      payload.poas.map((p, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 text-xs flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold font-mono-num">وكالة #{p.poaNumber} · {p.poaTypeLabel}</div>
                            <div className="text-slate-500">{p.issuingAuthority}</div>
                          </div>
                          <span className="font-bold text-amber-700 dark:text-amber-300">{p.validityLabel}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {payload.feeSummary && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-extrabold flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                      <Wallet className="w-4 h-4 text-amber-600" />
                      <span>ملخص حساب الأتعاب</span>
                    </h3>
                    {payload.feeSummary.byCurrency.length === 0 ? (
                      <p className="text-xs text-slate-500">لا توجد اتفاقيات أتعاب مسجلة حالياً.</p>
                    ) : (
                      payload.feeSummary.byCurrency.map((row) => (
                        <div key={row.currency} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 text-xs grid grid-cols-3 gap-2 font-mono-num tabular-nums">
                          <div>
                            <span className="text-slate-500 block text-[11px]">الإجمالي</span>
                            <strong>{formatCurrencyAmount(row.totalAgreed, row.currency)}</strong>
                          </div>
                          <div>
                            <span className="text-emerald-600 block text-[11px]">المسدد</span>
                            <strong className="text-emerald-700 dark:text-emerald-400">
                              {formatCurrencyAmount(row.totalPaid, row.currency)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-amber-600 block text-[11px]">المتبقي</span>
                            <strong className="text-amber-700 dark:text-amber-400">
                              {formatCurrencyAmount(row.remaining, row.currency)}
                            </strong>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
