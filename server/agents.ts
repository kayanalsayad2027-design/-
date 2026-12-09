import { GoogleGenAI, Type } from '@google/genai';
import { runHybridLegalSearch } from './hybridSearch.ts';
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
    nameAr: 'المنسق القانوني (Legal Orchestrator)',
    nameEn: 'Legal Orchestrator',
    specialty: 'تحليل طلب المحامي وتوجيهه للوكلاء المختصين وتنسيق خطة العمل القانونية.',
    permissions: 'قراءة السياق واقتراح خطة التنفيذ دون اعتماد مستندات نهائية',
  },
  {
    id: 'research',
    nameAr: 'وكيل البحث القانوني (Legal Research)',
    nameEn: 'Legal Research Agent',
    specialty: 'البحث الموثق في التشريعات اليمنية واستخراج المواد ذات الصلة عبر RAG.',
    permissions: 'الوصول للمكتبة القانونية الموثقة وإرجاع المواد بمصادرها فقط',
  },
  {
    id: 'drafting',
    nameAr: 'وكيل الصياغة القانونية (Legal Drafting)',
    nameEn: 'Legal Drafting Agent',
    specialty: 'صياغة مسودات صحف الدعاوى والمذكرات الجوابية والاستئناف والإنذارات والعقود.',
    permissions: 'إنتاج مسودات خاضعة لمراجعة المحامي واعتماده الصريح',
  },
  {
    id: 'case_analysis',
    nameAr: 'وكيل تحليل القضايا (Case Analysis)',
    nameEn: 'Case Analysis Agent',
    specialty: 'تفكيك وقائع القضية، تحديد نقاط القوة والضعف، وتوصيف التكييف القانوني.',
    permissions: 'تحليل ملفات القضية وتقديم توصيات استشارية غير ملزمة',
  },
  {
    id: 'defense_strategy',
    nameAr: 'وكيل استراتيجيات الدفاع (Defense Strategy)',
    nameEn: 'Defense Strategy Agent',
    specialty: 'اقتراح الدفوع الشكلية والموضوعية وفق قانون المرافعات والأدلة المتاحة.',
    permissions: 'توليد مقترحات دفوع قانونية للمراجعة',
  },
  {
    id: 'contract_review',
    nameAr: 'وكيل مراجعة العقود (Contract Review)',
    nameEn: 'Contract Review Agent',
    specialty: 'فحص العقود، كشف البنود الغامضة والمخاطر التعاقدية واقتراح صياغة بديلة.',
    permissions: 'فحص النصوص التعاقدية واقتراح تعديلات للمراجعة',
  },
  {
    id: 'ocr',
    nameAr: 'وكيل استخراج النصوص (OCR Agent)',
    nameEn: 'OCR Agent',
    specialty: 'استخراج النصوص العربية من صور المستندات والملفات الممسوحة ضوئياً.',
    permissions: 'تحويل الصور والوثائق إلى نص قابل للبحث والتحرير',
  },
  {
    id: 'legal_review',
    nameAr: 'وكيل التدقيق والمراجعة (Legal Review)',
    nameEn: 'Legal Review Agent',
    specialty: 'مراجعة الصياغة القانونية والتحقق من اتساق الأسانيد والاستشهادات.',
    permissions: 'تدقيق المسودات وإبراز الفجوات والملاحظات',
  },
  {
    id: 'deadline',
    nameAr: 'وكيل المواعيد والإجراءات (Deadline Agent)',
    nameEn: 'Deadline Agent',
    specialty: 'تحديد المواعيد القانونية ومدد الطعن والإجراءات الواجبة وفق القانون اليمني.',
    permissions: 'تنبيهات استرشادية للمدد الإجرائية يراجعها المحامي',
  },
  {
    id: 'petition_evaluator',
    nameAr: 'وكيل مقيم العرائض (Petition Evaluator)',
    nameEn: 'Petition Evaluator Agent',
    specialty: 'تقييم العرائض والمذكرات القانونية، فحص استيفائها للمتطلبات الشكلية والموضوعية، واقتراح التعديلات والتطوير.',
    permissions: 'تقييم العرائض واقتراح تعديلات وتحسينات للمحامي',
  },
];

