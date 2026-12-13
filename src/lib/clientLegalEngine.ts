import { extractCaseDocumentInBrowser } from './clientDocumentTools.ts';
import { searchLegalLibrary } from './searchEngine.ts';
import { buildSmartDiff } from './smartDiff.ts';
import type {
  AgentExecutionResponse,
  AgentId,
  AgentTrainingSourceType,
  LegalSearchResult,
  YemeniLegislation,
} from '../types/legal.ts';

export interface AgentTrainingPromptLite {
  title: string;
  targetAgentId: AgentId | 'all';
  sourceType?: AgentTrainingSourceType;
  promptInstruction: string;
  extractedKnowledge: string;
  isActive?: boolean;
}

const AGENT_NAMES_AR: Record<AgentId, string> = {
  orchestrator: 'المنسق القانوني الرئيسي (Spark المحلي)',
  research: 'وكيل البحث التشريعي اليمني (Spark المحلي)',
  drafting: 'وكيل صياغة العرائض والمذكرات (Spark المحلي)',
  case_analysis: 'وكيل تحليل القضايا والوقائع (Spark المحلي)',
  defense_strategy: 'وكيل بناء استراتيجية الدفاع (Spark المحلي)',
  contract_review: 'وكيل مراجعة وفحص العقود (Spark المحلي)',
  ocr: 'وكيل قراءة المستندات المرفقة (Spark المحلي)',
  legal_review: 'وكيل المراجعة والتدقيق القانوني (Spark المحلي)',
  deadline: 'وكيل احتساب المواعيد الإجرائية (Spark المحلي)',
  petition_evaluator: 'وكيل تقييم العرائض القضائية (Spark المحلي)',
};

function formatCitationsList(citations: LegalSearchResult[]): string[] {
  return citations.map(
    (c) => `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م`
  );
}

function buildFormalDraftTemplate(params: {
  docType: string;
  title: string;
  contextText: string;
  citations: LegalSearchResult[];
}): string {
  const { docType, title, contextText, citations } = params;
  const cleanContext = contextText.trim() || '[تُكتب هنا خلاصة الوقائع وتفاصيل النزاع والبينات]';
  const citationLines =
    citations.length > 0
      ? citations
          .slice(0, 4)
          .map(
            (c) =>
              `- عملاً بأحكام المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م: «${c.text.slice(0, 180)}${c.text.length > 180 ? '...' : ''}»`
          )
          .join('\n')
      : '- استناداً إلى أحكام قانون المرافعات والتنفيذ المدني اليمني رقم (40) لسنة 2002م والقانون المدني اليمني رقم (14) لسنة 2002م.';

  if (docType.includes('عقد')) {
    return `بسم الله الرحمن الرحيم

${title || 'عقد اتفاق'}

أُبرم هذا العقد في هذا اليوم الموافق ____ / ____ / 202__ م بين كلٍّ من:
الطرف الأول: ______________________ (بطاقة/سجل رقم: ____________).
الطرف الثاني: ______________________ (بطاقة/سجل رقم: ____________).

التمهيد والوقائع:
${cleanContext}

البند الأول (التعريفات والغرض):
يُعد التمهيد السابق جزءاً لا يتجزأ من هذا العقد ومكملاً لبنوده.

البند الثاني (الالتزامات المتبادلة والمقابل):
يلتزم الطرفان بتنفيذ التزاماتهما بحسن نية وفقاً لأحكام القانون المدني والتجاري اليمني.

البند الثالث (المرجعية النظامية والاختصاص):
${citationLines}

البند الرابع (النسخ والتوقيع):
حُرّر هذا العقد من نسختين أصليتين بيد كل طرف نسخة للعمل بموجبها.

الطرف الأول: _______________      الطرف الثاني: _______________`;
  }

  return `بسم الله الرحمن الرحيم

فضيلة القاضي / رئيس المحكمة المختصة الموقر
السلام عليكم ورحمة الله وبركاته،،،

الموضوع: ${title || docType}

مقدم من: [اسم الطالب / المدعي وصفته] — يمثله المحامي / [الاسم] بموجب الوكالة المرفقة.
ضد: [اسم الخصم / المدعى عليه وعنوانه].

أولاً — الوقائع:
${cleanContext}

ثانياً — الأسانيد الشرعية والقانونية:
${citationLines}

ثالثاً — الطلبات:
يلتمس مقدم الطلب من عدالة المحكمة الموقرة الحكم بما يلي:
1. قبول ${docType} شكلاً لاستيفائه شروط القبول المقررة في قانون المرافعات.
2. الفصل في الموضوع وفقاً للطلبات الثابتة والأسانيد القانونية المشار إليها أعلاه.
3. إلزام الخصم بالمصاريف وأتعاب المحاماة.

وتفضلوا بقبول فائق الاحترام،،،
مقدمه المحامي / ___________________
التاريخ: ____ / ____ / 202__ م`;
}

