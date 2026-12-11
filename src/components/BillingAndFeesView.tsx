import React, { useMemo, useState } from 'react';
import {
  Wallet,
  Plus,
  Receipt,
  FileText,
  Printer,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Search,
  Edit3,
  TrendingUp,
  ArrowDownLeft,
  ArrowUpRight,
  X,
} from 'lucide-react';
import {
  FEE_AGREEMENT_STATUS_LABELS_AR,
  FEE_AGREEMENT_TYPE_LABELS_AR,
  PAYMENT_METHOD_LABELS_AR,
  type ClientRecord,
  type FeeAgreement,
  type FeeAgreementStatus,
  type FeeAgreementType,
  type FeeCurrency,
  type FeePayment,
  type Firm,
  type FirmMember,
  type LegalCase,
  type PaymentMethodType,
} from '../types/legal.ts';
import {
  buildAgreementWordDocument,
  buildReceiptPrintHtml,
  computeAgreementBalance,
  formatCurrencyAmount,
  summarizeBillingByCurrency,
} from '../lib/billingAnalytics.ts';
import { printOfficialHtmlDocument, resolveFirmLetterhead } from '../lib/letterhead.ts';
import { loadFirmExpenses } from './FirmExpensesPanel.tsx';
import {
  deleteFeeAgreement,
  deleteFeePayment,
  recordFeePayment,
  saveFeeAgreement,
} from '../services/firmService.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';

interface BillingAndFeesViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  agreements: FeeAgreement[];
  payments: FeePayment[];
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE_CLASS: Record<FeeAgreementStatus, string> = {
  active: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800',
  partially_paid: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
};

