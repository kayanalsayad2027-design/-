import { Type } from '@google/genai';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import {
  CASE_DOCUMENT_CATEGORIES,
  normalizeCaseDocumentCategory,
  type CaseDocumentAiAnalysis,
} from '../src/lib/caseDocuments.ts';
import { getTrainingGeminiClient, isDocxAttachment } from './agentTraining.ts';

export interface ExtractCaseDocumentParams {
  fileBase64: string;
  fileMimeType?: string;
  fileName: string;
  autoClassify?: boolean;
  title?: string;
  caseType?: string;
  court?: string;
}

export interface ExtractCaseDocumentResult {
  extractedText: string;
  detectedKind: 'docx' | 'zip' | 'pdf' | 'image' | 'text';
  filesProcessed: string[];
  classification?: CaseDocumentAiAnalysis;
  classificationError?: string;
}

export interface ClassifyCaseDocumentParams {
  text: string;
  title?: string;
  fileName?: string;
  caseType?: string;
  court?: string;
}

const MAX_ARCHIVE_FILES = 25;
const MAX_SINGLE_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_OUTPUT_CHARS = 48_000;
const MAX_OCR_FILES_IN_ZIP = 4;

function stripDataUrlPrefix(input: string): string {
  const idx = input.indexOf(',');
  return idx >= 0 ? input.slice(idx + 1) : input;
}

function normalizeImageOrPdfMime(fileMimeType?: string, fileName?: string): string {
  if (fileMimeType && fileMimeType.trim().length > 0) {
    return fileMimeType.trim().toLowerCase();
  }
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

async function runGeminiOcrForBuffer(
  buffer: Buffer,
  mimeType: string,
  fileName: string
): Promise<string> {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_SINGLE_ENTRY_BYTES) {
    throw new Error(`حجم الملف (${fileName}) يتجاوز الحد المسموح للاستخراج.`);
  }
  const ai = getTrainingGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: buffer.toString('base64'),
          },
        },
        {
          text: `اقرأ هذا المستند القانوني (${fileName}) واستخرج كامل النص العربي والأرقام والتواريخ وأسماء الأطراف والطلبات بدقة وأمانة دون إضافة أو اختلاق.`,
        },
      ],
    },
    config: {
      systemInstruction:
        'أنت محرك OCR قانوني عربي فائق الدقة. استخرج النص كما هو في الوثيقة باللغة العربية دون تلخيص مخل أو إضافة معلومات غير موجودة.',
    },
  });
  return (response.text ?? '').trim();
}

export async function classifyCaseDocumentWithAi(
  params: ClassifyCaseDocumentParams
): Promise<CaseDocumentAiAnalysis> {
  const textSample = (params.text || '').trim().slice(0, 20_000);
  const titleHint = (params.title || '').trim().slice(0, 200);
  const fileNameHint = (params.fileName || '').trim().slice(0, 200);

  if (!textSample && !titleHint && !fileNameHint) {
    throw new Error('يرجى توفير نص المستند أو عنوانه لتنفيذ التصنيف الآلي.');
  }

  const ai = getTrainingGeminiClient();
  const categoriesList = CASE_DOCUMENT_CATEGORIES.map((c, idx) => `${idx + 1}. ${c}`).join('\n');

  const prompt = [
    'قم بتحليل وتصنيف المستند القانوني التالي الخاص بقضية في مكتب محاماة يمني:',
    titleHint ? `العنوان الحالي: ${titleHint}` : '',
    fileNameHint ? `اسم الملف: ${fileNameHint}` : '',
    params.caseType ? `نوع القضية: ${params.caseType}` : '',
    params.court ? `المحكمة: ${params.court}` : '',
    '',
    'التصنيفات المعتمدة (اختر الأنسب من هذه القائمة حصراً):',
    categoriesList,
    '',
    'محتوى المستند:',
    textSample || '(لا يوجد نص مستخرج — اعتمد على العنوان واسم الملف بحذر)',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'أنت أمين أرشيف ومستشار قانوني يمني خبير في فرز وتصنيف مستندات القضايا (عرائض، مذكرات، عقود، أحكام، بصائر ملكية، وكالات، محاضر، مستندات مالية، إنذارات). التزم بالرد بصيغة JSON منظمة وفق المخطط المحدد دون اختلاق معلومات غير موجودة في النص.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description: 'التصنيف القانوني الأنسب للمستند من قائمة التصنيفات المعتمدة.',
          },
          suggestedTitle: {
            type: Type.STRING,
            description: 'عنوان عربي مهني ومختصر يصف المستند بوضوح.',
          },
          summary: {
            type: Type.STRING,
            description: 'ملخص قانوني دقيق من جملتين لموضوع المستند والطلبات أو الالتزامات الواردة فيه.',
          },
          reason: {
            type: Type.STRING,
            description: 'سبب اختيار هذا التصنيف استناداً إلى قرائن النص.',
          },
          parties: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'أسماء الأطراف أو الجهات المذكورة في المستند.',
          },
          dates: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'التواريخ المهمة الواردة في المستند.',
          },
          amounts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'المبالغ المالية أو العملات المذكورة إن وجدت.',
          },
          references: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'أرقام القضايا أو الشيكات أو العقود أو المواد القانونية المذكورة.',
          },
        },
        required: ['category', 'suggestedTitle', 'summary', 'reason'],
      },
    },
  });

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('لم يُرجع نموذج الذكاء الاصطناعي نتيجة صالحة لتصنيف المستند.');
  }

  let parsed: {
    category?: string;
    suggestedTitle?: string;
    summary?: string;
    reason?: string;
    parties?: string[];
    dates?: string[];
    amounts?: string[];
    references?: string[];
  };
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('تعذر قراءة مخرجات التصنيف المهيكلة من نموذج الذكاء الاصطناعي.');
  }

  const cleanList = (arr?: unknown): string[] =>
    Array.isArray(arr)
      ? arr
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 140))
          .slice(0, 8)
      : [];

  return {
    category: normalizeCaseDocumentCategory(parsed.category),
    suggestedTitle:
      (parsed.suggestedTitle || titleHint || fileNameHint || 'مستند قانوني').trim().slice(0, 180),
    summary: (parsed.summary || '').trim().slice(0, 800),
    reason: (parsed.reason || '').trim().slice(0, 400),
    keyEntities: {
      parties: cleanList(parsed.parties),
      dates: cleanList(parsed.dates),
      amounts: cleanList(parsed.amounts),
      references: cleanList(parsed.references),
    },
  };
}

