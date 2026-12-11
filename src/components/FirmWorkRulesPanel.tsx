import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  FileCode,
  Megaphone,
  Pin,
  PinOff,
  Plus,
  Power,
  Printer,
  RefreshCw,
  ScrollText,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildLegalDraftPrintHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  deleteFirmWorkRule,
  listFirmWorkRules,
  saveFirmWorkRule,
  sendTraineeMessage,
  toggleFirmWorkRuleFlag,
} from '../services/firmService.ts';
import {
  ROLE_PERMISSIONS,
  WORK_RULE_AUDIENCE_LABELS_AR,
  WORK_RULE_CATEGORY_LABELS_AR,
  WORK_RULE_ENFORCEMENT_LABELS_AR,
  type Firm,
  type FirmMember,
  type FirmWorkRule,
  type WorkRuleAudience,
  type WorkRuleCategory,
  type WorkRuleEnforcement,
} from '../types/legal.ts';

interface FirmWorkRulesPanelProps {
  firm: Firm;
  currentMember: FirmMember;
}

interface PresetRuleTemplate {
  title: string;
  category: WorkRuleCategory;
  audience: WorkRuleAudience;
  enforcement: WorkRuleEnforcement;
  isPinned: boolean;
  content: string;
}

const YEMENI_FIRM_RULE_PRESETS: PresetRuleTemplate[] = [
  {
    title: 'السرية المهنية وأمن ملفات الموكلين',
    category: 'confidentiality',
    audience: 'all',
    enforcement: 'mandatory',
    isPinned: true,
    content:
      '1. يلتزم كافة المحامين والمتدربين والموظفين بالمحافظة التامة على أسرار الموكلين وبيانات قضاياهم وفقاً لقانون تنظيم مهنة المحاماة اليمني.\n2. يُحظر إخراج أي أصول مستندات أو نسخ من ملفات القضايا خارج المكتب أو تداولها عبر تطبيقات غير مصرح بها دون إذن خطي من مالك المكتب.\n3. يجب تفعيل التحقق الثنائي وقفل الشاشة عند مغادرة محطة العمل.',
  },
  {
    title: 'ضوابط الحضور والدوام ومتابعة المحاكم',
    category: 'attendance',
    audience: 'lawyers_and_trainees',
    enforcement: 'mandatory',
    isPinned: true,
    content:
      '1. يبدأ الدوام الصباحي لمتابعة الجلسات في المحاكم الساعة 8:00 صباحاً، والدوام المكتبي من 8:30 صباحاً حتى 1:30 ظهراً وفترة مسائية حسب جدول المرافعات.\n2. يجب التواجد في قاعة المحكمة قبل موعد الجلسة بـ 20 دقيقة على الأقل مع الملف الورقي وحافظة المستندات.\n3. في حال وجود عذر طارئ، يُبلغ مالك المكتب قبل الموعد بـ 12 ساعة لتكليف بديل.',
  },
  {
    title: 'تجهيز ملف الجلسة والمذكرات قبل 48 ساعة',
    category: 'case_handling',
    audience: 'lawyers_and_trainees',
    enforcement: 'mandatory',
    isPinned: false,
    content:
      '1. تلتزم الجهة المكلفة بمتابعة القضية برفع تقرير الجاهزية ومراجعة الطلبات والمستندات قبل موعد أي جلسة بـ 48 ساعة على الأقل.\n2. يُدوّن محضر ما تم في الجلسة وتاريخ الجلسة القادمة والإجراء المطلوب في المنصة خلال نفس يوم انعقاد الجلسة.',
  },
  {
    title: 'اعتماد العرائض والعقود قبل الإيداع الرسمي',
    category: 'drafting_standards',
    audience: 'lawyers_and_trainees',
    enforcement: 'mandatory',
    isPinned: false,
    content:
      '1. لا تُودع أي صحيفة دعوى أو لائحة استئناف أو عقد باسم المكتب قبل مراجعتها واعتمادها رسمياً من المحامي المسؤول أو مالك المكتب.\n2. يجب توثيق الأسانيد الشرعية والقانونية اليمنية بدقة مع التحقق من المواعيد النظامية للطعون قبل الطباعة على ترويسة المكتب.',
  },
  {
    title: 'التزامات المتدربين وتقارير التدريب اليومية',
    category: 'trainees',
    audience: 'trainees_only',
    enforcement: 'important',
    isPinned: false,
    content:
      '1. يرفع المتدرب خلاصة الأعمال المنجزة في مساحة المتابعة بنهاية كل يوم عمل قبل الساعة 1:00 ظهراً.\n2. يمتنع المتدرب عن إعطاء أي استشارة قانونية نهائية أو تقديم تعهد لموكل أو خصم دون الرجوع المباشر إلى مالك المكتب أو المحامي المشرف.',
  },
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const FirmWorkRulesPanel: React.FC<FirmWorkRulesPanelProps> = ({
  firm,
  currentMember,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const canManage = perms.canManageFirm;

  const [rules, setRules] = useState<FirmWorkRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<WorkRuleCategory | 'all'>('all');
  const [filterAudience, setFilterAudience] = useState<WorkRuleAudience | 'all'>('all');
  const [filterEnforcement, setFilterEnforcement] = useState<WorkRuleEnforcement | 'all'>('all');
  const [activeOnly, setActiveOnly] = useState(false);
  const [wordPreviewOpen, setWordPreviewOpen] = useState(false);

  // Add / Edit Form
  const [showForm, setShowForm] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<WorkRuleCategory>('case_handling');
  const [audience, setAudience] = useState<WorkRuleAudience>('all');
  const [enforcement, setEnforcement] = useState<WorkRuleEnforcement>('mandatory');
  const [effectiveDate, setEffectiveDate] = useState(getTodayIso());
  const [content, setContent] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [isActive, setIsActive] = useState(true);

  // Card action UI states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [broadcastingId, setBroadcastingId] = useState<string | null>(null);

  const loadRules = async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listFirmWorkRules(firm.id);
      setRules(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قواعد العمل والتعليمات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRules();
  }, [firm.id]);

  const resetForm = () => {
    setEditingRuleId(null);
    setTitle('');
    setCategory('case_handling');
    setAudience('all');
    setEnforcement('mandatory');
    setEffectiveDate(getTodayIso());
    setContent('');
    setIsPinned(false);
    setIsActive(true);
    setShowForm(false);
  };

  const openCreateForm = () => {
    setEditingRuleId(null);
    setTitle('');
    setCategory('case_handling');
    setAudience('all');
    setEnforcement('mandatory');
    setEffectiveDate(getTodayIso());
    setContent('');
    setIsPinned(false);
    setIsActive(true);
    setShowForm(true);
    setStatusMsg('');
    setError('');
  };

  const openEditForm = (rule: FirmWorkRule) => {
    setEditingRuleId(rule.id);
    setTitle(rule.title);
    setCategory(rule.category);
    setAudience(rule.audience);
    setEnforcement(rule.enforcement);
    setEffectiveDate(rule.effectiveDate || '');
    setContent(rule.content);
    setIsPinned(rule.isPinned);
    setIsActive(rule.isActive);
    setShowForm(true);
    setStatusMsg('');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (title.trim().length < 2 || content.trim().length < 2) {
      setError('يجب إدخال عنوان القاعدة ونص التعليمات بوضوح (حرفان على الأقل).');
      return;
    }

    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      await saveFirmWorkRule(
        firm.id,
        {
          ...(editingRuleId ? { id: editingRuleId } : {}),
          title: title.trim(),
          category,
          audience,
          enforcement,
          content: content.trim(),
          effectiveDate: effectiveDate.trim() || undefined,
          isPinned,
          isActive,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName || 'مالك المكتب',
        },
        currentMember.email
      );
      setStatusMsg(
        editingRuleId
          ? 'تم تحديث القاعدة والتعليمات بنجاح.'
          : 'تم اعتماد وحفظ قاعدة العمل الجديدة بنجاح.'
      );
      resetForm();
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ القاعدة.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportPresets = async () => {
    if (!canManage) return;
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const existingTitles = new Set(rules.map((r) => r.title.trim()));
      const missing = YEMENI_FIRM_RULE_PRESETS.filter((p) => !existingTitles.has(p.title.trim()));
      if (missing.length === 0) {
        setStatusMsg('جميع قوالب قواعد مكتب المحاماة الجاهزة مضافة بالفعل.');
        return;
      }
      const today = getTodayIso();
      for (const preset of missing) {
        await saveFirmWorkRule(
          firm.id,
          {
            title: preset.title,
            category: preset.category,
            audience: preset.audience,
            enforcement: preset.enforcement,
            content: preset.content,
            effectiveDate: today,
            isPinned: preset.isPinned,
            isActive: true,
            createdByUid: currentMember.uid,
            createdByName: currentMember.displayName || 'مالك المكتب',
          },
          currentMember.email
        );
      }
      setStatusMsg(`تم استيراد ${missing.length} من قواعد العمل المهنية الجاهزة لمكتب المحاماة.`);
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استيراد القوالب الجاهزة.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePin = async (rule: FirmWorkRule) => {
    if (!canManage) return;
    setError('');
    try {
      await toggleFirmWorkRuleFlag(firm.id, rule.id, { isPinned: !rule.isPinned });
      setRules((prev) => {
        const next = prev.map((r) => (r.id === rule.id ? { ...r, isPinned: !rule.isPinned } : r));
        next.sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة التثبيت.');
    }
  };

  const handleToggleActive = async (rule: FirmWorkRule) => {
    if (!canManage) return;
    setError('');
    try {
      await toggleFirmWorkRuleFlag(firm.id, rule.id, { isActive: !rule.isActive });
      setRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, isActive: !rule.isActive } : r))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة التفعيل.');
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!canManage) return;
    setError('');
    setBusy(true);
    try {
      await deleteFirmWorkRule(firm.id, ruleId);
      setConfirmDeleteId(null);
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
      setStatusMsg('تم حذف القاعدة من دليل المكتب.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف القاعدة.');
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcastRuleToTrainees = async (rule: FirmWorkRule) => {
    if (!canManage) return;
    setBroadcastingId(rule.id);
    setError('');
    setStatusMsg('');
    try {
      const body = `تعميم إداري من قواعد العمل (${WORK_RULE_ENFORCEMENT_LABELS_AR[rule.enforcement]}):\n【${rule.title}】\nالفئة: ${WORK_RULE_CATEGORY_LABELS_AR[rule.category] || 'تعليمات إدارية عامة'} · الموجّه إلى: ${WORK_RULE_AUDIENCE_LABELS_AR[rule.audience] || 'جميع أعضاء المكتب'}\n\n${rule.content}`;
      await sendTraineeMessage(firm.id, {
        traineeUid: 'all',
        traineeName: 'تعميم عام لجميع المتدربين',
        senderUid: currentMember.uid,
        senderName: currentMember.displayName || 'مالك المكتب',
        senderRole: currentMember.role,
        body,
        priority: rule.enforcement === 'mandatory' ? 'urgent' : 'normal',
      });
      setStatusMsg(`تم إرسال القاعدة «${rule.title}» كتعميم مباشر إلى مساحة المتدربين.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعميم القاعدة على المتدربين.');
    } finally {
      setBroadcastingId(null);
    }
  };

  const handleCopyRule = async (rule: FirmWorkRule) => {
    const text = `${rule.title}\n(${WORK_RULE_CATEGORY_LABELS_AR[rule.category] || 'تعليمات إدارية عامة'} · ${WORK_RULE_ENFORCEMENT_LABELS_AR[rule.enforcement]})\n\n${rule.content}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(rule.id);
      setTimeout(() => setCopiedId((cur) => (cur === rule.id ? null : cur)), 2000);
    } catch {
      setError('تعذر النسخ إلى الحافظة.');
    }
  };

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rules.filter((r) => {
      if (activeOnly && !r.isActive) return false;
      if (filterCategory !== 'all' && r.category !== filterCategory) return false;
      if (filterAudience !== 'all' && r.audience !== filterAudience) return false;
      if (filterEnforcement !== 'all' && r.enforcement !== filterEnforcement) return false;
      if (q && !r.title.toLowerCase().includes(q) && !r.content.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [rules, searchQuery, filterCategory, filterAudience, filterEnforcement, activeOnly]);

  const charterDocument = useMemo(() => {
    const printable = filteredRules.filter((r) => r.isActive);
    const listToPrint = printable.length > 0 ? printable : filteredRules;
    const bodyContent =
      listToPrint.length === 0
        ? 'لا توجد قواعد عمل مسجلة للطباعة حالياً.'
        : listToPrint
            .map(
              (r, idx) =>
                `${idx + 1}. ${r.title}\nالتصنيف: ${WORK_RULE_CATEGORY_LABELS_AR[r.category] || 'تعليمات إدارية عامة'} | الفئة المستهدفة: ${WORK_RULE_AUDIENCE_LABELS_AR[r.audience] || 'جميع أعضاء المكتب'} | درجة الإلزام: ${WORK_RULE_ENFORCEMENT_LABELS_AR[r.enforcement]}${
                  r.effectiveDate ? ` | تاريخ السريان: ${r.effectiveDate}` : ''
                }\n\n${r.content}`
            )
            .join('\n\n────────────────────────\n\n');
    return {
      title: `دليل قواعد العمل والتعليمات — ${firm.name}`,
      content: bodyContent,
      citations: [
        `صادر ومعتمد من إدارة ${firm.name}`,
        `إجمالي البنود المعتمدة في الدليل: ${listToPrint.length}`,
      ],
      tableColumns: ['#', 'البند التنظيمي', 'التصنيف', 'الفئة المستهدفة', 'الإلزام'],
      tableRows: listToPrint.map((r, idx) => [
        String(idx + 1),
        r.title,
        WORK_RULE_CATEGORY_LABELS_AR[r.category] || 'عامة',
        WORK_RULE_AUDIENCE_LABELS_AR[r.audience] || 'الجميع',
        WORK_RULE_ENFORCEMENT_LABELS_AR[r.enforcement],
      ]),
    };
  }, [filteredRules, firm.name]);

  const handlePrintCharter = () => {
    const html = buildLegalDraftPrintHtml({
      letterhead: resolveFirmLetterhead(firm),
      docType: 'لائحة وقواعد العمل الداخلية',
      title: charterDocument.title,
      status: 'approved',
      version: 1,
      content: charterDocument.content,
      citations: charterDocument.citations,
    });
    printOfficialHtmlDocument(html, `قواعد العمل - ${firm.name}`);
  };

  const stats = useMemo(() => {
    return {
      total: rules.length,
      active: rules.filter((r) => r.isActive).length,
      mandatory: rules.filter((r) => r.isActive && r.enforcement === 'mandatory').length,
      pinned: rules.filter((r) => r.isPinned).length,
    };
  }, [rules]);

  return (
    <div className="space-y-5">
      {/* Header & Primary Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                دليل قواعد العمل والتعليمات الداخلية للمكتب
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {canManage
                  ? 'أدوات مالك المكتب لتشريع اللوائح التنظيمية وضوابط الجلسات والسرية وتعميمها على أعضاء المكتب والمتدربين.'
                  : 'القواعد والتعليمات التنظيمية المعتمدة من إدارة المكتب والملزمة لكافة الأعضاء.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWordPreviewOpen(true)}
              disabled={rules.length === 0}
              className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-1.5 disabled:opacity-50"
            >
              <FileCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>معاينة A4 (Word / PDF)</span>
            </button>
            <button
              type="button"
              onClick={handlePrintCharter}
              disabled={rules.length === 0}
              className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1.5 disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة الدليل بترويسة المكتب</span>
            </button>

            {canManage && (
              <>
                <button
                  type="button"
                  onClick={handleImportPresets}
                  disabled={busy}
                  className="px-3 py-2 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/70 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>استيراد قوالب مكتب محاماة جاهزة</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="px-3.5 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة قاعدة / تعليمات جديدة</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* KPI Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي القواعد</div>
            <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-0.5">
              {stats.total}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">القواعد السارية</div>
            <div className="text-lg font-bold font-mono-num text-emerald-900 dark:text-emerald-200 mt-0.5">
              {stats.active}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-red-50/70 dark:bg-red-950/20 border border-red-200/70 dark:border-red-900/50">
            <div className="text-[11px] text-red-700 dark:text-red-300">إلزامية قاطعة</div>
            <div className="text-lg font-bold font-mono-num text-red-900 dark:text-red-200 mt-0.5">
              {stats.mandatory}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50">
            <div className="text-[11px] text-amber-800 dark:text-amber-300">مثبتة في الصدارة</div>
            <div className="text-lg font-bold font-mono-num text-amber-950 dark:text-amber-200 mt-0.5">
              {stats.pinned}
            </div>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {error}
        </div>
      )}

      {/* Owner Add/Edit Form */}
      {showForm && canManage && (
        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-slate-900 border-2 border-amber-700/30 dark:border-amber-600/40 rounded-xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {editingRuleId ? 'تعديل قاعدة عمل / تعليمات' : 'صياغة قاعدة عمل أو تعليمات جديدة'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                عنوان القاعدة / التوجيه
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: ضوابط حضور الجلسات وتجهيز حافظة المستندات"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                التصنيف
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as WorkRuleCategory)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(WORK_RULE_CATEGORY_LABELS_AR) as WorkRuleCategory[]).map((key) => (
                  <option key={key} value={key}>
                    {WORK_RULE_CATEGORY_LABELS_AR[key]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                درجة الإلزام
              </label>
              <select
                value={enforcement}
                onChange={(e) => setEnforcement(e.target.value as WorkRuleEnforcement)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(WORK_RULE_ENFORCEMENT_LABELS_AR) as WorkRuleEnforcement[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {WORK_RULE_ENFORCEMENT_LABELS_AR[key]}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                الفئة المستهدفة
              </label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as WorkRuleAudience)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(WORK_RULE_AUDIENCE_LABELS_AR) as WorkRuleAudience[]).map((key) => (
                  <option key={key} value={key}>
                    {WORK_RULE_AUDIENCE_LABELS_AR[key]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                تاريخ السريان (اختياري)
              </label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="rounded border-slate-300 text-amber-700 focus:ring-amber-600"
                />
                <span>تثبيت في أعلى الدليل</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>قاعدة سارية ومفعّلة</span>
              </label>
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              تفاصيل القاعدة والتعليمات والآلية التنفيذية
            </label>
            <textarea
              required
              minLength={2}
              maxLength={8000}
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="اكتب بنود القاعدة والالتزامات والإجراءات المطلوبة بوضوح..."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 disabled:opacity-50"
            >
              {busy
                ? 'جارٍ الحفظ...'
                : editingRuleId
                ? 'حفظ التعديلات'
                : 'اعتماد ونشر القاعدة'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث في عنوان القاعدة أو محتوى التعليمات..."
            className="w-full pr-8 pl-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>

        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value as WorkRuleCategory | 'all')}
          className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="all">كل التصنيفات</option>
          {(Object.keys(WORK_RULE_CATEGORY_LABELS_AR) as WorkRuleCategory[]).map((key) => (
            <option key={key} value={key}>
              {WORK_RULE_CATEGORY_LABELS_AR[key]}
            </option>
          ))}
        </select>

        <select
          value={filterAudience}
          onChange={(e) => setFilterAudience(e.target.value as WorkRuleAudience | 'all')}
          className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="all">كل الفئات المستهدفة</option>
          {(Object.keys(WORK_RULE_AUDIENCE_LABELS_AR) as WorkRuleAudience[]).map((key) => (
            <option key={key} value={key}>
              {WORK_RULE_AUDIENCE_LABELS_AR[key]}
            </option>
          ))}
        </select>

        <select
          value={filterEnforcement}
          onChange={(e) => setFilterEnforcement(e.target.value as WorkRuleEnforcement | 'all')}
          className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="all">كل درجات الإلزام</option>
          {(Object.keys(WORK_RULE_ENFORCEMENT_LABELS_AR) as WorkRuleEnforcement[]).map((key) => (
            <option key={key} value={key}>
              {WORK_RULE_ENFORCEMENT_LABELS_AR[key]}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300 px-2">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(e) => setActiveOnly(e.target.checked)}
            className="rounded border-slate-300 text-amber-700"
          />
          <span>السارية فقط</span>
        </label>

        <button
          type="button"
          onClick={() => void loadRules()}
          disabled={loading}
          title="تحديث القائمة"
          className="p-2 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Rules List */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          جارٍ تحميل قواعد العمل والتعليمات...
        </div>
      ) : filteredRules.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {rules.length === 0
              ? 'لم يتم تحديد قواعد عمل أو تعليمات داخلية للمكتب بعد.'
              : 'لا توجد قواعد مطابقة لخيارات البحث والتصفية الحالية.'}
          </p>
          {canManage && rules.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleImportPresets}
                disabled={busy}
                className="px-3.5 py-2 text-xs font-medium bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 rounded-lg hover:bg-amber-100"
              >
                استيراد 6 قوالب مكتب محاماة جاهزة
              </button>
              <button
                type="button"
                onClick={openCreateForm}
                className="px-3.5 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900"
              >
                كتابة قاعدة جديدة يدوياً
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRules.map((rule) => {
            const enforcementTone =
              rule.enforcement === 'mandatory'
                ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40'
                : rule.enforcement === 'important'
                ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40'
                : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800';

            return (
              <div
                key={rule.id}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-5 transition-colors space-y-3 ${
                  !rule.isActive
                    ? 'border-slate-200 dark:border-slate-800 opacity-75'
                    : rule.isPinned
                    ? 'border-amber-400/70 dark:border-amber-700/70 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {rule.isPinned && (
                        <Pin className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                      )}
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {rule.title}
                      </h3>
                      <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${enforcementTone}`}>
                        {WORK_RULE_ENFORCEMENT_LABELS_AR[rule.enforcement]}
                      </span>
                      {!rule.isActive && (
                        <span className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          موقوفة مؤقتاً
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>التصنيف: {WORK_RULE_CATEGORY_LABELS_AR[rule.category] || 'تعليمات إدارية عامة'}</span>
                      <span>·</span>
                      <span>المستهدفون: {WORK_RULE_AUDIENCE_LABELS_AR[rule.audience] || 'جميع أعضاء المكتب'}</span>
                      {rule.effectiveDate && (
                        <>
                          <span>·</span>
                          <span className="font-mono-num">يسري من: {rule.effectiveDate}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>اعتماد: {rule.createdByName}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => void handleCopyRule(rule)}
                      className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                    >
                      {copiedId === rule.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === rule.id ? 'نُسخ' : 'نسخ'}</span>
                    </button>

                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleBroadcastRuleToTrainees(rule)}
                          disabled={broadcastingId === rule.id}
                          title="نشر القاعدة كتعميم مباشر في مساحة المتدربين"
                          className="px-2.5 py-1.5 border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60 flex items-center gap-1 disabled:opacity-50"
                        >
                          <Megaphone className="w-3.5 h-3.5" />
                          <span>{broadcastingId === rule.id ? 'جارٍ التعميم...' : 'تعميم للمتدربين'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleTogglePin(rule)}
                          title={rule.isPinned ? 'إلغاء التثبيت' : 'تثبيت في الأعلى'}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {rule.isPinned ? (
                            <PinOff className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                          ) : (
                            <Pin className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleToggleActive(rule)}
                          title={rule.isActive ? 'إيقاف القاعدة مؤقتاً' : 'تفعيل القاعدة'}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Power
                            className={`w-3.5 h-3.5 ${
                              rule.isActive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditForm(rule)}
                          title="تعديل القاعدة"
                          className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        {confirmDeleteId === rule.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteRule(rule.id)}
                              disabled={busy}
                              className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300"
                            >
                              تراجع
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rule.id)}
                            title="حذف القاعدة"
                            className="p-1.5 border border-red-200 dark:border-red-900/60 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {rule.content}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {wordPreviewOpen && (
        <WordDocumentPreviewEditorModal
          isOpen={wordPreviewOpen}
          onClose={() => setWordPreviewOpen(false)}
          initialTitle={charterDocument.title}
          initialDocType="لائحة وقواعد العمل الداخلية"
          initialContent={charterDocument.content}
          initialCitations={charterDocument.citations}
          initialStatus="approved"
          statusLabel="لائحة تنظيمية معتمدة بالمكتب"
          initialHideDraftBanner={true}
          tableColumns={charterDocument.tableRows.length > 0 ? charterDocument.tableColumns : undefined}
          tableRows={charterDocument.tableRows.length > 0 ? charterDocument.tableRows : undefined}
          letterhead={resolveFirmLetterhead(firm)}
          fileNamePrefix="قواعد-العمل"
        />
      )}
    </div>
  );
};