function evaluatePetitionOrDraftLocally(params: {
  agentId: 'legal_review' | 'petition_evaluator';
  docType: string;
  text: string;
  citations: LegalSearchResult[];
}): { summary: string; detailedResult: string; warnings: string[] } {
  const { agentId, docType, text, citations } = params;
  const clean = text.trim();
  const wordsCount = clean ? clean.split(/\s+/).filter(Boolean).length : 0;

  const checks: Array<{ label: string; ok: boolean; tip: string }> = [
    {
      label: 'الديباجة الشرعية والافتتاحية الرسمية',
      ok: /(بسم الله|فضيلة القاضي|صاحب الفضيلة|رئيس المحكمة|السيد رئيس)/.test(clean),
      tip: 'أضف ديباجة افتتاحية رسمية موجّهة إلى فضيلة رئيس المحكمة المختصة.',
    },
    {
      label: 'بيانات الخصوم والصفة الإجرائية',
      ok: /(المدعي|المدعى عليه|الطاعن|المطعون ضده|مقدم الطلب|الموكل|الخصم)/.test(clean),
      tip: 'تأكد من استيفاء أسماء الخصوم وصفاتهم وموطنهم تطبيقاً للمادة (104) مرافعات.',
    },
    {
      label: 'سرد الوقائع والبينات',
      ok: wordsCount >= 25 && /(الوقائع|بتاريخ|وحيث|بموجب|عقد|سند|أوراق|مستند)/.test(clean),
      tip: 'فصّل تسلسل الوقائع الزمني واربط كل واقعة بمستندها أو دليل إثباتها.',
    },
    {
      label: 'الأسانيد القانونية والمواد النظامية',
      ok: /(المادة|قانون|المرافعات|المدني|التجاري|العقوبات|العمل|حيث إن)/.test(clean),
      tip: 'أدرج نصوص المواد القانونية اليمنية المؤيدة للطلبات بصورة صريحة.',
    },
    {
      label: 'الطلبات الختامية المحددة والتوقيع',
      ok: /(الطلبات|نلتمس|نطلب|الحكم|تفضلوا|مقدمه|المحامي)/.test(clean),
      tip: 'اختم العريضة بطلبات جازمة ومحددة مع تاريخ التقديم وتوقيع المحامي.',
    },
  ];

  const passedCount = checks.filter((c) => c.ok).length;
  const scorePercent = Math.round((passedCount / checks.length) * 100);
  const warnings = checks.filter((c) => !c.ok).map((c) => c.tip);

  const checklistText = checks
    .map((c) => `${c.ok ? '✓ [مستوفى]' : '⚠ [يستحسن استكماله]'} ${c.label}${c.ok ? '' : `: ${c.tip}`}`)
    .join('\n');

  const citationText =
    citations.length > 0
      ? `\n\nأبرز المواد القانونية اليمنية المسترجعة للربط:\n${formatCitationsList(citations.slice(0, 4)).join('\n')}`
      : '';

  const header =
    agentId === 'petition_evaluator'
      ? `تقييم العريضة القضائية (${docType}) — وضع التحليل المحلي المجاني (Spark)`
      : `تقرير المراجعة والتدقيق القانوني (${docType}) — وضع التحليل المحلي (Spark)`;

  return {
    summary: `نسبة استيفاء الأركان الشكلية والمنهجية: ${scorePercent}% (${passedCount} من ${checks.length} معايير) · عدد الكلمات: ${wordsCount}.`,
    detailedResult: `${header}\n\nنتائج الفحص المنهجي وفق قانون المرافعات والتنفيذ المدني اليمني:\n${checklistText}${citationText}`,
    warnings: [
      ...warnings,
      'ملاحظة وضع Spark: هذا الفحص منهجي محلي داخل المتصفح، ولا يغني عن المراجعة النهائية للمحامي أو تفعيل الخادم الذكي عند الحاجة لصياغة توليدية موسعة.',
    ],
  };
}

