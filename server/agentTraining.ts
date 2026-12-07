import { GoogleGenAI, Type } from '@google/genai';
import mammoth from 'mammoth';
import {
  AGENT_TRAINING_SOURCE_LABELS_AR,
  type AgentId,
  type AgentTrainingSourceType,
} from '../src/types/legal.ts';

export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface AgentTrainingPromptInput {
  title: string;
  targetAgentId: AgentId | 'all';
  sourceType?: AgentTrainingSourceType;
  promptInstruction: string;
  extractedKnowledge: string;
  isActive?: boolean;
}

export interface DistillTrainingParams {
  targetAgentId: AgentId | 'all';
  title: string;
  promptInstruction?: string;
  fileBase64?: string;
  fileMimeType?: string;
  fileName?: string;
}

export interface DistillTrainingResult {
  sourceType: AgentTrainingSourceType;
  summary: string;
  extractedKnowledge: string;
  suggestedPromptRule: string;
  rawPreview?: string;
}

export function getTrainingGeminiClient(): GoogleGenAI {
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

export function isDocxAttachment(mimeType?: string, fileName?: string): boolean {
  const mime = (mimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  return mime === DOCX_MIME || mime.includes('wordprocessingml') || name.endsWith('.docx');
}

export function detectTrainingSourceType(
  fileMimeType?: string,
  fileName?: string
): AgentTrainingSourceType {
  if (!fileMimeType && !fileName) {
    return 'prompt';
  }
  if (isDocxAttachment(fileMimeType, fileName)) {
    return 'docx';
  }
  const mime = (fileMimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm|aac|flac)$/.test(name)) {
    return 'audio';
  }
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return 'pdf';
  }
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/.test(name)) {
    return 'image';
  }
  return 'prompt';
}

export function normalizeMimeType(
  sourceType: AgentTrainingSourceType,
  fileMimeType?: string,
  fileName?: string
): string {
  if (fileMimeType && fileMimeType.trim().length > 0) {
    return fileMimeType.trim();
  }
  const lower = (fileName || '').toLowerCase();
  if (sourceType === 'pdf') return 'application/pdf';
  if (sourceType === 'docx') return DOCX_MIME;
  if (sourceType === 'image') {
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }
  if (sourceType === 'audio') {
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.ogg')) return 'audio/ogg';
    if (lower.endsWith('.m4a')) return 'audio/mp4';
    if (lower.endsWith('.webm')) return 'audio/webm';
    return 'audio/mp3';
  }
  return 'text/plain';
}

export async function extractDocxRawText(base64Data: string): Promise<string> {
  const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] || '' : base64Data;
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('ملف Word المرفق فارغ أو غير صالح.');
  }
  const result = await mammoth.extractRawText({ buffer });
  const cleaned = (result.value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) {
    throw new Error('لم يتم العثور على نص قابل للاستخراج داخل ملف Word (.docx).');
  }
  return cleaned.slice(0, 28000);
}

export async function transcribeAudioBase64(
  ai: GoogleGenAI,
  base64Data: string,
  mimeType: string
): Promise<string> {
  const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] || '' : base64Data;
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: cleanB64,
          },
        },
        {
          text: 'فرّغ هذا التسجيل الصوتي باللغة العربية بدقة تامة وأمانة حرفية، مع الحفاظ على المصطلحات القانونية والأسماء والأرقام كما وردت.',
        },
      ],
    },
  });
  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('تعذر تفريغ التسجيل الصوتي المرفق. يرجى التأكد من وضوح الصوت وصلاحية الملف.');
  }
  return text.slice(0, 28000);
}

export function buildAgentTrainingInstructionBlock(
  agentId: AgentId,
  trainings?: AgentTrainingPromptInput[]
): string {
  if (!Array.isArray(trainings) || trainings.length === 0) {
    return '';
  }

  const applicable = trainings.filter(
    (t) => t.isActive !== false && (t.targetAgentId === 'all' || t.targetAgentId === agentId)
  );
  if (applicable.length === 0) {
    return '';
  }

  let runningLength = 0;
  const maxTotalChars = 16000;
  const sections: string[] = [];

  for (let i = 0; i < applicable.length; i++) {
    const item = applicable[i];
    const sourceLabel = item.sourceType
      ? AGENT_TRAINING_SOURCE_LABELS_AR[item.sourceType]
      : 'تدريب مخصص';
    const parts: string[] = [`[${i + 1}] ${item.title} (المصدر: ${sourceLabel})`];
    if (item.promptInstruction.trim()) {
      parts.push(`- التوجيه / البرومبت: ${item.promptInstruction.trim()}`);
    }
    if (item.extractedKnowledge.trim()) {
      parts.push(`- المعرفة والمنهجية المستخلصة:\n${item.extractedKnowledge.trim()}`);
    }
    const block = parts.join('\n');
    if (runningLength + block.length > maxTotalChars) {
      const remaining = maxTotalChars - runningLength;
      if (remaining > 300) {
        sections.push(`${block.slice(0, remaining)}...`);
      }
      break;
    }
    sections.push(block);
    runningLength += block.length;
  }

  if (sections.length === 0) {
    return '';
  }

  return `
[تدريبات وتوجيهات مكتب المحاماة المخصصة لهذا الوكيل — يجب الالتزام بأسلوبها وضوابطها دون مخالفة قواعد التوثيق القانوني]:
${sections.join('\n\n')}`;
}