export const BillingAndFeesView: React.FC<BillingAndFeesViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  agreements,
  payments,
  onRefresh,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'agreements' | 'receipts'>('agreements');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | FeeAgreementStatus>('all');
  const [currencyFilter, setCurrencyFilter] = useState<'all' | FeeCurrency>('all');

  const [showAgreementModal, setShowAgreementModal] = useState(false);
  const [editingAgreement, setEditingAgreement] = useState<FeeAgreement | null>(null);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedAgreementForPayment, setSelectedAgreementForPayment] =
    useState<FeeAgreement | null>(null);

  const [wordPreviewData, setWordPreviewData] = useState<ReturnType<
    typeof buildAgreementWordDocument
  > | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Agreement form state
  const [agNumber, setAgNumber] = useState('');
  const [agClientId, setAgClientId] = useState('');
  const [agCaseId, setAgCaseId] = useState('');
  const [agTitle, setAgTitle] = useState('');
  const [agType, setAgType] = useState<FeeAgreementType>('fixed');
  const [agTotal, setAgTotal] = useState('');
  const [agCurrency, setAgCurrency] = useState<FeeCurrency>('YER');
  const [agStatus, setAgStatus] = useState<FeeAgreementStatus>('active');
  const [agSignedDate, setAgSignedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [agDueDate, setAgDueDate] = useState('');
  const [agNotes, setAgNotes] = useState('');

  // Payment form state
  const [payReceiptNo, setPayReceiptNo] = useState('');
  const [payAgreementId, setPayAgreementId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethodType>('cash');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');

  const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
  const expenses = useMemo(() => loadFirmExpenses(firm.id), [firm.id]);
  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const currencySummaries = useMemo(
    () => summarizeBillingByCurrency({ agreements, payments, expenses }),
    [agreements, payments, expenses]
  );

  const balancesByAgreementId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeAgreementBalance>>();
    for (const ag of agreements) {
      map.set(ag.id, computeAgreementBalance(ag, payments));
    }
    return map;
  }, [agreements, payments]);

  const filteredAgreements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return agreements.filter((ag) => {
      if (statusFilter !== 'all' && ag.status !== statusFilter) return false;
      if (currencyFilter !== 'all' && ag.currency !== currencyFilter) return false;
      if (!q) return true;
      return (
        ag.agreementNumber.toLowerCase().includes(q) ||
        ag.clientName.toLowerCase().includes(q) ||
        ag.title.toLowerCase().includes(q) ||
        (ag.caseNumber || '').toLowerCase().includes(q)
      );
    });
  }, [agreements, searchQuery, statusFilter, currencyFilter]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payments.filter((p) => {
      if (currencyFilter !== 'all' && p.currency !== currencyFilter) return false;
      if (!q) return true;
      return (
        p.receiptNumber.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        (p.agreementTitle || '').toLowerCase().includes(q) ||
        (p.caseNumber || '').toLowerCase().includes(q)
      );
    });
  }, [payments, searchQuery, currencyFilter]);

  const openNewAgreementModal = () => {
    setEditingAgreement(null);
    setAgNumber(`AG-${new Date().getFullYear()}-${String(agreements.length + 1).padStart(3, '0')}`);
    setAgClientId(clients[0]?.id || '');
    setAgCaseId('');
    setAgTitle('');
    setAgType('fixed');
    setAgTotal('');
    setAgCurrency('YER');
    setAgStatus('active');
    setAgSignedDate(new Date().toISOString().slice(0, 10));
    setAgDueDate('');
    setAgNotes('');
    setShowAgreementModal(true);
  };

  const openEditAgreementModal = (ag: FeeAgreement) => {
    setEditingAgreement(ag);
    setAgNumber(ag.agreementNumber);
    setAgClientId(ag.clientId);
    setAgCaseId(ag.caseId || '');
    setAgTitle(ag.title);
    setAgType(ag.agreementType);
    setAgTotal(String(ag.totalAmount));
    setAgCurrency(ag.currency);
    setAgStatus(ag.status);
    setAgSignedDate(ag.signedDate);
    setAgDueDate(ag.dueDate || '');
    setAgNotes(ag.notes || '');
    setShowAgreementModal(true);
  };

  const openPaymentModal = (ag?: FeeAgreement) => {
    const target = ag || agreements.find((a) => a.status !== 'cancelled') || agreements[0] || null;
    setSelectedAgreementForPayment(target);
    setPayReceiptNo(`RC-${new Date().getFullYear()}-${String(payments.length + 1).padStart(4, '0')}`);
    setPayAgreementId(target?.id || '');
    const bal = target ? balancesByAgreementId.get(target.id) : undefined;
    setPayAmount(bal && bal.remainingAmount > 0 ? String(bal.remainingAmount) : '');
    setPayMethod('cash');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayNotes('');
    setShowPaymentModal(true);
  };

  const handleSaveAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clients.find((c) => c.id === agClientId);
    if (!client || !agTitle.trim()) {
      setFeedback({ type: 'err', text: 'يرجى اختيار الموكل وإدخال عنوان الاتفاقية.' });
      return;
    }
    const linkedCase = cases.find((c) => c.id === agCaseId);
    setBusy(true);
    setFeedback(null);
    try {
      await saveFeeAgreement(
        firm.id,
        {
          ...(editingAgreement ? { id: editingAgreement.id } : {}),
          agreementNumber: agNumber,
          clientId: client.id,
          clientName: client.fullName,
          ...(linkedCase ? { caseId: linkedCase.id, caseNumber: linkedCase.caseNumber } : {}),
          title: agTitle,
          agreementType: agType,
          totalAmount: Number(agTotal) || 0,
          currency: agCurrency,
          status: agStatus,
          signedDate: agSignedDate,
          dueDate: agDueDate || undefined,
          notes: agNotes || undefined,
          createdByUid: editingAgreement?.createdByUid || currentMember.uid,
          createdByName: editingAgreement?.createdByName || currentMember.displayName,
        },
        currentMember.email
      );
      setShowAgreementModal(false);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: editingAgreement ? 'تم تحديث اتفاقية الأتعاب بنجاح.' : 'تم تسجيل اتفاقية الأتعاب بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ اتفاقية الأتعاب.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const agreement = agreements.find((a) => a.id === payAgreementId);
    const amount = Number(payAmount);
    if (!agreement || !Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: 'err', text: 'يرجى اختيار الاتفاقية وإدخال مبلغ صحيح أكبر من صفر.' });
      return;
    }

    const currentBal = balancesByAgreementId.get(agreement.id);
    const projectedPaid = (currentBal?.paidAmount || 0) + amount;
    const nextAgreementStatus: FeeAgreementStatus =
      agreement.status === 'cancelled'
        ? 'cancelled'
        : agreement.totalAmount > 0 && projectedPaid >= agreement.totalAmount
          ? 'paid'
          : 'partially_paid';

    setBusy(true);
    setFeedback(null);
    try {
      const created = await recordFeePayment(
        firm.id,
        {
          receiptNumber: payReceiptNo,
          agreementId: agreement.id,
          agreementTitle: agreement.title,
          clientId: agreement.clientId,
          clientName: agreement.clientName,
          caseId: agreement.caseId,
          caseNumber: agreement.caseNumber,
          amount,
          currency: agreement.currency,
          paymentMethod: payMethod,
          paymentDate: payDate,
          receivedByName: currentMember.displayName,
          notes: payNotes || undefined,
          createdByUid: currentMember.uid,
          nextAgreementStatus,
        },
        currentMember.email
      );
      setShowPaymentModal(false);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `تم قيد سند القبض رقم ${created.receiptNumber} وتحديث رصيد الاتفاقية.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تسجيل الدفعة المالية.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePrintReceipt = (payment: FeePayment) => {
    const agreement = agreements.find((a) => a.id === payment.agreementId) || null;
    const balanceAfterPayment = agreement ? balancesByAgreementId.get(agreement.id) || null : null;
    const html = buildReceiptPrintHtml({
      firm,
      payment,
      agreement,
      balanceAfterPayment,
    });
    printOfficialHtmlDocument(html, `سند قبض ${payment.receiptNumber}`);
  };

  const handleOpenAgreementWord = (ag: FeeAgreement) => {
    const balance = balancesByAgreementId.get(ag.id) || computeAgreementBalance(ag, payments);
    setWordPreviewData(buildAgreementWordDocument({ agreement: ag, balance, payments }));
  };

  const handleDeleteAgreement = async (ag: FeeAgreement) => {
    setBusy(true);
    try {
      await deleteFeeAgreement(firm.id, ag.id);
      await onRefresh();
      setFeedback({ type: 'ok', text: `تم حذف اتفاقية الأتعاب (${ag.agreementNumber}).` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف الاتفاقية.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePayment = async (p: FeePayment) => {
    setBusy(true);
    try {
      await deleteFeePayment(firm.id, p.id);
      await onRefresh();
      setFeedback({ type: 'ok', text: `تم حذف سند القبض (${p.receiptNumber}).` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف سند القبض.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-300">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              أتعاب المحاماة والفواتير وسندات القبض
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              إدارة اتفاقيات الأتعاب، أقساط الموكلين، سندات القبض الرسمية، وصافي التدفق المالي للمكتب.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openPaymentModal()}
            disabled={agreements.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50"
          >
            <Receipt className="w-4 h-4" />
            إصدار سند قبض
          </button>
          <button
            type="button"
            onClick={openNewAgreementModal}
            disabled={clients.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-amber-600 text-white text-xs font-bold hover:bg-slate-800 dark:hover:bg-amber-500 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            اتفاقية أتعاب جديدة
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
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Currency Financial KPIs (cross-calculated with FirmExpensesPanel) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {currencySummaries.map((sum) => (
          <div
            key={sum.currency}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-600" />
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  ملخص حسابات ({sum.currency})
                </span>
              </div>
              <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                {sum.agreementsCount} اتفاقية · {sum.paymentsCount} سند
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي المتعاقد عليه</div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums mt-0.5">
                  {formatCurrencyAmount(sum.totalAgreed, sum.currency)}
                </div>
              </div>
              <div className="bg-emerald-50/70 dark:bg-emerald-900/20 rounded-xl p-2.5">
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <ArrowDownLeft className="w-3 h-3" /> المحصّل الفعلي
                </div>
                <div className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300 font-mono-num tabular-nums mt-0.5">
                  {formatCurrencyAmount(sum.totalPaid, sum.currency)}
                </div>
              </div>
              <div className="bg-amber-50/70 dark:bg-amber-900/20 rounded-xl p-2.5">
                <div className="text-[11px] text-amber-700 dark:text-amber-400">المتبقي قيد التحصيل</div>
                <div className="text-sm font-extrabold text-amber-800 dark:text-amber-300 font-mono-num tabular-nums mt-0.5">
                  {formatCurrencyAmount(sum.totalRemaining, sum.currency)}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <ArrowUpRight className="w-3 h-3" /> الصافي بعد المصاريف ({formatCurrencyAmount(sum.totalExpenses, sum.currency)})
                </div>
                <div
                  className={`text-sm font-extrabold font-mono-num tabular-nums mt-0.5 ${
                    sum.netCashFlow >= 0
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatCurrencyAmount(sum.netCashFlow, sum.currency)}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Sub-tabs & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveSubTab('agreements')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition ${
                activeSubTab === 'agreements'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              اتفاقيات الأتعاب ({agreements.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('receipts')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition ${
                activeSubTab === 'receipts'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              سجل سندات القبض ({payments.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم الاتفاقية، السند، أو الموكل..."
                className="pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 w-60"
              />
            </div>

            {activeSubTab === 'agreements' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | FeeAgreementStatus)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="all">جميع الحالات</option>
                {(Object.keys(FEE_AGREEMENT_STATUS_LABELS_AR) as FeeAgreementStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {FEE_AGREEMENT_STATUS_LABELS_AR[st]}
                  </option>
                ))}
              </select>
            )}

            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as 'all' | FeeCurrency)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value="all">كل العملات</option>
              <option value="YER">YER</option>
              <option value="USD">USD</option>
              <option value="SAR">SAR</option>
            </select>
          </div>
        </div>

        {/* Agreements List */}
        {activeSubTab === 'agreements' ? (
          filteredAgreements.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-500 dark:text-slate-400">
              {clients.length === 0
                ? 'أضف موكلاً أولاً من قسم الموكلين والقضايا لتتمكن من إنشاء اتفاقية أتعاب.'
                : 'لا توجد اتفاقيات أتعاب مطابقة للبحث الحالي.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredAgreements.map((ag) => {
                const bal = balancesByAgreementId.get(ag.id) || computeAgreementBalance(ag, payments);
                return (
                  <div
                    key={ag.id}
                    className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-800/30 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono-num font-bold text-amber-700 dark:text-amber-400">
                            {ag.agreementNumber}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200">{ag.clientName}</span>
                        </div>
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                          {ag.title}
                        </h3>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {FEE_AGREEMENT_TYPE_LABELS_AR[ag.agreementType]}
                          {ag.caseNumber ? ` · قضية رقم ${ag.caseNumber}` : ''} · بتاريخ{' '}
                          <span className="font-mono-num">{ag.signedDate}</span>
                        </div>
                      </div>

                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${STATUS_BADGE_CLASS[ag.status]}`}
                      >
                        {FEE_AGREEMENT_STATUS_LABELS_AR[ag.status]}
                      </span>
                    </div>

                    {/* Progress & amounts */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-mono-num tabular-nums">
                        <span className="text-slate-600 dark:text-slate-300">
                          المسدد: <strong className="text-emerald-700 dark:text-emerald-400">{formatCurrencyAmount(bal.paidAmount, ag.currency)}</strong>
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          المتبقي: <strong className="text-amber-700 dark:text-amber-400">{formatCurrencyAmount(bal.remainingAmount, ag.currency)}</strong>
                        </span>
                        <span className="text-slate-900 dark:text-slate-100 font-bold">
                          الإجمالي: {formatCurrencyAmount(ag.totalAmount, ag.currency)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            bal.progressPercent >= 100 ? 'bg-emerald-600' : 'bg-amber-500'
                          }`}
                          style={{ width: `${bal.progressPercent}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPaymentModal(ag)}
                          disabled={ag.status === 'cancelled'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-40"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          قبض دفعة
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenAgreementWord(ag)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <FileText className="w-3.5 h-3.5 text-sky-600" />
                          معاينة Word وكشف حساب
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditAgreementModal(ag)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                          title="تعديل الاتفاقية"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAgreement(ag)}
                            disabled={busy}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                            title="حذف الاتفاقية"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : filteredPayments.length === 0 ? (
          <div className="text-center py-12 text-xs text-slate-500 dark:text-slate-400">
            لا توجد سندات قبض مسجلة بعد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 font-bold">رقم السند</th>
                  <th className="py-2.5 px-3 font-bold">الموكل</th>
                  <th className="py-2.5 px-3 font-bold">الاتفاقية / القضية</th>
                  <th className="py-2.5 px-3 font-bold">المبلغ</th>
                  <th className="py-2.5 px-3 font-bold">طريقة السداد</th>
                  <th className="py-2.5 px-3 font-bold">التاريخ</th>
                  <th className="py-2.5 px-3 font-bold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono-num font-bold text-slate-900 dark:text-slate-100">
                      {p.receiptNumber}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200">
                      {p.clientName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {p.agreementTitle || p.agreementId}
                      {p.caseNumber ? ` (${p.caseNumber})` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                      {formatCurrencyAmount(p.amount, p.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {PAYMENT_METHOD_LABELS_AR[p.paymentMethod]}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-500">
                      {p.paymentDate}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePrintReceipt(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold hover:bg-slate-700"
                        >
                          <Printer className="w-3 h-3" />
                          طباعة السند
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeletePayment(p)}
                            disabled={busy}
                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                            title="حذف السند"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Fee Agreement Modal */}
      {showAgreementModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {editingAgreement ? 'تعديل اتفاقية أتعاب' : 'إنشاء اتفاقية أتعاب جديدة'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAgreementModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAgreement} className="p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رقم الاتفاقية</label>
                  <input
                    type="text"
                    required
                    value={agNumber}
                    onChange={(e) => setAgNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">الموكل *</label>
                  <select
                    required
                    value={agClientId}
                    onChange={(e) => setAgClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  موضوع الاتفاقية / التوصيف *
                </label>
                <input
                  type="text"
                  required
                  value={agTitle}
                  onChange={(e) => setAgTitle(e.target.value)}
                  placeholder="مثال: أتعاب المرافعة والدفاع في الدعوى التجارية..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">إجمالي المبلغ *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={agTotal}
                    onChange={(e) => setAgTotal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">العملة</label>
                  <select
                    value={agCurrency}
                    onChange={(e) => setAgCurrency(e.target.value as FeeCurrency)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="YER">ريال يمني (YER)</option>
                    <option value="USD">دولار أمريكي (USD)</option>
                    <option value="SAR">ريال سعودي (SAR)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">نوع الأتعاب</label>
                  <select
                    value={agType}
                    onChange={(e) => setAgType(e.target.value as FeeAgreementType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(FEE_AGREEMENT_TYPE_LABELS_AR) as FeeAgreementType[]).map((t) => (
                      <option key={t} value={t}>
                        {FEE_AGREEMENT_TYPE_LABELS_AR[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">القضية (اختياري)</label>
                  <select
                    value={agCaseId}
                    onChange={(e) => setAgCaseId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">بدون ربط بقضية</option>
                    {cases
                      .filter((cs) => !agClientId || cs.clientId === agClientId)
                      .map((cs) => (
                        <option key={cs.id} value={cs.id}>
                          {cs.caseNumber} — {cs.title}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">تاريخ الاتفاق</label>
                  <input
                    type="date"
                    required
                    value={agSignedDate}
                    onChange={(e) => setAgSignedDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">الحالة</label>
                  <select
                    value={agStatus}
                    onChange={(e) => setAgStatus(e.target.value as FeeAgreementStatus)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(FEE_AGREEMENT_STATUS_LABELS_AR) as FeeAgreementStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {FEE_AGREEMENT_STATUS_LABELS_AR[st]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    تاريخ الاستحقاق النهائي (اختياري)
                  </label>
                  <input
                    type="date"
                    value={agDueDate}
                    onChange={(e) => setAgDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">شروط الدفع وملاحظات</label>
                <textarea
                  rows={3}
                  value={agNotes}
                  onChange={(e) => setAgNotes(e.target.value)}
                  placeholder="تفاصيل الدفعة المقدمة، دفعة الحكم، أو شروط الأتعاب..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAgreementModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-amber-600 text-white font-bold hover:bg-slate-800 disabled:opacity-50"
                >
                  {busy ? 'جاري الحفظ...' : 'حفظ الاتفاقية'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment / Receipt Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                إصدار سند قبض وقيد دفعة
              </h3>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رقم سند القبض</label>
                  <input
                    type="text"
                    required
                    value={payReceiptNo}
                    onChange={(e) => setPayReceiptNo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">تاريخ السداد</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">اتفاقية الأتعاب *</label>
                <select
                  required
                  value={payAgreementId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPayAgreementId(nextId);
                    const found = agreements.find((a) => a.id === nextId) || null;
                    setSelectedAgreementForPayment(found);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {agreements.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.agreementNumber} — {ag.clientName} ({ag.currency})
                    </option>
                  ))}
                </select>
                {selectedAgreementForPayment && (
                  <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                    المتبقي من الاتفاقية:{' '}
                    {formatCurrencyAmount(
                      balancesByAgreementId.get(selectedAgreementForPayment.id)?.remainingAmount ?? 0,
                      selectedAgreementForPayment.currency
                    )}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    المبلغ المستلم ({selectedAgreementForPayment?.currency || 'YER'}) *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">طريقة الدفع</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethodType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(PAYMENT_METHOD_LABELS_AR) as PaymentMethodType[]).map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS_AR[m]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">ملاحظات السند</label>
                <textarea
                  rows={2}
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="الدفعة الأولى، رقم الحوالة، أو بيان السداد..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busy ? 'جاري القيد...' : 'اعتماد وقيد سند القبض'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {wordPreviewData && (
        <WordDocumentPreviewEditorModal
          isOpen={true}
          onClose={() => setWordPreviewData(null)}
          initialTitle={wordPreviewData.title}
          initialDocType="بيان أتعاب وكشف حساب مالي"
          initialContent={wordPreviewData.content}
          initialStatus="approved"
          statusLabel="مستند مالي معتمد من المكتب"
          initialHideDraftBanner={true}
          summaryRows={wordPreviewData.summaryRows}
          tableColumns={wordPreviewData.tableColumns}
          tableRows={wordPreviewData.tableRows}
          letterhead={letterhead}
          fileNamePrefix="fee_statement"
        />
      )}
    </div>
  );
};
