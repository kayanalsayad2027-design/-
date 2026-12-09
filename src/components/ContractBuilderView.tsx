import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileCode,
  FileText,
  GraduationCap,
  Loader2,
  Printer,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { logAgentExecution, saveLegalDraft } from '../services/firmService.ts';
import {
  buildLegalDraftPrintHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { DocumentLetterheadPreview } from './DocumentLetterheadPreview.tsx';
import {
  ROLE_PERMISSIONS,
  type AgentExecutionResponse,
  type AgentTrainingEntry,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalCase,
  type YemeniLegislation,
} from '../types/legal.ts';

interface ContractBuilderViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  customLaws?: YemeniLegislation[];
  agentTrainings?: AgentTrainingEntry[];
  onNavigateToAgents?: () => void;
  onRefresh?: () => Promise<void>;
  onSendToEditor: (seed: { title: string; content: string; caseId?: string }) => void;
}

type ContractCategory = 'commercial_service' | 'employment' | 'lease' | 'partnership' | 'sale';

const CATEGORY_LABELS_AR: Record<ContractCategory, string> = {
  commercial_service: 'عقد تقديم خدمات تجارية واستشارية',
  employment: 'عقد عمل قانوني (وفق قانون العمل اليمني)',
  lease: 'عقد إيجار عقار / منشأة',
  partnership: 'عقد شراكة تجارية',
  sale: 'عقد بيع ممتلكات / منقولات',
};

