import React, { useMemo, useState } from 'react';
import {
  FileText,
  Download,
  Printer,
  X,
  Edit3,
  Eye,
  CheckCircle2,
  Copy,
  RotateCcw,
  Plus,
  Trash2,
  Maximize2,
  Minimize2,
  FileCode,
} from 'lucide-react';
import {
  buildDocumentA4BodyHtml,
  estimateA4PageCount,
  printOfficialHtmlDocument,
  wrapOfficialA4HtmlDocument,
  type FirmLetterheadConfig,
} from '../lib/letterhead.ts';
import {
  A4_SHEET_HEIGHT_CLASSES,
  A4_SHEET_MIN_HEIGHT_CLASSES,
  A4_SHEET_WIDTH_CLASSES,
  type A4ZoomPreset,
} from './DocumentLetterheadPreview.tsx';
import { auth } from '../lib/firebase.ts';
import { generateLegalDocxBlobClient } from '../lib/clientDocxExport.ts';
import { isStaticSpaFallbackResponse } from '../services/sparkPlatformClient.ts';

export interface WordPreviewEditorProps {
  isOpen: boolean;
  onClose: () => void;
  initialTitle: string;
  initialDocType: string;
  initialContent: string;
  initialCitations?: string[];
  initialStatus?: 'draft' | 'approved';
  statusLabel?: string;
  initialHideDraftBanner?: boolean;
  initialTab?: 'preview' | 'pdf' | 'edit';
  summaryRows?: Array<{ label: string; value: string }>;
  tableColumns?: string[];
  tableRows?: string[][];
  letterhead: FirmLetterheadConfig;
  onApplyChanges?: (updated: {
    title: string;
    content: string;
    docType: string;
    citations: string[];
  }) => void;
  fileNamePrefix?: string;
}

