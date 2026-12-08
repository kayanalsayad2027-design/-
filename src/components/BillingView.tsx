import React, { useMemo, useState } from 'react';
import {
  Receipt,
  Plus,
  Printer,
  CheckCircle2,
  Download,
  Copy,
  Check,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  buildClientStatementPrintHtml,
  buildInvoicePrintHtml,
  buildInvoiceReminderMessage,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { createInvoice, updateInvoicePayment } from '../services/firmService.ts';
import {
  INVOICE_STATUS_LABELS_AR,
  ROLE_PERMISSIONS,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type InvoiceStatus,
  type LegalCase,
  type LegalInvoice,
} from '../types/legal.ts';

interface BillingViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  invoices: LegalInvoice[];
  onRefresh: () => Promise<void>;
}

export const BillingView: React.FC<BillingViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  invoices,
  onRefresh,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [showForm, setShowForm] = useState(false);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'all'>('all');

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [clientId, setClientId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [currency, setCurrency] = useState<'YER' | 'SAR' | 'USD'>('YER');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));

  const [busy, setBusy] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [copiedInvoiceId, setCopiedInvoiceId] = useState<string | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<LegalInvoice | null>(null);
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [showStatementModal, setShowStatementModal] = useState(false);
  const [statementClientId, setStatementClientId] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => statusFilter === 'all' || inv.status === statusFilter);
  }, [invoices, statusFilter]);

  const totalsByCurrency = useMemo(() => {
    const map: Record<'YER' | 'SAR' | 'USD', { billed: number; collected: number }> = {
      YER: { billed: 0, collected: 0 },
      SAR: { billed: 0, collected: 0 },
      USD: { billed: 0, collected: 0 },
    };
    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue;
      map[inv.currency].billed += inv.amount;
      map[inv.currency].collected += inv.paidAmount;
    }
    return map;
  }, [invoices]);

  const openNewForm = () => {
    setInvoiceNumber(`INV-${new Date().getFullYear()}-${String(invoices.length + 1).padStart(3, '0')}`);
    setClientId(clients.find((c) => c.status === 'active')?.id || '');
    setCaseId('');
    setDescription('');
    setAmount('');
    setPaidAmount('0');
    setCurrency('YER');
    setDueDate(new Date().toISOString().slice(0, 10));
    setError('');
    setShowForm(true);
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientObj = clients.find((c) => c.id === clientId);
    if (!clientObj) {
      setError('يرجى اختيار الموكل.');
      return;
    }
    const amtNum = Number(amount);
    const paidNum = Number(paidAmount || 0);
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setError('يجب أن يكون مبلغ الفاتورة أكبر من صفر.');
      return;
    }
    if (!Number.isFinite(paidNum) || paidNum < 0 || paidNum > amtNum) {
      setError('المبلغ المدفوع يجب أن يكون بين 0 وإجمالي الفاتورة.');
      return;
    }
    const caseObj = cases.find((c) => c.id === caseId);
    const computedStatus: InvoiceStatus =
      paidNum === amtNum ? 'paid' : paidNum > 0 ? 'partial' : 'pending';

    setBusy(true);
    setError('');
    setMsg('');
    try {
      await createInvoice(
        firm.id,
        {
          invoiceNumber: invoiceNumber.trim(),
          clientId: clientObj.id,
          clientName: clientObj.fullName,
          ...(caseObj ? { caseId: caseObj.id, caseTitle: `${caseObj.caseNumber} - ${caseObj.title}` } : {}),
          description: description.trim(),
          amount: amtNum,
          paidAmount: paidNum,
          currency,
          dueDate,
          status: computedStatus,
          createdByUid: currentMember.uid,
        },
        currentMember.email
      );
      setShowForm(false);
      setMsg('تم إصدار فاتورة الأتعاب وحفظها في السجل المالي للمكتب.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إصدار الفاتورة.');
    } finally {
      setBusy(false);
    }
  };

  const openInstallmentPayment = (inv: LegalInvoice) => {
    const remaining = Math.max(0, Number((inv.amount - inv.paidAmount).toFixed(2)));
    setPaymentTarget(inv);
    setInstallmentAmount(String(remaining));
    setError('');
  };

  const handleSubmitInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const remaining = Math.max(0, Number((paymentTarget.amount - paymentTarget.paidAmount).toFixed(2)));
    const payVal = Number(installmentAmount);
    if (!Number.isFinite(payVal) || payVal <= 0 || payVal > remaining + 0.001) {
      setError(`يجب أن تكون قيمة الدفعة أكبر من 0 ولا تتجاوز المتبقي (${remaining.toLocaleString('en-US')}).`);
      return;
    }
    const nextPaid = Math.min(
      paymentTarget.amount,
      Number((paymentTarget.paidAmount + payVal).toFixed(2))
    );
    const nextStatus: InvoiceStatus = nextPaid >= paymentTarget.amount ? 'paid' : 'partial';

    setBusy(true);
    setError('');
    setMsg('');
    try {
      await updateInvoicePayment(
        firm.id,
        paymentTarget.id,
        nextPaid,
        nextStatus,
        currentMember.uid,
        currentMember.email
      );
      setMsg(
        nextStatus === 'paid'
          ? `تم تحصيل الفاتورة ${paymentTarget.invoiceNumber} بالكامل.`
          : `تم تسجيل دفعة (${payVal.toLocaleString('en-US')} ${paymentTarget.currency}) للفاتورة ${paymentTarget.invoiceNumber}.`
      );
      setPaymentTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة السداد.');
    } finally {
      setBusy(false);
    }
  };

  const handlePrintInvoicePdf = (inv: LegalInvoice) => {
    const letterhead = resolveFirmLetterhead(firm);
    const bodyHtml = buildInvoicePrintHtml({ letterhead, invoice: inv });
    printOfficialHtmlDocument(bodyHtml, `فاتورة-${inv.invoiceNumber}`);
  };

  const handleExportInvoiceDocx = async (inv: LegalInvoice) => {
    setExportingKey(`inv_${inv.id}`);
    setError('');
    try {
      const letterhead = resolveFirmLetterhead(firm);
      const remaining = Math.max(0, inv.amount - inv.paidAmount);
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/export/docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: `إشعار أتعاب وسند مالي رقم (${inv.invoiceNumber})`,
          docType: 'فاتورة / سند أتعاب رسمي',
          firmName: letterhead.firmName,
          firmSubtitle: letterhead.subtitle,
          footerNote: letterhead.footerNote,
          stampText: letterhead.stampText,
          logoBase64: letterhead.logoBase64,
          status: inv.status === 'paid' ? 'approved' : 'draft',
          statusLabel: `الحالة المالية: ${INVOICE_STATUS_LABELS_AR[inv.status]}`,
          hideDraftBanner: true,
          summaryRows: [
            { label: 'رقم الفاتورة', value: inv.invoiceNumber },
            { label: 'اسم الموكل', value: inv.clientName },
            { label: 'القضية المرتبطة', value: inv.caseTitle || 'خدمات واستشارات قانونية عامة' },
            { label: 'تاريخ الاستحقاق', value: inv.dueDate },
            { label: 'إجمالي المبلغ', value: `${inv.amount.toLocaleString('en-US')} ${inv.currency}` },
            { label: 'المسدد حتى الآن', value: `${inv.paidAmount.toLocaleString('en-US')} ${inv.currency}` },
            { label: 'المتبقي المستحق', value: `${remaining.toLocaleString('en-US')} ${inv.currency}` },
          ],
          version: 1,
          content: `البيان والتفاصيل:\n${inv.description}\n\nيُرجى تسديد المستحقات قبل أو في تاريخ الاستحقاق المشار إليه أعلاه، وتزويد المكتب بإشعار الحوالة أو استلام سند القبض الرسمي.`,
          citations: [],
        }),
      });
      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'تعذر تصدير الفاتورة بصيغة Word.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `فاتورة-${inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]+/g, '_')}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير الفاتورة بصيغة Word.');
    } finally {
      setExportingKey(null);
    }
  };

  const handleCopyInvoiceReminder = async (inv: LegalInvoice) => {
    if (!navigator.clipboard) return;
    const text = buildInvoiceReminderMessage({
      firmName: resolveFirmLetterhead(firm).firmName,
      invoice: inv,
    });
    await navigator.clipboard.writeText(text);
    setCopiedInvoiceId(inv.id);
    window.setTimeout(() => {
      setCopiedInvoiceId((prev) => (prev === inv.id ? null : prev));
    }, 2500);
  };

  const statementClient = useMemo(() => {
    const cid = statementClientId || clients[0]?.id || '';
    return clients.find((c) => c.id === cid) || null;
  }, [clients, statementClientId]);

  const statementInvoices = useMemo(() => {
    if (!statementClient) return [];
    return invoices.filter((inv) => inv.clientId === statementClient.id);
  }, [invoices, statementClient]);

  const statementCurrencyTotals = useMemo(() => {
    const map: Record<string, { total: number; paid: number; remaining: number }> = {};
    for (const inv of statementInvoices) {
      if (inv.status === 'cancelled') continue;
      if (!map[inv.currency]) map[inv.currency] = { total: 0, paid: 0, remaining: 0 };
      map[inv.currency].total += inv.amount;
      map[inv.currency].paid += inv.paidAmount;
      map[inv.currency].remaining += Math.max(0, inv.amount - inv.paidAmount);
    }
    return map;
  }, [statementInvoices]);

  const handlePrintClientStatementPdf = () => {
    if (!statementClient) return;
    const letterhead = resolveFirmLetterhead(firm);
    const html = buildClientStatementPrintHtml({
      letterhead,
      client: statementClient,
      invoices: statementInvoices,
    });
    printOfficialHtmlDocument(html, `كشف-حساب-${statementClient.fullName}`);
  };

  const handleExportClientStatementDocx = async () => {
    if (!statementClient) return;
    setExportingKey('client_statement');
    setError('');
    try {
      const letterhead = resolveFirmLetterhead(firm);
      const token = await auth.currentUser?.getIdToken();
      const summaryLines = Object.entries(statementCurrencyTotals).map(
        ([cur, v]) =>
          `- ${cur}: الإجمالي ${v.total.toLocaleString('en-US')} | المسدد ${v.paid.toLocaleString('en-US')} | المتبقي ${v.remaining.toLocaleString('en-US')}`
      );
      const invoiceLines = statementInvoices.map((inv, idx) => {
        const rem = Math.max(0, inv.amount - inv.paidAmount);
        return `${idx + 1}. فاتورة (${inv.invoiceNumber}) — ${inv.description} | الاستحقاق: ${inv.dueDate} | الإجمالي: ${inv.amount.toLocaleString('en-US')} ${inv.currency} | المسدد: ${inv.paidAmount.toLocaleString('en-US')} | المتبقي: ${rem.toLocaleString('en-US')} | الحالة: ${INVOICE_STATUS_LABELS_AR[inv.status]}`;
      });
      const resp = await fetch('/api/export/docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: `كشف حساب موكل مفصل — ${statementClient.fullName}`,
          docType: 'كشف حساب مالي رسمي',
          firmName: letterhead.firmName,
          firmSubtitle: letterhead.subtitle,
          footerNote: letterhead.footerNote,
          stampText: letterhead.stampText,
          logoBase64: letterhead.logoBase64,
          status: 'approved',
          statusLabel: `كشف حساب موكل · ${statementClient.clientNumber}`,
          hideDraftBanner: true,
          summaryRows: [
            { label: 'اسم الموكل', value: statementClient.fullName },
            { label: 'رقم الملف', value: statementClient.clientNumber },
            { label: 'الهاتف', value: statementClient.phone || '—' },
            { label: 'العنوان', value: statementClient.address || '—' },
            { label: 'عدد الفواتير', value: String(statementInvoices.length) },
          ],
          version: 1,
          content: `ملخص الأرصدة حسب العملة:\n${summaryLines.join('\n') || 'لا توجد أرصدة.'}\n\nتفاصيل الفواتير والدفعات:\n${invoiceLines.join('\n') || 'لا توجد فواتير مسجلة.'}`,
          citations: [],
        }),
      });
      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'تعذر تصدير كشف الحساب بصيغة Word.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `كشف-حساب-${statementClient.clientNumber.replace(/[^a-zA-Z0-9_-]+/g, '_')}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير كشف الحساب بصيغة Word.');
    } finally {
      setExportingKey(null);
    }
  };

  if (!perms.canManageBillingView) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-600 dark:text-slate-400">
        صلاحية إدارة الفوترة والأتعاب متاحة لمالك المكتب، الشريك، ومسؤول الفوترة فقط.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">الفوترة وأتعاب المحاماة</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            إصدار فواتير الموكلين، متابعة الدفعات والمستحقات، وربط الأتعاب بملفات القضايا
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!statementClientId && clients[0]?.id) setStatementClientId(clients[0].id);
              setShowStatementModal(true);
            }}
            className="px-3.5 py-2 text-xs font-medium border border-amber-700/60 dark:border-amber-600/60 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/70 flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>كشف حساب موكل</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة الجدول</span>
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إصدار فاتورة جديدة</span>
          </button>
        </div>
      </div>

      {/* Totals Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['YER', 'SAR', 'USD'] as const).map((cur) => (
          <div key={cur} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>إجمالي المطالبات ({cur})</span>
              <Receipt className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            </div>
            <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
              {totalsByCurrency[cur].billed.toLocaleString('en-US')} {cur}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              المحصّل: {totalsByCurrency[cur].collected.toLocaleString('en-US')} · المتبقي:{' '}
              {(totalsByCurrency[cur].billed - totalsByCurrency[cur].collected).toLocaleString('en-US')}
            </p>
          </div>
        ))}
      </div>

      {msg && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg no-print">
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg no-print">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreateInvoice}
          className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-4 no-print"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">إصدار فاتورة أتعاب أو مصاريف</h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              إلغاء
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم الفاتورة *</label>
              <input
                type="text"
                required
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الموكل *</label>
              <select
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">اختر الموكل...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.clientNumber})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">القضية (اختياري)</label>
              <select
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">استشارة عامة / بدون قضية</option>
                {cases.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {cs.caseNumber} — {cs.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">المبلغ الإجمالي *</label>
              <input
                type="number"
                required
                min={1}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الدفعة المقدمة</label>
              <input
                type="number"
                min={0}
                step="any"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">العملة *</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'YER' | 'SAR' | 'USD')}
                  className="w-full px-2 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="YER">ريال يمني (YER)</option>
                  <option value="SAR">ريال سعودي (SAR)</option>
                  <option value="USD">دولار (USD)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الاستحقاق *</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">بيان الأتعاب *</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="مثال: أتعاب الترافع أمام المحكمة الابتدائية — الدفعة الأولى"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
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
              {busy ? 'جارٍ الإصدار...' : 'حفظ الفاتورة'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit no-print">
        {(['all', 'pending', 'partial', 'paid', 'cancelled'] as const).map((st) => (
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
            {st === 'all' ? 'الكل' : INVOICE_STATUS_LABELS_AR[st]}
          </button>
        ))}
      </div>

      {/* Invoices Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredInvoices.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد فواتير أتعاب مسجلة في هذا التصنيف.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">رقم الفاتورة</th>
                  <th className="py-3 px-4">الموكل والقضية</th>
                  <th className="py-3 px-4">البيان</th>
                  <th className="py-3 px-4">الإجمالي</th>
                  <th className="py-3 px-4">المدفوع</th>
                  <th className="py-3 px-4">الاستحقاق</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4 no-print">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono-num text-slate-700 dark:text-slate-300">{inv.invoiceNumber}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{inv.clientName}</p>
                      {inv.caseTitle && (
                        <p className="text-slate-500 dark:text-slate-400 truncate max-w-[200px]">{inv.caseTitle}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 max-w-[240px]">{inv.description}</td>
                    <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {inv.amount.toLocaleString('en-US')} {inv.currency}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-700 dark:text-slate-300">
                      {inv.paidAmount.toLocaleString('en-US')} {inv.currency}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-400">{inv.dueDate}</td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          inv.status === 'paid'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : inv.status === 'cancelled'
                            ? 'text-slate-400 dark:text-slate-500'
                            : 'text-amber-800 dark:text-amber-400 font-medium'
                        }
                      >
                        {INVOICE_STATUS_LABELS_AR[inv.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 no-print">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {inv.status !== 'paid' && inv.status !== 'cancelled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openInstallmentPayment(inv)}
                              className="px-2 py-1 text-[11px] border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-1 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>تحصيل دفعة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyInvoiceReminder(inv)}
                              className="px-2 py-1 text-[11px] border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 rounded hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-1 whitespace-nowrap"
                              title="نسخ رسالة تذكير موجهة للموكل"
                            >
                              {copiedInvoiceId === inv.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600" />
                                  <span>نُسخ</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>تذكير</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrintInvoicePdf(inv)}
                          className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
                          title="طباعة إشعار أتعاب / سند رسمي PDF"
                        >
                          <Printer className="w-3 h-3" />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          disabled={exportingKey === `inv_${inv.id}`}
                          onClick={() => handleExportInvoiceDocx(inv)}
                          className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap disabled:opacity-60"
                          title="تصدير الفاتورة إلى Word"
                        >
                          <Download className="w-3 h-3" />
                          <span>Word</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Partial Installment Payment Modal */}
      {paymentTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSubmitInstallment}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تسجيل دفعة / تحصيل فاتورة ({paymentTarget.invoiceNumber})
              </h3>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg">
              <p>الموكل: <strong className="text-slate-900 dark:text-slate-100">{paymentTarget.clientName}</strong></p>
              <p className="font-mono-num">
                الإجمالي: {paymentTarget.amount.toLocaleString('en-US')} {paymentTarget.currency} ·
                المسدد سابقاً: {paymentTarget.paidAmount.toLocaleString('en-US')} ·
                المتبقي:{' '}
                <strong className="text-amber-800 dark:text-amber-400">
                  {Math.max(0, paymentTarget.amount - paymentTarget.paidAmount).toLocaleString('en-US')} {paymentTarget.currency}
                </strong>
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  قيمة الدفعة الحالية ({paymentTarget.currency}) *
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setInstallmentAmount(
                      String(Math.max(0, Number((paymentTarget.amount - paymentTarget.paidAmount).toFixed(2))))
                    )
                  }
                  className="text-[11px] text-amber-800 dark:text-amber-400 hover:underline"
                >
                  تعبئة كامل المتبقي
                </button>
              </div>
              <input
                type="number"
                required
                min={0.01}
                step="any"
                max={Math.max(0, Number((paymentTarget.amount - paymentTarget.paidAmount).toFixed(2)))}
                value={installmentAmount}
                onChange={(e) => setInstallmentAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-60"
              >
                {busy ? 'جارٍ التسجيل...' : 'تأكيد تسجيل الدفعة'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detailed Client Financial Statement Modal */}
      {showStatementModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                كشف حساب موكل مفصل وتصدير رسمي
              </h3>
              <button
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اختر الموكل:
                </label>
                <select
                  value={statementClient?.id || ''}
                  onChange={(e) => setStatementClientId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.clientNumber})
                    </option>
                  ))}
                </select>
              </div>
              {statementClient && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintClientStatementPdf}
                    className="px-3 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF رسمي بالترويسة</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingKey === 'client_statement'}
                    onClick={handleExportClientStatementDocx}
                    className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingKey === 'client_statement' ? 'جارٍ التصدير...' : 'تصدير Word'}</span>
                  </button>
                </div>
              )}
            </div>

            {statementClient && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {Object.keys(statementCurrencyTotals).length === 0 ? (
                    <div className="sm:col-span-3 p-3 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 rounded-lg text-center">
                      لا توجد مطالبات مالية نشطة مسجلة لهذا الموكل.
                    </div>
                  ) : (
                    Object.entries(statementCurrencyTotals).map(([cur, val]) => (
                      <div
                        key={cur}
                        className="p-3 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50/70 dark:bg-slate-800/50 text-xs space-y-1"
                      >
                        <p className="font-bold text-slate-900 dark:text-slate-100">ملخص ({cur})</p>
                        <p className="font-mono-num text-slate-600 dark:text-slate-300">
                          الإجمالي: {val.total.toLocaleString('en-US')}
                        </p>
                        <p className="font-mono-num text-emerald-700 dark:text-emerald-400">
                          المسدد: {val.paid.toLocaleString('en-US')}
                        </p>
                        <p className="font-mono-num font-bold text-amber-800 dark:text-amber-400">
                          المتبقي: {val.remaining.toLocaleString('en-US')}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-2 px-3">رقم الفاتورة</th>
                        <th className="py-2 px-3">البيان</th>
                        <th className="py-2 px-3">الاستحقاق</th>
                        <th className="py-2 px-3">الإجمالي</th>
                        <th className="py-2 px-3">المسدد</th>
                        <th className="py-2 px-3">المتبقي</th>
                        <th className="py-2 px-3">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statementInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-4 text-center text-slate-500">
                            لا توجد فواتير مسجلة لهذا الموكل.
                          </td>
                        </tr>
                      ) : (
                        statementInvoices.map((inv) => {
                          const rem = Math.max(0, inv.amount - inv.paidAmount);
                          return (
                            <tr key={inv.id} className="border-b border-slate-100 dark:border-slate-800">
                              <td className="py-2 px-3 font-mono-num">{inv.invoiceNumber}</td>
                              <td className="py-2 px-3">{inv.description}</td>
                              <td className="py-2 px-3 font-mono-num">{inv.dueDate}</td>
                              <td className="py-2 px-3 font-mono-num">
                                {inv.amount.toLocaleString('en-US')} {inv.currency}
                              </td>
                              <td className="py-2 px-3 font-mono-num text-emerald-700 dark:text-emerald-400">
                                {inv.paidAmount.toLocaleString('en-US')} {inv.currency}
                              </td>
                              <td className="py-2 px-3 font-mono-num text-amber-800 dark:text-amber-400">
                                {rem.toLocaleString('en-US')} {inv.currency}
                              </td>
                              <td className="py-2 px-3">{INVOICE_STATUS_LABELS_AR[inv.status]}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