function evaluateContractLocally(params: {
  text: string;
  citations: LegalSearchResult[];
}): { summary: string; detailedResult: string; warnings: string[] } {
  const clean = params.text.trim();
  const clauseChecks: Array<{ label: string; ok: boolean; clauseSuggestion: string }> = [
    {
      label: 'تعريف الأطراف وأهليتهم التعاقدية',
      ok: /(الطرف الأول|الطرف الثاني|يمثله|سجل تجاري|بطاقة)/.test(clean),
      clauseSuggestion: 'تحديد الصفة القانونية وأرقام الهويات أو السجلات التجارية ومواطن التبليغ.',
    },
    {
      label: 'تحديد محل العقد ونطاق الالتزام',
      ok: /(البند|يلتزم|موضوع العقد|نطاق|وصف)/.test(clean),
      clauseSuggestion: 'صياغة بند دقيق يصف محل العقد ومواصفاته ومواعيد التسليم أو التنفيذ.',
    },
    {
      label: 'المقابل المالي وطريقة السداد والعملة',
      ok: /(مبلغ|أجرة|ريال|دولار|YER|SAR|USD|سداد|دفعة)/.test(clean),
      clauseSuggestion: 'بيان إجمالي المقابل، العملة المعتمدة، وجدولة الدفعات وشروط الاستحقاق.',
    },
    {
      label: 'المدة والتجديد وشروط الفسخ',
      ok: /(مدة|تاريخ|فسخ|إنهاء|تجديد|إخطار)/.test(clean),
      clauseSuggestion: 'إضافة بند واضح للمدة وآلية التجديد والإنهاء المسبق والتعويض عن الإخلال.',
    },
    {
      label: 'القوة القاهرة وتسوية المنازعات',
      ok: /(قوة قاهرة|نزاع|تحكيم|المحكمة المختصة|القانون اليمني)/.test(clean),
      clauseSuggestion:
        'بند مقترح: «يخضع هذا العقد وتفسيره لأحكام القوانين النافذة في الجمهورية اليمنية، وتختص المحاكم اليمنية (أو التحكيم المتفق عليه) بالفصل في أي نزاع ينشأ عنه.»',
    },
  ];

  const missing = clauseChecks.filter((c) => !c.ok);
  const warnings = missing.map((m) => `نقص محتمل في (${m.label}): ${m.clauseSuggestion}`);

  const detailedResult = [
    'فحص مخاطر العقد واكتمال بنوده الجوهرية (المحرك المحلي — Firebase Spark):',
    ...clauseChecks.map(
      (c) => `${c.ok ? '✓ متوفر' : '⚠ غير ظاهر بوضوح'} — ${c.label}${c.ok ? '' : `\n  توصية: ${c.clauseSuggestion}`}`
    ),
    ...(params.citations.length > 0
      ? ['', 'أسانيد مرجعية من المكتبة التشريعية:', ...formatCitationsList(params.citations.slice(0, 3))]
      : []),
  ].join('\n');

  return {
    summary: `تم فحص العقد محلياً: استيفاء ${clauseChecks.length - missing.length} من ${clauseChecks.length} ركائز تعاقدية أساسية.`,
    detailedResult,
    warnings: [
      ...warnings,
      'تم التحليل محلياً عبر قواعد العقود اليمنية دون استدعاء Gemini API.',
    ],
  };
}

