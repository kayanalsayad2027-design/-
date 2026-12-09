import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FileCheck2,
  HelpCircle,
  Loader2,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { escapeHtml, resolveFirmLetterhead } from '../lib/letterhead.ts';
import {
  deleteConsultation,
  listConsultations,
  saveConsultation,
} from '../services/firmService.ts';
import {
  CONSULTATION_CATEGORY_LABELS_AR,
  CONSULTATION_STATUS_LABELS_AR,
  ROLE_PERMISSIONS,
  type ClientRecord,
  type ConsultationCategory,
  type ConsultationStatus,
  type Firm,
  type FirmMember,
  type HybridSearchResponse,
  type LegalCase,
  type LegalConsultation,
  type YemeniLegislation,
} from '../types/legal.ts';

const STARTER_CONSULTATIONS: LegalConsultation[] = [
  {
    id: 'starter_c_1',
    category: 'commercial',
    title: 'شروط تأسيس شركة مساهمة مقفلة في الجمهورية اليمنية',
    question:
      'ما هي المتطلبات النظامية والإجراءات القانونية المعتمدة لدى وزارة الصناعة والتجارة في صنعاء أو عدن لتأسيس شركة مساهمة مقفلة؟',
    expertAnswer:
      'وفقاً لقانون الشركات التجارية اليمني رقم (22) لسنة 1997 وتعديلاته، يُشترط استيفاء الحد الأدنى لرأس المال المقرر قانوناً، وتقديم عقد التأسيس والنظام الأساسي موثقين أمام الجهة المختصة، وإيداع رأس المال المكتتب به واستخراج السجل التجاري والبطاقة الضريبية.',
    yemeniLawBasis:
      'قانون الشركات التجارية اليمني رقم (22) لسنة 1997 وتعديلاته · القانون التجاري رقم (32) لسنة 1991م',
    authorUid: 'system',
    authorName: 'المرجع التشريعي الافتراضي',
    createdDate: '2026-11-15',
    tags: ['شركات تجارية', 'سجل تجاري', 'تأسيس شركات'],
    status: 'verified',
    isStarterTemplate: true,
  },
  {
    id: 'starter_c_2',
    category: 'labor',
    title: 'التعويض عن الفصل التعسفي ومستحقات نهاية الخدمة',
    question:
      'عامل يعمل في منشأة تجارية لمدة 5 سنوات وتم إنهاء عقده دون إنذار مسبق أو مبرر مشروع، ما هي حقوقه وفق قانون العمل اليمني؟',
    expertAnswer:
      'وفقاً للمادة (39) من قانون العمل اليمني رقم (5) لسنة 1995م وتعديلاته، إذا أنهى صاحب العمل عقد العمل تعسفياً ودون مبرر مشروع استحق العامل تعويضاً تقدره المحكمة العمالية المختصة مع مراعاة مدة خدمته والأضرار التي لحقت به، إضافة إلى مستحقاته من الأجور المتبقية وبدل الإجازات ومكافأة نهاية الخدمة.',
    yemeniLawBasis:
      'قانون العمل اليمني رقم (5) لسنة 1995م (المادة 27 والمادة 39) — آخر تحديث: 2008-01-01',
    authorUid: 'system',
    authorName: 'المرجع التشريعي الافتراضي',
    createdDate: '2026-11-20',
    tags: ['قانون العمل', 'فصل تعسفي', 'تعويض'],
    status: 'verified',
    isStarterTemplate: true,
  },
  {
    id: 'starter_c_3',
    category: 'real_estate',
    title: 'إخلاء العين المؤجرة لعدم سداد الأجرة الشهرية',
    question:
      'مستأجر تخلف عن سداد الأجرة لمدة ثلاثة أشهر متتالية رغم إنذاره خطياً، ما هي إجراءات المطالبة بالإخلاء أمام القضاء؟',
    expertAnswer:
      'يحق للمؤجر رفع دعوى الإخلاء والمطالبة بمتأخر الأجرة أمام المحكمة المختصة بعد إعذار المستأجر خطياً وثبوت تخلفه عن الوفاء، استناداً إلى التزامات المستأجر العقدية والضوابط المقررة في القانون المدني وقانون المرافعات.',
    yemeniLawBasis:
      'القانون المدني اليمني رقم (14) لسنة 2002م (المادة 211) · قانون المرافعات رقم (40) لسنة 2002م',
    authorUid: 'system',
    authorName: 'المرجع التشريعي الافتراضي',
    createdDate: '2026-12-01',
    tags: ['إيجارات', 'إخلاء', 'عقار'],
    status: 'published',
    isStarterTemplate: true,
  },
];

