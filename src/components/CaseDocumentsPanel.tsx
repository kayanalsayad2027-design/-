import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  Eye,
  FilePenLine,
  FileText,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  classifyCaseDocumentLocally,
  extractCaseDocumentInBrowser,
  renderDocxPreviewHtmlInBrowser,
} from '../lib/clientDocumentTools.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import {
  ATTACHMENT_TYPE_LABELS_AR,
  base64ToBlob,
  detectAttachmentType,
  formatFileSizeAr,
  inferAttachmentMimeType,
  readFileAsBase64,
} from '../lib/caseAttachments.ts';
import {
  CASE_DOCUMENT_CATEGORIES,
  computeCaseDocumentStats,
  countDocumentWords,
  filterCaseDocuments,
  isGenericDocumentCategory,
  type CaseDocumentAiAnalysis,
} from '../lib/caseDocuments.ts';
import {
  addCaseDocument,
  deleteCaseDocument,
  loadCaseDocumentFile,
  makeId,
  updateCaseDocument,
} from '../services/firmService.ts';
import type {
  CaseDocument,
  CaseDocumentAttachmentType,
  FirmMember,
  LegalCase,
} from '../types/legal.ts';

interface CaseDocumentsPanelProps {
  firmId: string;
  selectedCase: LegalCase;
  documents: CaseDocument[];
  currentMember: FirmMember;
  canManageDocuments: boolean;
  canDeleteDocuments: boolean;
  onRefresh: () => Promise<void>;
  onSendDocumentToDraftEditor?: (doc: CaseDocument) => void;
  onError: (message: string) => void;
}

interface BatchSupplementItem {
  id: string;
  file: File;
  title: string;
  category: string;
  attachmentType: CaseDocumentAttachmentType;
  sizeBytes: number;
  status: 'pending' | 'processing' | 'saved' | 'error';
  error?: string;
}

const MAX_BATCH_QUEUE_FILES = 10;

const ZOOM_LEVEL_CLASSES = [
  'w-1/2',
  'w-3/4',
  'w-full',
  'max-w-none w-[125%]',
  'max-w-none w-[160%]',
  'max-w-none w-[200%]',
] as const;

const ZOOM_LEVEL_PERCENT = [50, 75, 100, 125, 160, 200] as const;

function renderFileFormatIcon(
  fileName: string,
  mimeType?: string,
  explicitType?: CaseDocumentAttachmentType
) {
  const kind = explicitType ?? detectAttachmentType(fileName, mimeType);
  if (kind === 'image') {
    return <ImageIcon className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />;
  }
  if (kind === 'word') {
    return <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />;
  }
  if (kind === 'pdf') {
    return <FileText className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />;
  }
  if (kind === 'archive') {
    return <Archive className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />;
  }
  return <FileText className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />;
}