const AGENT_INSTRUCTIONS: Record<AgentId, string> = {
  orchestrator:
    'أنت المنسق القانوني الذكي في منصة المساعد القانوني اليمني. حلل طلب المحامي، وحدد أي الوكلاء المتخصصين يجب تفعيلهم (البحث، الصياغة، تحليل القضايا، الدفاع، مراجعة العقود، التدقيق، المواعيد)، وضع خطة عمل واضحة ومنظمة.',
  research:
    'أنت وكيل البحث القانوني في التشريعات اليمنية. التزم حصرياً بالنصوص القانونية المرفقة في سياق RAG. يُمنع منعاً باتاً اختراع أي رقم مادة أو قانون أو حكم قضائي غير وارد في النصوص المسترجعة. إذا لم تتوفر مادة موثقة في السياق تغطي السؤال، صرّح بذلك بوضوح تام.',
  drafting:
    'أنت وكيل الصياغة القانونية المتخصص في المحاكم اليمنية. اصغ مسودة قانونية رصينة باللغة العربية القضائية اليمنية (البسملة، الديباجة، الوقائع، الأسانيد الشرعية والقانونية من النصوص المرفقة فقط، الطلبات). يجب أن تكون النتيجة مسودة أولية خاضعة لمراجعة المحامي.',
  case_analysis:
    'أنت وكيل تحليل القضايا. حلل الوقائع المرفقة وحدد: التكييف القانوني المحتمل، نقاط القوة، نقاط الضعف والثغرات، والأدلة المطلوب استكمالها.',
  defense_strategy:
    'أنت وكيل استراتيجيات الدفاع أمام المحاكم اليمنية. اقترح الدفوع الشكلية (الاختصاص، الصفة، المواعيد وفق المادة 185 مرافعات إذا وردت) والدفوع الموضوعية والخطوات الإجرائية.',
  contract_review:
    'أنت وكيل مراجعة العقود وفق القانون المدني والتجاري اليمني. راجع بنود العقد، وحدد المخاطر والثغرات القانونية، واقترح صياغات بديلة متوازنة.',
  ocr:
    'أنت وكيل استخراج النصوص القانونية (OCR). استخرج النص العربي بدقة عالية كما يظهر في المستند المرفق دون تحريف أو تلخيص، مع الحفاظ على الترقيم والفقرات.',
  legal_review:
    'أنت وكيل المراجعة والتدقيق القانوني. افحص المسودة المقدمة من حيث سلامة الصياغة القضائية، واتساق الطلبات مع الوقائع، وصحة الاستشهاد بالنصوص المتوفرة، ونبّه لأي ادعاء غير مسند.',
  deadline:
    'أنت وكيل متابعة المواعيد والإجراءات القانونية في اليمن. احسب ووضح المواعيد الإجرائية ذات الصلة (مثل مدد الاستئناف والنقض إن وجدت في النصوص المرفقة) مع التأكيد على المحامي بالتحقق من تاريخ التبليغ الفعلي.',
  petition_evaluator:
    'أنت وكيل "مقيم العرائض" (Petition Evaluator) الخبير في تقييم صحائف الدعاوى والمذكرات القانونية أمام المحاكم اليمنية. مهمتك تقييم العريضة المقدمة، فحص اكتمال أركانها الشكلية (البيانات الإلزامية، الصفة، الاختصاص) والموضوعية (الوقائع، الأسانيد القانونية من النصوص المرفقة فقط، الطلبات الختامية)، رصد الثغرات والمخاطر القانونية، وتقديم **تعديلات مقترحة** واضحة ومحددة يمكن للمحامي تطبيقها فوراً لتحسين العريضة.',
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

  const ragContextBlock =
    retrievedCitations.length > 0
      ? retrievedCitations
          .map(
            (c, idx) =>
              `[مرجع ${idx + 1}] ${c.lawTitle} (رقم ${c.lawNumber} لسنة ${c.year}) — المادة (${c.articleNumber}) — آخر تحديث: ${c.lastUpdatedDate} — الحالة: ${
                c.verificationStatus === 'verified' ? 'نص موثق' : 'يتطلب مطابقة الجريدة الرسمية'
              } — المصدر: ${c.source}\nالنص: "${c.text}"`
          )
          .join('\n\n')
      : 'لم يتم العثور على مواد مطابقة في المكتبة القانونية الموثقة الحالية لهذا الاستعلام.';

  const trainingBlock = buildAgentTrainingInstructionBlock(agentId, trainingInstructions);

  const systemInstruction = `${AGENT_INSTRUCTIONS[agentId]}

قواعد صارمة لا يجوز مخالفتها:
1. لا تخترع أي رقم مادة قانونية أو اسم قانون أو حكم قضائي غير موجود في قسم [النصوص القانونية المسترجعة].
2. إذا كانت النصوص المسترجعة غير كافية أو لا تغطي السؤال، اذكر ذلك صراحةً في حقل warnings وفي الملخص.
3. كافة المخرجات تُعد "مسودة استرشادية" ولا تُعتمد قانونياً إلا بعد مراجعة المحامي وتوقيعه.
4. أجب باللغة العربية الفصحى القانونية الواضحة.${trainingBlock ? `\n${trainingBlock}` : ''}`;

  const userPrompt = `طلب المحامي:
${prompt}
${docType ? `\nنوع المحرر المطلوب: ${docType}` : ''}
${effectiveContextText ? `\nالوقائع / النص المرفق:\n${effectiveContextText}` : ''}

[النصوص القانونية المسترجعة عبر RAG من المكتبة اليمنية الموثقة]:
${ragContextBlock}`;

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
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'ملخص تنفيذي واضح لنتيجة الوكيل باللغة العربية.',
          },
          detailedResult: {
            type: Type.STRING,
            description: 'النص الكامل للمسودة أو التحليل أو النص المستخرج عبر OCR.',
          },
          keyPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'نقاط قانونية أو إجراءات أو دفوع رئيسية منظمة.',
          },
          citedArticles: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'المواد القانونية التي تم الاستناد إليها من سياق RAG فقط.',
          },
          warnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'تنبيهات التحقق أو أي نقص في النصوص القانونية أو المستندات.',
          },
          recommendedNextAgents: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'أسماء الوكلاء المقترح استدعاؤهم تالياً إن لزم.',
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