export const ContractBuilderView: React.FC<ContractBuilderViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  customLaws = [],
  agentTrainings = [],
  onNavigateToAgents,
  onRefresh,
  onSendToEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [category, setCategory] = useState<ContractCategory>('commercial_service');
  const [contractTitle, setContractTitle] = useState('عقد اتفاق تقديم خدمات قانونية وتجارية');
  const [partyA, setPartyA] = useState('شركة النور للتجارة والمقاولات (الطرف الأول / المستفيد)');
  const [partyB, setPartyB] = useState(`${firm.name} (الطرف الثاني / مزود الخدمة)`);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState('');

  const contractReviewTrainings = useMemo(() => {
    return agentTrainings.filter(
      (t) => t.isActive && (t.targetAgentId === 'all' || t.targetAgentId === 'contract_review')
    );
  }, [agentTrainings]);

  const [dateHijriOrGregorian, setDateHijriOrGregorian] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [city, setCity] = useState(firm.city || 'صنعاء');
  const [considerationAmount, setConsiderationAmount] = useState('1,500,000 ريال يمني');
  const [durationMonths, setDurationMonths] = useState('12 شهراً');
  const [governingLaw, setGoverningLaw] = useState(
    'القوانين السارية في الجمهورية اليمنية (القانون المدني والتجاري)'
  );

  // Dynamic Clauses checkboxes
  const [includeArbitration, setIncludeArbitration] = useState(true);
  const [includeConfidentiality, setIncludeConfidentiality] = useState(true);
  const [includePenaltyClause, setIncludePenaltyClause] = useState(true);
  const [includeForceMajeure, setIncludeForceMajeure] = useState(true);
  const [customExtraClauses, setCustomExtraClauses] = useState('');

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [exportingDocx, setExportingDocx] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiReviewResult, setAiReviewResult] = useState<AgentExecutionResponse | null>(null);
  const [showFullPreviewModal, setShowFullPreviewModal] = useState(false);
  const [showLetterheadInPreview, setShowLetterheadInPreview] = useState(true);

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const generatedContractText = useMemo(() => {
    const preamble = `بسم الله الرحمن الرحيم\n${CATEGORY_LABELS_AR[category]}\n\nإنه في يوم الموافق ${dateHijriOrGregorian}م بمدينة ${city}، تم الاتفاق والتراضي بين كل من:\n1. ${partyA}.\n2. ${partyB}.\n\nالتمهيد:\nلما كان الطرف الأول يرغب في تنظيم العلاقة التعاقدية وفقاً للأصول النظامية، ولما كان الطرف الثاني يتمتع بالخبرة والاختصاص، فقد تقررت إرادة الطرفين على ما يلي:\n\n`;

    let clauses = `البند الأول: تعتبر الديباجة والتمهيد أعلاه جزءاً لا يتجزأ من هذا العقد ومكملين لبنوده.\n\nالبند الثاني: موضوع العقد والنطاق:\nيلتزم الطرف الثاني بتقديم كافة الأعمال والمهام المتفق عليها بدقة وعناية وفقاً للأصول المهنية والقانونية المرعية.\n\nالبند الثالث: المقابل المالي وطريقة السداد:\nتم تحديد المقابل المالي الإجمالي لهذا العقد بمبلغ قدره (${considerationAmount}) يُسدد وفق الدفعات المتفق عليها بين الطرفين.\n\nالبند الرابع: مدة العقد:\nيسري مفعول هذا العقد لمدة (${durationMonths}) تبدأ من تاريخ التوقيع عليه، ويتجدد تلقائياً ما لم يُخطر أحد الطرفين الآخر خطياً بعدم رغبته في التجديد قبل انتهاء المدة بثلاثين يوماً على الأقل.\n\n`;

    let clauseIndex = 5;

    if (includeConfidentiality) {
      clauses += `البند (${clauseIndex++}): سرية المعلومات:\nيلتزم الطرفان بالحفاظ على سرية كافة البيانات والمستندات والمعلومات المتبادلة بموجب هذا العقد، ويُحظر إفشاؤها لأي طرف ثالث إلا بموافقة خطية مسبقة، ويستمر هذا الالتزام سارياً بعد انتهاء العقد.\n\n`;
    }

    if (includePenaltyClause) {
      clauses += `البند (${clauseIndex++}): الشرط الجزائي والتعويض:\nفي حال إخلال أي طرف بأي من التزاماته التعاقدية الجوهرية، يحق للطرف المتضرر المطالبة بالتعويض العادل عن الأضرار المادية والأدبية الفعلية وفق أحكام القانون المدني اليمني.\n\n`;
    }

    if (includeForceMajeure) {
      clauses += `البند (${clauseIndex++}): القوة القاهرة:\nلا يُعَد أي من الطرفين مسؤولاً عن الإخفاق أو التأخير في تنفيذ التزاماته متى كان ناشئاً عن قوة قاهرة أو ظرف طارئ خارج عن الإرادة وفقاً لأحكام القانون المدني اليمني.\n\n`;
    }

    if (includeArbitration) {
      clauses += `البند (${clauseIndex++}): تسوية المنازعات والقانون الواجب التطبيق:\nيخضع هذا العقد في تفسيره وتنفيذه للقوانين اليمنية (${governingLaw})، وتُحل المنازعات ودياً، فإن تعذر ذلك فيكون الاختصاص للمحاكم المختصة بمدينة ${city}.\n\n`;
    }

    if (customExtraClauses.trim()) {
      clauses += `البند (${clauseIndex++}): أحكام وشروط إضافية خاصة:\n${customExtraClauses.trim()}\n\n`;
    }

    clauses += `البند (${clauseIndex++}): نسخ العقد:\nحُرر هذا العقد من نسختين أصليتين بيد كل طرف نسخة للعمل بموجبها.\n\nالطرف الأول (التوقيع والختم): ....................          الطرف الثاني (التوقيع والختم): ....................`;

    return preamble + clauses;
  }, [
    category,
    dateHijriOrGregorian,
    city,
    partyA,
    partyB,
    considerationAmount,
    durationMonths,
    includeConfidentiality,
    includePenaltyClause,
    includeForceMajeure,
    includeArbitration,
    governingLaw,
    customExtraClauses,
  ]);

  const contractCitations = useMemo(() => {
    if (aiReviewResult?.citations && aiReviewResult.citations.length > 0) {
      return aiReviewResult.citations.map(
        (c) =>
          `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م (آخر تحديث: ${c.lastUpdatedDate}) [${c.source}]`
      );
    }
    return [governingLaw];
  }, [aiReviewResult, governingLaw]);

  const handleExportOfficialPdf = () => {
    setError('');
    const html = buildLegalDraftPrintHtml({
      letterhead: resolveFirmLetterhead(firm),
      docType: 'عقد واتفاقية',
      title: contractTitle,
      status: 'approved',
      version: 1,
      content: generatedContractText,
      citations: contractCitations,
    });
    printOfficialHtmlDocument(html, `${contractTitle} - ${firm.name}`);
  };

  const handleExportWord = async () => {
    if (!contractTitle.trim()) {
      setError('يرجى إدخال عنوان العقد قبل التصدير.');
      return;
    }
    setExportingDocx(true);
    setError('');
    setMsg('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const lh = resolveFirmLetterhead(firm);
      const selectedClient = clients.find((c) => c.id === selectedClientId);
      const selectedCase = cases.find((cs) => cs.id === selectedCaseId);

      const summaryRows = [
        { label: 'نوع العقد', value: CATEGORY_LABELS_AR[category] },
        { label: 'الطرف الأول', value: partyA },
        { label: 'الطرف الثاني', value: partyB },
        { label: 'المدينة', value: city },
        { label: 'تاريخ التحرير', value: dateHijriOrGregorian },
        { label: 'المقابل المالي', value: considerationAmount },
        { label: 'مدة العقد', value: durationMonths },
        ...(selectedClient ? [{ label: 'الموكل المرتبط', value: selectedClient.fullName }] : []),
        ...(selectedCase
          ? [{ label: 'القضية المرتبطة', value: `${selectedCase.caseNumber} — ${selectedCase.title}` }]
          : []),
      ];

      const resp = await fetch('/api/export/docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: contractTitle.trim(),
          docType: 'عقد واتفاقية',
          firmName: lh.firmName,
          firmSubtitle: lh.subtitle,
          footerNote: lh.footerNote,
          stampText: lh.stampText,
          logoBase64: lh.logoBase64 || undefined,
          status: 'draft',
          statusLabel: `صياغة تعاقدية — ${CATEGORY_LABELS_AR[category]}`,
          hideDraftBanner: true,
          summaryRows,
          version: 1,
          content: generatedContractText,
          citations: contractCitations,
        }),
      });

      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'تعذر تصدير العقد بصيغة Word (.docx).');
      }

      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${contractTitle.trim().replace(/\s+/g, '_')}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMsg('تم تصدير العقد بصيغة Word (.docx) بالاتجاه RTL والترويسة الرسمية للمكتب.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء تصدير ملف Word (.docx).');
    } finally {
      setExportingDocx(false);
    }
  };

  const handleSaveToFirmDrafts = async () => {
    if (!perms.canCreateDrafts) {
      setError('صلاحياتك الحالية لا تسمح بحفظ مسودات قانونية في المكتب.');
      return;
    }
    if (!contractTitle.trim() || !generatedContractText.trim()) {
      setError('عنوان العقد ونصه مطلوبان للحفظ.');
      return;
    }
    setSavingDraft(true);
    setError('');
    setMsg('');
    try {
      const saved = await saveLegalDraft(
        firm.id,
        {
          caseId: selectedCaseId || undefined,
          clientId: selectedClientId || undefined,
          docType: 'عقد واتفاقية',
          title: contractTitle.trim(),
          content: generatedContractText,
          citations: contractCitations.slice(0, 20),
          version: 1,
          createdByUid: currentMember.uid,
        },
        currentMember.displayName || currentMember.email,
        `إنشاء عقد (${CATEGORY_LABELS_AR[category]}) عبر مصمم العقود الذكي`
      );
      setMsg(
        `تم حفظ العقد في مسودات المكتب السحابية (${saved.title}) ويمكن مراجعته أو اعتماده من محرر العرائض.`
      );
      if (onRefresh) {
        await onRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ العقد في مسودات المكتب.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRunAiContractReview = async () => {
    if (!perms.canRunAiAgents) {
      setError('دورك الوظيفي الحالي لا يتيح تشغيل وكلاء الذكاء الاصطناعي.');
      return;
    }
    setAiBusy(true);
    setError('');
    setMsg('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const trainingPayload = contractReviewTrainings.map((t) => ({
        title: t.title,
        targetAgentId: t.targetAgentId,
        sourceType: t.sourceType,
        promptInstruction: t.promptInstruction,
        extractedKnowledge: t.extractedKnowledge,
        isActive: t.isActive,
      }));

      const resp = await fetch('/api/agents/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          agentId: 'contract_review',
          docType: 'عقد واتفاقية',
          customLaws,
          trainingInstructions: trainingPayload,
          prompt: `افحص هذا العقد (${CATEGORY_LABELS_AR[category]}) المعنون (${contractTitle}) وفق القانون المدني والتجاري اليمني، وحدد أي ثغرات أو مخاطر تعاقدية واقترح بنود حماية إضافية أو صياغة بديلة متوازنة للطرفين.`,
          contextText: generatedContractText,
        }),
      });

      const data = (await resp.json()) as AgentExecutionResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'تعذر تشغيل وكيل مراجعة العقود.');
      }

      setAiReviewResult(data);
      await logAgentExecution(firm.id, {
        agentName: 'contract_review',
        promptSummary: `مراجعة عقد: ${contractTitle}`.slice(0, 300),
        outputSummary: data.summary.slice(0, 500),
        status: 'completed',
        actorUid: currentMember.uid,
      }).catch(() => {
        // Non-blocking audit log failure
      });
      setMsg('اكتمل فحص العقد عبر وكيل مراجعة العقود بالاستناد إلى التشريعات اليمنية وتوجيهات المكتب.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء فحص العقد بالذكاء الاصطناعي.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAppendAiSuggestionsToClauses = () => {
    if (!aiReviewResult) return;
    const suggestionText = String(
      aiReviewResult.structuredOutput?.detailedResult || aiReviewResult.summary || ''
    ).trim();
    if (!suggestionText) return;
    setCustomExtraClauses((prev) =>
      prev.trim() ? `${prev.trim()}\n\n${suggestionText}` : suggestionText
    );
    setMsg('تم إدراج الصياغات والبنود المقترحة في حقل الشروط الإضافية وتحديث معاينة العقد.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            مولد ومصمم العقود الذكي
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>صياغة العقود التجارية والعمالية وعقود الإيجار والشراكة وفق القانون اليمني</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-medium">
              <GraduationCap className="w-3.5 h-3.5" />
              <span>توجيهات المكتب النشطة للعقود: {contractReviewTrainings.length}</span>
            </span>
            {onNavigateToAgents && (
              <button
                type="button"
                onClick={onNavigateToAgents}
                className="text-amber-800 dark:text-amber-400 hover:underline font-medium"
              >
                تعديل توجيهات الوكيل
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {perms.canRunAiAgents && (
            <button
              type="button"
              disabled={aiBusy}
              onClick={handleRunAiContractReview}
              className="px-3 py-2 text-xs font-medium bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-lg flex items-center gap-1.5 shadow-sm"
            >
              {aiBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{aiBusy ? 'جاري فحص العقد...' : 'فحص وتطوير العقد بالذكاء الاصطناعي'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFullPreviewModal(true)}
            className="px-3 py-2 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/60 flex items-center gap-1.5 shadow-sm"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>معاينة كاملة</span>
          </button>
          <button
            type="button"
            disabled={exportingDocx}
            onClick={handleExportWord}
            className="px-3 py-2 text-xs font-medium bg-blue-700 dark:bg-blue-600 text-white rounded-lg hover:bg-blue-800 disabled:opacity-60 flex items-center gap-1.5 shadow-sm"
          >
            {exportingDocx ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileCode className="w-3.5 h-3.5" />
            )}
            <span>{exportingDocx ? 'جاري التصدير...' : 'تصدير Word (.docx)'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportOfficialPdf}
            className="px-3 py-2 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5 shadow-sm"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة / PDF رسمي</span>
          </button>
          {perms.canCreateDrafts && (
            <button
              type="button"
              disabled={savingDraft}
              onClick={handleSaveToFirmDrafts}
              className="px-3 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-lg flex items-center gap-1.5 shadow-sm"
            >
              {savingDraft ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{savingDraft ? 'جاري الحفظ...' : 'حفظ في مسودات المكتب'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onSendToEditor({
                title: contractTitle,
                content: generatedContractText,
                caseId: selectedCaseId || undefined,
              });
              setMsg('تم إرسال العقد إلى محرر العرائض والمذكرات بنجاح.');
            }}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 shadow-sm"
          >
            <FileCheck2 className="w-3.5 h-3.5 text-amber-400" />
            <span>فتح في المحرر</span>
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-xs rounded-xl flex items-center gap-2 no-print">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {aiReviewResult && (
        <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-xl p-5 space-y-4 no-print">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-indigo-200/70 dark:border-indigo-800/70">
            <div>
              <h2 className="text-sm font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>تقرير فحص العقد — {aiReviewResult.agentNameAr}</span>
              </h2>
              <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80 mt-0.5">
                نتيجة استرشادية مسندة بالنصوص اليمنية — تخضع لمراجعة المحامي واعتماده
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAppendAiSuggestionsToClauses}
                className="px-3 py-1.5 text-xs font-medium bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>إدراج التوصيات بالبنود الإضافية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const improved = String(
                    aiReviewResult.structuredOutput?.detailedResult || generatedContractText
                  );
                  onSendToEditor({
                    title: `${contractTitle} (مراجعة ذكية)`,
                    content: `${generatedContractText}\n\n====================\nمقترحات وملاحظات وكيل مراجعة العقود:\n${improved}`,
                    caseId: selectedCaseId || undefined,
                  });
                }}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
              >
                <FileCheck2 className="w-3.5 h-3.5 text-amber-400" />
                <span>إرسال مع الملاحظات للمحرر</span>
              </button>
              <button
                type="button"
                onClick={() => setAiReviewResult(null)}
                className="p-1.5 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                aria-label="إغلاق تقرير الفحص"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900 rounded-lg p-3.5">
            <div className="font-bold text-indigo-900 dark:text-indigo-300 mb-1">الملخص التنفيذي</div>
            <p>{aiReviewResult.summary}</p>
          </div>

          {Array.isArray(aiReviewResult.structuredOutput?.keyPoints) &&
            aiReviewResult.structuredOutput.keyPoints.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900 rounded-lg p-3.5 text-xs">
                <div className="font-bold text-slate-900 dark:text-slate-100 mb-2">
                  المخاطر ونقاط التطوير المرصودة
                </div>
                <ul className="space-y-1.5 list-disc pr-4 text-slate-700 dark:text-slate-300">
                  {aiReviewResult.structuredOutput.keyPoints.map((pt, i) => (
                    <li key={i}>{String(pt)}</li>
                  ))}
                </ul>
              </div>
            )}

          {Boolean(aiReviewResult.structuredOutput?.detailedResult) && (
            <div className="bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900 rounded-lg p-3.5 text-xs">
              <div className="font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                البنود والصياغات البديلة المقترحة
              </div>
              <pre className="whitespace-pre-wrap font-sans text-slate-700 dark:text-slate-300 leading-relaxed">
                {String(aiReviewResult.structuredOutput.detailedResult)}
              </pre>
            </div>
          )}

          {aiReviewResult.warnings.length > 0 && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-bold">تنبيهات قانونية للتحقق</div>
              {aiReviewResult.warnings.map((w, i) => (
                <p key={i}>• {w}</p>
              ))}
            </div>
          )}

          {aiReviewResult.citations.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs space-y-2">
              <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                <span>المواد القانونية المسترجعة (RAG)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {aiReviewResult.citations.slice(0, 6).map((c, idx) => (
                  <div
                    key={`${c.lawId}-${c.articleNumber}-${idx}`}
                    className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {c.lawTitle} — المادة ({c.articleNumber})
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      آخر تحديث: {c.lastUpdatedDate} · {c.source}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-1 line-clamp-3">{c.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form Controls */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 no-print text-xs">
          <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
              بيانات العقد والأطراف
            </h2>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                نوع العقد الأساسي
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const val = e.target.value as ContractCategory;
                  setCategory(val);
                  setContractTitle(CATEGORY_LABELS_AR[val]);
                }}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {Object.entries(CATEGORY_LABELS_AR).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                عنوان العقد
              </label>
              <input
                type="text"
                value={contractTitle}
                onChange={(e) => setContractTitle(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  الطرف الأول
                </label>
                <input
                  type="text"
                  value={partyA}
                  onChange={(e) => setPartyA(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  الطرف الثاني
                </label>
                <input
                  type="text"
                  value={partyB}
                  onChange={(e) => setPartyB(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  ربط بموكل (اختياري)
                </label>
                <select
                  value={selectedClientId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    setSelectedClientId(cid);
                    const cl = clients.find((c) => c.id === cid);
                    if (cl) {
                      setPartyA(
                        `${cl.fullName} (${cl.clientType === 'individual' ? 'فرد' : 'مؤسسة'})`
                      );
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">اختر موكلاً...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  ربط بقضية (اختياري)
                </label>
                <select
                  value={selectedCaseId}
                  onChange={(e) => setSelectedCaseId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">بدون قضية مرتبطة</option>
                  {cases.map((cs) => (
                    <option key={cs.id} value={cs.id}>
                      {cs.caseNumber} — {cs.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  تاريخ التحرير
                </label>
                <input
                  type="text"
                  value={dateHijriOrGregorian}
                  onChange={(e) => setDateHijriOrGregorian(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  المدينة
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  المقابل المالي
                </label>
                <input
                  type="text"
                  value={considerationAmount}
                  onChange={(e) => setConsiderationAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  مدة العقد
                </label>
                <input
                  type="text"
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  المرجعية القانونية
                </label>
                <input
                  type="text"
                  value={governingLaw}
                  onChange={(e) => setGoverningLaw(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="block font-semibold text-slate-800 dark:text-slate-200">
                البنود القياسية والحماية التعاقدية
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeConfidentiality}
                    onChange={(e) => setIncludeConfidentiality(e.target.checked)}
                    className="rounded text-amber-700 focus:ring-amber-600"
                  />
                  <span>بند السرية وعدم الإفشاء</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePenaltyClause}
                    onChange={(e) => setIncludePenaltyClause(e.target.checked)}
                    className="rounded text-amber-700 focus:ring-amber-600"
                  />
                  <span>بند الشرط الجزائي</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeForceMajeure}
                    onChange={(e) => setIncludeForceMajeure(e.target.checked)}
                    className="rounded text-amber-700 focus:ring-amber-600"
                  />
                  <span>بند القوة القاهرة</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeArbitration}
                    onChange={(e) => setIncludeArbitration(e.target.checked)}
                    className="rounded text-amber-700 focus:ring-amber-600"
                  />
                  <span>بند تسوية المنازعات</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                بنود أو شروط خاصة إضافية
              </label>
              <textarea
                rows={4}
                value={customExtraClauses}
                onChange={(e) => setCustomExtraClauses(e.target.value)}
                placeholder="أضف أي التزامات خاصة أو جداول تسليم أو مقترحات من المراجعة الذكية..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {/* Live Contract Preview */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 no-print">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-amber-800 dark:text-amber-400" />
              <span>معاينة العقد التفاعلي المجمع</span>
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLetterheadInPreview}
                  onChange={(e) => setShowLetterheadInPreview(e.target.checked)}
                  className="rounded text-amber-700 focus:ring-amber-600"
                />
                <span>إظهار الترويسة والتذييل</span>
              </label>
              <button
                type="button"
                onClick={() => setShowFullPreviewModal(true)}
                className="px-2.5 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                <span>فتح المعاينة الكاملة</span>
              </button>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-900/60 p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800 max-h-[720px] overflow-y-auto shadow-inner">
            <DocumentLetterheadPreview
              letterhead={letterhead}
              docType="عقد واتفاقية"
              title={contractTitle}
              content={generatedContractText}
              citations={contractCitations}
              showLetterhead={showLetterheadInPreview}
              compact
            />
          </div>
        </div>
      </div>

      {/* Full Contract Preview Modal with Official Letterhead Header & Footer */}
      {showFullPreviewModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  معاينة العقد الكاملة بالترويسة والتذييل
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingDocx}
                  onClick={handleExportWord}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-lg flex items-center gap-1.5"
                >
                  <FileCode className="w-3.5 h-3.5" />
                  <span>{exportingDocx ? 'جاري التصدير...' : 'Word (.docx)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportOfficialPdf}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-800 hover:bg-amber-900 text-white rounded-lg flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة / PDF رسمي</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFullPreviewModal(false)}
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="إغلاق المعاينة"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-100 dark:bg-slate-950/90">
              <div className="max-w-3xl mx-auto">
                <DocumentLetterheadPreview
                  letterhead={letterhead}
                  docType="عقد واتفاقية"
                  title={contractTitle}
                  content={generatedContractText}
                  citations={contractCitations}
                  statusBadge={{
                    text: `عقد قانوني مجهز · ${firm.name} (${city})`,
                    tone: 'approved',
                  }}
                  showLetterhead
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
