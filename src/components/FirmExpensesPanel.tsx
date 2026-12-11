import React, { useMemo, useState } from 'react';
import { DollarSign, Plus, Trash2, Receipt, FileText, Printer, Search } from 'lucide-react';
import {
  buildDocumentA4BodyHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import type { Firm, FirmExpense, FirmMember, LegalCase } from '../types/legal.ts';

const EXPENSES_STORAGE_KEY = 'yla_firm_expenses_v1';

export function loadFirmExpenses(firmId: string): FirmExpense[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${EXPENSES_STORAGE_KEY}_${firmId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [
    {
      id: 'exp_1',
      title: 'رسوم قيد دعوى ورسوم إعلان',
      category: 'court_fee',
      amount: 15000,
      currency: 'YER',
      paidBy: 'المحامي المسؤول',
      date: '2026-11-20',
      createdByUid: 'system',
    },
    {
      id: 'exp_2',
      title: 'أتعاب الخبير الهندسي المنتدب',
      category: 'expert_fee',
      amount: 50000,
      currency: 'YER',
      paidBy: 'الموكل',
      date: '2026-12-02',
      notes: 'مسلمة بخاتم الخبير',
      createdByUid: 'system',
    },
  ];
}

export function saveFirmExpenses(expenses: FirmExpense[], firmId: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${EXPENSES_STORAGE_KEY}_${firmId}`, JSON.stringify(expenses));
  } catch {
    // ignore
  }
}

interface FirmExpensesPanelProps {
  firmId: string;
  firm?: Firm;
  currentMember: FirmMember;
  cases: LegalCase[];
}

const CATEGORY_LABELS_AR: Record<FirmExpense['category'], string> = {
  court_fee: 'رسوم محاكم ومصاريف إيداع',
  expert_fee: 'أتعاب خبراء ومعاينة',
  travel: 'سفر وانتقال ومأموريات',
  translation: 'ترجمة وتوثيق رسمي',
  misc: 'مصاريف إدارية أخرى',
};

export const FirmExpensesPanel: React.FC<FirmExpensesPanelProps> = ({
  firmId,
  firm,
  currentMember,
  cases,
}) => {
  const [expenses, setExpenses] = useState<FirmExpense[]>(() => loadFirmExpenses(firmId));
  const [showAddModal, setShowAddModal] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showA4Modal, setShowA4Modal] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<FirmExpense['category']>('court_fee');
  const [newAmount, setNewAmount] = useState(10000);
  const [newCurrency, setNewCurrency] = useState<'YER' | 'USD'>('YER');
  const [newPaidBy, setNewPaidBy] = useState('المكتب');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newCaseId, setNewCaseId] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const filteredExpenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return expenses.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.caseNumber || '').toLowerCase().includes(q) ||
        item.paidBy.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, expenses, searchTerm]);

  const totalYER = useMemo(
    () => filteredExpenses.filter((e) => e.currency === 'YER').reduce((acc, e) => acc + e.amount, 0),
    [filteredExpenses]
  );
  const totalUSD = useMemo(
    () => filteredExpenses.filter((e) => e.currency === 'USD').reduce((acc, e) => acc + e.amount, 0),
    [filteredExpenses]
  );

  const reportDoc = useMemo(() => {
    const summaryRows = [
      { label: 'عدد القيود الظاهرة', value: `${filteredExpenses.length} بند مصروفات` },
      { label: 'الإجمالي بالريال اليمني', value: `${totalYER.toLocaleString()} ريال` },
      { label: 'الإجمالي بالدولار الأمريكي', value: `${totalUSD.toLocaleString()} دولار` },
      { label: 'معد الكشف', value: currentMember.displayName || 'مسؤول المكتب' },
    ];
    const tableColumns = ['التاريخ', 'البيان', 'التصنيف', 'القضية', 'المبلغ', 'الدافع', 'ملاحظات'];
    const tableRows = filteredExpenses.map((e) => [
      e.date,
      e.title,
      CATEGORY_LABELS_AR[e.category],
      e.caseNumber ? `قضية ${e.caseNumber}` : 'عام',
      `${e.amount.toLocaleString()} ${e.currency}`,
      e.paidBy,
      e.notes || '—',
    ]);
    const content = [
      `كشف المصاريف والرسوم القضائية الصادر عن ${letterhead.firmName}.`,
      `يشمل البيان كافة الرسوم القضائية وأتعاب الخبراء ومصاريف الانتقال والتوثيق المسجلة ضمن الفترة المحددة.`,
    ].join('\n');

    return {
      title: 'كشف المصاريف والرسوم القضائية للمكتب',
      docType: 'كشف مصاريف قضائية',
      content,
      summaryRows,
      tableColumns,
      tableRows,
    };
  }, [currentMember.displayName, filteredExpenses, letterhead.firmName, totalUSD, totalYER]);

  const handlePrintExpenses = () => {
    const html = buildDocumentA4BodyHtml({
      letterhead,
      docType: reportDoc.docType,
      title: reportDoc.title,
      status: 'approved',
      summaryRows: reportDoc.summaryRows,
      tableColumns: reportDoc.tableColumns,
      tableRows: reportDoc.tableRows,
      content: reportDoc.content,
      showLetterhead: true,
    });
    printOfficialHtmlDocument(html, `${reportDoc.title} - ${letterhead.firmName}`);
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || newAmount <= 0) return;

    const matchedCase = cases.find((c) => c.id === newCaseId);
    const item: FirmExpense = {
      id: `exp_${Date.now()}`,
      title: newTitle.trim(),
      category: newCategory,
      amount: Number(newAmount),
      currency: newCurrency,
      paidBy: newPaidBy.trim(),
      date: newDate,
      ...(newCaseId ? { caseId: newCaseId, caseNumber: matchedCase?.caseNumber } : {}),
      ...(newNotes.trim() ? { notes: newNotes.trim() } : {}),
      createdByUid: currentMember.uid,
    };

    const next = [item, ...expenses];
    setExpenses(next);
    saveFirmExpenses(next, firmId);
    setShowAddModal(false);
    setNewTitle('');
    setNewAmount(10000);
    setNewNotes('');
  };

  const handleDelete = (id: string) => {
    const next = expenses.filter((e) => e.id !== id);
    setExpenses(next);
    saveFirmExpenses(next, firmId);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-amber-800 dark:text-amber-400" />
            <span>نظام المصاريف والرسوم القضائية للمكتب والقضايا</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            تسجيل ومتابعة رسوم المحاكم، أتعاب الخبراء، ومصاريف الانتقال والمأموريات لكل قضية
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowA4Modal(true)}
            disabled={filteredExpenses.length === 0}
            className="px-3.5 py-2 text-xs font-semibold bg-amber-800 hover:bg-amber-900 text-white rounded-xl flex items-center gap-2 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>معاينة A4 (Word / PDF)</span>
          </button>
          <button
            type="button"
            onClick={handlePrintExpenses}
            disabled={filteredExpenses.length === 0}
            className="px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة الكشف الرسمي</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 dark:bg-amber-700 text-white rounded-xl hover:bg-slate-800 flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل مصروف أو رسوم جديدة</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إجمالي المصاريف بالريال اليمني (YER)</span>
            <DollarSign className="w-4 h-4 text-amber-800" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {totalYER.toLocaleString()} <span className="text-xs font-normal">ريال</span>
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إجمالي المصاريف بالدولار (USD)</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {totalUSD.toLocaleString()} <span className="text-xs font-normal">دولار</span>
          </p>
        </div>
      </div>

      {/* Search and Category Filter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="بحث بالبيان، رقم القضية، أو جهة الدفع..."
            className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="all">جميع التصنيفات</option>
          {Object.entries(CATEGORY_LABELS_AR).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {showAddModal && (
        <form
          onSubmit={handleAddExpense}
          className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">تسجيل مصروف جديد أو رسوم قضائية</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="بيان المصروف (مثال: رسوم طعن، انتقال) *"
              className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as FirmExpense['category'])}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {Object.entries(CATEGORY_LABELS_AR).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select
              value={newCaseId}
              onChange={(e) => setNewCaseId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">غير مرتبط بقضية محددة (مصروف عام)</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>قضية {c.caseNumber}: {c.title}</option>
              ))}
            </select>
            <input
              type="number"
              required
              min={1}
              value={newAmount}
              onChange={(e) => setNewAmount(Number(e.target.value))}
              placeholder="المبلغ *"
              className="px-3 py-2 text-xs font-mono-num bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <select
              value={newCurrency}
              onChange={(e) => setNewCurrency(e.target.value as 'YER' | 'USD')}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="YER">ريال يمني (YER)</option>
              <option value="USD">دولار أمريكي (USD)</option>
            </select>
            <input
              type="text"
              required
              value={newPaidBy}
              onChange={(e) => setNewPaidBy(e.target.value)}
              placeholder="مدفوع بواسطة (المكتب، الموكل) *"
              className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <input
            type="date"
            required
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono-num bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <textarea
            rows={2}
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="ملاحظات أو رقم الإيصال..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="px-4 py-2 text-xs text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-100"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800"
            >
              حفظ المصروف
            </button>
          </div>
        </form>
      )}

      {/* Expenses Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 font-bold text-xs text-slate-900 dark:text-slate-100">
          سجل المصاريف والرسوم المسجلة ({filteredExpenses.length})
        </div>
        {filteredExpenses.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">لا توجد مصاريف أو رسوم مطابقة للعرض.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">البيان</th>
                  <th className="p-3">التصنيف</th>
                  <th className="p-3">رقم القضية المرتبطة</th>
                  <th className="p-3">المبلغ</th>
                  <th className="p-3">الدافع</th>
                  <th className="p-3 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredExpenses.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="p-3 font-mono-num">{e.date}</td>
                    <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">{e.title}</td>
                    <td className="p-3">{CATEGORY_LABELS_AR[e.category]}</td>
                    <td className="p-3 font-mono-num">{e.caseNumber ? `قضية ${e.caseNumber}` : '—'}</td>
                    <td className="p-3 font-mono-num font-bold text-amber-800 dark:text-amber-400">
                      {e.amount.toLocaleString()} {e.currency === 'YER' ? 'ريال' : 'دولار'}
                    </td>
                    <td className="p-3">{e.paidBy}</td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleDelete(e.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                        title="حذف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <WordDocumentPreviewEditorModal
        isOpen={showA4Modal}
        onClose={() => setShowA4Modal(false)}
        initialTitle={reportDoc.title}
        initialDocType={reportDoc.docType}
        initialContent={reportDoc.content}
        initialStatus="approved"
        initialHideDraftBanner
        summaryRows={reportDoc.summaryRows}
        tableColumns={reportDoc.tableColumns}
        tableRows={reportDoc.tableRows}
        letterhead={letterhead}
        fileNamePrefix="firm-expenses-ledger"
      />
    </div>
  );
};
