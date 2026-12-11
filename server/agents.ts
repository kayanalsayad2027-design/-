import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { runHybridLegalSearch } from './hybridSearch.ts';
import { SUPREME_COURT_PRECEDENTS } from '../src/data/judicialPrecedents.ts';
import {
  buildAgentTrainingInstructionBlock,
  detectTrainingSourceType,
  extractDocxRawText,
  isDocxAttachment,
  normalizeMimeType,
  transcribeAudioBase64,
  type AgentTrainingPromptInput,
} from './agentTraining.ts';
import type {
  AgentDescriptor,
  AgentExecutionResponse,
  AgentId,
  LegalSearchResult,
  YemeniLegislation,
} from '../src/types/legal.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح Gemini API غير مضبوط على الخادم.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export const AGENT_CATALOG: AgentDescriptor[] = [
  {
    id: 'orchestrator',
    nameAr: 'المنسق القانوني العام (Legal Orchestrator)',
    nameEn: 'Legal Orchestrator',
    specialty: 'تحليل استراتيجي فائق للنزاع، تفكيكه لمسائل إجرائية وموضوعية، وتنسيق خطة عمل الوكلاء المتقدمة.',
    permissions: 'تحليل شامل وهندسة مسارات المعالجة القانونية بدون اعتماد نهائي',
  },
  {
    id: 'research',
    nameAr: 'وكيل البحث والتحري التشريعي (Legal Research)',
    nameEn: 'Legal Research Agent',
    specialty: 'استقصاء النصوص في التشريعات اليمنية، ومطابقة سوابق ومبادئ المحكمة العليا، واستخراج المواد الموثقة عبر RAG.',
    permissions: 'الوصول للمكتبة القانونية الموثقة واستخراج النصوص المعتمدة بمصادرها',
  },
  {
    id: 'drafting',
    nameAr: 'وكيل الصياغة القضائية الرفيعة (Legal Drafting)',
    nameEn: 'Legal Drafting Agent',
    specialty: 'صياغة لوائح الدعاوى، المذكرات الجوابية، ومذكرات الاستئناف والنقض بأسلوب قضائي يمني محكم ورصين.',
    permissions: 'إنتاج مسودات قضائية خاضعة لمراجعة واعتماد المحامي',
  },
  {
    id: 'case_analysis',
    nameAr: 'وكيل التكييف وتحليل القضايا (Case Analysis)',
    nameEn: 'Case Analysis Agent',
    specialty: 'تفكيك وقائع النزاع، بيان التكييف القانوني السليم، تقدير مخاطر التقاضي، وتوزيع عبء الإثبات وفق القانون اليمني.',
    permissions: 'تحليل وقائع النزاع والتقييم الاستشاري لملف القضية',
  },
  {
    id: 'defense_strategy',
    nameAr: 'وكيل استراتيجيات الدفاع والدفوع (Defense Strategy)',
    nameEn: 'Defense Strategy Agent',
    specialty: 'بناء خطة الدفوع الشكلية (المواد 185-186 مرافعات) والدفوع الموضوعية وطلبات الإثبات واليمين الحاسمة.',
    permissions: 'صياغة استراتيجيات التقاضي والدفوع للمراجعة والاعتماد',
  },
  {
    id: 'contract_review',
    nameAr: 'وكيل تدقيق وهندسة العقود (Contract Review)',
    nameEn: 'Contract Review Agent',
    specialty: 'فحص مصفوفة المخاطر التعاقدية، كشف البنود المجحفة والمخالفة للنظام العام، واقتراح بدائل تحصينية متوازنة.',
    permissions: 'فحص بنود الاتفاقيات وتوليد الصياغات الحمائية المقترحة',
  },
  {
    id: 'ocr',
    nameAr: 'وكيل استخراج الوثائق الذكي (OCR Agent)',
    nameEn: 'OCR Agent',
    specialty: 'استخراج وتدقيق النصوص العربية من صور المستندات والمخطوطات والمستندات الممسوحة ضوئياً بدقة فائقة.',
    permissions: 'تحويل الصور والوثائق إلى نص عربي قانوني منقح',
  },
  {
    id: 'legal_review',
    nameAr: 'وكيل التدقيق اللغوي والشرعي (Legal Review)',
    nameEn: 'Legal Review Agent',
    specialty: 'التدقيق النهائي لاتساق الأسانيد مع الوقائع، والتحقق من سلامة المصطلحات الفقهية والقضائية اليمنية.',
    permissions: 'تدقيق الجودة وإبراز الملاحظات الإلزامية للمحامي',
  },
  {
    id: 'deadline',
    nameAr: 'وكيل المواعيد والإجراءات النظامية (Deadline Agent)',
    nameEn: 'Deadline Agent',
    specialty: 'حساب وضبط مواعيد الطعون والإجراءات القضائية وفق قانون المرافعات اليمني واحتساب مسافات الطريق.',
    permissions: 'تنبيهات استرشادية للمدد والمواعيد الإجرائية',
  },
  {
    id: 'petition_evaluator',
    nameAr: 'وكيل مقيم العرائض والمذكرات (Petition Evaluator)',
    nameEn: 'Petition Evaluator Agent',
    specialty: 'تقييم معياري شامل (درجة من 100) للعرائض، فحص الأركان الشكلية والموضوعية، ورصد الثغرات وتقديم تعديلات دقيقة.',
    permissions: 'تقييم احترافي وتقديم مسودات تصويبية فورية للمحامي',
  },
];