export const WordDocumentPreviewEditorModal: React.FC<WordPreviewEditorProps> = ({
  isOpen,
  onClose,
  initialTitle,
  initialDocType,
  initialContent,
  initialCitations = [],
  initialStatus = 'draft',
  statusLabel,
  initialHideDraftBanner = false,
  initialTab = 'preview',
  summaryRows,
  tableColumns,
  tableRows,
  letterhead,
  onApplyChanges,
  fileNamePrefix,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [docType, setDocType] = useState(initialDocType);
  const [content, setContent] = useState(initialContent);
  const [citations, setCitations] = useState<string[]>([...initialCitations]);
  const [status, setStatus] = useState<'draft' | 'approved'>(initialStatus);
  const [showLetterhead, setShowLetterhead] = useState(true);
  const [hideDraftBanner, setHideDraftBanner] = useState(initialHideDraftBanner);
  const [customSubtitle, setCustomSubtitle] = useState(letterhead.subtitle || '');
  const [customStamp, setCustomStamp] = useState(letterhead.stampText || '');
  const [customFooter, setCustomFooter] = useState(letterhead.footerNote || '');

  const [activeTab, setActiveTab] = useState<'preview' | 'pdf' | 'edit'>(initialTab);
  const [zoomPreset, setZoomPreset] = useState<A4ZoomPreset>('100');
  const [fontSize, setFontSize] = useState<'normal' | 'large' | 'traditional'>('normal');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [newCitationInput, setNewCitationInput] = useState('');

  const effectiveLetterhead: FirmLetterheadConfig = useMemo(
    () => ({
      firmName: letterhead.firmName,
      subtitle: customSubtitle.trim() || letterhead.subtitle,
      footerNote: customFooter.trim() || letterhead.footerNote,
      stampText: customStamp.trim() || letterhead.stampText,
      logoBase64: letterhead.logoBase64,
    }),
    [letterhead, customSubtitle, customFooter, customStamp]
  );

  const estimatedPages = useMemo(
    () =>
      estimateA4PageCount({
        content,
        summaryRowsCount: summaryRows?.length,
        tableRowsCount: tableRows?.length,
        citationsCount: citations.length,
      }),
    [content, summaryRows, tableRows, citations]
  );

  const pdfBodyHtml = useMemo(
    () =>
      buildDocumentA4BodyHtml({
        letterhead: effectiveLetterhead,
        docType: docType.trim() || 'محرر قضائي',
        title: title.trim() || 'مستند قانوني',
        status,
        statusLabel,
        hideDraftBanner,
        version: 1,
        summaryRows,
        tableColumns,
        tableRows,
        content: content.trim() || 'لا يوجد نص للمستند.',
        citations,
        showLetterhead,
      }),
    [
      effectiveLetterhead,
      docType,
      title,
      status,
      statusLabel,
      hideDraftBanner,
      summaryRows,
      tableColumns,
      tableRows,
      content,
      citations,
      showLetterhead,
    ]
  );

  const pdfSrcDoc = useMemo(
    () => wrapOfficialA4HtmlDocument(pdfBodyHtml, `${docType} — ${title}`),
    [pdfBodyHtml, docType, title]
  );

  if (!isOpen) return null;

  const todayStr = new Date().toLocaleDateString('ar-YE');

  const handleCopyContent = () => {
    navigator.clipboard.writeText(`${title}\n${docType}\n\n${content}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleReset = () => {
    setTitle(initialTitle);
    setDocType(initialDocType);
    setContent(initialContent);
    setCitations([...initialCitations]);
  };

  const handleAddCitation = () => {
    if (!newCitationInput.trim()) return;
    setCitations([...citations, newCitationInput.trim()]);
    setNewCitationInput('');
  };

  const handleRemoveCitation = (idx: number) => {
    setCitations(citations.filter((_, i) => i !== idx));
  };

  const handleApply = () => {
    if (onApplyChanges) {
      onApplyChanges({
        title: title.trim(),
        content: content.trim(),
        docType: docType.trim(),
        citations,
      });
    }
  };

  const handleDownloadDocx = async () => {
    setExporting(true);
    setExportError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('يرجى تسجيل الدخول أولاً لتصدير المستند.');
      }

      const payload = {
        title: title.trim() || 'مستند قانوني',
        docType: docType.trim() || 'محرر قضائي',
        firmName: showLetterhead ? letterhead.firmName : 'مستند قانوني',
        firmSubtitle: showLetterhead ? customSubtitle.trim() || undefined : undefined,
        footerNote: showLetterhead ? customFooter.trim() || undefined : undefined,
        stampText: showLetterhead ? customStamp.trim() || undefined : undefined,
        logoBase64: showLetterhead ? letterhead.logoBase64 || undefined : undefined,
        status,
        ...(statusLabel ? { statusLabel } : {}),
        hideDraftBanner,
        summaryRows,
        tableColumns,
        tableRows,
        version: 1,
        content: content.trim(),
        citations,
      };

      let blob: Blob | null = null;
      try {
        const resp = await fetch('/api/export/docx', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });

        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (resp.ok && !isStaticSpaFallbackResponse(resp) && ct.includes('wordprocessingml')) {
          blob = await resp.blob();
        }
      } catch {
        // Fallback to local browser DOCX generator on Firebase Spark static hosting or offline
      }

      if (!blob) {
        blob = await generateLegalDocxBlobClient(payload);
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safePrefix = fileNamePrefix ? `${fileNamePrefix}_` : '';
      const safeTitle = (title.trim() || 'مستند_قانوني').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]+/g, '_');
      a.download = `${safePrefix}${safeTitle}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (onApplyChanges) {
        handleApply();
      }
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : 'حدث خطأ أثناء تصدير ملف Word.');
    } finally {
      setExporting(false);
    }
  };

  const handlePrint = () => {
    printOfficialHtmlDocument(pdfBodyHtml, `${title.trim() || 'مستند قانوني'} - ${effectiveLetterhead.firmName}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn no-print-backdrop">
      <div
        dir="rtl"
        className={`bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
          isFullscreen ? 'w-full h-full rounded-none' : 'w-full max-w-5xl h-[92vh]'
        }`}
      >
        {/* Header Bar */}
        <div className="px-6 py-4 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>معاينة A4 وتحرير المستند (Word / PDF)</span>
                <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 rounded text-[11px] font-semibold font-mono-num">
                  ورقة A4 · 210 × 297 مم · {estimatedPages} صفحة
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                معاينة دقيقة على مقاس A4 بصيغتي Word وPDF مع إمكانية تعديل النص والأسانيد والتصدير الفوري بترويسة المكتب
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-2 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
              title={isFullscreen ? 'تصغير' : 'ملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition-colors"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Toolbar Controls */}
        <div className="px-6 py-2.5 bg-white/70 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-slate-200/80 dark:bg-slate-800 p-1 rounded-xl">
              <button
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 transition-colors ${
                  activeTab === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>معاينة Word (A4)</span>
              </button>
              <button
                onClick={() => setActiveTab('pdf')}
                className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 transition-colors ${
                  activeTab === 'pdf'
                    ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة PDF (A4)</span>
              </button>
              <button
                onClick={() => setActiveTab('edit')}
                className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 transition-colors ${
                  activeTab === 'edit'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>تحرير الحقول والنص</span>
              </button>
            </div>

            {activeTab !== 'edit' && (
              <>
                <div className="h-5 w-px bg-slate-200 dark:border-slate-800 hidden sm:block" />
                <div className="flex items-center gap-1">
                  <span className="text-slate-500 text-[11px]">مقياس الورقة:</span>
                  {(['75', '90', '100', '115'] as A4ZoomPreset[]).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoomPreset(z)}
                      className={`px-2 py-1 rounded text-[11px] font-medium font-mono-num border ${
                        zoomPreset === z
                          ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {z}%
                    </button>
                  ))}
                </div>
              </>
            )}

            {activeTab === 'preview' && (
              <>
                <div className="h-5 w-px bg-slate-200 dark:border-slate-800 hidden sm:block" />
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500 text-[11px]">حجم الخط:</span>
                  <button
                    onClick={() => setFontSize('normal')}
                    className={`px-2 py-1 rounded text-[11px] font-medium border ${
                      fontSize === 'normal'
                        ? 'bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-950/50 dark:border-blue-800 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    عادي
                  </button>
                  <button
                    onClick={() => setFontSize('large')}
                    className={`px-2 py-1 rounded text-[11px] font-medium border ${
                      fontSize === 'large'
                        ? 'bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-950/50 dark:border-blue-800 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    كبير
                  </button>
                  <button
                    onClick={() => setFontSize('traditional')}
                    className={`px-2 py-1 rounded text-[11px] font-medium border ${
                      fontSize === 'traditional'
                        ? 'bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-950/50 dark:border-blue-800 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    قضائي تقليدي
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyContent}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
            </button>
            <button
              onClick={handlePrint}
              className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة / حفظ PDF</span>
            </button>
            <button
              onClick={handleReset}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg transition-colors"
              title="استعادة النص الأصلي"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Content Body Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-200/60 dark:bg-slate-950/80">
          {exportError && (
            <div className="mb-4 p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-xl text-xs">
              {exportError}
            </div>
          )}

          {activeTab === 'preview' ? (
            /* Word Page A4 Preview Container */
            <div className={`${A4_SHEET_WIDTH_CLASSES[zoomPreset]} ${A4_SHEET_MIN_HEIGHT_CLASSES[zoomPreset]} mx-auto bg-white dark:bg-slate-900 rounded-sm shadow-2xl border border-slate-300 dark:border-slate-700 p-8 sm:p-14 flex flex-col justify-between text-slate-900 dark:text-slate-100 relative`}>
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-dashed border-slate-200 dark:border-slate-800 text-[10px] text-slate-400 font-mono-num">
                  <span>نسخة معاينة Word (.docx) · مقاس A4 (210 × 297 مم)</span>
                  <span>التقدير التقريبي: {estimatedPages} صفحة</span>
                </div>
                {/* Official Firm Letterhead */}
                {showLetterhead && (
                  <header className="pb-4 border-b-2 border-amber-800 dark:border-amber-600 flex items-center justify-between gap-4">
                    {letterhead.logoBase64 ? (
                      <img
                        src={letterhead.logoBase64}
                        alt="شعار المكتب"
                        className="h-16 max-w-[130px] object-contain rounded"
                      />
                    ) : (
                      <div className="w-16" />
                    )}

                    <div className="text-center space-y-1">
                      <h1 className="text-xl sm:text-2xl font-extrabold text-amber-800 dark:text-amber-400 font-serif">
                        {letterhead.firmName}
                      </h1>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {customSubtitle || letterhead.subtitle || 'للمحاماة والاستشارات القانونية والتحكيم'}
                      </p>
                    </div>

                    <div className="text-left text-xs text-slate-400 font-mono-num space-y-0.5">
                      <p>التاريخ: {todayStr}</p>
                      <p>الرقم: —</p>
                    </div>
                  </header>
                )}

                {/* Status Banner */}
                {!hideDraftBanner && (
                  <div
                    className={`text-center py-1.5 px-4 rounded-lg text-xs font-bold border ${
                      status === 'approved'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                    }`}
                  >
                    {statusLabel ||
                      (status === 'approved'
                        ? 'مستند قانوني معتمد ورسمي'
                        : 'مسودة استرشادية خاضعة للمراجعة والاعتماد')}
                  </div>
                )}

                {/* Title & Document Type */}
                <div className="text-center pt-2 space-y-1">
                  <span className="text-xs font-semibold text-amber-800 dark:text-amber-400 uppercase tracking-wider block">
                    {docType}
                  </span>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-3">
                    {title}
                  </h2>
                </div>

                {/* Executive Summary Rows Table (when provided) */}
                {summaryRows && summaryRows.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/70 dark:bg-slate-950/50">
                    <table className="w-full text-right text-xs border-collapse">
                      <tbody>
                        {summaryRows.map((row, idx) => (
                          <tr
                            key={`${row.label}-${idx}`}
                            className="border-b border-slate-200/80 dark:border-slate-800 last:border-b-0"
                          >
                            <th className="w-1/3 py-2 px-3 bg-slate-100/80 dark:bg-slate-900 font-semibold text-slate-700 dark:text-slate-300 border-l border-slate-200/80 dark:border-slate-800">
                              {row.label}
                            </th>
                            <td className="py-2 px-3 text-slate-800 dark:text-slate-200">
                              {row.value || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Structured Table Data (when provided, e.g. Calendar/Schedule) */}
                {tableColumns && tableColumns.length > 0 && tableRows && tableRows.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-right text-[11px] border-collapse">
                      <thead className="bg-slate-900 text-white dark:bg-amber-800">
                        <tr>
                          {tableColumns.map((col, idx) => (
                            <th key={idx} className="py-2 px-2.5 font-semibold whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {tableRows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx % 2 === 0
                                ? 'bg-white dark:bg-slate-900'
                                : 'bg-slate-50/80 dark:bg-slate-950/50'
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="py-2 px-2.5 text-slate-700 dark:text-slate-200 align-top"
                              >
                                {cell || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Document Main Content */}
                <div
                  className={`text-slate-800 dark:text-slate-200 whitespace-pre-wrap text-justify leading-relaxed ${
                    fontSize === 'large'
                      ? 'text-base sm:text-lg leading-loose'
                      : fontSize === 'traditional'
                      ? 'text-sm sm:text-base leading-loose font-serif'
                      : 'text-xs sm:text-sm leading-relaxed'
                  }`}
                >
                  {content || 'لا يوجد نص للمستند.'}
                </div>

                {/* Citations Block */}
                {citations.length > 0 && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      الأسانيد والمراجع القانونية المعتمدة:
                    </h4>
                    <ul className="list-disc pr-5 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                      {citations.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Official Footer and Stamp */}
              {showLetterhead && (
                <footer className="pt-6 mt-8 border-t border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex items-end justify-between text-xs text-slate-600 dark:text-slate-400">
                    <div>
                      <p>تحريراً في: {todayStr}م</p>
                    </div>
                    {customStamp && (
                      <div className="px-5 py-2.5 border-2 border-dashed border-amber-800/60 dark:border-amber-400/60 rounded-xl text-center text-xs font-bold text-amber-900 dark:text-amber-300">
                        {customStamp}
                      </div>
                    )}
                  </div>
                  <div className="text-center text-[11px] text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-2">
                    {customFooter || 'صادر عبر منصة المحامي الشاطر · مكتب المحاماة الرسمي'}
                  </div>
                </footer>
              )}
            </div>
          ) : activeTab === 'pdf' ? (
            /* Exact Official PDF Print Preview on A4 Paper */
            <div className={`${A4_SHEET_WIDTH_CLASSES[zoomPreset]} mx-auto space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-amber-800 dark:text-amber-400">
                  معاينة الطباعة والتصدير بصيغة PDF على ورق A4 (210 × 297 مم)
                </span>
                <span className="font-mono-num">التقدير التقريبي: {estimatedPages} صفحة</span>
              </div>
              <iframe
                sandbox=""
                srcDoc={pdfSrcDoc}
                title={`معاينة PDF - ${title}`}
                className={`w-full ${A4_SHEET_HEIGHT_CLASSES[zoomPreset]} bg-white rounded-sm shadow-2xl border border-slate-300 dark:border-slate-700`}
              />
            </div>
          ) : (
            /* Direct Edit Form Mode */
            <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-5">
              <h3 className="font-bold text-slate-900 dark:text-white text-base border-b border-slate-100 dark:border-slate-800 pb-3">
                تعديل نصوص وبيانات المستند
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    نوع المحرر / المستند
                  </label>
                  <input
                    type="text"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
                    placeholder="صحيفة دعوى، مذكرة دفاع، عقد..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                    حالة المستند
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'draft' | 'approved')}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
                  >
                    <option value="draft">مسودة (غير معتمدة)</option>
                    <option value="approved">معتمد رسمياً</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  عنوان المستند الكامل
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm font-bold focus:outline-none"
                  placeholder="عنوان العريضة أو المذكرة..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  نص المستند الكامل (يمكنك التعديل والإضافة والحذف بحرية)
                </label>
                <textarea
                  rows={12}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs font-mono leading-relaxed focus:outline-none"
                  placeholder="نص المحرر القانوني..."
                />
              </div>

              {/* Citations Editor */}
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  الأسانيد والمراجع القانونية المستشهد بها:
                </label>
                <div className="space-y-2">
                  {citations.map((c, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={c}
                        onChange={(e) => {
                          const next = [...citations];
                          next[idx] = e.target.value;
                          setCitations(next);
                        }}
                        className="flex-1 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                      />
                      <button
                        onClick={() => handleRemoveCitation(idx)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg"
                        title="حذف المرجع"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newCitationInput}
                      onChange={(e) => setNewCitationInput(e.target.value)}
                      placeholder="إضافة سند قانوني جديد..."
                      className="flex-1 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                    />
                    <button
                      onClick={handleAddCitation}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Letterhead & Footer customizers */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    نص الترويسة الفرعي
                  </label>
                  <input
                    type="text"
                    value={customSubtitle}
                    onChange={(e) => setCustomSubtitle(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                    placeholder="مثال: أمام المحكمة التجارية الابتدائية..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    نص الختم والتوقيع
                  </label>
                  <input
                    type="text"
                    value={customStamp}
                    onChange={(e) => setCustomStamp(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                    placeholder="ختم المكتب / توقيع المحامي الوكيل"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    نص التذييل السفلي
                  </label>
                  <input
                    type="text"
                    value={customFooter}
                    onChange={(e) => setCustomFooter(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                    placeholder="العنوان / الترخيص / حقوق المكتب..."
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={showLetterhead}
                    onChange={(e) => setShowLetterhead(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span>إظهار ترويسة وشعار المكتب الرسمية</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={hideDraftBanner}
                    onChange={(e) => setHideDraftBanner(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span>إخفاء شريط التنبيه الإجرائي (المسودة)</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions Bar */}
        <div className="px-6 py-4 bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            جاهز للتصدير بصيغة Word (.docx) أو الطباعة والحفظ بصيغة PDF على مقاس A4 الرسمي.
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {onApplyChanges && (
              <button
                onClick={handleApply}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium rounded-xl text-xs transition-colors"
              >
                حفظ التعديلات في الصفحة الحالية
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2.5 bg-amber-800 hover:bg-amber-900 dark:bg-amber-700 dark:hover:bg-amber-600 text-white font-medium rounded-xl text-xs shadow-sm flex items-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>حفظ / طباعة PDF (A4)</span>
            </button>

            <button
              onClick={handleDownloadDocx}
              disabled={exporting}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-xs shadow-sm flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'جارٍ إنشاء وتصدير ملف Word...' : 'تصدير وتحميل Word (.docx)'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