function buildDeadlineGuidance(prompt: string, contextText: string): {
  summary: string;
  detailedResult: string;
  warnings: string[];
} {
  const combined = `${prompt}\n${contextText}`;
  const dateMatch = combined.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const baseDate = dateMatch ? new Date(`${dateMatch[1]}T00:00:00`) : null;
  const isCriminal = /(جزائي|جنائي|جنحة|جناية|إجراءات جزائية|عقوبات)/.test(combined);
  const isLabor = /(عمالي|فصل|عمل|مكتب العمل)/.test(combined);
  const days = isCriminal ? 15 : isLabor ? 30 : 60;
  const legalRef = isCriminal
    ? 'المادة (417) من قانون الإجراءات الجزائية رقم (13) لسنة 1994م (15 يوماً للاستئناف الجزائي)'
    : isLabor
      ? 'قانون العمل اليمني رقم (5) لسنة 1995م وقانون المرافعات (30 يوماً لمواعيد التظلم والدعاوى العمالية المختصة)'
      : 'المادة (279) من قانون المرافعات والتنفيذ المدني رقم (40) لسنة 2002م (60 يوماً للاستئناف المدني والتجاري)';

  let computedNote = 'لم يُرصَد تاريخ حكم بصيغة YYYY-MM-DD داخل النص؛ يُرجى استخدام حاسبة المواعيد الإجرائية في قسم الدعم للتاريخ الدقيق.';
  if (baseDate && !Number.isNaN(baseDate.getTime())) {
    const deadline = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
    computedNote = `تاريخ الأساس المرصود: ${dateMatch?.[1]} → نهاية المدة النظرية (${days} يوماً): ${deadline.toISOString().slice(0, 10)} (مع مراعاة العطل الرسمية ومسافات الطريق).`;
  }

  return {
    summary: `الموعد النظامي المرجح: ${days} يوماً استناداً إلى ${legalRef}.`,
    detailedResult: `احتساب الميعاد الإجرائي (وضع Spark المحلي):\n- المدة المقررة: ${days} يوماً\n- السند القانوني: ${legalRef}\n- النتيجة: ${computedNote}`,
    warnings: [
      'يُحتسب الميعاد الفعلي من تاريخ الإعلان أو النطق المعتبر قانوناً وفق محضر الجلسة.',
    ],
  };
}

/**
 * Deterministic browser-side legal assistant fallback used in Firebase Spark static hosting
 * whenever Express + Gemini API backend is not running.
 */