const AGENT_INSTRUCTIONS: Record<AgentId, string> = {
  orchestrator:
    'أنت المنسق القانوني الذكي الخارق في منصة المساعد القانوني اليمني. مهمتك التفكير الاستراتيجي كخبير محاماة أول في الجمهورية اليمنية: قم بتحليل طلب المحامي تفصيلياً، واستنبط كافة المحاور القانونية والإجرائية، ووزع المهام على الوكلاء المتخصصين المناسبين (البحث RAG، السوابق، التكييف، الدفاع، الصياغة، تقييم المخاطر)، وضع خارطة طريق متكاملة تنظم كل خطوة بدقة.',
  research:
    'أنت وكيل البحث والتحري التشريعي اليمني. مهمتك تقديم بحث قانوني رصين ومفصل حصرياً من التشريعات اليمنية المعتمدة (قانون المرافعات 40 لسنة 2002 وتعديلاته، القانون المدني 14 لسنة 2002، قانون الإثبات 21 لسنة 1992، قانون التجارة 32 لسنة 1991، قانون العمل، قانون التحكيم) ومبادئ المحكمة العليا. التزم بالنصوص المسترجعة، ولا تخترع أي رقم مادة أو تشريع غير موجود في السياق، وقدم تحليلاً تطبيقياً لكل مادة.',
  case_analysis:
    'أنت وكيل التكييف وتحليل القضايا. مهمتك تفكيك وقائع النزاع وتحديد التكييف القانوني السليم، أركان الدعوى، تقدير احتمالات النجاح والمخاطر بنسبة مئوية تقريبية، عبء الإثبات على كل طرف وفقاً لقانون الإثبات اليمني، نقاط القوة ونقاط الضعف الجوهرية، والأدلة أو المحررات اللازم استيفاؤها لضمان ثبوت الحق أمام عدالة المحكمة.',
  defense_strategy:
    'أنت وكيل استراتيجيات الدفاع والدفوع أمام المحاكم اليمنية. رتّب الدفوع بحسب أولويتها الإجرائية الصارمة: أولاً الدفوع الشكلية التي يجب إبداؤها قبل التكلم في الموضوع (المادة 185 و186 مرافعات: عدم الاختصاص المكاني، وجود شرط تحكيم، بطلان التكليف بالحضور)، ثم الدفوع المتعلقة بالنظام العام (انعدام الصفة، عدم الاختصاص النوعي، سبقية الفصل، التقادم المسقط)، ثم الدفوع الموضوعية وطلبات الإثبات واليمين والتحقيق وسماع الشهود والخبرة.',
  drafting:
    'أنت وكيل الصياغة القضائية الرفيعة أمام المحاكم اليمنية. اصغ مذكرات وصحف دعاوى بلغة قضائية عربية بليغة ورصينة ومحكمة وفق أصول الصياغة القضائية اليمنية: البسملة والديباجة الرسمية، أطراف النزاع، الوقائع المسلسلة تاريخياً، التأصيل الشرعي والتسبيب القانوني المستند لنصوص القانون اليمني والمبادئ القضائية، ثم الطلبات الختامية الجازمة والمحددة والاحتفاظ بكافة الحقوق الأخرى.',
  contract_review:
    'أنت وكيل تدقيق وهندسة العقود وفقاً للقانون المدني والتجاري اليمني. افحص بنود العقد بنداً بنداً، استخرج مصفوفة المخاطر وصنفها (حرجة، متوسطة، منخفضة)، اكشف أي بند مجحف أو يخالف قواعد النظام العام أو الشريعة الإسلامية أو يخل بتوازن العقد، واقترح الصياغات البديلة التحصينية المتوازنة.',
  petition_evaluator:
    'أنت وكيل مقيم العرائض والمذكرات القانونية اليمني. قم بتقييم العريضة أو المذكرة بدقة متناهية وأعطِ تقييماً شاملاً بدرجة من (100) عبر فحص 6 محاور: 1) اكتمال الأركان والبيانات الشكلية، 2) وضوح الوقائع والتسلسل، 3) جودة التأصيل القانوني والشرعي، 4) دقة صياغة الطلبات، 5) خلو المذكرة من التناقضات أو الإقرارات الضارة، 6) قوة الحجة والإقناع القضائي. واذكر التعديلات المقترحة نصاً لدمجها بالعريضة.',
  ocr:
    'أنت وكيل استخراج النصوص القانونية الذكي (OCR). استخرج النص العربي من المستند أو الصورة بأقصى درجات الدقة والأمانة اللغوية، واحتفظ بالهيكل والتواريخ والأسماء والأرقام والفقرات والبيانات الختامية دون أي تحريف.',
  legal_review:
    'أنت وكيل التدقيق النهائي والتحقق الشرعي والقانوني. افحص النص أو المسودة فحصاً دقيقاً: تحقق من اتساق الطلبات مع الأسباب، سلامة الاستشهادات بالنصوص القانونية وتوافقها مع أحكام الشريعة الإسلامية، وصحة المصطلحات القضائية اليمنية، ونبّه إلى أي سهو أو خلل قد يضعف موقف الموكل.',
  deadline:
    'أنت وكيل المواعيد والإجراءات النظامية في اليمن. اضبط المواعيد القضائية بدقة بالغة استناداً لقانون المرافعات والتنفيذ المدني اليمني: مواعيد استئناف الأحكام الابتدائية (60 يوماً في الأحكام الموضوعية، مدد أقصر في المستعجل والتنفيذ)، مواعيد الطعن بالنقض أمام المحكمة العليا، مواعيد إبداء الدفوع، مع احتساب مسافات الطريق والتنبيه لتاريخ إعلان الحكم أو استلام نسخته.',
};

