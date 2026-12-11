import React, { useMemo, useState } from 'react';
import { Calculator, Printer, Trash2, FileText } from 'lucide-react';
import {
  buildDocumentA4BodyHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import type { ClientRecord, CourtFeeItem, Firm, LegalCase } from '../types/legal.ts';

interface Props {
  clients: ClientRecord[];
  cases: LegalCase[];
  firmId?: string;
  firm?: Firm;
}

const CLAIM_TYPE_LABELS: Record<CourtFeeItem['claimType'], string> = {
  civil_commercial: 'دعوى مدنية / تجارية',
  labor: 'منازعة عمالية (مخفضة)',
  real_estate: 'دعوى عقارية / إيجارات',
  execution: 'إجراءات تنفيذ الأحكام السندية',
  summary: 'قضية مستعجلة / أمر استصدار',
};

export const CourtFeesCalculatorView: React.FC<Props> = ({ clients, cases, firmId, firm }) => {
  const storageKey = `yla_court_fees_${firmId || firm?.id || 'global'}`;
  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const [items, setItems] = useState<CourtFeeItem[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'cf-1',
        claimType: 'civil_commercial',
        claimAmount: 5000000,
        currency: 'YER',
        baseFee: 150000,
        expertDeposit: 50000,
        stampAndStationery: 10000,
        totalFee: 210000,
        calculatedAt: new Date().toISOString(),
        notes: 'دعوى مطالبة مالية تجارية أمام المحكمة الابتدائية التجارية',
      },
    ];
  });

  const [claimType, setClaimType] = useState<CourtFeeItem['claimType']>('civil_commercial');
  const [claimAmount, setClaimAmount] = useState<number>(2000000);
  const [currency, setCurrency] = useState<'YER' | 'USD'>('YER');
  const [includeExpert, setIncludeExpert] = useState(true);
  const [notes, setNotes] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [showA4Modal, setShowA4Modal] = useState(false);

  const calculateFees = () => {
    let base = 0;
    const amount = Math.max(0, Number(claimAmount) || 0);

    if (claimType === 'labor') {
      base = Math.max(5000, amount * 0.01);
    } else if (claimType === 'summary') {
      base = 15000;
    } else if (claimType === 'execution') {
      base = Math.max(20000, amount * 0.015);
    } else {
      if (amount <= 1000000) {
        base = amount * 0.03;
      } else {
        base = 30000 + (amount - 1000000) * 0.02;
      }
    }

    const expert = includeExpert ? (currency === 'YER' ? 50000 : 200) : 0;
    const stamps = currency === 'YER' ? 15000 : 50;
    const total = Math.round(base + expert + stamps);

    const matchedCase = cases.find((c) => c.id === selectedCaseId);
    const matchedClient =
      clients.find((c) => c.id === selectedClientId) ||
      (matchedCase ? clients.find((c) => c.id === matchedCase.clientId) : undefined);

    const autoNotesParts: string[] = [];
    if (matchedCase) autoNotesParts.push(`قضية ${matchedCase.caseNumber}: ${matchedCase.title}`);
    if (matchedClient) autoNotesParts.push(`الموكل: ${matchedClient.fullName}`);

    const newItem: CourtFeeItem = {
      id: 'cf-' + Date.now(),
      claimType,
      claimAmount: amount,
      currency,
      baseFee: Math.round(base),
      expertDeposit: includeExpert ? expert : undefined,
      stampAndStationery: stamps,
      totalFee: total,
      calculatedAt: new Date().toISOString(),
      notes: notes.trim() || (autoNotesParts.length > 0 ? autoNotesParts.join(' · ') : 'حساب رسوم قضائية اعتيادي'),
    };

    const next = [newItem, ...items];
    setItems(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
    setNotes('');
  };

  const removeItem = (id: string) => {
    const next = items.filter((i) => i.id !== id);
    setItems(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };

  const totals = useMemo(() => {
    const yer = items.filter((i) => i.currency === 'YER').reduce((sum, i) => sum + i.totalFee, 0);
    const usd = items.filter((i) => i.currency === 'USD').reduce((sum, i) => sum + i.totalFee, 0);
    return { yer, usd };
  }, [items]);

  const statementDoc = useMemo(() => {
    const summaryRows = [
      { label: 'عدد التقديرات المحفوظة', value: `${items.length} بيان رسوم` },
      { label: 'الإجمالي بالريال اليمني', value: `${totals.yer.toLocaleString()} ريال يمني` },
      { label: 'الإجمالي بالدولار الأمريكي', value: `${totals.usd.toLocaleString()} دولار` },
      { label: 'تاريخ إصدار البيان', value: new Date().toISOString().slice(0, 10) },
    ];
    const tableColumns = [
      'التاريخ',
      'نوع الدعوى',
      'قيمة المطالبة',
      'الرسم الأساسي',
      'أمانة الخبير',
      'الدمغات',
      'الإجمالي المستحق',
      'المرجع والملاحظات',
    ];
    const tableRows = items.map((item) => [
      item.calculatedAt.slice(0, 10),
      CLAIM_TYPE_LABELS[item.claimType] || item.claimType,
      `${item.claimAmount.toLocaleString()} ${item.currency}`,
      item.baseFee.toLocaleString(),
      item.expertDeposit ? item.expertDeposit.toLocaleString() : '—',
      item.stampAndStationery.toLocaleString(),
      `${item.totalFee.toLocaleString()} ${item.currency}`,
      item.notes || '—',
    ]);
    const content = [
      `بيان تقديري رسمي لرسوم المحاكم وأمانات الخبراء والدمغات القانونية صادر عن ${letterhead.firmName}.`,
      `يتضمن هذا الكشف (${items.length}) معاملة تقديرية وفق نسب الرسوم القضائية المعتمدة في الجمهورية اليمنية.`,
      items[0]
        ? `أحدث تقدير: ${CLAIM_TYPE_LABELS[items[0].claimType]} بمطالبة (${items[0].claimAmount.toLocaleString()} ${items[0].currency}) بإجمالي رسوم (${items[0].totalFee.toLocaleString()} ${items[0].currency}).`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      title: 'كشف تقدير الرسوم القضائية وأمانات الخبراء',
      docType: 'بيان رسوم قضائية',
      content,
      summaryRows,
      tableColumns,
      tableRows,
    };
  }, [items, letterhead.firmName, totals.usd, totals.yer]);

  const handlePrint = () => {
    const html = buildDocumentA4BodyHtml({
      letterhead,
      docType: statementDoc.docType,
      title: statementDoc.title,
      status: 'approved',
      summaryRows: statementDoc.summaryRows,
      tableColumns: statementDoc.tableColumns,
      tableRows: statementDoc.tableRows,
      content: statementDoc.content,
      showLetterhead: true,
    });
    printOfficialHtmlDocument(html, `${statementDoc.title} - ${letterhead.firmName}`);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
              <Calculator className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">حاسبة الرسوم القضائية والمصروفات</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">حساب دقيق لرسوم المحاكم اليمنية، أمانات الخبراء، والدمغات الرسمية بناءً على قيمة المطالبة</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowA4Modal(true)}
            disabled={items.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-800 hover:bg-amber-900 text-white text-xs font-medium rounded-xl transition-colors disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>معاينة A4 (Word / PDF)</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={items.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-xl transition-colors disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة البيان الرسمي</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="font-bold text-slate-900 dark:text-white text-base border-b border-slate-100 dark:border-slate-800 pb-3">
            معادلة احتساب جديدة
          </h3>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">نوع الدعوى / الطلب</label>
            <select
              value={claimType}
              onChange={(e) => setClaimType(e.target.value as CourtFeeItem['claimType'])}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="civil_commercial">دعوى مدنية / تجارية</option>
              <option value="labor">منازعة عمالية (مخفضة)</option>
              <option value="real_estate">دعوى عقارية / إيجارات</option>
              <option value="execution">إجراءات تنفيذ الأحكام السندية</option>
              <option value="summary">قضية مستعجلة / أمر استصدار</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">قيمة المطالبة المالية</label>
            <div className="flex gap-2">
              <input
                type="number"
                value={claimAmount}
                onChange={(e) => setClaimAmount(Number(e.target.value))}
                className="flex-1 px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                min="0"
                step="10000"
              />
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'YER' | 'USD')}
                className="w-24 px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none"
              >
                <option value="YER">ريال يمني</option>
                <option value="USD">دولار</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">الموكل (اختياري)</label>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none"
            >
              <option value="">-- بدون تحديد موكل --</option>
              {clients.map((cl) => (
                <option key={cl.id} value={cl.id}>
                  {cl.fullName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">ربط بقضية (اختياري)</label>
            <select
              value={selectedCaseId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none"
            >
              <option value="">-- بدون ربط بقضية --</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.caseNumber} - {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <input
              type="checkbox"
              id="includeExpert"
              checked={includeExpert}
              onChange={(e) => setIncludeExpert(e.target.checked)}
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
            <label htmlFor="includeExpert" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              إضافة أمانة خبير قضائي تقديرية
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">ملاحظات ومرجع إضافي</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: رسوم الطعن الابتدائي..."
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={calculateFees}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 text-sm"
          >
            <Calculator className="w-4 h-4" />
            <span>احسب إجمالي الرسوم الآن</span>
          </button>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <h3 className="font-bold text-slate-900 dark:text-white text-base">سجل الحسابات المحفوظة ({items.length})</h3>
          <div className="space-y-3">
            {items.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-slate-400">
                لا توجد حسابات مسجلة بعد. استخدم اللوحة الجانبية لاحتساب رسوم جديدة.
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 font-bold rounded-lg text-xs">
                        {CLAIM_TYPE_LABELS[item.claimType] || item.claimType}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {new Date(item.calculatedAt).toLocaleDateString('ar-YE')}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      قيمة المطالبة: {item.claimAmount.toLocaleString()} {item.currency === 'YER' ? 'ريال يمني' : 'دولار'}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      الرسوم الأساسية: {item.baseFee.toLocaleString()} | أمانة الخبير: {item.expertDeposit ? item.expertDeposit.toLocaleString() : 'لا يوجد'} | الدمغات: {item.stampAndStationery.toLocaleString()}
                    </p>
                    {item.notes && <p className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">{item.notes}</p>}
                  </div>

                  <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 dark:border-slate-800">
                    <div className="text-right">
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">إجمالي الرسوم المستحقة</span>
                      <span className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                        {item.totalFee.toLocaleString()} {item.currency === 'YER' ? 'ر.ي' : '$'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition-colors"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <WordDocumentPreviewEditorModal
        isOpen={showA4Modal}
        onClose={() => setShowA4Modal(false)}
        initialTitle={statementDoc.title}
        initialDocType={statementDoc.docType}
        initialContent={statementDoc.content}
        initialStatus="approved"
        initialHideDraftBanner
        summaryRows={statementDoc.summaryRows}
        tableColumns={statementDoc.tableColumns}
        tableRows={statementDoc.tableRows}
        letterhead={letterhead}
        fileNamePrefix="court-fees-statement"
      />
    </div>
  );
};