export async function executeLegalAgentLocally(params: {
  agentId: AgentId;
  prompt: string;
  contextText?: string;
  docType?: string;
  fileBase64?: string;
  fileMimeType?: string;
  fileName?: string;
  customLaws?: YemeniLegislation[];
  trainingInstructions?: AgentTrainingPromptLite[];
}): Promise<AgentExecutionResponse> {
  const {
    agentId,
    prompt,
    contextText = '',
    docType = 'محرر قانوني',
    fileBase64,
    fileMimeType,
    fileName,
    customLaws = [],
    trainingInstructions = [],
  } = params;

  let attachmentText = '';
  const warnings: string[] = [];

  if (fileBase64 && fileName) {
    try {
      const extracted = await extractCaseDocumentInBrowser({
        fileBase64,
        fileMimeType,
        fileName,
        autoClassify: false,
      });
      attachmentText = extracted.extractedText;
      if (extracted.detectedKind === 'pdf' || extracted.detectedKind === 'image') {
        warnings.push(
          'قراءة النصوص الضوئية (OCR) من الصور وملفات PDF تتطلب تشغيل الخادم الذكي؛ تم حفظ المرجع دون تحليل ضوئي.'
        );
      }
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : 'تعذر قراءة الملف المرفق محلياً.');
    }
  }

  const fullContext = [contextText, attachmentText].filter(Boolean).join('\n\n');
  const queryText = `${prompt} ${docType} ${fullContext.slice(0, 350)}`.trim();
  const citations = searchLegalLibrary({
    query: queryText,
    mode: 'hybrid',
    customLaws,
    limit: 6,
  });

  const activeTrainings = trainingInstructions.filter(
    (t) => t.isActive !== false && (t.targetAgentId === 'all' || t.targetAgentId === agentId)
  );
  const trainingNote =
    activeTrainings.length > 0
      ? `\n\nتوجيهات المكتب المفعلة (${activeTrainings.length}):\n${activeTrainings
          .slice(0, 4)
          .map((t) => `- ${t.title}: ${(t.promptInstruction || t.extractedKnowledge).slice(0, 160)}`)
          .join('\n')}`
      : '';

  let summary = '';
  let detailedResult = '';

  if (agentId === 'drafting') {
    const titleMatch = prompt.match(/بعنوان\s*\(([^)]+)\)/);
    const extractedTitle = titleMatch?.[1]?.trim() || docType;
    detailedResult = buildFormalDraftTemplate({
      docType,
      title: extractedTitle,
      contextText: fullContext || prompt,
      citations,
    });
    summary = `تم إنشاء مسودة أولية مهيكلة (${docType}) محلياً عبر محرك قوالب المحامي الشاطر (Spark) مع ربط ${citations.length} مادة قانونية.`;
    warnings.push('تمت الصياغة عبر القوالب التشريعية المحلية (Spark) لعدم اتصال خادم Gemini.');
  } else if (agentId === 'legal_review' || agentId === 'petition_evaluator') {
    const ev = evaluatePetitionOrDraftLocally({
      agentId,
      docType,
      text: fullContext || prompt,
      citations,
    });
    summary = ev.summary;
    detailedResult = ev.detailedResult + trainingNote;
    warnings.push(...ev.warnings);
  } else if (agentId === 'contract_review') {
    const cr = evaluateContractLocally({
      text: fullContext || prompt,
      citations,
    });
    summary = cr.summary;
    detailedResult = cr.detailedResult + trainingNote;
    warnings.push(...cr.warnings);
  } else if (agentId === 'deadline') {
    const dl = buildDeadlineGuidance(prompt, fullContext);
    summary = dl.summary;
    detailedResult = dl.detailedResult + trainingNote;
    warnings.push(...dl.warnings);
  } else {
    const citedBlock =
      citations.length > 0
        ? citations
            .map(
              (c, idx) =>
                `${idx + 1}. المادة (${c.articleNumber}) — ${c.lawTitle} (${c.lawNumber}/${c.year}م):\n${c.text}`
            )
            .join('\n\n')
        : 'لم تتطابق مواد محددة في المكتبة المحلية مع العبارات المفتاحية؛ جرّب تضمين أسماء القوانين أو أرقام المواد.';

    summary = `نتيجة التحليل الاسترجاعي المحلي (${AGENT_NAMES_AR[agentId]}): تم استخراج ${citations.length} مواد قانونية يمنية ذات صلة بالموضوع.`;
    detailedResult = [
      `ملخص المهمة المطلوبة:\n${prompt}`,
      attachmentText ? `المحتوى المستخرج من المرفق:\n${attachmentText.slice(0, 2500)}` : '',
      `المواد القانونية اليمنية المسترجعة:\n${citedBlock}`,
      activeTrainings.length > 0 ? trainingNote.trim() : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    warnings.push(
      'يعمل هذا الوكيل حالياً عبر محرك الاسترجاع التشريعي المحلي (وضع Firebase Spark المجاني) دون استدعاء Gemini.'
    );
  }

  return {
    agentId,
    agentNameAr: AGENT_NAMES_AR[agentId],
    status: 'completed',
    summary,
    structuredOutput: {
      mode: 'spark_local',
      detailedResult,
      citedArticlesCount: citations.length,
      appliedTrainingsCount: activeTrainings.length,
    },
    citations,
    requiresLawyerApproval: true,
    warnings: Array.from(new Set(warnings)),
    executedAt: new Date().toISOString(),
  };
}

/**
 * Deterministic Arabic legal document diff assessment when Express/Gemini is unavailable.
 */