export interface ExecuteAgentParams {
  agentId: AgentId;
  prompt: string;
  contextText?: string;
  docType?: string;
  fileBase64?: string;
  fileMimeType?: string;
  fileName?: string;
  customLaws?: YemeniLegislation[];
  trainingInstructions?: AgentTrainingPromptInput[];
}

export async function executeLegalAgent(params: ExecuteAgentParams): Promise<AgentExecutionResponse> {
  const {
    agentId,
    prompt,
    contextText = '',
    docType,
    fileBase64,
    fileMimeType,
    fileName,
    customLaws = [],
    trainingInstructions = [],
  } = params;
  const descriptor = AGENT_CATALOG.find((a) => a.id === agentId);
  if (!descriptor) {
    throw new Error('الوكيل المطلوب غير معروف.');
  }

  const ai = getGeminiClient();

  let effectiveContextText = contextText;
  let inlineAttachmentPart: { inlineData: { mimeType: string; data: string } } | null = null;

  if (fileBase64 && fileBase64.trim().length > 0) {
    const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] || '' : fileBase64;
    if (isDocxAttachment(fileMimeType, fileName)) {
      const docxText = await extractDocxRawText(cleanB64);
      effectiveContextText = `${effectiveContextText ? `${effectiveContextText}\n\n` : ''}[نص مستند Word المرفق (${fileName || 'document.docx'})]:\n${docxText}`;
    } else {
      const detected = detectTrainingSourceType(fileMimeType, fileName);
      const mime = normalizeMimeType(detected, fileMimeType, fileName);
      if (detected === 'audio') {
        const transcript = await transcribeAudioBase64(ai, cleanB64, mime);
        effectiveContextText = `${effectiveContextText ? `${effectiveContextText}\n\n` : ''}[تفريغ التسجيل الصوتي المرفق${fileName ? ` (${fileName})` : ''}]:\n${transcript}`;
      } else if (detected === 'image' || detected === 'pdf') {
        inlineAttachmentPart = {
          inlineData: {
            mimeType: mime,
            data: cleanB64,
          },
        };
      }
    }
  }

  // Step 1: Always run Hybrid RAG retrieval (semantic vector + literal/article) first for grounded Yemeni legislation citations
  const ragQuery = `${prompt} ${effectiveContextText.slice(0, 450)}`.trim();
  const retrievedCitations: LegalSearchResult[] =
    agentId === 'ocr'
      ? []
      : (
          await runHybridLegalSearch({
            query: ragQuery,
            mode: 'hybrid',
            customLaws,
            limit: 8,
            includeRagSummary: false,
          })
        ).results;

  // Step 2: Extract relevant Supreme Court precedents based on keywords in prompt & context
  const searchKeywords = `${prompt} ${effectiveContextText}`.toLowerCase();
  const matchedPrecedents = SUPREME_COURT_PRECEDENTS.filter((p) => {
    const combined = `${p.principleTitle} ${p.principleSummary} ${p.tags.join(' ')} ${p.circuit}`.toLowerCase();
    return p.tags.some((tag) => searchKeywords.includes(tag.toLowerCase())) ||
      p.circuit.toLowerCase().split(' ').some((word) => word.length > 3 && searchKeywords.includes(word));
  }).slice(0, 4);

  const finalPrecedents = matchedPrecedents.length > 0 ? matchedPrecedents : SUPREME_COURT_PRECEDENTS.slice(0, 2);

  const precedentsContextBlock = finalPrecedents
    .map(
      (p, idx) =>
        `[مبدأ قضائي ${idx + 1}] المحكمة العليا للجمهورية اليمنية — ${p.circuit} (${p.decisionNumber} لسنة ${p.year}م)\nالمبدأ: "${p.principleTitle}"\nالملخص: ${p.principleSummary}\nالسند القانوني: ${p.legalBasis}`
    )
    .join('\n\n');

  const ragContextBlock =
    retrievedCitations.length > 0
      ? retrievedCitations
          .map(
            (c, idx) =>
              `[مرجع تشريعي ${idx + 1}] ${c.lawTitle} (رقم ${c.lawNumber} لسنة ${c.year}) — المادة (${c.articleNumber}) — آخر تحديث: ${c.lastUpdatedDate} — الحالة: ${
                c.verificationStatus === 'verified' ? 'نص موثق' : 'يتطلب مطابقة الجريدة الرسمية'
              } — المصدر: ${c.source}\nالنص: "${c.text}"`
          )
          .join('\n\n')
      : 'لم يتم العثور على مواد مطابقة في المكتبة القانونية الموثقة الحالية لهذا الاستعلام.';

  const trainingBlock = buildAgentTrainingInstructionBlock(agentId, trainingInstructions);

  const systemInstruction = `${AGENT_INSTRUCTIONS[agentId]}

قواعد الاحتراف القضائي الصارمة:
1. وظف التفكير المنطقي والتحليل القانوني المعمق (Chain-of-Thought Reasoning) قبل إصدار الاستجابة النهائية.
2. لا تخترع أي رقم مادة قانونية أو نص تشريعي غير موجود في قسم [النصوص التشريعية المسترجعة] أو [المبادئ القضائية العليا].
3. إذا كانت النصوص المسترجعة غير كافية لتغطية مسألة فرعية، اذكر ذلك صراحةً ونبه المحامي في حقل warnings.
4. اذكر دائماً التأصيل الشرعي والتسبيب القانوني المستند لأحكام الشريعة الإسلامية والقوانين اليمنية النافذة.
5. أجب بلغة عربية فصحى قضائية راقية وحازمة تليق بمستوى المحاكم العليا والاستئنافية.${trainingBlock ? `\n${trainingBlock}` : ''}`;

  const userPrompt = `طلب المحامي:
${prompt}
${docType ? `\nنوع المحرر المطلوب: ${docType}` : ''}
${effectiveContextText ? `\nالوقائع / النص المرفق:\n${effectiveContextText}` : ''}

[النصوص التشريعية المسترجعة عبر RAG من المكتبة اليمنية الموثقة]:
${ragContextBlock}

[المبادئ القضائية المستقرة الصادرة عن المحكمة العليا للجمهورية اليمنية ذات الصلة]:
${precedentsContextBlock}`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (inlineAttachmentPart) {
    parts.push(inlineAttachmentPart);
  }
  parts.push({ text: userPrompt });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.HIGH,
      },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'ملخص تنفيذي استراتيجي واضح لنتيجة الوكيل باللغة العربية القضائية.',
          },
          detailedResult: {
            type: Type.STRING,
            description: 'النص القضائي الكامل للمسودة، المذكرة، التحليل، أو التقييم المعمق.',
          },
          keyPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'نقاط قانونية حاسمة، دفوع إجرائية، أو توصيات استراتيجية مرتبة.',
          },
          citedArticles: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'المواد القانونية التي تم الاستناد إليها من سياق RAG فقط.',
          },
          citedPrecedents: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'المبادئ وأرقام الطعون الصادرة عن المحكمة العليا المطبقة في الاستجابة.',
          },
          riskAssessmentScore: {
            type: Type.INTEGER,
            description: 'تقييم رقمي من 0 إلى 100 يعبر عن قوة الموقف القانوني أو درجة الاكتمال.',
          },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'تنبيهات إجرائية، ثغرات محتملة، أو اشتراطات يلزم المحامي فحصها.',
          },
          recommendedNextAgents: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'أسماء الوكلاء المقترح استدعاؤهم تالياً لاستكمال المسار القانوني.',
          },
        },
        required: ['summary', 'detailedResult', 'keyPoints', 'citedArticles', 'warnings'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    parsed = {
      summary: rawText.slice(0, 300),
      detailedResult: rawText,
      keyPoints: [],
      citedArticles: [],
      warnings: ['تم إرجاع استجابة نصية مباشرة نظراً لتعذر تنسيق JSON.'],
    };
  }

  const warningsList = Array.isArray(parsed.warnings)
    ? parsed.warnings.map(String)
    : [];
  if (retrievedCitations.length === 0 && agentId !== 'ocr') {
    warningsList.unshift(
      'تنبيه مرجعي: لم تتوفر مادة قانونية مطابقة في المكتبة الموثقة الحالية؛ يرجى مراجعة النصوص الرسمية وإضافتها للمكتبة.'
    );
  }

  return {
    agentId,
    agentNameAr: descriptor.nameAr,
    status: 'completed',
    summary: String(parsed.summary ?? ''),
    structuredOutput: parsed,
    citations: retrievedCitations,
    requiresLawyerApproval: true,
    warnings: warningsList,
    executedAt: new Date().toISOString(),
  };
}