interface ConsultationsLibraryViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  customLaws: YemeniLegislation[];
  onSendToEditor: (seed: { title: string; content: string; caseId?: string }) => void;
}

export const ConsultationsLibraryView: React.FC<ConsultationsLibraryViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  customLaws,
  onSendToEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
  const canWrite = perms.canCreateDrafts;

  const [savedConsultations, setSavedConsultations] = useState<LegalConsultation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ConsultationCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ConsultationStatus | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(STARTER_CONSULTATIONS[0].id);

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Modal State (Add / Edit)
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ConsultationCategory>('commercial');
  const [newStatus, setNewStatus] = useState<ConsultationStatus>('verified');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newLawBasis, setNewLawBasis] = useState('');
  const [newClientId, setNewClientId] = useState('');
  const [newCaseId, setNewCaseId] = useState('');
  const [newTags, setNewTags] = useState('قانون يمني, استشارة');
  const [ragDraftLoading, setRagDraftLoading] = useState(false);
  const [ragWarnings, setRagWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);

  const loadFirmConsultations = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await listConsultations(firm.id);
      setSavedConsultations(rows);
      if (rows.length > 0 && selectedId.startsWith('starter_')) {
        setSelectedId(rows[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل الاستشارات المحفوظة.');
    } finally {
      setLoading(false);
    }
  }, [firm.id]);

  useEffect(() => {
    void loadFirmConsultations();
  }, [loadFirmConsultations]);

  const allConsultations = useMemo(
    () => [...savedConsultations, ...STARTER_CONSULTATIONS],
    [savedConsultations]
  );

  const filteredConsultations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allConsultations.filter((c) => {
      if (selectedCategory !== 'all' && c.category !== selectedCategory) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.question.toLowerCase().includes(q) ||
        c.expertAnswer.toLowerCase().includes(q) ||
        c.yemeniLawBasis.toLowerCase().includes(q) ||
        (c.clientName || '').toLowerCase().includes(q) ||
        (c.caseNumber || '').toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [allConsultations, selectedCategory, statusFilter, searchQuery]);

  const selectedConsultation = useMemo(
    () =>
      allConsultations.find((c) => c.id === selectedId) ||
      filteredConsultations[0] ||
      null,
    [allConsultations, selectedId, filteredConsultations]
  );

  const resetModal = () => {
    setEditingId(null);
    setNewTitle('');
    setNewCategory('commercial');
    setNewStatus('verified');
    setNewQuestion('');
    setNewAnswer('');
    setNewLawBasis('');
    setNewClientId('');
    setNewCaseId('');
    setNewTags('قانون يمني, استشارة');
    setRagWarnings([]);
  };

  const openCreateModal = () => {
    resetModal();
    setError('');
    setShowModal(true);
  };

  const openEditModal = (item: LegalConsultation) => {
    setEditingId(item.isStarterTemplate ? null : item.id);
    setNewTitle(item.title);
    setNewCategory(item.category);
    setNewStatus(item.status);
    setNewQuestion(item.question);
    setNewAnswer(item.expertAnswer);
    setNewLawBasis(item.yemeniLawBasis);
    setNewClientId(item.clientId || '');
    setNewCaseId(item.caseId || '');
    setNewTags(item.tags.join(', '));
    setRagWarnings([]);
    setError('');
    setShowModal(true);
  };

  const handleGenerateRagConsultation = async () => {
    const querySeed = `${newTitle.trim()} ${newQuestion.trim()}`.trim();
    if (querySeed.length < 5) {
      setError('يرجى كتابة موضوع الاستشارة أو السؤال القانوني أولاً ليتمكن محرك RAG من إعداد الرأي.');
      return;
    }

    setRagDraftLoading(true);
    setError('');
    setRagWarnings([]);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/library/hybrid-search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          query: querySeed,
          mode: 'hybrid',
          customLaws,
          limit: 8,
          includeRagSummary: true,
        }),
      });
      const data = (await resp.json()) as HybridSearchResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'تعذر توليد مسودة الاستشارة عبر محرك RAG.');
      }

      if (data.ragAnswer) {
        setNewAnswer(data.ragAnswer.detailedResult || data.ragAnswer.summary);
        setRagWarnings(data.ragAnswer.warnings || []);
      }

      if (data.results.length > 0) {
        const basisLines = data.results
          .slice(0, 5)
          .map(
            (r) =>
              `${r.lawTitle} رقم (${r.lawNumber}) لسنة ${r.year}م — المادة (${r.articleNumber}) [آخر تحديث: ${r.lastUpdatedDate}]`
          )
          .join(' · ');
        setNewLawBasis(basisLines);
      }
      setMsg('تم توليد مسودة الرأي القانوني والأسانيد التشريعية عبر محرك البحث الهجين RAG للمراجعة.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الاتصال بمحرك RAG.');
    } finally {
      setRagDraftLoading(false);
    }
  };

  const handleSaveConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newQuestion.trim() || !newAnswer.trim()) return;

    setSaving(true);
    setError('');
    try {
      const linkedClient = clients.find((cl) => cl.id === newClientId);
      const linkedCase = cases.find((cs) => cs.id === newCaseId);
      const existingItem = editingId
        ? savedConsultations.find((c) => c.id === editingId)
        : undefined;

      const saved = await saveConsultation(
        firm.id,
        {
          ...(editingId ? { id: editingId, createdDate: existingItem?.createdDate } : {}),
          category: newCategory,
          title: newTitle.trim(),
          question: newQuestion.trim(),
          expertAnswer: newAnswer.trim(),
          yemeniLawBasis:
            newLawBasis.trim() || 'التشريعات والقوانين النافذة في الجمهورية اليمنية',
          authorUid: existingItem?.authorUid || currentMember.uid,
          authorName: existingItem?.authorName || currentMember.displayName,
          ...(linkedClient
            ? { clientId: linkedClient.id, clientName: linkedClient.fullName }
            : {}),
          ...(linkedCase
            ? { caseId: linkedCase.id, caseNumber: linkedCase.caseNumber }
            : {}),
          tags: newTags
            .split(/[,،]/)
            .map((t) => t.trim())
            .filter(Boolean),
          status: newStatus,
        },
        currentMember.email
      );

      await loadFirmConsultations();
      setSelectedId(saved.id);
      setShowModal(false);
      resetModal();
      setMsg(
        editingId
          ? 'تم تحديث الاستشارة القانونية وحفظها بنجاح.'
          : 'تم حفظ الاستشارة القانونية في سجل المكتب السحابي بنجاح.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الاستشارة القانونية.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConsultation = async (item: LegalConsultation) => {
    if (item.isStarterTemplate) return;
    setError('');
    try {
      await deleteConsultation(firm.id, item.id);
      await loadFirmConsultations();
      setMsg('تم حذف الاستشارة القانونية من أرشيف المكتب.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الاستشارة.');
    }
  };

  const handleExportWord = async (item: LegalConsultation) => {
    setExportingDocx(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const lh = resolveFirmLetterhead(firm);
      const summaryRows = [
        { label: 'التصنيف القانوني', value: CONSULTATION_CATEGORY_LABELS_AR[item.category] },
        { label: 'الحالة', value: CONSULTATION_STATUS_LABELS_AR[item.status] },
        { label: 'تاريخ الإعداد', value: item.createdDate },
        { label: 'المعد والمراجع', value: item.authorName },
        ...(item.clientName ? [{ label: 'الموكل', value: item.clientName }] : []),
        ...(item.caseNumber ? [{ label: 'رقم القضية المرتبطة', value: item.caseNumber }] : []),
      ];

      const bodyContent = [
        `أولاً: موضوع الاستشارة والاستفسار القانوني\n${item.question}`,
        `ثانياً: الرأي الشرعي والقانوني المعتمد\n${item.expertAnswer}`,
        `ثالثاً: الأسانيد التشريعية والنظامية\n${item.yemeniLawBasis}`,
      ].join('\n\n────────────────────────\n\n');

      const resp = await fetch('/api/export/docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: item.title,
          docType: 'مذكرة استشارة قانونية',
          firmName: lh.firmName,
          firmSubtitle: lh.subtitle,
          footerNote: lh.footerNote,
          stampText: lh.stampText,
          logoBase64: lh.logoBase64 || undefined,
          status: item.status === 'verified' ? 'approved' : 'draft',
          statusLabel: `استشارة قانونية · ${CONSULTATION_STATUS_LABELS_AR[item.status]}`,
          hideDraftBanner: item.status !== 'draft',
          summaryRows,
          content: bodyContent,
          citations: item.yemeniLawBasis ? [item.yemeniLawBasis] : [],
        }),
      });
      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'تعذر تصدير الاستشارة كملف Word.');
      }

      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `consultation-${item.createdDate}.docx`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg('تم تصدير الاستشارة القانونية كملف Word (.docx) بالترويسة الرسمية.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير ملف Word.');
    } finally {
      setExportingDocx(false);
    }
  };

  const handlePrintPdf = (item: LegalConsultation) => {
    const lh = resolveFirmLetterhead(firm);
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(item.title)}</title>
  <style>
    body { font-family: "IBM Plex Sans Arabic", "Arial", sans-serif; direction: rtl; color: #0f172a; margin: 28px; line-height: 1.8; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
    .header img { max-height: 54px; max-width: 110px; object-fit: contain; }
    .title { font-size: 18px; font-weight: 700; margin: 12px 0; }
    .meta { color: #475569; font-size: 12px; margin-bottom: 14px; }
    .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 14px; background: #f8fafc; }
    .box h3 { margin: 0 0 6px; font-size: 13px; color: #92400e; }
    .footer { border-top: 1px solid #cbd5e1; margin-top: 28px; padding-top: 12px; display: flex; justify-content: space-between; font-size: 11px; color: #475569; }
    @media print { body { margin: 14mm; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div style="font-size:16px;font-weight:700;">${escapeHtml(lh.firmName)}</div>
      <div style="font-size:11px;color:#475569;">${escapeHtml(lh.subtitle)}</div>
    </div>
    ${lh.logoBase64 ? `<img src="${lh.logoBase64}" alt="شعار المكتب" />` : ''}
  </div>
  <div class="title">${escapeHtml(item.title)}</div>
  <div class="meta">
    التصنيف: ${escapeHtml(CONSULTATION_CATEGORY_LABELS_AR[item.category])} ·
    التاريخ: ${escapeHtml(item.createdDate)} ·
    الإعداد: ${escapeHtml(item.authorName)}
    ${item.clientName ? ` · الموكل: ${escapeHtml(item.clientName)}` : ''}
  </div>
  <div class="box">
    <h3>الاستفسار القانوني</h3>
    <div>${escapeHtml(item.question).replace(/\n/g, '<br/>')}</div>
  </div>
  <div class="box" style="background:#fffbeb;border-color:#fde68a;">
    <h3>الرأي القانوني والإجابة المعتمدة</h3>
    <div>${escapeHtml(item.expertAnswer).replace(/\n/g, '<br/>')}</div>
  </div>
  <div class="box">
    <h3>السند التشريعي والقانوني</h3>
    <div>${escapeHtml(item.yemeniLawBasis)}</div>
  </div>
  <div class="footer">
    <span>${escapeHtml(lh.footerNote)}</span>
    <span>${escapeHtml(lh.stampText)}</span>
  </div>
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 2000);
    };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            مكتبة الاستشارات القانونية المدعومة بمحرك RAG
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            أرشيف استشارات المكتب المحفوظة سحابياً ({savedConsultations.length}) والنماذج المرجعية (
            {STARTER_CONSULTATIONS.length}) مع توليد الرأي القانوني وتصدير Word وPDF
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-500 flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة استشارة قانونية جديدة</span>
          </button>
        )}
      </div>

      {msg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs rounded-xl">
          {error}
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute right-3.5 top-3 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="بحث في الاستشارات، الأسانيد القانونية، الموكلين، أو القضايا..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pr-10 pl-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as ConsultationCategory | 'all')}
            className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="all">جميع التصنيفات القانونية</option>
            {Object.entries(CONSULTATION_CATEGORY_LABELS_AR).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ConsultationStatus | 'all')}
            className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="all">جميع الحالات</option>
            {Object.entries(CONSULTATION_STATUS_LABELS_AR).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Consultations List Sidebar */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 max-h-[680px] overflow-y-auto">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200">
            <span>قائمة الاستشارات ({filteredConsultations.length})</span>
            <span className="text-slate-400 font-normal">
              {loading ? 'جارٍ المزامنة...' : firm.name}
            </span>
          </div>

          {filteredConsultations.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد استشارات مطابقة لبحثك الحالي.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredConsultations.map((item) => {
                const isSelected = selectedConsultation?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-right p-3 rounded-xl border transition-colors ${
                      isSelected
                        ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/40 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          {CONSULTATION_CATEGORY_LABELS_AR[item.category]} ·{' '}
                          {item.isStarterTemplate ? 'نموذج مرجعي' : 'محفوظة بالمكتب'}
                        </span>
                        <span className="font-mono-num">{item.createdDate}</span>
                      </div>
                      <p className="font-bold text-xs leading-relaxed line-clamp-2">{item.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                        {item.yemeniLawBasis}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Consultation Detail View */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          {selectedConsultation ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-amber-800 dark:text-amber-400">
                      {CONSULTATION_CATEGORY_LABELS_AR[selectedConsultation.category]}
                    </span>
                    <span>·</span>
                    <span>{CONSULTATION_STATUS_LABELS_AR[selectedConsultation.status]}</span>
                    <span>·</span>
                    <span>
                      تاريخ النشر:{' '}
                      <span className="font-mono-num">{selectedConsultation.createdDate}</span>
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {selectedConsultation.title}
                  </h2>
                  {(selectedConsultation.clientName || selectedConsultation.caseNumber) && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedConsultation.clientName
                        ? `الموكل: ${selectedConsultation.clientName}`
                        : ''}
                      {selectedConsultation.clientName && selectedConsultation.caseNumber
                        ? ' · '
                        : ''}
                      {selectedConsultation.caseNumber
                        ? `قضية رقم: ${selectedConsultation.caseNumber}`
                        : ''}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={exportingDocx}
                    onClick={() => handleExportWord(selectedConsultation)}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingDocx ? 'جارٍ التصدير...' : 'Word'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintPdf(selectedConsultation)}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF / طباعة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const content = `استشارة قانونية معتمدة:\nالموضوع: ${selectedConsultation.title}\n\nالسؤال والاستفسار:\n${selectedConsultation.question}\n\nالرأي القانوني والإجابة:\n${selectedConsultation.expertAnswer}\n\nالسند القانوني:\n${selectedConsultation.yemeniLawBasis}\n\nالمستشار: ${selectedConsultation.authorName}`;
                      onSendToEditor({
                        title: selectedConsultation.title,
                        content,
                        caseId: selectedConsultation.caseId,
                      });
                      setMsg('تم إرسال الاستشارة القانونية إلى محرر العرائض والمذكرات بنجاح.');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>فتح في المحرر</span>
                  </button>
                </div>
              </div>

              <div className="space-y-5 text-xs">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <span className="font-bold text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                    <HelpCircle className="w-4 h-4" />
                    <span>الاستفسار / السؤال القانوني:</span>
                  </span>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-medium whitespace-pre-wrap">
                    {selectedConsultation.question}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 space-y-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    <span>الرأي القانوني والإجابة المعتمدة:</span>
                  </span>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {selectedConsultation.expertAnswer}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    السند التشريعي والقانوني:
                  </span>
                  <p className="text-slate-900 dark:text-slate-100 font-medium leading-relaxed">
                    {selectedConsultation.yemeniLawBasis}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                    <span>إعداد ومراجعة: {selectedConsultation.authorName}</span>
                    {selectedConsultation.tags.length > 0 && (
                      <span> · {selectedConsultation.tags.map((t) => `#${t}`).join(' ')}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => openEditModal(selectedConsultation)}
                        className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>
                          {selectedConsultation.isStarterTemplate ? 'نسخ وتعديل للمكتب' : 'تعديل'}
                        </span>
                      </button>
                    )}
                    {!selectedConsultation.isStarterTemplate &&
                      (isAdmin || selectedConsultation.authorUid === currentMember.uid) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteConsultation(selectedConsultation)}
                          className="px-2.5 py-1 border border-red-200 dark:border-red-900/60 rounded-md text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف</span>
                        </button>
                      )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="py-24 text-center text-xs text-slate-500 dark:text-slate-400">
              اختر استشارة من القائمة الجانبية لعرض تفاصيلها القانونية الكاملة.
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Consultation Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingId ? 'تعديل الاستشارة القانونية' : 'إضافة استشارة قانونية تفاعلية جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveConsultation} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  عنوان الاستشارة *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="مثال: الحكم القانوني لتنازل الشركاء عن الحصص أو ميعاد الطعن..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    التصنيف القانوني
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ConsultationCategory)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {Object.entries(CONSULTATION_CATEGORY_LABELS_AR).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الحالة
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as ConsultationStatus)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {Object.entries(CONSULTATION_STATUS_LABELS_AR).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    ربط بموكل (اختياري)
                  </label>
                  <select
                    value={newClientId}
                    onChange={(e) => setNewClientId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">غير مرتبط بموكل محدد</option>
                    {clients.map((cl) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    ربط بقضية (اختياري)
                  </label>
                  <select
                    value={newCaseId}
                    onChange={(e) => setNewCaseId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">غير مرتبط بقضية</option>
                    {cases.map((cs) => (
                      <option key={cs.id} value={cs.id}>
                        {cs.caseNumber} — {cs.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    السؤال / الاستفسار القانوني *
                  </label>
                  {perms.canRunAiAgents && (
                    <button
                      type="button"
                      disabled={ragDraftLoading}
                      onClick={handleGenerateRagConsultation}
                      className="px-2.5 py-1 text-[11px] font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-md hover:bg-amber-900 dark:hover:bg-amber-500 disabled:opacity-60 flex items-center gap-1"
                    >
                      {ragDraftLoading ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>
                        {ragDraftLoading
                          ? 'جارٍ استرجاع النصوص والصياغة...'
                          : 'توليد مسودة الرأي عبر RAG'}
                      </span>
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  required
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="اكتب نص السؤال أو الوقائع المطلوب إبداء الرأي القانوني فيها..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              {ragWarnings.length > 0 && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg space-y-1">
                  {ragWarnings.map((w, idx) => (
                    <p
                      key={idx}
                      className="text-[11px] text-amber-900 dark:text-amber-300 flex items-center gap-1.5"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  الرأي القانوني والإجابة المفصلة *
                </label>
                <textarea
                  rows={4}
                  required
                  value={newAnswer}
                  onChange={(e) => setNewAnswer(e.target.value)}
                  placeholder="اكتب الفتوى أو الرأي القانوني المدعوم بالنصوص اليمنية..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    السند القانوني اليمني
                  </label>
                  <input
                    type="text"
                    value={newLawBasis}
                    onChange={(e) => setNewLawBasis(e.target.value)}
                    placeholder="مثال: القانون المدني اليمني - المادة (211)"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الوسوم (مفصولة بفواصل)
                  </label>
                  <input
                    type="text"
                    value={newTags}
                    onChange={(e) => setNewTags(e.target.value)}
                    placeholder="شركات, عقود, استشارات"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60 font-medium"
                >
                  {saving ? 'جارٍ الحفظ...' : editingId ? 'حفظ التعديلات' : 'حفظ الاستشارة بالمكتب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