export function analyzeDiffLocally(params: {
  comparisonMode: 'contract' | 'judgment';
  leftTitle: string;
  rightTitle: string;
  leftText: string;
  rightText: string;
}): string {
  const diff = buildSmartDiff(params.leftText, params.rightText);
  const changedRows = diff.sideBySideRows.filter((r) => r.kind !== 'same');

  const extractNumbers = (txt: string) =>
    Array.from(new Set(txt.match(/\b\d[\d,.]*(?:\s*(?:%|يوم|يوماً|أيام|شهر|سنة|ريال|دولار|YER|SAR|USD))?/g) || []));

  const leftNums = new Set(extractNumbers(params.leftText));
  const rightNums = extractNumbers(params.rightText);
  const newlyIntroducedNumbers = rightNums.filter((n) => !leftNums.has(n)).slice(0, 8);

  const modeTitle =
    params.comparisonMode === 'contract'
      ? 'مراجعة الفروقات التعاقدية (وضع Spark المحلي)'
      : 'مراجعة الفروقات القضائية بين الحكمين/المذكرتين (وضع Spark المحلي)';

  const sampleChanges = changedRows.slice(0, 5).map((row, idx) => {
    const kindLabel =
      row.kind === 'added' ? 'إضافة جديدة' : row.kind === 'removed' ? 'حذف نص' : 'تعديل نص';
    return `${idx + 1}. [${kindLabel}] ${row.rightText || row.leftText}`;
  });

  return [
    modeTitle,
    `نسبة التطابق النصي: ${diff.stats.similarityPercent}% · الأسطر المضافة: ${diff.stats.addedLines} · الأسطر المحذوفة: ${diff.stats.removedLines}.`,
    newlyIntroducedNumbers.length > 0
      ? `قيم/مبالغ أو مدد مستجدة في «${params.rightTitle}»: ${newlyIntroducedNumbers.join(' ، ')}`
      : 'لم تُرصَد فروقات رقمية أو زمنية جديدة بارزة في النسخة المقارنة.',
    sampleChanges.length > 0 ? `أبرز مواضع الاختلاف:\n${sampleChanges.join('\n')}` : 'النسختان متطابقتان نصياً.',
    'تنبيه: هذا الملخص أُنتج محلياً داخل المتصفح (Spark) دون اتصال بالذكاء الاصطناعي التوليدي؛ يرجى التحقق من أثر كل تعديل قبل الاعتماد.',
  ].join('\n\n');
}

/**
 * Deterministic Arabic letterhead parser for prompt text or .docx/.txt attachments in Spark static mode.
 */
