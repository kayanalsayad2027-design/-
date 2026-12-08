import { Type } from '@google/genai';
import {
  detectTrainingSourceType,
  extractDocxRawText,
  getTrainingGeminiClient,
  normalizeMimeType,
  transcribeAudioBase64,
} from './agentTraining.ts';
import type { AgentTrainingSourceType } from '../src/types/legal.ts';

export interface LetterheadCurrentSettings {
  firmName?: string;
  subtitle?: string;
  footerNote?: string;
  stampText?: string;
}

export interface ParseLetterheadParams {
  prompt?: string;
  fileBase64?: string;
  fileMimeType?: string;
  fileName?: string;
  currentSettings?: LetterheadCurrentSettings;
}

export interface ParsedLetterheadResult {
  sourceType: AgentTrainingSourceType;
  firmName?: string;
  subtitle?: string;
  footerNote?: string;
  stampText?: string;
  summary: string;
  transcriptOrPreview?: string;
}

export function cleanLetterheadField(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().replace(/\s+/g, ' ');
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : undefined;
}

export async function parseLetterheadFromInput(
  params: ParseLetterheadParams
): Promise<ParsedLetterheadResult> {
  const {
    prompt = '',
    fileBase64,
    fileMimeType,
    fileName,
    currentSettings = {},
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

  const extractionPrompt = `أنت مساعد متخصص في استخراج وتنسيق بيانات الترويسة الرسمية (الرأس والتذييل والختم) لمكاتب المحاماة في الجمهورية اليمنية.

الإعدادات الحالية للمكتب (احتفظ بها أو حدّث فقط الحقول التي يطلب المستخدم تعديلها أو التي تظهر في المستند/الصورة/التسجيل):
- اسم المكتب (firmName): ${currentSettings.firmName || 'غير محدد'}
- الترويسة الفرعية / الترخيص والعنوان (subtitle): ${currentSettings.subtitle || 'غير محدد'}
- نص التوقيع / الختم (stampText): ${currentSettings.stampText || 'غير محدد'}
- ملاحظة أسفل الصفحة (footerNote): ${currentSettings.footerNote || 'غير محدد'}

${prompt.trim() ? `تعليمات / برومبت المستخدم:\n${prompt.trim()}\n` : ''}
${intermediateText ? `النص المستخرج من الملف أو التسجيل الصوتي:\n${intermediateText}\n` : ''}

المطلوب إرجاع كائن JSON دقيق باللغة العربية يحتوي على:
1. firmName: اسم المكتب/المؤسسة في رأس الصفحة (اتركه فارغاً "" إذا لم يرد تعديل أو ذكر له في المدخلات).
2. subtitle: الترويسة الفرعية مثل رقم الترخيص، العنوان، المدينة، أرقام الهاتف أو البريد (اتركه فارغاً "" إذا لم يرد تعديل أو ذكر له).
3. stampText: نص التوقيع أو الختم في التذييل (اتركه فارغاً "" إذا لم يرد تعديل أو ذكر له).
4. footerNote: ملاحظة أسفل الصفحة / Footer مثل العنوان الكامل أو الحقوق أو العبارة الختامية (اتركه فارغاً "" إذا لم يرد تعديل أو ذكر له).
5. summary: جملة عربية واضحة تشرح باختصار ما تم استخراجه أو تعديله.`;

  parts.push({ text: extractionPrompt });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction:
        'استخرج أو عدّل بيانات ترويسة رأس الصفحة والتذييل والختم بدقة وأمانة من المدخلات فقط. لا تختلق بيانات لم يذكرها المستخدم أو لم ترد في المرفق.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          firmName: {
            type: Type.STRING,
            description: 'اسم المكتب في رأس الصفحة، أو نص فارغ إذا لم يُطلب تغييره أو لم يوجد.',
          },
          subtitle: {
            type: Type.STRING,
            description: 'الترويسة الفرعية (الترخيص والعنوان والاتصال)، أو نص فارغ إذا لم يتغير.',
          },
          stampText: {
            type: Type.STRING,
            description: 'نص التوقيع أو الختم في التذييل، أو نص فارغ إذا لم يتغير.',
          },
          footerNote: {
            type: Type.STRING,
            description: 'ملاحظة أسفل الصفحة، أو نص فارغ إذا لم تتغير.',
          },
          summary: {
            type: Type.STRING,
            description: 'ملخص موجز بالعربية للتحديثات المستخرجة.',
          },
        },
        required: ['firmName', 'subtitle', 'stampText', 'footerNote', 'summary'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  let parsed: {
    firmName?: unknown;
    subtitle?: unknown;
    stampText?: unknown;
    footerNote?: unknown;
    summary?: unknown;
  };
  try {
    parsed = JSON.parse(rawText) as typeof parsed;
  } catch {
    throw new Error('تعذر تحليل استجابة الذكاء الاصطناعي لبيانات الترويسة والتذييل.');
  }

  return {
    sourceType,
    firmName: cleanLetterheadField(parsed.firmName, 150),
    subtitle: cleanLetterheadField(parsed.subtitle, 220),
    stampText: cleanLetterheadField(parsed.stampText, 150),
    footerNote: cleanLetterheadField(parsed.footerNote, 300),
    summary:
      cleanLetterheadField(parsed.summary, 400) ||
      'تم استخراج وتحديث إعدادات الترويسة والتذييل بنجاح.',
    ...(intermediateText ? { transcriptOrPreview: intermediateText.slice(0, 2000) } : {}),
  };
}
