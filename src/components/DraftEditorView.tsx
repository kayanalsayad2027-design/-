import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FilePenLine,
  Sparkles,
  CheckCircle2,
  Download,
  Printer,
  History,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  Upload,
  Eye,
  ImageIcon,
  RotateCcw,
  X,
  Mic,
  Square,
  FileAudio,
  FileImage,
  FileText,
  FolderUp,
  FolderDown,
  BookmarkPlus,
  BookMarked,
  CloudUpload,
  Trash2,
  Pencil,
  GraduationCap,
  Award,
  FileCode,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  executeLegalAgentLocally,
  parseLetterheadLocally,
} from '../lib/clientLegalEngine.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import {
  buildLegalDraftPrintHtml,
  compressLogoImageFile,
  estimateA4PageCount,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
  saveLocalLetterheadFallback,
  wrapOfficialA4HtmlDocument,
} from '../lib/letterhead.ts';
import {
  FONT_SIZE_CLASSES,
  LINE_SPACING_CLASSES,
  READING_CONTRAST_THEMES,
  ReadingControlsToolbar,
  type ReadingContrastTheme,
  type ReadingFontSize,
  type ReadingLineSpacing,
} from '../lib/readingThemes.tsx';
import {
  A4_SHEET_HEIGHT_CLASSES,
  A4_SHEET_WIDTH_CLASSES,
  DocumentLetterheadPreview,
  type A4ZoomPreset,
} from './DocumentLetterheadPreview.tsx';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  loadEncryptedOfflineMutations,
  saveEncryptedOfflineMutations,
} from '../lib/offlineSync.ts';
import {
  addCaseDocument,
  approveLegalDraft,
  deleteCustomClause,
  listDraftVersions,
  loadCaseBundle,
  makeId,
  reopenApprovedDraft,
  saveAgentTraining,
  saveCustomClause,
  saveLegalDraft,
  updateFirmProfileAndLetterhead,
} from '../services/firmService.ts';
import { computeLineDiff } from '../lib/lineDiff.ts';
import {
  CUSTOM_CLAUSE_CATEGORY_LABELS_AR,
  ROLE_PERMISSIONS,
  type AgentExecutionResponse,
  type AgentTrainingEntry,
  type ClientRecord,
  type CustomClause,
  type CustomClauseCategory,
  type DraftVersion,
  type Firm,
  type FirmMember,
  type LegalCase,
  type LegalDocType,
  type LegalDraft,
  type OfflineDraftMutation,
  type YemeniLegislation,
} from '../types/legal.ts';

const DOC_TEMPLATES: Record<LegalDocType, string> = {
  'صحيفة دعوى': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس المحكمة الابتدائية الموقر
السلام عليكم ورحمة الله وبركاته

مقدمة من: [اسم المدعي] — بصفته: [مدعياً] — وكيله المحامي: [اسم المحامي]
ضد: [اسم المدعى عليه] — وموطنه: [العنوان]

الموضوع: صحيفة دعوى [نوع الدعوى]

أولاً: الوقائع:
[اكتب وقائع النزاع بتسلسل زمني واضح]

ثانياً: الأسانيد الشرعية والقانونية:
استناداً إلى أحكام القانون اليمني والمادة (104) من قانون المرافعات والتنفيذ المدني...

ثالثاً: الطلبات:
لما تقدم نلتمس من عدالتكم الحكم بالآتي:
1. قبول الدعوى شكلاً وموضوعاً.
2. إلزام المدعى عليه بـ...
3. إلزامه بمصاريف الدعوى وأتعاب المحاماة.

وتفضلوا بقبول فائق الاحترام،،،`,
  'مذكرة جوابية': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس المحكمة الموقر

مذكرة جوابية في القضية رقم ([رقم القضية])
مقدمة من المدعى عليه: [الاسم]
رداً على دعوى المدعي: [الاسم]

أولاً: الدفوع الشكلية (عملاً بالمادة 185 مرافعات):
[بيان الدفوع الشكلية قبل الخوض في الموضوع]

ثانياً: الرد الموضوعي على وقائع الدعوى:
[تفنيد ادعاءات المدعي مدعوماً بالمستندات]

ثالثاً: الطلبات:
نلتمس الحكم برفض الدعوى لعدم قيامها على سند شرعي أو قانوني صحيح.`,
  'مذكرة دفاع': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس الدائرة المحترم

مذكرة دفاع ختامية في القضية رقم ([رقم القضية])

أولاً: خلاصة وقائع الدفاع:
...

ثانياً: الأسانيد القانونية والشرعية:
...

ثالثاً: الطلبات الختامية:
...`,
  'مذكرة استئناف': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس محكمة الاستئناف الموقر

لائحة استئناف على الحكم الابتدائي رقم ([رقم الحكم]) الصادر بتاريخ [التاريخ]
مقدمة من المستأنف: [الاسم]
ضد المستأنف ضده: [الاسم]

أولاً: قبول الاستئناف شكلاً (عملاً بالمادة 279 مرافعات / 417 إجراءات جزائية):
تم تقديم الاستئناف خلال الميعاد القانوني المقرر.

ثانياً: أسباب الاستئناف:
1. الخطأ في تطبيق القانون وتأويله.
2. القصور في التسبيب والفساد في الاستدلال.

ثالثاً: الطلبات:
نلتمس قبول الاستئناف شكلاً وفي الموضوع إلغاء الحكم المستأنف والقضاء مجدداً بـ...`,
  'طلب قضائي': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس المحكمة الموقر

طلب قضائي عاجل في القضية رقم ([رقم القضية])
الموضوع: [طلب حجز تحفظي / منع سفر / ضم مستندات]

الوقائع والأسباب:
...

الطلبات:
...`,
  'مذكرة تعقيب': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس الدائرة الموقر

مذكرة تعقيب على رد الخصم في القضية رقم ([رقم القضية])
...`,
  'إنذار قانوني': `إنذار قانوني رسمي
المنذِر: [الاسم]
المنذَر إليه: [الاسم]

ننذركم بضرورة الوفاء بالالتزام التعاقدي المتمثل في [...] خلال مهلة قدرها [...] من تاريخ تسلم هذا الإنذار، وإلا اضطررنا لاتخاذ كافة الإجراءات القضائية اللازمة.`,
  'عقد واتفاقية': `بسم الله الرحمن الرحيم
عقد اتفاق [نوع العقد]

إنه في يوم [اليوم] الموافق [التاريخ] تم الاتفاق بين كل من:
الطرف الأول: [...]
الطرف الثاني: [...]

البند الأول: التمهيد (يعتبر جزءاً لا يتجزأ من العقد)
البند الثاني: موضوع العقد والتزامات الطرفين
البند الثالث: المقابل المالي وطريقة السداد
البند الرابع: القانون الواجب التطبيق وتسوية المنازعات وفق القوانين اليمنية.`,
};

interface DraftEditorViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  customLaws: YemeniLegislation[];
  customClauses?: CustomClause[];
  initialDraftSeed?: {
    title: string;
    content: string;
    caseId?: string;
    citation?: string;
    citations?: string[];
  } | null;
  agentTrainings?: AgentTrainingEntry[];
  onNavigateToAgents?: () => void;
  onRefresh: () => Promise<void>;
}