export async function distillAgentTrainingMaterial(
  params: DistillTrainingParams
): Promise<DistillTrainingResult> {
  const {
    targetAgentId,
    title,
    promptInstruction = '',
    fileBase64,
    fileMimeType,
    fileName,
  } = params;

  const hasFile = Boolean(fileBase64 && fileBase64.trim().length > 0);
  const sourceType = hasFile
    ? detectTrainingSourceType(fileMimeType, fileName)
    : 'prompt';
  const normalizedMime = normalizeMimeType(sourceType, fileMimeType, fileName);

  const ai = getTrainingGeminiClient();
  let intermediateText = '';
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (hasFile && fileBase64) {
    const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] || '' : fileBase64;
    if (sourceType === 'docx') {
      intermediateText = await extractDocxRawText(cleanB64);
    } else if (sourceType === 'audio') {
      intermediateText = await transcribeAudioBase64(ai, cleanB64, normalizedMime);
    } else if (sourceType === 'image' || sourceType === 'pdf') {
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: cleanB64,
        },
      });
    } else if (normalizedMime.startsWith('text/')) {
      intermediateText = Buffer.from(cleanB64, 'base64').toString('utf8').trim().slice(0, 28000);
    }
  }

  const targetDesc =
    targetAgentId === 'all' ? 'جميع وكلاء المكتب الذكيين' : `الوكيل المحدد (${targetAgentId})`;

  const analysisPrompt = `أنت خبير هندسة تعليمات قانونية لمكاتب المحاماة في اليمن.
هدفك تحويل المادة التدريبية التالية إلى قاعدة معرفية منظمة وقابلة للحقن مباشرة في تعليمات (${targetDesc}).

عنوان التدريب: ${title}
نوع المصدر: ${AGENT_TRAINING_SOURCE_LABELS_AR[sourceType]}
${promptInstruction.trim() ? `\nبرومبت وتوجيهات المحامي:\n${promptInstruction.trim()}` : ''}
${intermediateText ? `\nالنص المستخرج من المرفق:\n${intermediateText}` : ''}

المطلوب استخراجه بدقة باللغة العربية القانونية الواضحة:
1. summary: ملخص تنفيذي قصير يصف ما تعلّمه الوكيل من هذا التدريب.
2. extractedKnowledge: قواعد صياغة، سوابق أو مبادئ قانونية، هياكل مذكرات، نصوص مستخرجة، أو توجيهات عملية منظمة بنقاط واضحة ليطبقها الوكيل في المهام المستقبلية (دون اختلاق أي أرقام مواد غير موجودة في المصدر).
3. suggestedPromptRule: جملة توجيهية مركزة تلخص القاعدة الأساسية إذا لم يُدخل المحامي برومبت مفصلاً.`;

  parts.push({ text: analysisPrompt });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction:
        'أنت محلل تدريب قانوني متخصص. استخلص المعرفة والتوجيهات بأمانة تامة من المادة المرفقة وبرومبت المحامي فقط باللغة العربية الفصحى.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'ملخص موجز لما تم استخلاصه للتدريب.',
          },
          extractedKnowledge: {
            type: Type.STRING,
            description: 'المعرفة القانونية والضوابط والنماذج المستخلصة منظمة جاهزة لتدريب الوكيل.',
          },
          suggestedPromptRule: {
            type: Type.STRING,
            description: 'قاعدة برومبت مركزة للتوجيه.',
          },
        },
        required: ['summary', 'extractedKnowledge', 'suggestedPromptRule'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  let parsed: { summary?: string; extractedKnowledge?: string; suggestedPromptRule?: string };
  try {
    parsed = JSON.parse(rawText) as {
      summary?: string;
      extractedKnowledge?: string;
      suggestedPromptRule?: string;
    };
  } catch {
    parsed = {
      summary: `تمت معالجة مادة التدريب: ${title}`,
      extractedKnowledge: intermediateText || promptInstruction || rawText,
      suggestedPromptRule: promptInstruction || title,
    };
  }

  return {
    sourceType,
    summary: String(parsed.summary || `تمت معالجة التدريب: ${title}`).slice(0, 1000),
    extractedKnowledge: String(
      parsed.extractedKnowledge || intermediateText || promptInstruction || ''
    ).slice(0, 28000),
    suggestedPromptRule: String(parsed.suggestedPromptRule || promptInstruction || '').slice(0, 2000),
    ...(intermediateText ? { rawPreview: intermediateText.slice(0, 4000) } : {}),
  };
}
