import React, { useMemo, useState } from 'react';
import {
  FolderKanban,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Printer,
  FileText,
  X,
} from 'lucide-react';
import type { CaseDocument, Firm, LegalCase } from '../types/legal.ts';
import {
  EVIDENTIARY_PURPOSE_PRESETS,
  EXHIBIT_NATURES,
  buildEvidenceBundlePrintHtml,
  buildEvidenceBundleWordData,
  createInitialBundleEntries,
  type EvidenceBundleEntry,
  type ExhibitNature,
} from '../lib/evidenceBundle.ts';
import { printOfficialHtmlDocument, resolveFirmLetterhead } from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';

interface EvidenceBundleModalProps {
  isOpen: boolean;
  onClose: () => void;
  firm?: Firm | null;
  legalCase: LegalCase;
  documents: CaseDocument[];
}

export const EvidenceBundleModal: React.FC<EvidenceBundleModalProps> = ({
  isOpen,
  onClose,
  firm,
  legalCase,
  documents,
}) => {
  const [bundleTitle, setBundleTitle] = useState(
    `حافظة مستندات مقدمة في القضية رقم ${legalCase.caseNumber}`
  );
  const [submittingPartyRole, setSubmittingPartyRole] = useState('المدعي / المدعى عليه');
  const [entries, setEntries] = useState<EvidenceBundleEntry[]>(() =>
    createInitialBundleEntries(documents)
  );
  const [newManualTitle, setNewManualTitle] = useState('');
  const [showWordModal, setShowWordModal] = useState(false);

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  if (!isOpen) return null;

  const moveEntry = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= entries.length) return;
    setEntries((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const updateEntry = (id: string, patch: Partial<EvidenceBundleEntry>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeEntry = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const addManualEntry = () => {
    const title = newManualTitle.trim();
    if (!title) return;
    setEntries((prev) => [
      ...prev,
      {
        id: `manual_${Date.now()}`,
        title,
        nature: 'أصل',
        docDate: '',
        evidentiaryPurpose: EVIDENTIARY_PURPOSE_PRESETS[0],
      },
    ]);
    setNewManualTitle('');
  };

  const includeCaseDoc = (docItem: CaseDocument) => {
    if (entries.some((e) => e.sourceDocId === docItem.id)) return;
    setEntries((prev) => [
      ...prev,
      {
        id: `ex_${docItem.id}`,
        title: docItem.title || docItem.fileName,
        nature: 'صورة ضوئية',
        docDate: '',
        evidentiaryPurpose: `إثبات وقائع ${docItem.category || 'الدعوى'}`,
        sourceDocId: docItem.id,
      },
    ]);
  };

  const handlePrintPdf = () => {
    const html = buildEvidenceBundlePrintHtml({
      firm,
      legalCase,
      entries,
      bundleTitle,
      submittingPartyRole,
    });
    printOfficialHtmlDocument(html, `حافظة مستندات - ${legalCase.caseNumber}`);
  };

  const wordData = buildEvidenceBundleWordData({
    legalCase,
    entries,
    bundleTitle,
    submittingPartyRole,
  });

  const unlinkedDocs = documents.filter(
    (d) => !entries.some((e) => e.sourceDocId === d.id)
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-300">
              <FolderKanban className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                منشئ حافظة المستندات المفهرسة تلقائياً
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                القضية رقم {legalCase.caseNumber} · {legalCase.court}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">عنوان الحافظة</label>
              <input
                type="text"
                value={bundleTitle}
                onChange={(e) => setBundleTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">صفة مقدم الحافظة</label>
              <input
                type="text"
                value={submittingPartyRole}
                onChange={(e) => setSubmittingPartyRole(e.target.value)}
                placeholder="المدعي / المدعى عليه / المستأنف"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Add Manual or Re-include case doc */}
          <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <input
              type="text"
              value={newManualTitle}
              onChange={(e) => setNewManualTitle(e.target.value)}
              placeholder="إضافة مستند يدوي للحافظة (مثال: عقد بيع مؤرخ ...)"
              className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={addManualEntry}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-bold hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة للبند
            </button>

            {unlinkedDocs.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  const found = documents.find((d) => d.id === e.target.value);
                  if (found) includeCaseDoc(found);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                <option value="">+ استعادة مستند من ملف القضية ({unlinkedDocs.length})</option>
                {unlinkedDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || d.fileName}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Entries list */}
          {entries.length === 0 ? (
            <div className="text-center py-10 text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
              لا توجد مستندات مدرجة في الحافظة حالياً. أضف مستنداً يدوياً أو ارفع مستندات في تبويب المستندات.
            </div>
          ) : (
            <div className="space-y-2.5">
              {entries.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-mono-num font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={entry.title}
                        onChange={(e) => updateEntry(entry.id, { title: e.target.value })}
                        className="font-bold text-slate-900 dark:text-slate-100 bg-transparent border-b border-slate-200 dark:border-slate-700 focus:border-amber-500 outline-none min-w-[240px]"
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveEntry(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30"
                        title="تحريك للأعلى"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveEntry(idx, 1)}
                        disabled={idx === entries.length - 1}
                        className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30"
                        title="تحريك للأسفل"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeEntry(entry.id)}
                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                        title="إزالة من الحافظة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">صفة المستند</label>
                      <select
                        value={entry.nature}
                        onChange={(e) =>
                          updateEntry(entry.id, { nature: e.target.value as ExhibitNature })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                      >
                        {EXHIBIT_NATURES.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">تاريخ المستند (اختياري)</label>
                      <input
                        type="text"
                        value={entry.docDate}
                        onChange={(e) => updateEntry(entry.id, { docDate: e.target.value })}
                        placeholder="مثال: 2025-04-12"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">وجه الاستدلال القانوني</label>
                      <input
                        type="text"
                        list={`presets-${entry.id}`}
                        value={entry.evidentiaryPurpose}
                        onChange={(e) =>
                          updateEntry(entry.id, { evidentiaryPurpose: e.target.value })
                        }
                        placeholder="ما يثبته هذا المستند أمام المحكمة..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                      />
                      <datalist id={`presets-${entry.id}`}>
                        {EVIDENTIARY_PURPOSE_PRESETS.map((p) => (
                          <option key={p} value={p} />
                        ))}
                      </datalist>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            إجمالي البنود المفهرسة: {entries.length}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              إغلاق
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-40"
            >
              <Printer className="w-4 h-4" />
              طباعة PDF على ترويسة المكتب
            </button>
            <button
              type="button"
              onClick={() => setShowWordModal(true)}
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-40"
            >
              <FileText className="w-4 h-4" />
              معاينة وتحرير Word
            </button>
          </div>
        </div>
      </div>

      <WordDocumentPreviewEditorModal
        isOpen={showWordModal}
        onClose={() => setShowWordModal(false)}
        initialTitle={wordData.title}
        initialDocType="حافظة مستندات قضائية"
        initialContent={wordData.content}
        initialStatus="approved"
        statusLabel={`حافظة مستندات · قضية رقم ${legalCase.caseNumber}`}
        initialHideDraftBanner={true}
        summaryRows={wordData.summaryRows}
        tableColumns={wordData.tableColumns}
        tableRows={wordData.tableRows}
        letterhead={letterhead}
        fileNamePrefix={`evidence_bundle_${legalCase.caseNumber}`}
      />
    </div>
  );
};