function buildDocxIframeSrcDoc(sanitizedBodyHtml: string, docTitle: string): string {
  const safeTitle = docTitle.replace(/[<>&"']/g, '');
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    body {
      font-family: "Segoe UI", Tahoma, Arial, sans-serif;
      direction: rtl;
      text-align: right;
      line-height: 1.85;
      color: #0f172a;
      background: #ffffff;
      padding: 28px 34px;
      margin: 0;
      font-size: 14px;
    }
    h1, h2, h3, h4 {
      color: #1e293b;
      margin: 16px 0 8px;
      line-height: 1.4;
    }
    p {
      margin: 8px 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 7px 10px;
      text-align: right;
      vertical-align: top;
    }
    th {
      background: #f8fafc;
      font-weight: 700;
    }
    ul, ol {
      padding-right: 22px;
      margin: 8px 0;
    }
  </style>
</head>
<body>${sanitizedBodyHtml}</body>
</html>`;
}

export const CaseDocumentsPanel: React.FC<CaseDocumentsPanelProps> = ({
  firmId,
  selectedCase,
  documents,
  currentMember,
  canManageDocuments,
  canDeleteDocuments,
  onRefresh,
  onSendDocumentToDraftEditor,
  onError,
}) => {
  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [attachmentTypeFilter, setAttachmentTypeFilter] = useState<
    'all' | CaseDocumentAttachmentType
  >('all');

  // New Single Document Composer State
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<string>(CASE_DOCUMENT_CATEGORIES[2]);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [docFileName, setDocFileName] = useState('');
  const [docMimeType, setDocMimeType] = useState('text/plain');
  const [docExtractedText, setDocExtractedText] = useState('');
  const [pendingFileBase64, setPendingFileBase64] = useState('');
  const [pendingFileSizeBytes, setPendingFileSizeBytes] = useState<number | undefined>(undefined);
  const [pendingAttachmentType, setPendingAttachmentType] = useState<
    CaseDocumentAttachmentType | undefined
  >(undefined);
  const [extractBusy, setExtractBusy] = useState(false);
  const [classifyBusy, setClassifyBusy] = useState(false);
  const [savingNewDoc, setSavingNewDoc] = useState(false);
  const [extractNotice, setExtractNotice] = useState('');
  const [draftAnalysis, setDraftAnalysis] = useState<CaseDocumentAiAnalysis | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Batch Multi-File Supplements Queue
  const [batchQueue, setBatchQueue] = useState<BatchSupplementItem[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchNotice, setBatchNotice] = useState('');

  // Saved Documents Interactive State
  const [expandedDocIds, setExpandedDocIds] = useState<Record<string, boolean>>({});
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);
  const [docAnalyses, setDocAnalyses] = useState<Record<string, CaseDocumentAiAnalysis>>({});
  const [classifyingDocId, setClassifyingDocId] = useState<string | null>(null);
  const [bulkClassifyBusy, setBulkClassifyBusy] = useState(false);
  const [bulkStatusNotice, setBulkStatusNotice] = useState('');

  // Stored Binary File Cache & Preview Modal State
  const [loadedFiles, setLoadedFiles] = useState<Record<string, string>>({});
  const [loadingFileId, setLoadingFileId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<CaseDocument | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewDocxHtml, setPreviewDocxHtml] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [imageZoomIndex, setImageZoomIndex] = useState<number>(2); // 100%

  // Inline Edit State
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editDocTitle, setEditDocTitle] = useState('');
  const [editDocCategory, setEditDocCategory] = useState('');
  const [editDocFileName, setEditDocFileName] = useState('');
  const [editDocMimeType, setEditDocMimeType] = useState('text/plain');
  const [editDocExtractedText, setEditDocExtractedText] = useState('');
  const [editPendingFileBase64, setEditPendingFileBase64] = useState('');
  const [editPendingFileSizeBytes, setEditPendingFileSizeBytes] = useState<number | undefined>(
    undefined
  );
  const [editPendingAttachmentType, setEditPendingAttachmentType] = useState<
    CaseDocumentAttachmentType | undefined
  >(undefined);
  const [editDocBusy, setEditDocBusy] = useState(false);
  const [editDocNotice, setEditDocNotice] = useState('');
  const [savingEditDoc, setSavingEditDoc] = useState(false);

  // Delete State
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
    };
  }, [previewBlobUrl]);

  const stats = useMemo(() => computeCaseDocumentStats(documents), [documents]);
  const filteredDocuments = useMemo(
    () =>
      filterCaseDocuments(documents, {
        searchQuery,
        categoryFilter,
        attachmentTypeFilter,
      }),
    [documents, searchQuery, categoryFilter, attachmentTypeFilter]
  );

  const callExtractEndpoint = async (payload: {
    fileBase64: string;
    fileMimeType: string;
    fileName: string;
  }) => {
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);
    try {
      return await postApiJson<{
        extractedText?: string;
        detectedKind?: string;
        filesProcessed?: string[];
        classification?: CaseDocumentAiAnalysis;
        classificationError?: string;
      }>(
        '/api/cases/extract-document',
        {
          fileBase64: payload.fileBase64,
          fileMimeType: payload.fileMimeType,
          fileName: payload.fileName,
          autoClassify: true,
          caseType: selectedCase.caseType,
          court: selectedCase.court,
        },
        token,
        'تعذر استخراج محتوى المستند.'
      );
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError) {
        return await extractCaseDocumentInBrowser({
          fileBase64: payload.fileBase64,
          fileMimeType: payload.fileMimeType,
          fileName: payload.fileName,
          autoClassify: true,
        });
      }
      throw err;
    }
  };

  const callClassifyEndpoint = async (payload: {
    text: string;
    title?: string;
    fileName?: string;
  }): Promise<CaseDocumentAiAnalysis> => {
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);
    try {
      const data = await postApiJson<{ classification?: CaseDocumentAiAnalysis }>(
        '/api/cases/classify-document',
        {
          ...payload,
          caseType: selectedCase.caseType,
          court: selectedCase.court,
        },
        token,
        'تعذر تصنيف المستند بالذكاء الاصطناعي.'
      );
      if (!data.classification) {
        throw new Error('تعذر تصنيف المستند بالذكاء الاصطناعي.');
      }
      return data.classification;
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError) {
        return classifyCaseDocumentLocally(payload);
      }
      throw err;
    }
  };

  const callPreviewDocxEndpoint = async (fileBase64: string, fileName: string): Promise<string> => {
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);
    try {
      const data = await postApiJson<{ html?: string }>(
        '/api/cases/preview-docx',
        { fileBase64, fileName },
        token,
        'تعذر تجهيز المعاينة البصرية لملف Word.'
      );
      if (typeof data.html !== 'string') {
        throw new Error('تعذر تجهيز المعاينة البصرية لملف Word.');
      }
      return data.html;
    } catch (err) {
      if (err instanceof SparkStaticBackendUnavailableError) {
        return await renderDocxPreviewHtmlInBrowser(fileBase64, fileName);
      }
      throw err;
    }
  };

  const clearPendingSingleAttachment = () => {
    setDocFileName('');
    setDocMimeType('text/plain');
    setPendingFileBase64('');
    setPendingFileSizeBytes(undefined);
    setPendingAttachmentType(undefined);
    setExtractNotice('');
  };

  const processNewUploadedFile = async (file: File) => {
    onError('');
    setExtractNotice('');
    setDraftAnalysis(null);

    const detectedType = detectAttachmentType(file.name, file.type);
    const inferredMime = inferAttachmentMimeType(file.name, file.type);
    const cleanFileBase = file.name.replace(/\.[^.]+$/, '');
    const hadCustomTitle = docTitle.trim().length > 0 && docTitle.trim() !== cleanFileBase;

    setDocFileName(file.name);
    setDocMimeType(inferredMime);
    setPendingAttachmentType(detectedType);
    if (!docTitle.trim()) {
      setDocTitle(cleanFileBase);
    }

    setExtractBusy(true);
    try {
      const prepared = await readFileAsBase64(file);
      setPendingFileBase64(prepared.base64);
      setPendingFileSizeBytes(prepared.sizeBytes);
      setDocMimeType(prepared.mimeType);

      try {
        const data = await callExtractEndpoint({
          fileBase64: prepared.base64,
          fileMimeType: prepared.mimeType,
          fileName: file.name,
        });
        const text = String(data.extractedText || '');
        setDocExtractedText(text);

        const count = Array.isArray(data.filesProcessed) ? data.filesProcessed.length : 1;
        const baseNotice =
          data.detectedKind === 'zip' || count > 1
            ? `تم تجهيز المكمل واستخراج محتوى ${count} ملفات من الأرشيف بنجاح.`
            : `تم تجهيز النسخة الأصلية (${formatFileSizeAr(prepared.sizeBytes)}) واستخراج النص بنجاح.`;

        if (data.classification) {
          setDraftAnalysis(data.classification);
          setCustomCategoryMode(false);
          setDocCategory(data.classification.category);
          if (!hadCustomTitle && data.classification.suggestedTitle) {
            setDocTitle(data.classification.suggestedTitle);
          }
          setExtractNotice(`${baseNotice} وصُنّف آلياً ضمن «${data.classification.category}».`);
        } else if (data.classificationError) {
          setExtractNotice(`${baseNotice} (ملاحظة التصنيف: ${data.classificationError})`);
        } else {
          setExtractNotice(baseNotice);
        }
      } catch (extractErr) {
        // Keep the original binary supplement staged so the lawyer can still save it even if OCR fails
        const msg =
          extractErr instanceof Error ? extractErr.message : 'تعذر استخراج النص من الملف.';
        setExtractNotice(
          `تم تجهيز النسخة الأصلية للملف (${formatFileSizeAr(prepared.sizeBytes)}) وجاهزة للحفظ. ملاحظة الاستخراج الآلي: ${msg}`
        );
      }
    } catch (readErr) {
      clearPendingSingleAttachment();
      onError(readErr instanceof Error ? readErr.message : 'تعذر قراءة الملف المرفق.');
    } finally {
      setExtractBusy(false);
    }
  };

  const enqueueMultipleFiles = (files: File[]) => {
    onError('');
    setBatchNotice('');
    const slice = files.slice(0, MAX_BATCH_QUEUE_FILES);
    if (files.length > MAX_BATCH_QUEUE_FILES) {
      setBatchNotice(
        `تمت إضافة أول ${MAX_BATCH_QUEUE_FILES} ملفات إلى دفعة الإرفاق المتعددة (الحد الأقصى للدفعة الواحدة).`
      );
    }
    const items: BatchSupplementItem[] = slice.map((file) => ({
      id: makeId('q'),
      file,
      title: file.name.replace(/\.[^.]+$/, '') || file.name,
      category: CASE_DOCUMENT_CATEGORIES[9],
      attachmentType: detectAttachmentType(file.name, file.type),
      sizeBytes: file.size,
      status: 'pending',
    }));
    setBatchQueue((prev) => [...prev, ...items].slice(0, MAX_BATCH_QUEUE_FILES));
  };

  const handleSelectedFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (files.length === 1 && batchQueue.length === 0) {
      await processNewUploadedFile(files[0]);
    } else {
      enqueueMultipleFiles(files);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    await handleSelectedFiles(fileList);
    e.target.value = '';
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!canManageDocuments || extractBusy || batchBusy) return;
    await handleSelectedFiles(e.dataTransfer.files);
  };

  const handleProcessBatchQueue = async () => {
    const pendingItems = batchQueue.filter(
      (item) => item.status === 'pending' || item.status === 'error'
    );
    if (pendingItems.length === 0 || batchBusy) return;

    onError('');
    setBatchBusy(true);
    setBatchNotice('');
    let savedCount = 0;

    for (const item of pendingItems) {
      setBatchQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'processing', error: undefined } : q))
      );

      try {
        const prepared = await readFileAsBase64(item.file);
        let extractedText = '';
        let finalCategory = item.category;
        let finalTitle = item.title.trim() || item.file.name;

        try {
          const extracted = await callExtractEndpoint({
            fileBase64: prepared.base64,
            fileMimeType: prepared.mimeType,
            fileName: item.file.name,
          });
          extractedText = String(extracted.extractedText || '').trim();
          if (
            extracted.classification &&
            item.category === CASE_DOCUMENT_CATEGORIES[9]
          ) {
            finalCategory = extracted.classification.category;
          }
          if (
            extracted.classification?.suggestedTitle &&
            item.title.trim() === item.file.name.replace(/\.[^.]+$/, '')
          ) {
            finalTitle = extracted.classification.suggestedTitle;
          }
        } catch {
          // Proceed with saving the original binary file even if AI OCR fails or rate-limits
        }

        const saved = await addCaseDocument(firmId, selectedCase.id, {
          title: finalTitle,
          category: finalCategory,
          fileName: item.file.name,
          mimeType: prepared.mimeType,
          extractedText,
          attachmentType: item.attachmentType,
          fileSizeBytes: prepared.sizeBytes,
          fileBase64: prepared.base64,
          uploadedByUid: currentMember.uid,
          uploadedByName: currentMember.displayName,
        });

        savedCount += 1;
        setBatchQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: 'saved', title: saved.title, category: saved.category }
              : q
          )
        );
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'تعذر حفظ هذا الملف المكمل.';
        setBatchQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: errMsg } : q))
        );
      }
    }

    setBatchBusy(false);
    if (savedCount > 0) {
      setBatchNotice(`تم حفظ ${savedCount} مكملات أصلية في ملف القضية بنجاح.`);
      await onRefresh();
    }
  };

  const handleAnalyzeDraftTextWithAi = async () => {
    if (!docExtractedText.trim() && !docTitle.trim()) {
      onError('يرجى رفع ملف أو لصق نص المستند أولاً لتنفيذ التصنيف الآلي.');
      return;
    }
    onError('');
    setClassifyBusy(true);
    try {
      const analysis = await callClassifyEndpoint({
        text: docExtractedText,
        title: docTitle,
        fileName: docFileName,
      });
      setDraftAnalysis(analysis);
      setCustomCategoryMode(false);
      setDocCategory(analysis.category);
      if (!docTitle.trim() && analysis.suggestedTitle) {
        setDocTitle(analysis.suggestedTitle);
      }
      setExtractNotice(`تم تحليل النص وتصنيفه آلياً ضمن «${analysis.category}».`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر تصنيف النص بالذكاء الاصطناعي.');
    } finally {
      setClassifyBusy(false);
    }
  };

  const handleSaveNewDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) return;
    onError('');
    setSavingNewDoc(true);
    try {
      const finalFileName = docFileName || `${docTitle.trim()}.txt`;
      const finalMime = inferAttachmentMimeType(finalFileName, docMimeType);
      const saved = await addCaseDocument(firmId, selectedCase.id, {
        title: docTitle.trim(),
        category: docCategory.trim() || 'مراسلات ومستندات أخرى',
        fileName: finalFileName,
        mimeType: finalMime,
        extractedText: docExtractedText.trim(),
        attachmentType: pendingAttachmentType ?? detectAttachmentType(finalFileName, finalMime),
        ...(pendingFileSizeBytes !== undefined ? { fileSizeBytes: pendingFileSizeBytes } : {}),
        ...(pendingFileBase64 ? { fileBase64: pendingFileBase64 } : {}),
        uploadedByUid: currentMember.uid,
        uploadedByName: currentMember.displayName,
      });
      if (draftAnalysis) {
        setDocAnalyses((prev) => ({ ...prev, [saved.id]: draftAnalysis }));
      }
      setDocTitle('');
      setDocCategory(CASE_DOCUMENT_CATEGORIES[2]);
      setCustomCategoryMode(false);
      clearPendingSingleAttachment();
      setDocExtractedText('');
      setDraftAnalysis(null);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر حفظ المستند في القضية.');
    } finally {
      setSavingNewDoc(false);
    }
  };

  const ensureLoadedFileBase64 = async (docItem: CaseDocument): Promise<string> => {
    if (loadedFiles[docItem.id]) {
      return loadedFiles[docItem.id];
    }
    const base64 = await loadCaseDocumentFile(firmId, selectedCase.id, docItem.id);
    setLoadedFiles((prev) => ({ ...prev, [docItem.id]: base64 }));
    return base64;
  };

  const handleOpenSupplementPreview = async (docItem: CaseDocument) => {
    if (!docItem.hasStoredFile) return;
    onError('');
    setPreviewDoc(docItem);
    setPreviewError('');
    setPreviewDocxHtml(null);
    setImageZoomIndex(2);
    setPreviewBusy(true);
    setLoadingFileId(docItem.id);

    try {
      const base64 = await ensureLoadedFileBase64(docItem);
      const mime = inferAttachmentMimeType(docItem.fileName, docItem.mimeType);
      const blob = base64ToBlob(base64, mime);
      const nextUrl = URL.createObjectURL(blob);
      setPreviewBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });

      const attType = docItem.attachmentType ?? detectAttachmentType(docItem.fileName, mime);
      if (attType === 'word') {
        const html = await callPreviewDocxEndpoint(base64, docItem.fileName);
        setPreviewDocxHtml(buildDocxIframeSrcDoc(html, docItem.title));
      }
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'تعذر تحميل نسخة الملف للمعاينة.'
      );
    } finally {
      setPreviewBusy(false);
      setLoadingFileId(null);
    }
  };

  const handleClosePreviewModal = () => {
    setPreviewDoc(null);
    setPreviewDocxHtml(null);
    setPreviewError('');
    setPreviewBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const handleDownloadSupplement = async (docItem: CaseDocument) => {
    if (!docItem.hasStoredFile) return;
    onError('');
    setLoadingFileId(docItem.id);
    try {
      const base64 = await ensureLoadedFileBase64(docItem);
      const mime = inferAttachmentMimeType(docItem.fileName, docItem.mimeType);
      const blob = base64ToBlob(base64, mime);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = docItem.fileName || `${docItem.title}.bin`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر تحميل الملف المرفق.');
    } finally {
      setLoadingFileId(null);
    }
  };

  const handleClassifyExistingDocument = async (docItem: CaseDocument) => {
    onError('');
    setClassifyingDocId(docItem.id);
    try {
      const analysis = await callClassifyEndpoint({
        text: docItem.extractedText || '',
        title: docItem.title,
        fileName: docItem.fileName,
      });
      setDocAnalyses((prev) => ({ ...prev, [docItem.id]: analysis }));
      setExpandedDocIds((prev) => ({ ...prev, [docItem.id]: true }));

      if (canManageDocuments && isGenericDocumentCategory(docItem.category)) {
        await updateCaseDocument(
          firmId,
          selectedCase.id,
          docItem.id,
          {
            title: docItem.title,
            category: analysis.category,
            fileName: docItem.fileName,
            mimeType: docItem.mimeType,
            extractedText: docItem.extractedText,
            attachmentType: docItem.attachmentType,
          },
          currentMember.uid,
          currentMember.displayName
        );
        await onRefresh();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر تحليل وتصنيف المستند.');
    } finally {
      setClassifyingDocId(null);
    }
  };

  const handleApplyAnalysisToSavedDoc = async (
    docItem: CaseDocument,
    analysis: CaseDocumentAiAnalysis,
    applySuggestedTitle: boolean
  ) => {
    if (!canManageDocuments) return;
    onError('');
    setClassifyingDocId(docItem.id);
    try {
      await updateCaseDocument(
        firmId,
        selectedCase.id,
        docItem.id,
        {
          title:
            applySuggestedTitle && analysis.suggestedTitle
              ? analysis.suggestedTitle
              : docItem.title,
          category: analysis.category,
          fileName: docItem.fileName,
          mimeType: docItem.mimeType,
          extractedText: docItem.extractedText,
          attachmentType: docItem.attachmentType,
        },
        currentMember.uid,
        currentMember.displayName
      );
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر اعتماد التصنيف الجديد للمستند.');
    } finally {
      setClassifyingDocId(null);
    }
  };

  const handleBulkAutoClassify = async () => {
    if (!canManageDocuments || bulkClassifyBusy) return;
    const candidates = documents.filter((d) => isGenericDocumentCategory(d.category));
    if (candidates.length === 0) return;

    onError('');
    setBulkClassifyBusy(true);
    setBulkStatusNotice('');
    let updatedCount = 0;

    try {
      for (const docItem of candidates) {
        const analysis = await callClassifyEndpoint({
          text: docItem.extractedText || '',
          title: docItem.title,
          fileName: docItem.fileName,
        });
        setDocAnalyses((prev) => ({ ...prev, [docItem.id]: analysis }));
        await updateCaseDocument(
          firmId,
          selectedCase.id,
          docItem.id,
          {
            title: docItem.title,
            category: analysis.category,
            fileName: docItem.fileName,
            mimeType: docItem.mimeType,
            extractedText: docItem.extractedText,
            attachmentType: docItem.attachmentType,
          },
          currentMember.uid,
          currentMember.displayName
        );
        updatedCount += 1;
      }
      setBulkStatusNotice(`تم تصنيف ${updatedCount} مستندات آلياً وتحديث أرشيف القضية بنجاح.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'توقف التصنيف الجماعي بسبب خطأ أثناء المعالجة.');
      if (updatedCount > 0) {
        await onRefresh();
      }
    } finally {
      setBulkClassifyBusy(false);
    }
  };

  const openEditDocument = (d: CaseDocument) => {
    setEditingDocId(d.id);
    setEditDocTitle(d.title);
    setEditDocCategory(d.category);
    setEditDocFileName(d.fileName);
    setEditDocMimeType(d.mimeType || 'text/plain');
    setEditDocExtractedText(d.extractedText || '');
    setEditPendingFileBase64('');
    setEditPendingFileSizeBytes(undefined);
    setEditPendingAttachmentType(d.attachmentType);
    setEditDocNotice('');
    setConfirmDeleteDocId(null);
  };

  const handleReplaceDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const detected = detectAttachmentType(file.name, file.type);
    const inferredMime = inferAttachmentMimeType(file.name, file.type);
    setEditDocFileName(file.name);
    setEditDocMimeType(inferredMime);
    setEditPendingAttachmentType(detected);
    setEditDocNotice('');
    setEditDocBusy(true);
    onError('');

    try {
      const prepared = await readFileAsBase64(file);
      setEditPendingFileBase64(prepared.base64);
      setEditPendingFileSizeBytes(prepared.sizeBytes);
      setEditDocMimeType(prepared.mimeType);

      try {
        const data = await callExtractEndpoint({
          fileBase64: prepared.base64,
          fileMimeType: prepared.mimeType,
          fileName: file.name,
        });
        setEditDocExtractedText(String(data.extractedText || ''));
        if (data.classification) {
          setEditDocCategory(data.classification.category);
          setEditDocNotice(
            `تم تجهيز الملف المكمل (${formatFileSizeAr(prepared.sizeBytes)}) واستخراج النص وتصنيفه آلياً (${data.classification.category}).`
          );
        } else {
          setEditDocNotice(
            `تم تجهيز الملف البديل (${file.name} · ${formatFileSizeAr(prepared.sizeBytes)}) وجاهز للحفظ.`
          );
        }
      } catch {
        setEditDocNotice(
          `تم تجهيز الملف البديل (${file.name} · ${formatFileSizeAr(prepared.sizeBytes)}) وسيُحفظ عند تأكيد التعديلات.`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر قراءة الملف البديل.');
    } finally {
      setEditDocBusy(false);
    }
  };

  const handleReclassifyEditDoc = async () => {
    if (!editDocExtractedText.trim() && !editDocTitle.trim()) return;
    setEditDocBusy(true);
    onError('');
    try {
      const analysis = await callClassifyEndpoint({
        text: editDocExtractedText,
        title: editDocTitle,
        fileName: editDocFileName,
      });
      setEditDocCategory(analysis.category);
      if (editingDocId) {
        setDocAnalyses((prev) => ({ ...prev, [editingDocId]: analysis }));
      }
      setEditDocNotice(`تم تحديث التصنيف المقترح إلى «${analysis.category}».`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر تصنيف المستند.');
    } finally {
      setEditDocBusy(false);
    }
  };

  const handleSaveEditDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDocId || !editDocTitle.trim()) return;
    setSavingEditDoc(true);
    onError('');
    try {
      await updateCaseDocument(
        firmId,
        selectedCase.id,
        editingDocId,
        {
          title: editDocTitle,
          category: editDocCategory,
          fileName: editDocFileName || `${editDocTitle.trim()}.txt`,
          mimeType: editDocMimeType,
          extractedText: editDocExtractedText,
          attachmentType: editPendingAttachmentType,
          ...(editPendingFileBase64
            ? {
                fileBase64: editPendingFileBase64,
                fileSizeBytes: editPendingFileSizeBytes,
              }
            : {}),
        },
        currentMember.uid,
        currentMember.displayName
      );
      if (editPendingFileBase64) {
        setLoadedFiles((prev) => ({ ...prev, [editingDocId]: editPendingFileBase64 }));
      }
      setEditingDocId(null);
      setEditPendingFileBase64('');
      setEditDocNotice('');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر حفظ تعديلات المستند.');
    } finally {
      setSavingEditDoc(false);
    }
  };

  const handleDeleteDocument = async (d: CaseDocument) => {
    setDeletingDocId(d.id);
    onError('');
    try {
      await deleteCaseDocument(
        firmId,
        selectedCase.id,
        d.id,
        d.title,
        currentMember.uid,
        currentMember.displayName
      );
      setConfirmDeleteDocId(null);
      if (editingDocId === d.id) setEditingDocId(null);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر حذف المستند.');
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleCopyText = async (docId: string, text?: string) => {
    if (!text || !navigator.clipboard) return;
    await navigator.clipboard.writeText(text);
    setCopiedDocId(docId);
    window.setTimeout(() => {
      setCopiedDocId((prev) => (prev === docId ? null : prev));
    }, 2000);
  };

  const previewAttachmentType = previewDoc
    ? previewDoc.attachmentType ?? detectAttachmentType(previewDoc.fileName, previewDoc.mimeType)
    : null;

  return (
    <div className="space-y-5">
      {/* Compact Tabular Document & Supplements Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs">
        <div className="p-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي المستندات</p>
          <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-0.5">
            {stats.totalCount}
          </p>
        </div>
        <div className="p-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">مكملات أصلية محفوظة</p>
          <p className="text-lg font-bold font-mono-num text-blue-700 dark:text-blue-400 mt-0.5">
            {stats.storedSupplementsCount}
          </p>
        </div>
        <div className="p-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">نصوص مستخرجة (OCR)</p>
          <p className="text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-0.5">
            {stats.extractedCount}
          </p>
        </div>
        <div className="p-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">التصنيفات النشطة</p>
          <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-0.5">
            {stats.categoriesCount}
          </p>
        </div>
        <div className="p-3 col-span-2 lg:col-span-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">بانتظار تصنيف دقيق</p>
          <p className="text-lg font-bold font-mono-num text-amber-800 dark:text-amber-400 mt-0.5">
            {stats.unclassifiedCount}
          </p>
        </div>
      </div>

      {/* Upload & Case Supplements Workspace */}
      {canManageDocuments && (
        <div className="space-y-4">
          <form
            onSubmit={handleSaveNewDocument}
            className="border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-900/40 p-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  إرفاق مكملات ملف القضية (Word / PDF / صور) مع حفظ النسخة الأصلية والاستخراج الآلي
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  تُحفظ النسخة الأصلية للملف للمعاينة والتحميل لاحقاً (حتى 6 م.ب للملف) مع ضغط الصور الكبيرة تلقائياً، كما يمكنك إسقاط عدة ملفات دفعة واحدة.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAnalyzeDraftTextWithAi}
                disabled={classifyBusy || extractBusy || (!docExtractedText.trim() && !docTitle.trim())}
                className="px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-md hover:bg-amber-100/80 dark:hover:bg-amber-950/70 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {classifyBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Bot className="w-3.5 h-3.5" />
                )}
                <span>{classifyBusy ? 'جارٍ التحليل والتصنيف...' : 'تحليل وتصنيف النص بالذكاء الاصطناعي'}</span>
              </button>
            </div>

            {/* Drag & Drop Multi/Single File Target */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDropFiles}
              className={`border border-dashed rounded-lg p-4 text-center transition-colors ${
                isDragOver
                  ? 'border-amber-700 bg-amber-50/70 dark:bg-amber-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/70'
              }`}
            >
              <label className="cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                {extractBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-700 dark:text-amber-400 shrink-0" />
                ) : (
                  <Upload className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
                )}
                <span className="font-medium">
                  {extractBusy
                    ? 'جارٍ قراءة المكمل وحفظه واستخراج النص العربي...'
                    : docFileName
                    ? `الملف الجاهز للإرفاق: ${docFileName} (انقر للاستبدال أو اختر عدة مكملات)`
                    : 'اسحب مكملات القضية وأفلتها هنا، أو انقر للاختيار (Word .docx/.doc · PDF · صور · ZIP · TXT)'}
                </span>
                <input
                  type="file"
                  multiple
                  accept=".docx,.doc,.zip,.pdf,image/*,.txt,.md"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
              </label>
            </div>

            {/* Pending Single Attachment Preview Strip */}
            {pendingFileBase64 && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  {pendingAttachmentType === 'image' ? (
                    <img
                      src={`data:${docMimeType};base64,${pendingFileBase64}`}
                      alt={docFileName}
                      className="w-11 h-11 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                      {renderFileFormatIcon(docFileName, docMimeType, pendingAttachmentType)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {docFileName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                      {ATTACHMENT_TYPE_LABELS_AR[pendingAttachmentType || 'text']} ·{' '}
                      {formatFileSizeAr(pendingFileSizeBytes)} · جاهز للحفظ في ملف القضية
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearPendingSingleAttachment}
                  className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  <span>إزالة المرفق</span>
                </button>
              </div>
            )}

            {extractNotice && (
              <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-400">
                {extractNotice}
              </p>
            )}

            {/* Title & Category Controls */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  عنوان المستند / المكمل *
                </label>
                <input
                  type="text"
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="مثال: سند ملكية عقار، صورة بطاقة، عقد إيجار Word، أو حكم ابتدائي PDF"
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label className="font-medium text-slate-600 dark:text-slate-400">
                    التصنيف القانوني
                  </label>
                  <button
                    type="button"
                    onClick={() => setCustomCategoryMode(!customCategoryMode)}
                    className="text-amber-800 dark:text-amber-400 hover:underline"
                  >
                    {customCategoryMode ? 'العودة لقائمة التصنيفات' : 'إدخال تصنيف مخصص'}
                  </button>
                </div>
                {customCategoryMode ? (
                  <input
                    type="text"
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value)}
                    placeholder="أدخل تصنيفاً مخصصاً..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                ) : (
                  <select
                    value={
                      CASE_DOCUMENT_CATEGORIES.includes(
                        docCategory as (typeof CASE_DOCUMENT_CATEGORIES)[number]
                      )
                        ? docCategory
                        : ''
                    }
                    onChange={(e) => setDocCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {!CASE_DOCUMENT_CATEGORIES.includes(
                      docCategory as (typeof CASE_DOCUMENT_CATEGORIES)[number]
                    ) && (
                      <option value="">
                        {docCategory ? `${docCategory} (مخصص)` : 'اختر التصنيف القانوني'}
                      </option>
                    )}
                    {CASE_DOCUMENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* AI Analysis Preview */}
            {draftAnalysis && (
              <div className="p-3 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-700 dark:text-slate-300">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      نتيجة التصنيف الذكي:
                    </span>{' '}
                    <span className="font-semibold text-amber-800 dark:text-amber-400">
                      {draftAnalysis.category}
                    </span>
                    {draftAnalysis.reason && (
                      <>
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {draftAnalysis.reason}
                        </span>
                      </>
                    )}
                  </div>
                  {draftAnalysis.suggestedTitle &&
                    draftAnalysis.suggestedTitle !== docTitle.trim() && (
                      <button
                        type="button"
                        onClick={() => setDocTitle(draftAnalysis.suggestedTitle)}
                        className="text-[11px] font-medium text-amber-800 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
                      >
                        اعتماد العنوان المقترح: «{draftAnalysis.suggestedTitle}»
                      </button>
                    )}
                </div>

                {draftAnalysis.summary && (
                  <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                    {draftAnalysis.summary}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
                  {draftAnalysis.keyEntities.parties.length > 0 && (
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">الأطراف: </span>
                      {draftAnalysis.keyEntities.parties.join('، ')}
                    </div>
                  )}
                  {draftAnalysis.keyEntities.dates.length > 0 && (
                    <div className="font-mono-num">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">التواريخ: </span>
                      {draftAnalysis.keyEntities.dates.join(' · ')}
                    </div>
                  )}
                  {draftAnalysis.keyEntities.amounts.length > 0 && (
                    <div className="font-mono-num">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">المبالغ: </span>
                      {draftAnalysis.keyEntities.amounts.join(' · ')}
                    </div>
                  )}
                  {draftAnalysis.keyEntities.references.length > 0 && (
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">المراجع: </span>
                      {draftAnalysis.keyEntities.references.join(' · ')}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Extracted Text Area */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>النص المستخرج (قابل للبحث والمراجعة والتعديل)</span>
                <span className="font-mono-num">
                  {countDocumentWords(docExtractedText)} كلمة
                </span>
              </div>
              <textarea
                rows={4}
                value={docExtractedText}
                onChange={(e) => setDocExtractedText(e.target.value)}
                placeholder="النص المستخرج من PDF / الصور / Word / ZIP، أو الصق نص المستند هنا لتحليله وتصنيفه..."
                className="w-full px-3 py-2 text-xs leading-relaxed border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="submit"
                disabled={extractBusy || classifyBusy || savingNewDoc || !docTitle.trim()}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-md hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>
                  {savingNewDoc
                    ? 'جارٍ الحفظ...'
                    : pendingFileBase64
                    ? 'حفظ المكمل والملف الأصلي في القضية'
                    : 'حفظ المستند في ملف القضية'}
                </span>
              </button>
            </div>
          </form>

          {/* Batch Multi-File Supplements Queue */}
          {batchQueue.length > 0 && (
            <div className="border border-amber-300 dark:border-amber-800 rounded-lg bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100">
                    قائمة إرفاق المكملات المتعددة ({batchQueue.length} ملفات)
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    راجع أسماء المكملات وتصنيفاتها ثم اضغط حفظ جميع المكملات ليتم استخراج نصوصها وتخزين ملفاتها الأصلية تلقائياً.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => {
                      setBatchQueue([]);
                      setBatchNotice('');
                    }}
                    className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 disabled:opacity-50"
                  >
                    مسح القائمة
                  </button>
                  <button
                    type="button"
                    disabled={
                      batchBusy ||
                      batchQueue.every((item) => item.status === 'saved')
                    }
                    onClick={handleProcessBatchQueue}
                    className="px-3.5 py-1.5 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {batchBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {batchBusy ? 'جارٍ معالجة وحفظ المكملات...' : 'استخراج وحفظ جميع المكملات'}
                    </span>
                  </button>
                </div>
              </div>

              {batchNotice && (
                <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-400">
                  {batchNotice}
                </p>
              )}

              <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-950">
                {batchQueue.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                  >
                    <div className="md:col-span-4 flex items-center gap-2 min-w-0">
                      {renderFileFormatIcon(item.file.name, item.file.type, item.attachmentType)}
                      <div className="min-w-0">
                        <input
                          type="text"
                          disabled={item.status === 'processing' || item.status === 'saved'}
                          value={item.title}
                          onChange={(e) =>
                            setBatchQueue((prev) =>
                              prev.map((q) =>
                                q.id === item.id ? { ...q, title: e.target.value } : q
                              )
                            )
                          }
                          className="w-full px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5 font-mono-num">
                          {item.file.name} · {formatFileSizeAr(item.sizeBytes)}
                        </p>
                      </div>
                    </div>

                    <div className="md:col-span-4">
                      <select
                        disabled={item.status === 'processing' || item.status === 'saved'}
                        value={item.category}
                        onChange={(e) =>
                          setBatchQueue((prev) =>
                            prev.map((q) =>
                              q.id === item.id ? { ...q, category: e.target.value } : q
                            )
                          )
                        }
                        className="w-full px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {CASE_DOCUMENT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-4 flex items-center justify-between md:justify-end gap-2">
                      {item.status === 'pending' && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          بانتظار الحفظ
                        </span>
                      )}
                      {item.status === 'processing' && (
                        <span className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>جارٍ المعالجة...</span>
                        </span>
                      )}
                      {item.status === 'saved' && (
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          <span>تم الحفظ</span>
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="text-[11px] text-red-700 dark:text-red-400 truncate max-w-[180px]" title={item.error}>
                          {item.error || 'تعذر الحفظ'}
                        </span>
                      )}

                      {item.status !== 'processing' && (
                        <button
                          type="button"
                          onClick={() =>
                            setBatchQueue((prev) => prev.filter((q) => q.id !== item.id))
                          }
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          title="إزالة من الدفعة"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search, Format Filter Bar, Category Segmented Filter & Bulk Auto-Classify */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في عنوان المستند، التصنيف، اسم الملف، أو النص المستخرج..."
              className="w-full pr-9 pl-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400"
            />
          </div>

          {canManageDocuments && stats.unclassifiedCount > 0 && (
            <button
              type="button"
              disabled={bulkClassifyBusy}
              onClick={handleBulkAutoClassify}
              className="px-3 py-2 text-xs font-medium border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-md hover:bg-amber-100/80 dark:hover:bg-amber-950/70 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {bulkClassifyBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>
                {bulkClassifyBusy
                  ? 'جارٍ التصنيف الجماعي...'
                  : `تصنيف المستندات العامة آلياً (${stats.unclassifiedCount})`}
              </span>
            </button>
          )}
        </div>

        {bulkStatusNotice && (
          <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-400">
            {bulkStatusNotice}
          </p>
        )}

        {/* Format Type Filter Bar */}
        {documents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            {(
              [
                { id: 'all', label: 'جميع الصيغ', count: documents.length },
                { id: 'word', label: 'Word', count: stats.attachmentTypeCounts.word },
                { id: 'pdf', label: 'PDF', count: stats.attachmentTypeCounts.pdf },
                { id: 'image', label: 'صور', count: stats.attachmentTypeCounts.image },
                { id: 'archive', label: 'ZIP أرشيف', count: stats.attachmentTypeCounts.archive },
                { id: 'text', label: 'نصي', count: stats.attachmentTypeCounts.text },
              ] as const
            )
              .filter((f) => f.id === 'all' || f.count > 0 || f.id === 'word' || f.id === 'pdf' || f.id === 'image')
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAttachmentTypeFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    attachmentTypeFilter === item.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label} <span className="font-mono-num">({item.count})</span>
                </button>
              ))}
          </div>
        )}

        {/* Category Segmented Filter Buttons */}
        {documents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              كل التصنيفات <span className="font-mono-num">({documents.length})</span>
            </button>
            {stats.categoryCounts.map((item) => (
              <button
                key={item.category}
                type="button"
                onClick={() => setCategoryFilter(item.category)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === item.category
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.category} <span className="font-mono-num">({item.count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Document Rows List */}
      {documents.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400">
          لا توجد مستندات أو مكملات مرفقة بهذه القضية بعد. ارفع ملفاً (Word / PDF / صورة) أعلاه لحفظه واستخراج نصه وتصنيفه آلياً.
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg space-y-2 text-xs text-slate-500 dark:text-slate-400">
          <p>لا توجد مستندات تطابق معايير البحث أو الصيغة أو التصنيف المختارة.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCategoryFilter('all');
              setAttachmentTypeFilter('all');
            }}
            className="text-amber-800 dark:text-amber-400 font-medium hover:underline"
          >
            إعادة ضبط البحث والتصفية
          </button>
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-950/60">
          {filteredDocuments.map((d) => {
            const isExpanded = Boolean(expandedDocIds[d.id]);
            const wordCount = countDocumentWords(d.extractedText);
            const analysis = docAnalyses[d.id];
            const isClassifyingThis = classifyingDocId === d.id;
            const docAttType = d.attachmentType ?? detectAttachmentType(d.fileName, d.mimeType);
            const isLoadingBinary = loadingFileId === d.id;

            return (
              <div key={d.id} className="p-3.5 text-xs space-y-2.5">
                {editingDocId === d.id ? (
                  <form
                    onSubmit={handleSaveEditDocument}
                    className="space-y-3 bg-slate-50 dark:bg-slate-900 p-3 rounded-md border border-slate-200 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        تعديل بيانات المكمل أو إرفاق / استبدال الملف الأصلي
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingDocId(null)}
                        className="text-slate-500 hover:text-slate-800 dark:text-slate-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={editDocTitle}
                        onChange={(e) => setEditDocTitle(e.target.value)}
                        placeholder="عنوان المستند *"
                        className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                      <select
                        value={
                          CASE_DOCUMENT_CATEGORIES.includes(
                            editDocCategory as (typeof CASE_DOCUMENT_CATEGORIES)[number]
                          )
                            ? editDocCategory
                            : '__custom__'
                        }
                        onChange={(e) => {
                          if (e.target.value !== '__custom__') {
                            setEditDocCategory(e.target.value);
                          }
                        }}
                        className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        {!CASE_DOCUMENT_CATEGORIES.includes(
                          editDocCategory as (typeof CASE_DOCUMENT_CATEGORIES)[number]
                        ) && (
                          <option value="__custom__">{editDocCategory || 'تصنيف مخصص'}</option>
                        )}
                        {CASE_DOCUMENT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <label className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {editDocBusy
                            ? 'جارٍ المعالجة...'
                            : `إرفاق/استبدال (${editDocFileName})`}
                        </span>
                        <input
                          type="file"
                          accept=".docx,.doc,.zip,.pdf,image/*,.txt,.md"
                          onChange={handleReplaceDocUpload}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {editDocNotice && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        {editDocNotice}
                      </p>
                    )}

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] text-slate-600 dark:text-slate-400">
                          النص المستخرج (قابل للتعديل)
                        </label>
                        <button
                          type="button"
                          disabled={editDocBusy}
                          onClick={handleReclassifyEditDoc}
                          className="text-[11px] font-medium text-amber-800 dark:text-amber-400 hover:underline flex items-center gap-1"
                        >
                          <Bot className="w-3 h-3" />
                          <span>إعادة التصنيف بالذكاء الاصطناعي</span>
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        value={editDocExtractedText}
                        onChange={(e) => setEditDocExtractedText(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingDocId(null)}
                        className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={savingEditDoc || editDocBusy}
                        className="px-3 py-1.5 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60"
                      >
                        {savingEditDoc ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {/* Row Header & Clean Unboxed Metadata */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5">
                          {renderFileFormatIcon(d.fileName, d.mimeType, docAttType)}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <h4 className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            {d.title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-amber-800 dark:text-amber-400">
                              {d.category || 'غير مصنف'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {ATTACHMENT_TYPE_LABELS_AR[docAttType]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[200px]">{d.fileName}</span>
                            {d.fileSizeBytes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">
                                  {formatFileSizeAr(d.fileSizeBytes)}
                                </span>
                              </>
                            )}
                            {d.hasStoredFile && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                  نسخة أصلية محفوظة
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">
                              {wordCount > 0 ? `${wordCount} كلمة` : 'بدون نص مستخرج'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>بواسطة {d.uploadedByName}</span>
                          </div>
                        </div>
                      </div>

                      {/* Single-line Functional Action Controls */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {d.hasStoredFile && (
                          <>
                            <button
                              type="button"
                              disabled={isLoadingBinary}
                              onClick={() => handleOpenSupplementPreview(d)}
                              className="px-2.5 py-1 text-[11px] font-medium border border-blue-300 dark:border-blue-800 rounded bg-blue-50/70 dark:bg-blue-950/30 text-blue-900 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-950/60 disabled:opacity-50 flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              {isLoadingBinary ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                              <span>معاينة الملف</span>
                            </button>

                            <button
                              type="button"
                              disabled={isLoadingBinary}
                              onClick={() => handleDownloadSupplement(d)}
                              className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3 h-3" />
                              <span>تحميل</span>
                            </button>
                          </>
                        )}

                        {d.extractedText && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDocIds((prev) => ({ ...prev, [d.id]: !prev[d.id] }))
                            }
                            className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                            <span>{isExpanded ? 'إخفاء النص' : 'عرض النص'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isClassifyingThis}
                          onClick={() => handleClassifyExistingDocument(d)}
                          className="px-2.5 py-1 text-[11px] border border-amber-300 dark:border-amber-800 rounded bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950/60 disabled:opacity-50 flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          {isClassifyingThis ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Bot className="w-3 h-3" />
                          )}
                          <span>{isClassifyingThis ? 'جارٍ التحليل...' : 'تحليل وتصنيف AI'}</span>
                        </button>

                        {d.extractedText && (
                          <button
                            type="button"
                            onClick={() => handleCopyText(d.id, d.extractedText)}
                            className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            {copiedDocId === d.id ? (
                              <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedDocId === d.id ? 'تم النسخ' : 'نسخ النص'}</span>
                          </button>
                        )}

                        {d.extractedText && onSendDocumentToDraftEditor && (
                          <button
                            type="button"
                            onClick={() => onSendDocumentToDraftEditor(d)}
                            className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <FilePenLine className="w-3 h-3" />
                            <span>للمحرر</span>
                          </button>
                        )}

                        {canManageDocuments && (
                          <button
                            type="button"
                            onClick={() => openEditDocument(d)}
                            className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>تعديل</span>
                          </button>
                        )}

                        {canDeleteDocuments && (
                          confirmDeleteDocId === d.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingDocId === d.id}
                                onClick={() => handleDeleteDocument(d)}
                                className="px-2.5 py-1 text-[11px] bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                              >
                                {deletingDocId === d.id ? '...' : 'تأكيد الحذف'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDocId(null)}
                                className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDocId(d.id)}
                              className="px-2.5 py-1 text-[11px] border border-red-200 dark:border-red-900/60 rounded text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>حذف</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {/* Inline AI Classification & Entities Panel */}
                    {analysis && (
                      <div className="p-3 rounded-md bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50 space-y-2 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-slate-800 dark:text-slate-200">
                            <span className="font-bold">التصنيف المقترح: </span>
                            <span className="font-semibold text-amber-900 dark:text-amber-300">
                              {analysis.category}
                            </span>
                            {analysis.reason && (
                              <>
                                <span aria-hidden="true" className="mx-1.5 text-slate-400">
                                  ·
                                </span>
                                <span className="text-slate-600 dark:text-slate-400">
                                  {analysis.reason}
                                </span>
                              </>
                            )}
                          </div>
                          {canManageDocuments &&
                            (analysis.category !== d.category ||
                              (analysis.suggestedTitle && analysis.suggestedTitle !== d.title)) && (
                              <div className="flex items-center gap-2">
                                {analysis.category !== d.category && (
                                  <button
                                    type="button"
                                    onClick={() => handleApplyAnalysisToSavedDoc(d, analysis, false)}
                                    className="px-2.5 py-1 bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 whitespace-nowrap"
                                  >
                                    اعتماد التصنيف ({analysis.category})
                                  </button>
                                )}
                                {analysis.suggestedTitle && analysis.suggestedTitle !== d.title && (
                                  <button
                                    type="button"
                                    onClick={() => handleApplyAnalysisToSavedDoc(d, analysis, true)}
                                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                                  >
                                    اعتماد العنوان المقترح أيضاً
                                  </button>
                                )}
                              </div>
                            )}
                        </div>

                        {analysis.summary && (
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                            {analysis.summary}
                          </p>
                        )}

                        {(analysis.keyEntities.parties.length > 0 ||
                          analysis.keyEntities.dates.length > 0 ||
                          analysis.keyEntities.amounts.length > 0 ||
                          analysis.keyEntities.references.length > 0) && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-amber-200/60 dark:border-amber-900/40 text-slate-600 dark:text-slate-400">
                            {analysis.keyEntities.parties.length > 0 && (
                              <span>
                                <strong className="text-slate-800 dark:text-slate-200">الأطراف:</strong>{' '}
                                {analysis.keyEntities.parties.join('، ')}
                              </span>
                            )}
                            {analysis.keyEntities.dates.length > 0 && (
                              <span className="font-mono-num">
                                <strong className="text-slate-800 dark:text-slate-200">التواريخ:</strong>{' '}
                                {analysis.keyEntities.dates.join(' · ')}
                              </span>
                            )}
                            {analysis.keyEntities.amounts.length > 0 && (
                              <span className="font-mono-num">
                                <strong className="text-slate-800 dark:text-slate-200">المبالغ:</strong>{' '}
                                {analysis.keyEntities.amounts.join(' · ')}
                              </span>
                            )}
                            {analysis.keyEntities.references.length > 0 && (
                              <span>
                                <strong className="text-slate-800 dark:text-slate-200">المراجع:</strong>{' '}
                                {analysis.keyEntities.references.join(' · ')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Expandable Extracted Text Viewer */}
                    {isExpanded && d.extractedText && (
                      <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                        {d.extractedText}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Supplement Preview Modal (Word / PDF / Image) */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`معاينة الملف: ${previewDoc.title}`}
        >
          <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {renderFileFormatIcon(
                  previewDoc.fileName,
                  previewDoc.mimeType,
                  previewAttachmentType || undefined
                )}
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {previewDoc.title}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono-num">
                    {previewDoc.fileName} ·{' '}
                    {ATTACHMENT_TYPE_LABELS_AR[previewAttachmentType || 'text']}
                    {previewDoc.fileSizeBytes
                      ? ` · ${formatFileSizeAr(previewDoc.fileSizeBytes)}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {previewAttachmentType === 'image' && previewBlobUrl && !previewBusy && (
                  <div className="flex items-center gap-1 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setImageZoomIndex((prev) => Math.max(0, prev - 1))}
                      disabled={imageZoomIndex <= 0}
                      className="p-0.5 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      title="تصغير"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-num px-1 text-slate-700 dark:text-slate-300">
                      {ZOOM_LEVEL_PERCENT[imageZoomIndex]}%
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setImageZoomIndex((prev) =>
                          Math.min(ZOOM_LEVEL_CLASSES.length - 1, prev + 1)
                        )
                      }
                      disabled={imageZoomIndex >= ZOOM_LEVEL_CLASSES.length - 1}
                      className="p-0.5 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      title="تكبير"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageZoomIndex(2)}
                      className="p-0.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      title="الحجم الافتراضي"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {previewAttachmentType === 'word' &&
                  previewDoc.extractedText &&
                  onSendDocumentToDraftEditor && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetDoc = previewDoc;
                        handleClosePreviewModal();
                        onSendDocumentToDraftEditor(targetDoc);
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-md hover:bg-amber-100/80 flex items-center gap-1.5"
                    >
                      <FilePenLine className="w-3.5 h-3.5" />
                      <span>فتح في المحرر</span>
                    </button>
                  )}

                {previewBlobUrl && (
                  <a
                    href={previewBlobUrl}
                    download={previewDoc.fileName || `${previewDoc.title}.bin`}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-md hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تحميل الملف الأصلي</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={handleClosePreviewModal}
                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="إغلاق المعاينة"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Viewer Body */}
            <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950/80">
              {previewBusy ? (
                <div className="h-72 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-700 dark:text-amber-400" />
                  <span>جارٍ استرجاع الملف الأصلي وتجهيز المعاينة...</span>
                </div>
              ) : previewError ? (
                <div className="p-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300 space-y-2">
                  <p className="font-semibold">تعذر عرض المعاينة المباشرة لهذا المكمل</p>
                  <p>{previewError}</p>
                </div>
              ) : previewAttachmentType === 'image' && previewBlobUrl ? (
                <div className="flex items-start justify-center min-h-[300px] overflow-auto">
                  <img
                    src={previewBlobUrl}
                    alt={previewDoc.title}
                    className={`${ZOOM_LEVEL_CLASSES[imageZoomIndex]} h-auto rounded border border-slate-200 dark:border-slate-800 bg-white shadow-sm`}
                  />
                </div>
              ) : previewAttachmentType === 'pdf' && previewBlobUrl ? (
                <div className="space-y-2">
                  <iframe
                    src={previewBlobUrl}
                    title={previewDoc.title}
                    className="w-full h-[70vh] rounded-md border border-slate-200 dark:border-slate-800 bg-white"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                    في حال لم يظهر عارض PDF في متصفحك، استخدم زر «تحميل الملف الأصلي» أعلاه لفتحه مباشرة.
                  </p>
                </div>
              ) : previewAttachmentType === 'word' && previewDocxHtml ? (
                <iframe
                  sandbox=""
                  srcDoc={previewDocxHtml}
                  title={previewDoc.title}
                  className="w-full h-[70vh] rounded-md border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : (
                <div className="p-4 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {previewDoc.extractedText ||
                    'تم حفظ الملف الأصلي بنجاح. استخدم زر «تحميل الملف الأصلي» أعلاه لفتح الملف على جهازك.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
