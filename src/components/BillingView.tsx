import React, { useMemo, useState } from 'react';
import { Receipt, Plus, Printer, CheckCircle2 } from 'lucide-react';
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

  const handleMarkPaid = async (inv: LegalInvoice) => {
    setError('');
    try {
      await updateInvoicePayment(
        firm.id,
        inv.id,
        inv.amount,
        'paid',
        currentMember.uid,
        currentMember.email
      );
      setMsg(`تم تسجيل سداد الفاتورة ${inv.invoiceNumber} بالكامل.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة السداد.');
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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة الكشف</span>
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
                      {inv.status !== 'paid' && inv.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(inv)}
                          className="px-2.5 py-1 text-xs border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-1 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>تسجيل السداد</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