function isZipAttachment(fileMimeType?: string, fileName?: string): boolean {
  const mime = (fileMimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  return (
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'multipart/x-zip' ||
    name.endsWith('.zip')
  );
}

function isPdfAttachment(fileMimeType?: string, fileName?: string): boolean {
  const mime = (fileMimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  return mime === 'application/pdf' || name.endsWith('.pdf');
}

function isImageAttachment(fileMimeType?: string, fileName?: string): boolean {
  const mime = (fileMimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(name);
}

function isTextAttachment(fileMimeType?: string, fileName?: string): boolean {
  const mime = (fileMimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  return mime.startsWith('text/') || /\.(txt|md|csv|json|rtf)$/.test(name);
}

export async function extractCaseDocumentContent(
  params: ExtractCaseDocumentParams
): Promise<ExtractCaseDocumentResult> {
  const cleanB64 = stripDataUrlPrefix(params.fileBase64 || '').trim();
  const buffer = Buffer.from(cleanB64, 'base64');
  const fileName = (params.fileName || 'document').slice(0, 250);

  if (buffer.byteLength === 0) {
    throw new Error('الملف المرفق فارغ أو تالف.');
  }

  let extractedText = '';
  let detectedKind: ExtractCaseDocumentResult['detectedKind'] = 'text';
  let filesProcessed: string[] = [fileName];

  if (isDocxAttachment(params.fileMimeType, fileName)) {
    const result = await mammoth.extractRawText({ buffer });
    const text = (result.value || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, MAX_TOTAL_OUTPUT_CHARS);
    extractedText = text || `[ملف Word: ${fileName} — لم يُعثر على نص قابل للاستخراج]`;
    detectedKind = 'docx';
  } else if (isZipAttachment(params.fileMimeType, fileName)) {
    const zip = await JSZip.loadAsync(buffer);
    const entryNames = Object.keys(zip.files).filter((entryPath) => {
      const entry = zip.files[entryPath];
      if (!entry || entry.dir) return false;
      if (entryPath.includes('..') || entryPath.startsWith('/')) return false;
      if (entryPath.includes('__MACOSX/') || entryPath.split('/').pop()?.startsWith('._')) {
        return false;
      }
      return true;
    });

    if (entryNames.length === 0) {
      throw new Error('الأرشيف المضغوط (ZIP) فارغ ولا يحتوي على ملفات مدعومة.');
    }

    const boundedEntries = entryNames.slice(0, MAX_ARCHIVE_FILES);
    const sections: string[] = [];
    const processed: string[] = [];
    let totalChars = 0;
    let ocrCount = 0;

    for (const entryPath of boundedEntries) {
      if (totalChars >= MAX_TOTAL_OUTPUT_CHARS) break;
      const entry = zip.files[entryPath];
      const innerBuf = await entry.async('nodebuffer');
      if (innerBuf.byteLength === 0 || innerBuf.byteLength > MAX_SINGLE_ENTRY_BYTES) {
        continue;
      }

      const shortName = entryPath.split('/').pop() || entryPath;
      let innerText = '';

      if (isDocxAttachment(undefined, shortName)) {
        const res = await mammoth.extractRawText({ buffer: innerBuf });
        innerText = (res.value || '').trim();
      } else if (isTextAttachment(undefined, shortName)) {
        innerText = innerBuf.toString('utf8').trim();
      } else if (
        (isPdfAttachment(undefined, shortName) || isImageAttachment(undefined, shortName)) &&
        ocrCount < MAX_OCR_FILES_IN_ZIP
      ) {
        ocrCount += 1;
        const innerMime = normalizeImageOrPdfMime(undefined, shortName);
        innerText = await runGeminiOcrForBuffer(innerBuf, innerMime, shortName);
      } else {
        continue;
      }

      processed.push(entryPath);
      if (innerText) {
        const block = `=== ملف داخل الأرشيف: ${entryPath} ===\n${innerText}`;
        const remaining = MAX_TOTAL_OUTPUT_CHARS - totalChars;
        const clipped = block.slice(0, remaining);
        sections.push(clipped);
        totalChars += clipped.length;
      }
    }

    if (processed.length === 0) {
      throw new Error(
        'لم يحتوي ملف ZIP على مستندات نصية أو Word (.docx) أو PDF/صور قابلة للاستخراج.'
      );
    }

    const extraNote =
      entryNames.length > MAX_ARCHIVE_FILES
        ? `\n\n[ملاحظة: تم فحص أول ${MAX_ARCHIVE_FILES} ملفاً من إجمالي ${entryNames.length} ملفاً داخل الأرشيف]`
        : '';

    extractedText = (sections.join('\n\n') + extraNote).slice(0, MAX_TOTAL_OUTPUT_CHARS);
    detectedKind = 'zip';
    filesProcessed = processed;
  } else if (isPdfAttachment(params.fileMimeType, fileName)) {
    extractedText = (await runGeminiOcrForBuffer(buffer, 'application/pdf', fileName)).slice(
      0,
      MAX_TOTAL_OUTPUT_CHARS
    );
    detectedKind = 'pdf';
  } else if (isImageAttachment(params.fileMimeType, fileName)) {
    const mime = normalizeImageOrPdfMime(params.fileMimeType, fileName);
    extractedText = (await runGeminiOcrForBuffer(buffer, mime, fileName)).slice(
      0,
      MAX_TOTAL_OUTPUT_CHARS
    );
    detectedKind = 'image';
  } else if (isTextAttachment(params.fileMimeType, fileName)) {
    extractedText = buffer.toString('utf8').trim().slice(0, MAX_TOTAL_OUTPUT_CHARS);
    detectedKind = 'text';
  } else if (
    (params.fileMimeType || '').toLowerCase() === 'application/msword' ||
    fileName.toLowerCase().endsWith('.doc')
  ) {
    extractedText = `[ملف Word بصيغة قديمة (.doc): ${fileName} — تم إرفاق الملف الأصلي بنجاح ويمكن تحميله من ملف القضية]`;
    detectedKind = 'docx';
  } else {
    throw new Error('صيغة الملف غير مدعومة. الصيغ المدعومة: Word (.docx/.doc), ZIP, PDF, صور, TXT.');
  }

  const output: ExtractCaseDocumentResult = {
    extractedText,
    detectedKind,
    filesProcessed,
  };

  if (params.autoClassify && extractedText.trim().length > 0) {
    try {
      output.classification = await classifyCaseDocumentWithAi({
        text: extractedText,
        title: params.title,
        fileName,
        caseType: params.caseType,
        court: params.court,
      });
    } catch (err) {
      output.classificationError =
        err instanceof Error ? err.message : 'تعذر تصنيف المستند آلياً بعد استخراج النص.';
    }
  }

  return output;
}

function sanitizeDocxPreviewHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<(iframe|object|embed|form|meta|link|base)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|form|meta|link|base)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(javascript:|vbscript:|data:text\/html)[^"']*\2/gi, '$1="#"');
}

export async function renderDocxToPreviewHtml(
  fileBase64: string,
  fileName?: string
): Promise<string> {
  const cleanB64 = stripDataUrlPrefix(fileBase64 || '').trim();
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('ملف Word فارغ أو تالف.');
  }

  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    return '<div class="p-4 text-sm text-slate-700 leading-relaxed"><p>هذا المستند بصيغة Word القديمة (.doc). يمكنك تحميل الملف الأصلي وفتحه مباشرة عبر Microsoft Word أو تحويله إلى (.docx) للمعاينة الكاملة داخل المتصفح.</p></div>';
  }

  const result = await mammoth.convertToHtml({ buffer });
  const sanitized = sanitizeDocxPreviewHtml(result.value || '').trim();
  if (!sanitized) {
    return '<div class="p-4 text-sm text-slate-600"><p>ملف Word لا يحتوي على محتوى نصي ظاهر للمعاينة.</p></div>';
  }
  return sanitized;
}