export async function parseLetterheadLocally(params: {
  prompt?: string;
  fileBase64?: string;
  fileMimeType?: string;
  fileName?: string;
  currentSettings?: {
    firmName?: string;
    subtitle?: string;
    footerNote?: string;
    stampText?: string;
  };
}): Promise<{
  sourceType: AgentTrainingSourceType;
  firmName?: string;
  subtitle?: string;
  footerNote?: string;
  stampText?: string;
  summary: string;
}> {
  let rawText = (params.prompt || '').trim();
  let sourceType: AgentTrainingSourceType = 'prompt';

  if (params.fileBase64 && params.fileName) {
    const extracted = await extractCaseDocumentInBrowser({
      fileBase64: params.fileBase64,
      fileMimeType: params.fileMimeType,
      fileName: params.fileName,
      autoClassify: false,
    });
    sourceType =
      extracted.detectedKind === 'docx'
        ? 'docx'
        : extracted.detectedKind === 'pdf'
          ? 'pdf'
          : extracted.detectedKind === 'image'
            ? 'image'
            : 'prompt';
    if (extracted.detectedKind === 'pdf' || extracted.detectedKind === 'image') {
      throw new Error(
        'استخراج الترويسة من الصور وملفات PDF يتطلب الخادم الذكي، بينما يمكنك إدخال وصف الترويسة نصياً أو إرفاق ملف Word (.docx) أو نصي (.txt) في وضع Spark المجاني.'
      );
    }
    rawText = [rawText, extracted.extractedText].filter(Boolean).join('\n');
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const firmNameMatch =
    rawText.match(/(?:اسم المكتب|المكتب)\s*[:：]\s*([^\n،.]+)/) ||
    rawText.match(/((?:مكتب|شركة|مؤسسة)\s+[^\n،.]{3,80})/);
  const subtitleMatch = rawText.match(/(?:الوصف|السطر الفرعي|التخصص)\s*[:：]\s*([^\n]+)/);
  const stampMatch = rawText.match(/(?:الختم|نص الختم)\s*[:：]\s*([^\n]+)/);
  const footerMatch = rawText.match(/(?:التذييل|العنوان|الهاتف)\s*[:：]\s*([^\n]+)/);
  const licenseMatch = rawText.match(/ترخيص\s*(?:رقم)?\s*[:：]?\s*([0-9A-Za-z/-]+)/);
  const phoneMatch = rawText.match(/(?:\+?967[\s-]?)?7\d{8}/);

  const firmName = firmNameMatch?.[1]?.trim() || lines[0]?.slice(0, 120) || params.currentSettings?.firmName;
  const subtitle =
    subtitleMatch?.[1]?.trim() ||
    (licenseMatch ? `محاماة واستشارات قانونية — ترخيص رقم (${licenseMatch[1]})` : undefined) ||
    params.currentSettings?.subtitle;
  const stampText = stampMatch?.[1]?.trim() || (firmName ? `ختم ${firmName}` : params.currentSettings?.stampText);
  const footerParts = [
    footerMatch?.[1]?.trim(),
    phoneMatch ? `هاتف: ${phoneMatch[0]}` : undefined,
  ].filter(Boolean);
  const footerNote =
    footerParts.length > 0 ? footerParts.join(' · ') : params.currentSettings?.footerNote;

  return {
    sourceType,
    firmName,
    subtitle,
    stampText,
    footerNote,
    summary: 'تم استخلاص بيانات الترويسة والتذييل محلياً من النص/المستند المرفق (وضع Spark).',
  };
}

/**
 * Deterministic local knowledge extractor for AgentTrainingPanel in Spark static mode.
 */
export async function distillAgentTrainingLocally(params: {
  targetAgentId: AgentId | 'all';
  title: string;
  promptInstruction?: string;
  fileBase64?: string;
  fileMimeType?: string;
  fileName?: string;
}): Promise<{
  sourceType: AgentTrainingSourceType;
  summary: string;
  extractedKnowledge: string;
  suggestedPromptRule: string;
}> {
  const cleanPrompt = (params.promptInstruction || '').trim();
  let sourceType: AgentTrainingSourceType = 'prompt';
  let extractedText = '';

  if (params.fileBase64 && params.fileName) {
    const extracted = await extractCaseDocumentInBrowser({
      fileBase64: params.fileBase64,
      fileMimeType: params.fileMimeType,
      fileName: params.fileName,
      autoClassify: false,
    });
    if (extracted.detectedKind === 'pdf' || extracted.detectedKind === 'image') {
      throw new Error(
        'استخلاص المعرفة بالـ OCR من الصور وملفات PDF يتطلب الخادم الذكي. في وضع Spark يمكنك كتابة القاعدة التدريبية نصياً أو إرفاق ملف Word (.docx) أو TXT.'
      );
    }
    sourceType = extracted.detectedKind === 'docx' ? 'docx' : 'prompt';
    extractedText = extracted.extractedText;
  }

  const combined = [cleanPrompt, extractedText].filter(Boolean).join('\n\n').trim();
  if (!combined) {
    throw new Error('يرجى إدخال نص التعليمات أو إرفاق ملف Word (.docx) أو نصي (.txt) للاستخلاص.');
  }

  const clippedKnowledge = combined.slice(0, 12000);
  const suggestedRule =
    cleanPrompt ||
    `عند معالجة مهام (${params.title})، التزم بالمعطيات والضوابط المحددة في المادة التدريبية المعتمدة للمكتب.`;

  return {
    sourceType,
    summary: 'تم تنظيم واستخلاص مادة التدريب محلياً بنجاح (وضع Spark المجاني).',
    extractedKnowledge: clippedKnowledge,
    suggestedPromptRule: suggestedRule,
  };
}