export const DraftEditorView: React.FC<DraftEditorViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  drafts,
  customLaws,
  customClauses = [],
  initialDraftSeed,
  agentTrainings = [],
  onNavigateToAgents,
  onRefresh,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [docType, setDocType] = useState<LegalDocType>('صحيفة دعوى');
  const [title, setTitle] = useState('مسودة صحيفة دعوى جديدة');
  const [caseId, setCaseId] = useState('');
  const [clientId, setClientId] = useState('');
  const [content, setContent] = useState(DOC_TEMPLATES['صحيفة دعوى']);
  const [citations, setCitations] = useState<string[]>([]);
  const [status, setStatus] = useState<'draft' | 'approved'>('draft');
  const [version, setVersion] = useState(1);
  const [editorFontSize, setEditorFontSize] = useState<ReadingFontSize>('base');
  const [editorLineSpacing, setEditorLineSpacing] = useState<ReadingLineSpacing>('relaxed');
  const [editorContrastTheme, setEditorContrastTheme] = useState<ReadingContrastTheme>('standard');

  const editorFontSizeClass = FONT_SIZE_CLASSES[editorFontSize];
  const editorLineSpacingClass = LINE_SPACING_CLASSES[editorLineSpacing];
  const editorContrastConfig = READING_CONTRAST_THEMES[editorContrastTheme];

  const [versions, setVersions] = useState<DraftVersion[]>([]);
  const [compareVerA, setCompareVerA] = useState<number | null>(null);
  const [compareVerB, setCompareVerB] = useState<number | null>(null);
  const [showCompare, setShowCompare] = useState(false);

  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [offlineQueue, setOfflineQueue] = useState<OfflineDraftMutation[]>([]);
  const [conflictItem, setConflictItem] = useState<{
    local: OfflineDraftMutation;
    remote: LegalDraft;
  } | null>(null);

  const [reviewReport, setReviewReport] = useState<AgentExecutionResponse | null>(null);
  const [evaluatorReport, setEvaluatorReport] = useState<AgentExecutionResponse | null>(null);
  const [evaluatingPetition, setEvaluatingPetition] = useState(false);
  const [contentBackupBeforeEval, setContentBackupBeforeEval] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const letterheadStorageKey = `yla_letterhead_${firm.id}`;
  const defaultSubtitle = `ترخيص محاماة رقم: ${firm.licenseNumber || 'معتمد'} · مدينة ${firm.city}`;
  const defaultFooterNote = 'جميع الحقوق محفوظة · صادر عبر منصة المحامي الشاطر';
  const defaultStampText = 'ختم المكتب / توقيع المحامي';

  const resolvedCloudLh = useMemo(() => resolveFirmLetterhead(firm), [firm]);
  const [showLetterheadModal, setShowLetterheadModal] = useState(false);
  const [editorViewMode, setEditorViewMode] = useState<'edit' | 'preview'>('edit');
  const [showFullDraftPreview, setShowFullDraftPreview] = useState(false);
  const [lhFirmName, setLhFirmName] = useState(resolvedCloudLh.firmName);
  const [lhSubtitle, setLhSubtitle] = useState(resolvedCloudLh.subtitle);
  const [lhFooterNote, setLhFooterNote] = useState(resolvedCloudLh.footerNote);
  const [lhStampText, setLhStampText] = useState(resolvedCloudLh.stampText);
  const [lhLogoBase64, setLhLogoBase64] = useState<string>(resolvedCloudLh.logoBase64);
  const [syncingLhCloud, setSyncingLhCloud] = useState(false);

  const [showEvaluatorDiff, setShowEvaluatorDiff] = useState(false);
  const [showQuickTrainingModal, setShowQuickTrainingModal] = useState(false);
  const [quickTrainingTitle, setQuickTrainingTitle] = useState('');
  const [quickTrainingInstruction, setQuickTrainingInstruction] = useState('');
  const [savingQuickTraining, setSavingQuickTraining] = useState(false);

  const petitionEvaluatorTrainings = useMemo(() => {
    return agentTrainings.filter(
      (t) => t.isActive && (t.targetAgentId === 'all' || t.targetAgentId === 'petition_evaluator')
    );
  }, [agentTrainings]);

  const evaluatorDiffLines = useMemo(() => {
    if (!evaluatorReport?.structuredOutput?.detailedResult) return [];
    return computeLineDiff(content, String(evaluatorReport.structuredOutput.detailedResult));
  }, [content, evaluatorReport]);

  const evaluatorCompliance = useMemo(() => {
    if (!evaluatorReport) return null;
    const warningsCount = evaluatorReport.warnings.length;
    if (warningsCount === 0) {
      return {
        score: 95,
        label: 'مستوفية للأركان بدرجة ممتازة',
        color: 'text-emerald-800 bg-emerald-100 dark:text-emerald-200 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-800',
      };
    }
    if (warningsCount === 1) {
      return {
        score: 85,
        label: 'جيدة مع ملاحظة تتطلب التدقيق',
        color: 'text-amber-800 bg-amber-100 dark:text-amber-200 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800',
      };
    }
    if (warningsCount === 2) {
      return {
        score: 75,
        label: 'متوسطة تتطلب استيفاء بيانات',
        color: 'text-amber-900 bg-amber-100 dark:text-amber-200 dark:bg-amber-950/80 border border-amber-300 dark:border-amber-800',
      };
    }
    return {
      score: 60,
      label: 'تتطلب تصحيحاً واستكمالاً للأركان',
      color: 'text-red-800 bg-red-100 dark:text-red-200 dark:bg-red-950/70 border border-red-300 dark:border-red-800',
    };
  }, [evaluatorReport]);

  // Bidirectional Case & Custom Clauses Library States
  const [importingCaseBusy, setImportingCaseBusy] = useState(false);
  const [archivingCaseBusy, setArchivingCaseBusy] = useState(false);
  const [showClausesModal, setShowClausesModal] = useState(false);
  const [clauseSearch, setClauseSearch] = useState('');
  const [clauseFilterCat, setClauseFilterCat] = useState<CustomClauseCategory | 'all'>('all');
  const [editingClauseId, setEditingClauseId] = useState<string | null>(null);
  const [clauseTitleInput, setClauseTitleInput] = useState('');
  const [clauseCategoryInput, setClauseCategoryInput] =
    useState<CustomClauseCategory>('formal_defense');
  const [clauseContentInput, setClauseContentInput] = useState('');
  const [savingClauseBusy, setSavingClauseBusy] = useState(false);
  const [wordPreviewModalOpen, setWordPreviewModalOpen] = useState(false);
  const [wordPreviewInitialTab, setWordPreviewInitialTab] = useState<'preview' | 'pdf' | 'edit'>('preview');
  const [inlineA4Format, setInlineA4Format] = useState<'word' | 'pdf'>('word');
  const [inlineA4Zoom, setInlineA4Zoom] = useState<A4ZoomPreset>('100');
  const [modalA4Format, setModalA4Format] = useState<'word' | 'pdf'>('word');
  const [modalA4Zoom, setModalA4Zoom] = useState<A4ZoomPreset>('100');

  const draftEstimatedPages = useMemo(
    () =>
      estimateA4PageCount({
        content,
        citationsCount: citations.length,
      }),
    [content, citations.length]
  );

  const draftPdfSrcDoc = useMemo(() => {
    const html = buildLegalDraftPrintHtml({
      letterhead: {
        firmName: lhFirmName,
        subtitle: lhSubtitle,
        footerNote: lhFooterNote,
        stampText: lhStampText,
        logoBase64: lhLogoBase64,
      },
      docType,
      title,
      status,
      version,
      content,
      citations,
    });
    return wrapOfficialA4HtmlDocument(html, `${docType} — ${title}`);
  }, [lhFirmName, lhSubtitle, lhFooterNote, lhStampText, lhLogoBase64, docType, title, status, version, content, citations]);

  useEffect(() => {
    setLhFirmName(resolvedCloudLh.firmName);
    setLhSubtitle(resolvedCloudLh.subtitle);
    setLhFooterNote(resolvedCloudLh.footerNote);
    setLhStampText(resolvedCloudLh.stampText);
    setLhLogoBase64(resolvedCloudLh.logoBase64);
  }, [resolvedCloudLh]);

  useEffect(() => {
    try {
      const cfg = {
        firmName: lhFirmName,
        subtitle: lhSubtitle,
        footerNote: lhFooterNote,
        stampText: lhStampText,
        logoBase64: lhLogoBase64,
      };
      localStorage.setItem(letterheadStorageKey, JSON.stringify(cfg));
      saveLocalLetterheadFallback(cfg);
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [letterheadStorageKey, lhFirmName, lhSubtitle, lhFooterNote, lhStampText, lhLogoBase64]);

  const handleResetLetterhead = () => {
    setLhFirmName(firm.name);
    setLhSubtitle(defaultSubtitle);
    setLhFooterNote(defaultFooterNote);
    setLhStampText(defaultStampText);
    setLhLogoBase64('');
  };

  const handleSyncLetterheadToCloud = async () => {
    if (!perms.canManageFirm) return;
    setSyncingLhCloud(true);
    setLhAiError('');
    setLhAiFeedback('');
    try {
      await updateFirmProfileAndLetterhead(
        firm.id,
        {
          name: lhFirmName.trim() || firm.name,
          letterheadSubtitle: lhSubtitle.trim(),
          letterheadFooterNote: lhFooterNote.trim(),
          letterheadStampText: lhStampText.trim(),
          letterheadLogoBase64: lhLogoBase64,
        },
        currentMember.uid,
        currentMember.email
      );
      setLhAiFeedback(
        'تمت مزامنة الترويسة والشعار سحابياً على مستوى المكتب وتطبيقها في المحرر وملفات القضايا.'
      );
      await onRefresh();
    } catch (err) {
      setLhAiError(err instanceof Error ? err.message : 'تعذر حفظ الترويسة سحابياً.');
    } finally {
      setSyncingLhCloud(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('يرجى اختيار ملف صورة صالح (PNG, JPG, WebP).');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('حجم صورة الشعار يجب ألا يتجاوز 4 ميجابايت.');
      return;
    }
    try {
      const compressed = await compressLogoImageFile(file);
      setLhLogoBase64(compressed);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معالجة صورة الشعار.');
    }
  };

  // Multimodal AI Letterhead & Footer State (Prompt / Image / Word / PDF / Audio)
  const [lhAiMode, setLhAiMode] = useState<'prompt' | 'file' | 'audio'>('prompt');
  const [lhAiPrompt, setLhAiPrompt] = useState('');
  const [lhAiFileBase64, setLhAiFileBase64] = useState('');
  const [lhAiFileMime, setLhAiFileMime] = useState('');
  const [lhAiFileName, setLhAiFileName] = useState('');
  const [lhAiAudioUrl, setLhAiAudioUrl] = useState<string | null>(null);
  const [lhAiImagePreviewUrl, setLhAiImagePreviewUrl] = useState<string>('');
  const [lhAiBusy, setLhAiBusy] = useState(false);
  const [lhAiError, setLhAiError] = useState('');
  const [lhAiFeedback, setLhAiFeedback] = useState('');
  const [lhRecording, setLhRecording] = useState(false);
  const [lhRecordingSecs, setLhRecordingSecs] = useState(0);
  const lhMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const lhStreamRef = useRef<MediaStream | null>(null);
  const lhChunksRef = useRef<Blob[]>([]);
  const lhTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (lhTimerRef.current) window.clearInterval(lhTimerRef.current);
      if (lhStreamRef.current) {
        lhStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (lhAiAudioUrl) URL.revokeObjectURL(lhAiAudioUrl);
    };
  }, [lhAiAudioUrl]);

  const toBase64FromBuffer = (buffer: ArrayBuffer): string => {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  };

  const clearLhAiAttachment = () => {
    setLhAiFileBase64('');
    setLhAiFileMime('');
    setLhAiFileName('');
    setLhAiImagePreviewUrl('');
    if (lhAiAudioUrl) {
      URL.revokeObjectURL(lhAiAudioUrl);
      setLhAiAudioUrl(null);
    }
  };

  const handleLhAiFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLhAiError('');
    setLhAiFeedback('');
    if (file.size > 15 * 1024 * 1024) {
      setLhAiError('حجم الملف يتجاوز الحد الأقصى (15 ميجابايت).');
      return;
    }
    const lower = file.name.toLowerCase();
    const mime =
      file.type ||
      (lower.endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : lower.endsWith('.pdf')
        ? 'application/pdf'
        : lower.endsWith('.mp3')
        ? 'audio/mp3'
        : lower.endsWith('.wav')
        ? 'audio/wav'
        : lower.endsWith('.m4a')
        ? 'audio/mp4'
        : '');
    const buf = await file.arrayBuffer();
    const b64 = toBase64FromBuffer(buf);
    setLhAiFileBase64(b64);
    setLhAiFileMime(mime);
    setLhAiFileName(file.name);

    if (lhAiAudioUrl) {
      URL.revokeObjectURL(lhAiAudioUrl);
      setLhAiAudioUrl(null);
    }
    if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm)$/i.test(lower)) {
      setLhAiAudioUrl(URL.createObjectURL(file));
      setLhAiImagePreviewUrl('');
    } else if (mime.startsWith('image/')) {
      setLhAiImagePreviewUrl(`data:${mime};base64,${b64}`);
    } else {
      setLhAiImagePreviewUrl('');
    }
  };

  const startLhRecording = async () => {
    setLhAiError('');
    setLhAiFeedback('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setLhAiError('المتصفح لا يدعم التسجيل المباشر؛ يمكنك رفع ملف صوتي جاهز.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      lhStreamRef.current = stream;
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);
      lhChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) lhChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        if (lhTimerRef.current) {
          window.clearInterval(lhTimerRef.current);
          lhTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        lhStreamRef.current = null;
        const actualMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(lhChunksRef.current, { type: actualMime });
        if (blob.size > 15 * 1024 * 1024) {
          setLhAiError('التسجيل الصوتي تجاوز 15 ميجابايت.');
          return;
        }
        const buf = await blob.arrayBuffer();
        setLhAiFileBase64(toBase64FromBuffer(buf));
        setLhAiFileMime(actualMime);
        setLhAiFileName(`توجيه-صوتي-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`);
        setLhAiImagePreviewUrl('');
        if (lhAiAudioUrl) URL.revokeObjectURL(lhAiAudioUrl);
        setLhAiAudioUrl(URL.createObjectURL(blob));
      };
      lhMediaRecorderRef.current = recorder;
      recorder.start();
      setLhRecording(true);
      setLhRecordingSecs(0);
      lhTimerRef.current = window.setInterval(() => {
        setLhRecordingSecs((s) => s + 1);
      }, 1000);
    } catch {
      setLhAiError('تعذر الوصول للميكروفون. يرجى منح الإذن أو رفع ملف صوتي.');
    }
  };

  const stopLhRecording = () => {
    if (lhMediaRecorderRef.current && lhMediaRecorderRef.current.state !== 'inactive') {
      lhMediaRecorderRef.current.stop();
    }
    setLhRecording(false);
  };

  const useAttachedImageAsLogo = () => {
    if (!lhAiImagePreviewUrl) return;
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 360;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.width || 160) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 120) * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setLhLogoBase64(canvas.toDataURL('image/png'));
        } else {
          setLhLogoBase64(lhAiImagePreviewUrl);
        }
        setLhAiFeedback('تم اعتماد الصورة المرفقة كشعار للمكتب في الرأس.');
      } catch {
        setLhLogoBase64(lhAiImagePreviewUrl);
      }
    };
    img.src = lhAiImagePreviewUrl;
  };

  const handleApplyMultimodalLetterhead = async () => {
    if (!lhAiPrompt.trim() && !lhAiFileBase64) {
      setLhAiError('يرجى كتابة برومبت أو إرفاق صورة / Word / PDF / تسجيل صوتي.');
      return;
    }
    setLhAiBusy(true);
    setLhAiError('');
    setLhAiFeedback('');
    try {
      const token = await auth.currentUser?.getIdToken();
      let data: {
        firmName?: string;
        subtitle?: string;
        stampText?: string;
        footerNote?: string;
        summary?: string;
      };
      try {
        data = await postApiJson<{
          firmName?: string;
          subtitle?: string;
          stampText?: string;
          footerNote?: string;
          summary?: string;
        }>(
          '/api/letterhead/parse',
          {
            prompt: lhAiPrompt.trim(),
            fileBase64: lhAiFileBase64 || undefined,
            fileMimeType: lhAiFileMime || undefined,
            fileName: lhAiFileName || undefined,
            currentSettings: {
              firmName: lhFirmName,
              subtitle: lhSubtitle,
              stampText: lhStampText,
              footerNote: lhFooterNote,
            },
          },
          token,
          'تعذر تحليل المدخلات لتحديث الترويسة.'
        );
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          data = await parseLetterheadLocally({
            prompt: lhAiPrompt.trim(),
            fileBase64: lhAiFileBase64 || undefined,
            fileMimeType: lhAiFileMime || undefined,
            fileName: lhAiFileName || undefined,
            currentSettings: {
              firmName: lhFirmName,
              subtitle: lhSubtitle,
              stampText: lhStampText,
              footerNote: lhFooterNote,
            },
          });
        } else {
          throw apiErr;
        }
      }
      if (data.firmName) setLhFirmName(data.firmName);
      if (data.subtitle) setLhSubtitle(data.subtitle);
      if (data.stampText) setLhStampText(data.stampText);
      if (data.footerNote) setLhFooterNote(data.footerNote);
      setLhAiFeedback(data.summary || 'تم تحديث بيانات الترويسة والتذييل في المعاينة الحية.');
    } catch (err) {
      setLhAiError(err instanceof Error ? err.message : 'فشل تحليل المدخلات.');
    } finally {
      setLhAiBusy(false);
    }
  };

  useEffect(() => {
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  useEffect(() => {
    void loadEncryptedOfflineMutations(currentMember.uid, firm.id).then(setOfflineQueue);
  }, [currentMember.uid, firm.id]);

  useEffect(() => {
    if (initialDraftSeed) {
      setSelectedDraftId(null);
      if (initialDraftSeed.title) setTitle(initialDraftSeed.title);
      if (initialDraftSeed.content) setContent(initialDraftSeed.content);
      if (initialDraftSeed.caseId) {
        setCaseId(initialDraftSeed.caseId);
        const linked = cases.find((c) => c.id === initialDraftSeed.caseId);
        if (linked) setClientId(linked.clientId);
      }
      if (initialDraftSeed.citations && initialDraftSeed.citations.length > 0) {
        setCitations(initialDraftSeed.citations.slice(0, 20));
      } else if (initialDraftSeed.citation) {
        setCitations((prev) =>
          prev.includes(initialDraftSeed.citation!) ? prev : [...prev, initialDraftSeed.citation!]
        );
      }
      setStatus('draft');
      setVersion(1);
    }
  }, [initialDraftSeed, cases]);

  const selectExistingDraft = async (d: LegalDraft) => {
    setSelectedDraftId(d.id);
    setDocType((d.docType as LegalDocType) || 'صحيفة دعوى');
    setTitle(d.title);
    setCaseId(d.caseId || '');
    setClientId(d.clientId || '');
    setContent(d.content);
    setCitations(d.citations || []);
    setStatus(d.status);
    setVersion(d.version);
    setError('');
    setMsg('');
    try {
      const vers = await listDraftVersions(firm.id, d.id);
      setVersions(vers);
      if (vers.length >= 2) {
        setCompareVerA(vers[1].version);
        setCompareVerB(vers[0].version);
      }
    } catch {
      setVersions([]);
    }
  };

  const handleExportOfficialPdf = () => {
    const html = buildLegalDraftPrintHtml({
      letterhead: {
        firmName: lhFirmName,
        subtitle: lhSubtitle,
        footerNote: lhFooterNote,
        stampText: lhStampText,
        logoBase64: lhLogoBase64,
      },
      docType,
      title,
      status,
      version,
      content,
      citations,
    });
    printOfficialHtmlDocument(html, `${title} - ${lhFirmName}`);
  };

  const handleImportCaseDataAndDocs = async () => {
    if (!caseId) {
      setError('يرجى ربط المحرر بقضية أولاً لاستيراد وقائعها ومستنداتها.');
      return;
    }
    const linked = cases.find((c) => c.id === caseId);
    if (!linked) return;
    setImportingCaseBusy(true);
    setError('');
    setMsg('');
    try {
      const bundle = await loadCaseBundle(firm.id, linked.id);
      const docSnippets = bundle.documents
        .filter((d) => d.extractedText && d.extractedText.trim().length > 0)
        .slice(0, 6)
        .map((d, idx) => `${idx + 1}. [${d.title} - ${d.fileName}]:\n${d.extractedText!.slice(0, 1200)}`)
        .join('\n\n');
      const hearingSummary = bundle.hearings
        .slice(0, 4)
        .map((h) => `- جلسة ${h.hearingDate} (${h.court || linked.court}): ${h.nextAction || h.notes || h.status}`)
        .join('\n');

      const importedBlock = [
        `\n--- بيانات مستوردة من ملف القضية رقم (${linked.caseNumber}) ---`,
        `عنوان القضية: ${linked.title}`,
        `المحكمة: ${linked.court}${linked.circuit ? ` · ${linked.circuit}` : ''}${
          linked.judgeName ? ` · القاضي: ${linked.judgeName}` : ''
        }`,
        `الموكل: ${linked.clientName}${linked.parties?.length ? ` · الأطراف: ${linked.parties.join(' / ')}` : ''}`,
        linked.followUpByName
          ? `المتابعة من قبل (${linked.followUpMode === 'trainee' ? 'متدرب' : 'المحامي'}): ${linked.followUpByName}`
          : '',
        linked.nextHearingDate ? `موعد الجلسة القادمة: ${linked.nextHearingDate}` : '',
        linked.requiredLawyerAction ? `الإجراء المطلوب من المحامي: ${linked.requiredLawyerAction}` : '',
        linked.factsSummary ? `وقائع القضية:\n${linked.factsSummary}` : '',
        hearingSummary ? `ملخص الجلسات:\n${hearingSummary}` : '',
        docSnippets ? `مقتطفات من مستندات القضية المرفقة:\n${docSnippets}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      insertTextAtCursor(importedBlock);
      setMsg(`تم استيراد وقائع ومستندات القضية (${linked.caseNumber}) وإدراجها في المحرر.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استيراد بيانات القضية.');
    } finally {
      setImportingCaseBusy(false);
    }
  };

  const handleArchiveDraftToCaseDocs = async () => {
    if (!caseId || !content.trim()) {
      setError('يرجى ربط المحرر بقضية ووجود نص لحفظه في مستندات القضية.');
      return;
    }
    setArchivingCaseBusy(true);
    setError('');
    setMsg('');
    try {
      const safeFileBase = (title.trim() || docType).replace(/[^\w\u0600-\u06FF-]+/g, '_').slice(0, 80);
      await addCaseDocument(firm.id, caseId, {
        title: `${docType}: ${title.trim() || 'محرر قانوني'} (v${version})`.slice(0, 250),
        category: 'مذكرة وعريضة',
        fileName: `${safeFileBase}_v${version}.txt`,
        mimeType: 'text/plain',
        extractedText: content.slice(0, 48000),
        uploadedByUid: currentMember.uid,
        uploadedByName: currentMember.displayName,
      });
      setMsg('تمت أرشفة نسخة هذا المحرر داخل مستندات القضية وتوثيقها في الخط الزمني.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر أرشفة المحرر في مستندات القضية.');
    } finally {
      setArchivingCaseBusy(false);
    }
  };

  const openNewClauseModal = (prefillContent = '') => {
    setEditingClauseId(null);
    setClauseTitleInput('');
    setClauseCategoryInput('formal_defense');
    setClauseContentInput(prefillContent);
    setShowClausesModal(true);
  };

  const openEditClauseModal = (clause: CustomClause) => {
    setEditingClauseId(clause.id);
    setClauseTitleInput(clause.title);
    setClauseCategoryInput(clause.category);
    setClauseContentInput(clause.content);
    setShowClausesModal(true);
  };

  const handleSaveCustomClause = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clauseTitleInput.trim().length < 2 || clauseContentInput.trim().length < 2) {
      setError('يرجى إدخال عنوان ومحتوى الصياغة.');
      return;
    }
    setSavingClauseBusy(true);
    setError('');
    try {
      await saveCustomClause(
        firm.id,
        {
          id: editingClauseId || undefined,
          title: clauseTitleInput.trim(),
          category: clauseCategoryInput,
          content: clauseContentInput.trim(),
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
        },
        currentMember.email
      );
      setEditingClauseId(null);
      setClauseTitleInput('');
      setClauseContentInput('');
      setMsg('تم حفظ الصياغة في مكتبة المكتب السحابية.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الصياغة.');
    } finally {
      setSavingClauseBusy(false);
    }
  };

  const handleDeleteCustomClause = async (clauseId: string) => {
    setError('');
    try {
      await deleteCustomClause(firm.id, clauseId);
      setMsg('تم حذف الصياغة من مكتبة المكتب.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الصياغة.');
    }
  };

  const insertTextAtCursor = (snippet: string) => {
    if (status === 'approved') return;
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}\n${snippet}\n`);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const before = content.slice(0, start);
    const after = content.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    const inserted = `${prefix}${snippet}${suffix}`;
    const nextContent = `${before}${inserted}${after}`;
    setContent(nextContent);
    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      const nextPos = start + inserted.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleApplyTemplate = (t: LegalDocType) => {
    setDocType(t);
    if (!selectedDraftId) {
      setContent(DOC_TEMPLATES[t]);
      setTitle(`مسودة ${t}`);
    }
  };

  const handleSaveDraft = async () => {
    if (!title.trim() || !content.trim()) {
      setError('العنوان ومحتوى المحرر مطلوبان.');
      return;
    }
    setBusy(true);
    setError('');
    setMsg('');
    const changeId = makeId('chg');

    if (!isOnline) {
      const mutation: OfflineDraftMutation = {
        changeId,
        firmId: firm.id,
        draftId: selectedDraftId || makeId('drf'),
        baseVersion: selectedDraftId ? version : 0,
        title: title.trim(),
        docType,
        caseId: caseId || undefined,
        clientId: clientId || undefined,
        content,
        citations,
        savedAtIso: new Date().toISOString(),
      };
      const updated = [
        ...offlineQueue.filter((q) => q.draftId !== mutation.draftId),
        mutation,
      ];
      await saveEncryptedOfflineMutations(currentMember.uid, firm.id, updated);
      setOfflineQueue(updated);
      setMsg('تم حفظ المسودة محلياً بتشفير AES-GCM مع معرف تغيير فريد للمزامنة عند عودة الإنترنت.');
      setBusy(false);
      return;
    }

    try {
      const saved = await saveLegalDraft(
        firm.id,
        {
          id: selectedDraftId || undefined,
          caseId: caseId || undefined,
          clientId: clientId || undefined,
          docType,
          title: title.trim(),
          content,
          citations,
          version,
          changeId,
          createdByUid: currentMember.uid,
        },
        currentMember.displayName
      );
      setSelectedDraftId(saved.id);
      setVersion(saved.version);
      setStatus('draft');
      setMsg(`تم حفظ المسودة (الإصدار ${saved.version}). تظل مسودة إلى أن يعتمدها المحامي.`);
      await onRefresh();
      const vers = await listDraftVersions(firm.id, saved.id);
      setVersions(vers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المسودة.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncOfflineQueue = async () => {
    if (!isOnline || offlineQueue.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const remaining: OfflineDraftMutation[] = [];
      for (const item of offlineQueue) {
        const remote = drafts.find((d) => d.id === item.draftId);
        // Never use blind last-write-wins if remote version diverged!
        if (remote && remote.version > item.baseVersion) {
          setConflictItem({ local: item, remote });
          remaining.push(item);
          continue;
        }
        await saveLegalDraft(
          firm.id,
          {
            id: remote ? remote.id : undefined,
            caseId: item.caseId,
            clientId: item.clientId,
            docType: item.docType,
            title: item.title,
            content: item.content,
            citations: item.citations,
            version: remote ? remote.version : 1,
            changeId: item.changeId,
            createdByUid: currentMember.uid,
          },
          currentMember.displayName,
          `مزامنة محلية (${item.changeId})`
        );
      }
      await saveEncryptedOfflineMutations(currentMember.uid, firm.id, remaining);
      setOfflineQueue(remaining);
      await onRefresh();
      if (remaining.length === 0) {
        setMsg('تمت مزامنة كافة المسودات المشفرة مع السحابة بنجاح.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام المزامنة.');
    } finally {
      setBusy(false);
    }
  };

  const resolveConflictKeepLocalAsNewVersion = async () => {
    if (!conflictItem) return;
    const { local, remote } = conflictItem;
    await saveLegalDraft(
      firm.id,
      {
        id: remote.id,
        caseId: local.caseId,
        clientId: local.clientId,
        docType: local.docType,
        title: local.title,
        content: local.content,
        citations: local.citations,
        version: remote.version,
        changeId: local.changeId,
        createdByUid: currentMember.uid,
      },
      currentMember.displayName,
      'حل تعارض التعديلات: اعتماد النسخة المحلية كإصدار جديد'
    );
    const remaining = offlineQueue.filter((q) => q.changeId !== local.changeId);
    await saveEncryptedOfflineMutations(currentMember.uid, firm.id, remaining);
    setOfflineQueue(remaining);
    setConflictItem(null);
    await onRefresh();
    setMsg('تم حفظ النسخة المحلية كإصدار جديد مع الاحتفاظ بالإصدارات السابقة.');
  };

  const resolveConflictKeepRemote = async () => {
    if (!conflictItem) return;
    const { local, remote } = conflictItem;
    const remaining = offlineQueue.filter((q) => q.changeId !== local.changeId);
    await saveEncryptedOfflineMutations(currentMember.uid, firm.id, remaining);
    setOfflineQueue(remaining);
    setConflictItem(null);
    await selectExistingDraft(remote);
    setMsg('تم اعتماد نسخة الخادم السحابية وإلغاء التعديل المحلي المعلق.');
  };

  const handleAiAssist = async (agentId: 'drafting' | 'legal_review') => {
    setAiBusy(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const linkedCase = cases.find((c) => c.id === caseId);
      const promptText =
        agentId === 'drafting'
          ? `قم بصياغة ${docType} بعنوان (${title}) استناداً إلى المعطيات والوقائع.`
          : `راجع هذه المسودة (${docType}) وتحقق من سلامة الصياغة والأسانيد.`;
      const contextPayload = `${linkedCase ? `القضية: ${linkedCase.title} - ${linkedCase.factsSummary}\n` : ''}${content}`;

      let data: AgentExecutionResponse;
      let usedSparkLocal = false;
      try {
        data = await postApiJson<AgentExecutionResponse>(
          '/api/agents/execute',
          {
            agentId,
            docType,
            customLaws,
            prompt: promptText,
            contextText: contextPayload,
          },
          token,
          'تعذر تشغيل المساعد.'
        );
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          data = await executeLegalAgentLocally({
            agentId,
            docType,
            customLaws,
            prompt: promptText,
            contextText: contextPayload,
          });
          usedSparkLocal = true;
        } else {
          throw apiErr;
        }
      }
      const detailed = String(data.structuredOutput?.detailedResult || data.summary || '');
      if (data.citations && data.citations.length > 0) {
        const mapped = data.citations.map(
          (c) =>
            `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م [${c.source}]`
        );
        setCitations((prev) => Array.from(new Set([...prev, ...mapped])).slice(0, 20));
      }
      if (agentId === 'drafting') {
        setContent(detailed);
        setStatus('draft');
        setReviewReport(null);
        setMsg(
          usedSparkLocal
            ? 'تم إنشاء مسودة أولية مهيكلة عبر القوالب التشريعية المحلية (وضع Spark المجاني) مع إرفاق الأسانيد المسترجعة.'
            : 'تم توليد مسودة بمساعدة وكيل الصياغة مع إرفاق الأسانيد المسترجعة. يرجى مراجعتها قبل الاعتماد.'
        );
      } else {
        setReviewReport(data);
        setMsg(
          usedSparkLocal
            ? 'اكتمل التدقيق المنهجي المحلي للمسودة وربط المواد القانونية (وضع Spark المجاني).'
            : 'اكتمل فحص وتدقيق المسودة عبر وكيل المراجعة القانونية.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تشغيل المساعد الذكي.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleEvaluatePetition = async () => {
    setEvaluatingPetition(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const linkedCase = cases.find((c) => c.id === caseId);

      const activeTrainingPayload = (agentTrainings || [])
        .filter((t) => t.isActive && (t.targetAgentId === 'all' || t.targetAgentId === 'petition_evaluator'))
        .map((t) => ({
          title: t.title,
          targetAgentId: t.targetAgentId,
          sourceType: t.sourceType,
          promptInstruction: t.promptInstruction,
          extractedKnowledge: t.extractedKnowledge,
          isActive: t.isActive,
        }));

      const promptText = `قم بتقييم هذه العريضة القضائية (${docType}) المعنونة (${title}) وفقاً للقانون وقانون المرافعات والتنفيذ المدني اليمني، مع فحص استيفاء الشروط الشكلية والموضوعية ورصد أي ثغرات أو مخاطر، وتقديم الصياغة المعدلة المقترحة للتطوير.`;
      const contextPayload = `${linkedCase ? `القضية: ${linkedCase.title} - ${linkedCase.factsSummary}\n` : ''}${content}`;

      let data: AgentExecutionResponse;
      let usedSparkLocal = false;
      try {
        data = await postApiJson<AgentExecutionResponse>(
          '/api/agents/execute',
          {
            agentId: 'petition_evaluator',
            docType,
            customLaws,
            trainingInstructions: activeTrainingPayload,
            prompt: promptText,
            contextText: contextPayload,
          },
          token,
          'تعذر تشغيل وكيل مقيم العرائض.'
        );
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          data = await executeLegalAgentLocally({
            agentId: 'petition_evaluator',
            docType,
            customLaws,
            trainingInstructions: activeTrainingPayload,
            prompt: promptText,
            contextText: contextPayload,
          });
          usedSparkLocal = true;
        } else {
          throw apiErr;
        }
      }

      setEvaluatorReport(data);

      if (data.citations && data.citations.length > 0) {
        const mapped = data.citations.map(
          (c) =>
            `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م [${c.source}]`
        );
        setCitations((prev) => Array.from(new Set([...prev, ...mapped])).slice(0, 20));
      }

      setMsg(
        usedSparkLocal
          ? 'اكتمل التقييم الشكلي والموضوعي للعريضة محلياً وفق المادة (104) مرافعات (وضع Spark المجاني).'
          : 'اكتمل تقييم العريضة بنجاح عبر وكيل مقيم العرائض مع إبداء الملاحظات والتعديلات المقترحة.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تقييم العريضة.');
    } finally {
      setEvaluatingPetition(false);
    }
  };

  const handleOpenQuickTraining = () => {
    if (!evaluatorReport) return;
    setQuickTrainingTitle(`قاعدة تقييم معتمدة: ${docType} (${title.slice(0, 30)})`);
    const defaultInstruction =
      evaluatorReport.warnings.length > 0
        ? `عند تقييم ${docType}، يجب التحقق من:\n- ${evaluatorReport.warnings.join('\n- ')}`
        : `توجيه خاص بتقييم ${docType}:\nالتأكد من اكتمال الأركان الشكلية وصحة الاستناد لقانون المرافعات اليمني.`;
    setQuickTrainingInstruction(defaultInstruction);
    setShowQuickTrainingModal(true);
  };

  const handleSaveQuickTrainingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTrainingTitle.trim() || !quickTrainingInstruction.trim()) {
      setError('يرجى ملء عنوان وتوجيه قاعدة التدريب.');
      return;
    }
    setSavingQuickTraining(true);
    setError('');
    try {
      await saveAgentTraining(
        firm.id,
        {
          targetAgentId: 'petition_evaluator',
          title: quickTrainingTitle.trim(),
          promptInstruction: quickTrainingInstruction.trim(),
          extractedKnowledge: 'قاعدة تدريب مضافة ومحفوظة مباشرة من محرر وتقييم العرائض.',
          sourceType: 'prompt',
          isActive: true,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName || currentMember.email.split('@')[0],
        },
        currentMember.email
      );
      setShowQuickTrainingModal(false);
      setMsg('تم حفظ وتفعيل قاعدة التدريب لوكيل مقيم العرائض بمركز الوكلاء بنجاح.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ مادة التدريب للوكيل.');
    } finally {
      setSavingQuickTraining(false);
    }
  };

  const handleApprove = async () => {
    if (!selectedDraftId || !perms.canApproveDrafts) return;
    try {
      await approveLegalDraft(firm.id, selectedDraftId, currentMember.uid, currentMember.email);
      setStatus('approved');
      setMsg('تم اعتماد المحرر القانوني رسمياً من المحامي.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد المحرر.');
    }
  };

  const handleReopenDraft = async () => {
    if (!selectedDraftId || !perms.canManageFirm) return;
    try {
      await reopenApprovedDraft(
        firm.id,
        selectedDraftId,
        version,
        currentMember.uid,
        currentMember.email
      );
      setStatus('draft');
      setVersion((v) => v + 1);
      setMsg('تم إعادة فتح المحرر كمسودة للتعديل (إصدار جديد).');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة فتح المحرر.');
    }
  };

  const handleExportDocx = () => {
    setWordPreviewModalOpen(true);
  };

  const verAObj = useMemo(
    () => versions.find((v) => v.version === compareVerA) || null,
    [versions, compareVerA]
  );
  const verBObj = useMemo(
    () => versions.find((v) => v.version === compareVerB) || null,
    [versions, compareVerB]
  );
  const lineDiff = useMemo(() => {
    if (!verAObj || !verBObj) return [];
    return computeLineDiff(verAObj.content, verBObj.content);
  }, [verAObj, verBObj]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">محرر العرائض والمذكرات القانونية</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            يدعم القوالب، الصياغة الذكية، سجل الإصدارات، التصدير إلى Word وPDF، والمزامنة الهجينة
            المشفرة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg flex items-center gap-2">
            {isOnline ? (
              <span className="text-emerald-700 dark:text-emerald-400">متصل بالسحابة</span>
            ) : (
              <span className="text-amber-800 dark:text-amber-400 flex items-center gap-1">
                <WifiOff className="w-3.5 h-3.5" />
                <span>وضع عدم الاتصال (حفظ مشفر محلي)</span>
              </span>
            )}
            {offlineQueue.length > 0 && (
              <button
                type="button"
                onClick={handleSyncOfflineQueue}
                className="text-slate-900 dark:text-amber-400 underline flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>مزامنة ({offlineQueue.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Conflict Resolution Modal (Never auto-last-write-wins!) */}
      {conflictItem && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-6 space-y-4 no-print">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-sm">
            <AlertTriangle className="w-5 h-5" />
            <span>
              تعارض تعديلات في المستند القانوني ({conflictItem.local.title}) — لا يتم الاستبدال
              التلقائي
            </span>
          </div>
          <p className="text-xs text-amber-900 dark:text-amber-200">
            تم تعديل المستند على الخادم إلى الإصدار ({conflictItem.remote.version}) بينما لديك تعديل
            محلي مشفر مبني على الإصدار ({conflictItem.local.baseVersion}). اختر طريقة المعالجة:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">نسخة الخادم (الإصدار {conflictItem.remote.version}):</p>
              <pre className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-40 overflow-y-auto font-sans">
                {conflictItem.remote.content}
              </pre>
            </div>
            <div className="bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">النسخة المحلية المشفرة:</p>
              <pre className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-40 overflow-y-auto font-sans">
                {conflictItem.local.content}
              </pre>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resolveConflictKeepLocalAsNewVersion}
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              حفظ النسخة المحلية كإصدار جديد (مع إبقاء السجل)
            </button>
            <button
              type="button"
              onClick={resolveConflictKeepRemote}
              className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              اعتماد نسخة الخادم
            </button>
          </div>
        </div>
      )}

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Saved Drafts List */}
        <div className="lg:col-span-3 space-y-3 no-print">
          <button
            type="button"
            onClick={() => {
              setSelectedDraftId(null);
              setTitle(`مسودة ${docType} جديدة`);
              setContent(DOC_TEMPLATES[docType]);
              setCitations([]);
              setStatus('draft');
              setVersion(1);
              setVersions([]);
            }}
            className="w-full py-2.5 px-3 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-xl hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center justify-center gap-2"
          >
            <FilePenLine className="w-4 h-4" />
            <span>محرر جديد</span>
          </button>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-[580px] overflow-y-auto">
            {drafts.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400 text-center">لا توجد مسودات محفوظة بعد.</p>
            ) : (
              drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => selectExistingDraft(d)}
                  className={`w-full text-right p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 space-y-1 text-xs transition-colors ${
                    selectedDraftId === d.id ? 'bg-amber-50/50 dark:bg-amber-950/30' : ''
                  }`}
                >
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>{d.docType}</span>
                    <span className={d.status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-400'}>
                      {d.status === 'approved' ? 'معتمد' : 'مسودة'} · v{d.version}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{d.title}</p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Main Legal Editor */}
        <div className="lg:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 no-print">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">نوع المحرر</label>
              <select
                value={docType}
                onChange={(e) => handleApplyTemplate(e.target.value as LegalDocType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(DOC_TEMPLATES) as LegalDocType[]).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">عنوان المحرر</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">ربط بقضية</label>
              <select
                value={caseId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCaseId(cid);
                  const found = cases.find((c) => c.id === cid);
                  if (found) setClientId(found.clientId);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">بدون قضية</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caseNumber} — {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الموكل</label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {clients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-y border-slate-200 dark:border-slate-800 no-print">
            <div className="flex flex-wrap items-center gap-2">
              {perms.canRunAiAgents && status === 'draft' && (
                <>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAiAssist('drafting')}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{aiBusy ? 'جارٍ التوليد...' : 'توليد بالذكاء الاصطناعي'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAiAssist('legal_review')}
                    className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    تدقيق الأسانيد
                  </button>
                  <button
                    type="button"
                    disabled={evaluatingPetition || aiBusy}
                    onClick={handleEvaluatePetition}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg flex items-center gap-1.5 shadow-sm transition-all"
                    title="تقييم العريضة القانونية وفحص الأركان الشكلية والموضوعية وإبداء التعديلات عبر وكيل مقيم العرائض"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-300" />
                    <span>{evaluatingPetition ? 'جارٍ تقييم العريضة...' : 'مقيم العرائض'}</span>
                    {petitionEvaluatorTrainings.length > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] bg-indigo-900/90 text-indigo-200 rounded-full font-mono-num font-bold">
                        {petitionEvaluatorTrainings.length}
                      </span>
                    )}
                  </button>
                </>
              )}
              {versions.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setShowCompare(!showCompare)}
                  className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>مقارنة النسخ ({versions.length})</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {caseId && status === 'draft' && perms.canCreateDrafts && (
                <button
                  type="button"
                  disabled={importingCaseBusy}
                  onClick={handleImportCaseDataAndDocs}
                  className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <FolderDown className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                  <span>{importingCaseBusy ? 'جارٍ الاستيراد...' : 'استيراد وقائع ومستندات القضية'}</span>
                </button>
              )}
              {caseId && perms.canManageCases && (
                <button
                  type="button"
                  disabled={archivingCaseBusy}
                  onClick={handleArchiveDraftToCaseDocs}
                  className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <FolderUp className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>{archivingCaseBusy ? 'جارٍ الأرشفة...' : 'أرشفة في مستندات القضية'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportDocx}
                className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير DOCX</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWordPreviewInitialTab('preview');
                  setWordPreviewModalOpen(true);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-800 text-blue-800 dark:text-blue-200 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 flex items-center gap-1.5"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>معاينة A4 (Word / PDF)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWordPreviewInitialTab('pdf');
                  setWordPreviewModalOpen(true);
                }}
                className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>معاينة PDF (A4)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFullDraftPreview(true)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                <span>معاينة العريضة A4</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLetterheadModal(true)}
                className="px-3 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/60 flex items-center gap-1.5"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>تخصيص الترويسة والشعار</span>
              </button>
              <button
                type="button"
                onClick={handleExportOfficialPdf}
                className="px-3 py-1.5 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF رسمي بترويسة المكتب</span>
              </button>
              {status === 'draft' && perms.canCreateDrafts && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveDraft}
                  className="px-4 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
                >
                  {busy ? 'جارٍ الحفظ...' : 'حفظ كمسودة'}
                </button>
              )}
              {selectedDraftId && status === 'draft' && perms.canApproveDrafts && (
                <button
                  type="button"
                  onClick={handleApprove}
                  className="px-3 py-1.5 text-xs font-medium bg-emerald-700 dark:bg-emerald-600 text-white rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>اعتماد المحامي</span>
                </button>
              )}
              {selectedDraftId && status === 'approved' && perms.canManageFirm && (
                <button
                  type="button"
                  onClick={handleReopenDraft}
                  className="px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/80"
                >
                  إعادة فتح للتعديل (نسخة جديدة)
                </button>
              )}
            </div>
          </div>

          {/* Print Header (Visible in Print/PDF) */}
          <div className="hidden print:block text-center border-b-2 border-amber-700 pb-4 mb-4 space-y-1">
            {lhLogoBase64 && (
              <div className="flex justify-center mb-2">
                <img src={lhLogoBase64} alt="شعار المكتب" className="h-14 max-w-[160px] object-contain" />
              </div>
            )}
            <p className="text-base font-bold text-amber-800">{lhFirmName}</p>
            <p className="text-xs text-slate-600">{lhSubtitle}</p>
            <p className="text-base font-bold mt-2 text-slate-900">
              {docType} — {title}
            </p>
            <p className="text-[11px] text-slate-600 mt-1">
              {status === 'approved' ? `مستند معتمد (v${version})` : `مسودة غير معتمدة (v${version})`}
            </p>
          </div>

          {/* Version Comparison Panel (Line-by-Line Diff) */}
          {showCompare && versions.length >= 2 && (
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3 no-print">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-900 dark:text-slate-100">
                <span className="font-bold">مقارنة الفروقات بين الإصدارات:</span>
                <select
                  value={compareVerA ?? ''}
                  onChange={(e) => setCompareVerA(Number(e.target.value))}
                  className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.version}>
                      الإصدار {v.version} ({v.changeNote})
                    </option>
                  ))}
                </select>
                <span>مقابل</span>
                <select
                  value={compareVerB ?? ''}
                  onChange={(e) => setCompareVerB(Number(e.target.value))}
                  className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.version}>
                      الإصدار {v.version} ({v.changeNote})
                    </option>
                  ))}
                </select>
              </div>
              <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 max-h-64 overflow-y-auto text-xs space-y-0.5 font-sans">
                {lineDiff.map((ln, idx) => (
                  <div
                    key={idx}
                    className={`px-2 py-0.5 rounded whitespace-pre-wrap ${
                      ln.type === 'added'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-300'
                        : ln.type === 'removed'
                        ? 'bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-300 line-through'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="inline-block w-4 font-mono-num select-none">
                      {ln.type === 'added' ? '+' : ln.type === 'removed' ? '-' : ' '}
                    </span>
                    {ln.text || ' '}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Legal Review Report Card */}
          {reviewReport && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-2 text-xs no-print">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-950 dark:text-amber-200">تقرير وكيل التدقيق والمراجعة القانونية</span>
                <button
                  type="button"
                  onClick={() => setReviewReport(null)}
                  className="text-amber-800 dark:text-amber-300 hover:underline"
                >
                  إخفاء
                </button>
              </div>
              <p className="text-amber-950 dark:text-amber-200 whitespace-pre-wrap leading-relaxed">
                {String(reviewReport.structuredOutput.detailedResult || reviewReport.summary)}
              </p>
              {reviewReport.warnings.length > 0 && (
                <ul className="list-disc pr-5 space-y-0.5 text-amber-900 dark:text-amber-300">
                  {reviewReport.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Petition Evaluator Report Card */}
          {evaluatorReport && (
            <div className="p-4 bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-xl space-y-3 text-xs no-print shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 dark:border-indigo-800/60 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-indigo-600 text-white rounded-lg">
                    <Award className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-indigo-950 dark:text-indigo-200 text-sm">
                        تقرير مقيم العرائض (Petition Evaluator)
                      </span>
                      {evaluatorCompliance && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono-num ${evaluatorCompliance.color}`}>
                          مؤشر الجودة: {evaluatorCompliance.score}% · {evaluatorCompliance.label}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                      تقييم شامل للأركان الشكلية والموضوعية والأسانيد القانونية وصياغة الطلبات
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {onNavigateToAgents && perms.canManageFirm && (
                    <button
                      type="button"
                      onClick={onNavigateToAgents}
                      className="px-2.5 py-1 text-[11px] font-medium bg-indigo-100 hover:bg-indigo-200 dark:bg-indigo-900/60 dark:hover:bg-indigo-900 text-indigo-800 dark:text-indigo-200 rounded-lg flex items-center gap-1"
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>تدريب الوكيل بمركز الوكلاء</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEvaluatorReport(null)}
                    className="text-indigo-800 dark:text-indigo-300 hover:underline px-1.5 py-0.5"
                  >
                    إخفاء التقرير
                  </button>
                </div>
              </div>

              {/* Training Attribution Badge */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-indigo-900 dark:text-indigo-300 bg-white/70 dark:bg-slate-900/60 p-2 rounded-lg border border-indigo-100 dark:border-indigo-900/50">
                <GraduationCap className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>
                  <strong>حالة تدريب الوكيل:</strong> مدرب من مركز الوكلاء عبر مسؤول المنصة
                  {petitionEvaluatorTrainings.length > 0 ? ` (${petitionEvaluatorTrainings.length} توجيهات وقواعد نشطة تطبق على التقييم).` : ' (جاهز وفق القواعد الافتراضية لقانون المرافعات اليمني).'}
                </span>
              </div>

              <div className="space-y-3 text-indigo-950 dark:text-indigo-200 leading-relaxed">
                <div>
                  <span className="font-bold text-xs text-indigo-900 dark:text-indigo-300">الخلاصة التقييمية:</span>
                  <p className="font-medium mt-0.5">{evaluatorReport.summary}</p>
                </div>

                {Boolean(Array.isArray(evaluatorReport.structuredOutput?.keyPoints) && (evaluatorReport.structuredOutput.keyPoints as unknown[]).length > 0) && (
                  <div className="space-y-1 bg-white/60 dark:bg-slate-900/40 p-2.5 rounded-lg border border-indigo-100 dark:border-indigo-900/40">
                    <span className="font-semibold text-indigo-900 dark:text-indigo-300">أبرز نتائج فحص العريضة والأركان:</span>
                    <ul className="list-disc pr-4 space-y-1">
                      {((evaluatorReport.structuredOutput.keyPoints as unknown[]) || []).map((pt, i) => (
                        <li key={i}>{String(pt)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {evaluatorReport.warnings.length > 0 && (
                  <div className="space-y-1 bg-amber-50/80 dark:bg-amber-950/40 p-2.5 rounded-lg border border-amber-200 dark:border-amber-800/60">
                    <span className="font-semibold text-amber-900 dark:text-amber-300">الثغرات والمخاطر الإجرائية المرصودة:</span>
                    <ul className="list-disc pr-4 space-y-1 text-amber-950 dark:text-amber-200">
                      {evaluatorReport.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {evaluatorReport.citations && evaluatorReport.citations.length > 0 && (
                  <div className="space-y-1">
                    <span className="font-semibold text-indigo-900 dark:text-indigo-300">الأسانيد التشريعية المسترجعة من القانون اليمني:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {evaluatorReport.citations.slice(0, 5).map((c, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded text-[11px] text-indigo-900 dark:text-indigo-300"
                        >
                          المادة ({c.articleNumber}) — {c.lawTitle}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {Boolean(evaluatorReport.structuredOutput?.detailedResult) && (
                  <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-indigo-200 dark:border-indigo-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-indigo-900 dark:text-indigo-300">الصياغة المعدلة المقترحة للعريضة:</span>
                      <span className="text-[10px] text-slate-500">جاهزة للتطبيق الفوري في المحرر</span>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-56 overflow-y-auto font-sans leading-relaxed text-xs border p-2.5 rounded bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800">
                      {String(evaluatorReport.structuredOutput.detailedResult)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const detailedText = String(evaluatorReport.structuredOutput.detailedResult || '');
                          if (detailedText) {
                            setContentBackupBeforeEval(content);
                            setContent(detailedText);
                            setStatus('draft');
                            setMsg('تم تطبيق التعديلات المقترحة من مقيم العرائض في المحرر بنجاح.');
                          }
                        }}
                        className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg text-xs flex items-center gap-1.5 shadow-sm"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>تطبيق التعديلات المقترحة في المحرر</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowEvaluatorDiff(!showEvaluatorDiff)}
                        className={`px-3 py-1.5 border rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                          showEvaluatorDiff
                            ? 'bg-indigo-100 dark:bg-indigo-900/60 border-indigo-400 text-indigo-900 dark:text-indigo-200'
                            : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>{showEvaluatorDiff ? 'إخفاء مقارنة الفروقات' : 'معاينة الفروقات (Diff)'}</span>
                      </button>

                      {perms.canManageFirm && (
                        <button
                          type="button"
                          onClick={handleOpenQuickTraining}
                          className="px-3 py-1.5 border border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/80 rounded-lg text-xs font-medium flex items-center gap-1.5"
                          title="حفظ ملاحظات هذا التقييم كقاعدة تدريب رسمية للوكيل بمركز الوكلاء"
                        >
                          <GraduationCap className="w-3.5 h-3.5" />
                          <span>حفظ كقاعدة تدريب للوكيل</span>
                        </button>
                      )}

                      {contentBackupBeforeEval && (
                        <button
                          type="button"
                          onClick={() => {
                            setContent(contentBackupBeforeEval);
                            setContentBackupBeforeEval(null);
                            setMsg('تم التراجع واستعادة النص السابق للعريضة.');
                          }}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium rounded-lg text-xs flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>تراجع واستعادة المسودة السابقة</span>
                        </button>
                      )}
                    </div>

                    {showEvaluatorDiff && evaluatorDiffLines.length > 0 && (
                      <div className="mt-3 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            مقارنة التعديل (النص الحالي مقابل التعديل المقترح):
                          </span>
                          <div className="flex items-center gap-2 font-mono-num text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold">
                              +{evaluatorDiffLines.filter((l) => l.type === 'added').length} سطر مضاف
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300 font-bold">
                              -{evaluatorDiffLines.filter((l) => l.type === 'removed').length} سطر محذوف
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {evaluatorDiffLines.filter((l) => l.type === 'same').length} سطر متطابق
                            </span>
                          </div>
                        </div>
                        <div className="max-h-60 overflow-y-auto space-y-0.5 font-mono text-[11px] leading-relaxed p-2 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800">
                          {evaluatorDiffLines.map((ln, idx) => (
                            <div
                              key={idx}
                              className={`px-2 py-0.5 rounded flex items-start gap-1.5 ${
                                ln.type === 'added'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-300 font-medium'
                                  : ln.type === 'removed'
                                  ? 'bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-300 line-through'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <span className="inline-block w-3.5 select-none font-bold">
                                {ln.type === 'added' ? '+' : ln.type === 'removed' ? '-' : ' '}
                              </span>
                              <span className="break-words flex-1">{ln.text || ' '}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Status Notice & Edit/Preview Switch */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 no-print">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                الحالة:{' '}
                <strong className={status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-400'}>
                  {status === 'approved'
                    ? 'معتمد نهائياً من المحامي (محمي من التعديل المباشر)'
                    : 'مسودة قيد التحرير (لا يُعتمد قانونياً قبل موافقة المحامي)'}
                </strong>
              </span>
              <span className="font-mono-num text-slate-400">الإصدار: {version}</span>
            </div>

            <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setEditorViewMode('edit')}
                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  editorViewMode === 'edit'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>تحرير النص</span>
              </button>
              <button
                type="button"
                onClick={() => setEditorViewMode('preview')}
                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  editorViewMode === 'preview'
                    ? 'bg-amber-800 dark:bg-amber-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة ورقة A4 (Word / PDF)</span>
              </button>
            </div>
          </div>

          {editorViewMode === 'preview' ? (
            <div className="p-3 sm:p-6 bg-slate-200/70 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-xl shadow-inner space-y-4 no-print">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setInlineA4Format('word')}
                      className={`px-3 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                        inlineA4Format === 'word'
                          ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                      }`}
                    >
                      <FileCode className="w-3.5 h-3.5" />
                      <span>معاينة Word (A4)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInlineA4Format('pdf')}
                      className={`px-3 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                        inlineA4Format === 'pdf'
                          ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                      }`}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>معاينة PDF (A4)</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-slate-500">المقياس:</span>
                    {(['75', '90', '100', '115'] as A4ZoomPreset[]).map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setInlineA4Zoom(z)}
                        className={`px-2 py-0.5 rounded text-[11px] font-mono-num border ${
                          inlineA4Zoom === z
                            ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {z}%
                      </button>
                    ))}
                  </div>

                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                    210 × 297 مم · {draftEstimatedPages} صفحة
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportDocx}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تصدير Word (.docx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportOfficialPdf}
                    className="px-3 py-1.5 bg-amber-800 hover:bg-amber-900 text-white rounded-lg font-medium flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>حفظ / طباعة PDF (A4)</span>
                  </button>
                </div>
              </div>

              {inlineA4Format === 'word' ? (
                <DocumentLetterheadPreview
                  a4Sheet
                  zoomPreset={inlineA4Zoom}
                  estimatedPages={draftEstimatedPages}
                  letterhead={{
                    firmName: lhFirmName,
                    subtitle: lhSubtitle,
                    footerNote: lhFooterNote,
                    stampText: lhStampText,
                    logoBase64: lhLogoBase64,
                  }}
                  docType={docType}
                  title={title}
                  content={content}
                  citations={citations}
                  statusBadge={{
                    text:
                      status === 'approved'
                        ? `مستند قانوني معتمد · الإصدار رقم ${version}`
                        : `مسودة أولية غير معتمدة · الإصدار رقم ${version} (تخضع لاعتماد المحامي)`,
                    tone: status === 'approved' ? 'approved' : 'draft',
                  }}
                  showLetterhead
                />
              ) : (
                <div className={`${A4_SHEET_WIDTH_CLASSES[inlineA4Zoom]} mx-auto`}>
                  <iframe
                    sandbox=""
                    srcDoc={draftPdfSrcDoc}
                    title={`معاينة PDF - ${title}`}
                    className={`w-full ${A4_SHEET_HEIGHT_CLASSES[inlineA4Zoom]} bg-white rounded-sm shadow-2xl border border-slate-300 dark:border-slate-700`}
                  />
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Editor Visual Reading Controls Toolbar */}
              <ReadingControlsToolbar
                fontSize={editorFontSize}
                setFontSize={setEditorFontSize}
                lineSpacing={editorLineSpacing}
                setLineSpacing={setEditorLineSpacing}
                contrastTheme={editorContrastTheme}
                setContrastTheme={setEditorContrastTheme}
              />

              {/* Quick Legal Snippets & Firm Custom Clauses Toolbar */}
              <div className="space-y-2 p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs no-print">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500 font-medium ml-1">إدراج سريع:</span>
                    <button
                      type="button"
                      onClick={() => insertTextAtCursor('بسم الله الرحمن الرحيم')}
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      + البسملة
                    </button>
                    <button
                      type="button"
                      onClick={() => insertTextAtCursor('فضيلة القاضي / رئيس المحكمة الموقر\nالسلام عليكم ورحمة الله وبركاته،,,')}
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      + الترويسة القضائية
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        insertTextAtCursor(
                          'ثانياً: الأسانيد القانونية:\nاستناداً إلى أحكام قانون المرافعات والتنفيذ المدني اليمني رقم (40) لسنة 2002م وتعديلاته.'
                        )
                      }
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      + سند قانوني مرافعات
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        insertTextAtCursor(
                          'ثالثاً: الطلبات الختامية:\n1. قبول الدعوى شكلاً وموضوعاً.\n2. إلزام المطعون ضده/المدعى عليه بـ...\n3. إلزامه بأتعاب المحاماة ومصاريف التقاضي.'
                        )
                      }
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      + صيغة الطلبات الختامية
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {perms.canCreateDrafts && (
                      <button
                        type="button"
                        onClick={() => {
                          const el = textareaRef.current;
                          const sel =
                            el && el.selectionStart !== el.selectionEnd
                              ? content.slice(el.selectionStart, el.selectionEnd)
                              : '';
                          openNewClauseModal(sel);
                        }}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 rounded hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-1"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        <span>حفظ كصياغة مخصصة</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowClausesModal(true)}
                      className="px-2.5 py-1 bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1"
                    >
                      <BookMarked className="w-3.5 h-3.5" />
                      <span>مكتبة صياغات المكتب ({customClauses.length})</span>
                    </button>
                  </div>
                </div>

                {customClauses.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-[11px] text-amber-800 dark:text-amber-400 font-medium">صياغات المكتب:</span>
                    {customClauses.slice(0, 6).map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => insertTextAtCursor(cls.content)}
                        title={CUSTOM_CLAUSE_CATEGORY_LABELS_AR[cls.category]}
                        className="px-2 py-0.5 text-[11px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded hover:bg-amber-100 dark:hover:bg-amber-900/60"
                      >
                        + {cls.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {editorContrastTheme !== 'standard' && (
                <div className="flex items-center justify-between text-xs px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200">
                  <span>نمط التباين وراحة العين نشط: <strong>{editorContrastConfig.nameAr}</strong> ({editorContrastConfig.badgeLabel})</span>
                  <button
                    type="button"
                    onClick={() => setEditorContrastTheme('standard')}
                    className="text-[11px] text-amber-800 dark:text-amber-300 hover:underline"
                  >
                    استعادة الوضع القياسي
                  </button>
                </div>
              )}

              <textarea
                ref={textareaRef}
                rows={18}
                readOnly={status === 'approved'}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className={`w-full p-4 rounded-xl border focus:outline-none focus:ring-2 focus:ring-amber-500 read-only:bg-slate-50 dark:read-only:bg-slate-900/60 transition-colors ${editorFontSizeClass} ${editorLineSpacingClass} ${editorContrastConfig.containerClass}`}
              />
            </>
          )}

          <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 no-print">
            <span>
              إحصائيات النص:{' '}
              <strong className="font-mono-num text-slate-700 dark:text-slate-300">
                {content.trim() ? content.trim().split(/\s+/).length : 0}
              </strong>{' '}
              كلمة ·{' '}
              <strong className="font-mono-num text-slate-700 dark:text-slate-300">
                {content.length}
              </strong>{' '}
              حرف
            </span>
            <span>
              الترويسة المطبقة: <strong className="text-amber-800 dark:text-amber-400">{lhFirmName}</strong>
              {lhLogoBase64 ? ' (مع شعار المكتب)' : ''}
            </span>
          </div>

          {citations.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">الأسانيد والمراجع القانونية المدرجة:</p>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {citations.map((c, idx) => (
                  <li
                    key={idx}
                    className="p-2 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <span>{c}</span>
                    {status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => setCitations((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0 no-print"
                        title="إزالة المرجع"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Print Footer (Visible in Print/PDF) */}
          <div className="hidden print:block pt-8 mt-8 border-t border-slate-300 space-y-4">
            <div className="flex justify-between text-xs text-slate-800">
              <span>التاريخ: {new Date().toLocaleDateString('ar-YE')}</span>
              <span className="font-bold border-t border-slate-500 pt-1 px-6">{lhStampText}</span>
            </div>
            <p className="text-center text-[10px] text-slate-500 border-t border-dashed border-slate-300 pt-2">
              {lhFooterNote}
            </p>
          </div>
        </div>
      </div>

      {/* Full Draft Preview Modal with A4 Word & PDF Sheets */}
      {showFullDraftPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-2 sm:p-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-5xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="flex flex-wrap items-center gap-2">
                <Eye className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  معاينة العريضة الكاملة على ورقة A4
                </h2>
                <span className="px-2 py-0.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded text-[11px] font-mono-num">
                  210 × 297 مم · {draftEstimatedPages} صفحة
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex p-0.5 bg-slate-200/80 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setModalA4Format('word')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 ${
                      modalA4Format === 'word'
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>Word (A4)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalA4Format('pdf')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 ${
                      modalA4Format === 'pdf'
                        ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF (A4)</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {(['75', '90', '100', '115'] as A4ZoomPreset[]).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setModalA4Zoom(z)}
                      className={`px-2 py-1 rounded text-[11px] font-mono-num border ${
                        modalA4Zoom === z
                          ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {z}%
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowFullDraftPreview(false);
                    setShowLetterheadModal(true);
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg hover:bg-amber-100 flex items-center gap-1.5"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>تعديل الترويسة</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportDocx}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير Word</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportOfficialPdf}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-800 hover:bg-amber-900 text-white rounded-lg flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>حفظ / طباعة PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFullDraftPreview(false)}
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="إغلاق المعاينة"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-200/70 dark:bg-slate-950/90">
              {modalA4Format === 'word' ? (
                <DocumentLetterheadPreview
                  a4Sheet
                  zoomPreset={modalA4Zoom}
                  estimatedPages={draftEstimatedPages}
                  letterhead={{
                    firmName: lhFirmName,
                    subtitle: lhSubtitle,
                    footerNote: lhFooterNote,
                    stampText: lhStampText,
                    logoBase64: lhLogoBase64,
                  }}
                  docType={docType}
                  title={title}
                  content={content}
                  citations={citations}
                  statusBadge={{
                    text:
                      status === 'approved'
                        ? `مستند قانوني معتمد · الإصدار رقم ${version}`
                        : `مسودة أولية غير معتمدة · الإصدار رقم ${version} (تخضع لاعتماد المحامي)`,
                    tone: status === 'approved' ? 'approved' : 'draft',
                  }}
                  showLetterhead
                />
              ) : (
                <div className={`${A4_SHEET_WIDTH_CLASSES[modalA4Zoom]} mx-auto`}>
                  <iframe
                    sandbox=""
                    srcDoc={draftPdfSrcDoc}
                    title={`معاينة PDF - ${title}`}
                    className={`w-full ${A4_SHEET_HEIGHT_CLASSES[modalA4Zoom]} bg-white rounded-sm shadow-2xl border border-slate-300 dark:border-slate-700`}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Letterhead & Footer Customization & Preview Modal */}
      {showLetterheadModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                معاينة وتخصيص ترويسة الرأس، التذييل، والشعار قبل التصدير
              </h2>
              <button
                type="button"
                onClick={() => setShowLetterheadModal(false)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 text-xs"
              >
                إغلاق
              </button>
            </div>

            {/* Live Visual Preview Card */}
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border-2 border-dashed border-amber-500/50 rounded-xl space-y-3">
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-400">
                معاينة حية لشكل المستند النهائي (الترويسة + المحتوى + التذييل):
              </p>
              <div className="max-h-80 overflow-y-auto rounded-lg">
                <DocumentLetterheadPreview
                  letterhead={{
                    firmName: lhFirmName,
                    subtitle: lhSubtitle,
                    footerNote: lhFooterNote,
                    stampText: lhStampText,
                    logoBase64: lhLogoBase64,
                  }}
                  docType={docType}
                  title={title}
                  content={content}
                  citations={citations}
                  compact
                  showLetterhead
                />
              </div>
            </div>

            {/* Multimodal AI Letterhead & Footer Updater */}
            <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                  <Sparkles className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                  <span>تعديل الترويسة والتذييل ذكياً (برومبت · صورة · Word · PDF · تسجيل صوتي)</span>
                </div>
                <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-amber-200 dark:border-slate-700 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLhAiMode('prompt')}
                    className={`px-2 py-1 rounded ${
                      lhAiMode === 'prompt'
                        ? 'bg-amber-800 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    برومبت نصي
                  </button>
                  <button
                    type="button"
                    onClick={() => setLhAiMode('file')}
                    className={`px-2 py-1 rounded ${
                      lhAiMode === 'file'
                        ? 'bg-amber-800 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    صورة / Word / PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setLhAiMode('audio')}
                    className={`px-2 py-1 rounded ${
                      lhAiMode === 'audio'
                        ? 'bg-amber-800 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    تسجيل صوتي
                  </button>
                </div>
              </div>

              {lhAiMode === 'prompt' && (
                <textarea
                  rows={2}
                  value={lhAiPrompt}
                  onChange={(e) => setLhAiPrompt(e.target.value)}
                  placeholder="مثال: اجعل اسم المكتب (مكتب العدالة والتحكيم - صنعاء)، الترويسة الفرعية: ترخيص رقم 551 - شارع الزبيري - هاتف 777000111، والختم: توقيع المحامي د. أحمد..."
                  className="w-full p-2.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-amber-200 dark:border-slate-700 rounded-lg"
                />
              )}

              {lhAiMode === 'file' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-amber-300 dark:border-slate-700 rounded-lg text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                      <Upload className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>اختر صورة أو ملف Word (.docx) أو PDF</span>
                      <input
                        type="file"
                        accept="image/*,.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        onChange={handleLhAiFileChange}
                        className="hidden"
                      />
                    </label>
                    {lhAiFileName && (
                      <div className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
                        {lhAiImagePreviewUrl ? (
                          <FileImage className="w-3.5 h-3.5 text-amber-700" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                        )}
                        <span className="truncate max-w-[180px]">{lhAiFileName}</span>
                        <button
                          type="button"
                          onClick={clearLhAiAttachment}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    {lhAiImagePreviewUrl && (
                      <button
                        type="button"
                        onClick={useAttachedImageAsLogo}
                        className="px-2.5 py-1.5 bg-emerald-700 text-white rounded-lg text-[11px] hover:bg-emerald-800"
                      >
                        اعتماد الصورة كشعار
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={lhAiPrompt}
                    onChange={(e) => setLhAiPrompt(e.target.value)}
                    placeholder="توجيه إضافي اختياري (مثال: استخرج بيانات الرأس والتذييل من هذا المستند فقط)..."
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-amber-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              )}

              {lhAiMode === 'audio' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {!lhRecording ? (
                      <button
                        type="button"
                        onClick={startLhRecording}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-700 text-white rounded-lg hover:bg-red-800"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>بدء تسجيل صوتي</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopLhRecording}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg animate-pulse"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span className="font-mono-num">
                          إيقاف التسجيل ({String(Math.floor(lhRecordingSecs / 60)).padStart(2, '0')}:
                          {String(lhRecordingSecs % 60).padStart(2, '0')})
                        </span>
                      </button>
                    )}
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                      <FileAudio className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>أو رفع ملف صوتي (MP3 / WAV / M4A)</span>
                      <input
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
                        onChange={handleLhAiFileChange}
                        className="hidden"
                      />
                    </label>
                    {lhAiFileName && (
                      <button
                        type="button"
                        onClick={clearLhAiAttachment}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        حذف التسجيل
                      </button>
                    )}
                  </div>
                  {lhAiAudioUrl && (
                    <audio controls src={lhAiAudioUrl} className="w-full h-8" />
                  )}
                </div>
              )}

              {lhAiError && (
                <p className="text-[11px] text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 px-2.5 py-1.5 rounded border border-red-200 dark:border-red-900/50">
                  {lhAiError}
                </p>
              )}
              {lhAiFeedback && (
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded border border-emerald-200 dark:border-emerald-900/50">
                  {lhAiFeedback}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={lhAiBusy || lhRecording}
                  onClick={handleApplyMultimodalLetterhead}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-800 dark:bg-amber-600 text-white font-medium rounded-lg hover:bg-amber-900 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{lhAiBusy ? 'جارٍ التحليل والتطبيق...' : 'تحليل وتحديث الترويسة والتذييل'}</span>
                </button>
              </div>
            </div>

            {/* Customization Form */}
            <div className="space-y-4 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                  <span>شعار المكتب / المؤسسة (Logo)</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  {lhLogoBase64 ? (
                    <div className="flex items-center gap-3">
                      <img
                        src={lhLogoBase64}
                        alt="شعار المكتب"
                        className="h-12 w-auto max-w-[120px] object-contain border border-slate-200 dark:border-slate-700 bg-white p-1 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => setLhLogoBase64('')}
                        className="px-2.5 py-1 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded border border-red-200 dark:border-red-900/50"
                      >
                        إزالة الشعار
                      </button>
                    </div>
                  ) : null}
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lhLogoBase64 ? 'تغيير صورة الشعار' : 'اختيار صورة الشعار (PNG / JPG / WebP)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    يُحفظ الشعار والترويسة تلقائياً ويُدرج في تصدير Word وPDF الرسمي.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    اسم المكتب / المؤسسة في رأس الصفحة
                  </label>
                  <input
                    type="text"
                    value={lhFirmName}
                    onChange={(e) => setLhFirmName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الترويسة الفرعية (الترخيص والعنوان)
                  </label>
                  <input
                    type="text"
                    value={lhSubtitle}
                    onChange={(e) => setLhSubtitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    نص التوقيع / الختم في التذييل
                  </label>
                  <input
                    type="text"
                    value={lhStampText}
                    onChange={(e) => setLhStampText(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    ملاحظة أسفل الصفحة (Footer)
                  </label>
                  <input
                    type="text"
                    value={lhFooterNote}
                    onChange={(e) => setLhFooterNote(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetLetterhead}
                  className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة الافتراضي</span>
                </button>
                {perms.canManageFirm && (
                  <button
                    type="button"
                    disabled={syncingLhCloud}
                    onClick={handleSyncLetterheadToCloud}
                    className="px-3 py-2 text-xs font-medium border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-lg hover:bg-emerald-100 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>{syncingLhCloud ? 'جارٍ الحفظ...' : 'مزامنة في إعدادات المكتب السحابية'}</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowLetterheadModal(false)}
                  className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  حفظ وإغلاق
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLetterheadModal(false);
                    void handleExportDocx();
                  }}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg hover:bg-slate-800"
                >
                  تصدير Word بالترويسة والشعار
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLetterheadModal(false);
                    handleExportOfficialPdf();
                  }}
                  className="px-4 py-2 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900"
                >
                  تصدير PDF رسمي بالترويسة والشعار
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Firm Custom Clauses & Snippets Library Modal */}
      {showClausesModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BookMarked className="w-5 h-5 text-amber-800 dark:text-amber-400" />
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  مكتبة صياغات وديباجات المكتب المخصصة ({customClauses.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowClausesModal(false)}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                إغلاق
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
              {perms.canCreateDrafts && (
                <form
                  onSubmit={handleSaveCustomClause}
                  className="lg:col-span-5 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
                >
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    {editingClauseId ? 'تعديل صياغة محفوظة' : 'إضافة صياغة جديدة للمكتب'}
                  </p>
                  <input
                    type="text"
                    required
                    value={clauseTitleInput}
                    onChange={(e) => setClauseTitleInput(e.target.value)}
                    placeholder="عنوان الصياغة (مثال: دفع بعدم الاختصاص المحلي)"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={clauseCategoryInput}
                    onChange={(e) => setClauseCategoryInput(e.target.value as CustomClauseCategory)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(CUSTOM_CLAUSE_CATEGORY_LABELS_AR) as CustomClauseCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CUSTOM_CLAUSE_CATEGORY_LABELS_AR[cat]}
                      </option>
                    ))}
                  </select>
                  <textarea
                    rows={7}
                    required
                    value={clauseContentInput}
                    onChange={(e) => setClauseContentInput(e.target.value)}
                    placeholder="نص الديباجة أو الدفع أو البند القانوني الكامل..."
                    className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingClauseBusy}
                      className="flex-1 py-2 bg-slate-900 dark:bg-amber-700 text-white rounded-lg font-medium hover:bg-slate-800 disabled:opacity-50"
                    >
                      {savingClauseBusy ? 'جارٍ الحفظ...' : editingClauseId ? 'تحديث الصياغة' : 'حفظ في مكتبة المكتب'}
                    </button>
                    {editingClauseId && (
                      <button
                        type="button"
                        onClick={() => openNewClauseModal('')}
                        className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300"
                      >
                        إلغاء
                      </button>
                    )}
                  </div>
                </form>
              )}

              <div className={`${perms.canCreateDrafts ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={clauseSearch}
                    onChange={(e) => setClauseSearch(e.target.value)}
                    placeholder="ابحث في صياغات المكتب..."
                    className="flex-1 min-w-[160px] px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={clauseFilterCat}
                    onChange={(e) => setClauseFilterCat(e.target.value as CustomClauseCategory | 'all')}
                    className="px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">جميع التصنيفات</option>
                    {(Object.keys(CUSTOM_CLAUSE_CATEGORY_LABELS_AR) as CustomClauseCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CUSTOM_CLAUSE_CATEGORY_LABELS_AR[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                  {customClauses
                    .filter((cls) => {
                      if (clauseFilterCat !== 'all' && cls.category !== clauseFilterCat) return false;
                      if (clauseSearch.trim()) {
                        const q = clauseSearch.trim().toLowerCase();
                        return (
                          cls.title.toLowerCase().includes(q) ||
                          cls.content.toLowerCase().includes(q)
                        );
                      }
                      return true;
                    })
                    .map((cls) => (
                      <div
                        key={cls.id}
                        className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-900 dark:text-slate-100">{cls.title}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {CUSTOM_CLAUSE_CATEGORY_LABELS_AR[cls.category]} · بواسطة {cls.createdByName}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={status === 'approved'}
                              onClick={() => {
                                insertTextAtCursor(cls.content);
                                setShowClausesModal(false);
                              }}
                              className="px-2.5 py-1 bg-amber-800 dark:bg-amber-600 text-white rounded hover:bg-amber-900 disabled:opacity-50"
                            >
                              إدراج في المحرر
                            </button>
                            {perms.canCreateDrafts && (
                              <button
                                type="button"
                                onClick={() => openEditClauseModal(cls)}
                                className="p-1.5 border border-slate-300 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="تعديل"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(perms.canManageFirm ||
                              (perms.canCreateDrafts && cls.createdByUid === currentMember.uid)) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomClause(cls.id)}
                                className="p-1.5 border border-red-200 dark:border-red-900/60 rounded text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                title="حذف"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap line-clamp-3">
                          {cls.content}
                        </p>
                      </div>
                    ))}
                  {customClauses.length === 0 && (
                    <p className="py-8 text-center text-slate-500 dark:text-slate-400">
                      لا توجد صياغات مخصصة محفوظة بعد. أضف أول صياغة قياسية للمكتب من النموذج الجانبي.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Quick Agent Training Modal from Petition Evaluator */}
      {showQuickTrainingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-indigo-700 dark:text-indigo-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  حفظ توجيه تدريبي لوكيل مقيم العرائض
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickTrainingModal(false)}
                className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickTrainingRule} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  عنوان قاعدة التدريب *
                </label>
                <input
                  type="text"
                  required
                  value={quickTrainingTitle}
                  onChange={(e) => setQuickTrainingTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  توجيهات البرومبت وقواعد التدريب المعتمدة *
                </label>
                <textarea
                  rows={5}
                  required
                  value={quickTrainingInstruction}
                  onChange={(e) => setQuickTrainingInstruction(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 leading-relaxed font-sans"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  سيتم حفظ هذا التوجيه في مركز الوكلاء وتطبيقه تلقائياً عند تقييم العرائض من قبل أي عضو في المكتب.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowQuickTrainingModal(false)}
                  className="px-3 py-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingQuickTraining}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg flex items-center gap-1.5"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>{savingQuickTraining ? 'جارٍ الحفظ...' : 'اعتماد وحفظ في مركز الوكلاء'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {wordPreviewModalOpen && (
        <WordDocumentPreviewEditorModal
          key={`${selectedDraftId || 'draft'}-${wordPreviewInitialTab}-${wordPreviewModalOpen}`}
          isOpen={wordPreviewModalOpen}
          onClose={() => setWordPreviewModalOpen(false)}
          initialTitle={title}
          initialDocType={docType}
          initialContent={content}
          initialCitations={citations}
          initialStatus={status}
          initialTab={wordPreviewInitialTab}
          fileNamePrefix="عريضة"
          summaryRows={
            evaluatorReport
              ? [
                  {
                    label: 'فحص مقيم العرائض',
                    value: evaluatorCompliance
                      ? `${evaluatorCompliance.score}% (${evaluatorCompliance.label})`
                      : 'تم الفحص والتقييم',
                  },
                  {
                    label: 'الخلاصة التقييمية',
                    value: evaluatorReport.summary.slice(0, 150),
                  },
                ]
              : undefined
          }
          letterhead={{
            firmName: lhFirmName,
            subtitle: lhSubtitle,
            footerNote: lhFooterNote,
            stampText: lhStampText,
            logoBase64: lhLogoBase64,
          }}
          onApplyChanges={({ title: updatedTitle, content: updatedContent, docType: updatedDocType, citations: updatedCits }) => {
            setTitle(updatedTitle);
            setContent(updatedContent);
            if (updatedDocType in DOC_TEMPLATES) {
              setDocType(updatedDocType as LegalDocType);
            }
            setCitations(updatedCits);
          }}
        />
      )}
    </div>
  );
};
