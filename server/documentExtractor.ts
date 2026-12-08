import JSZip from 'jszip';
import mammoth from 'mammoth';
import { getTrainingGeminiClient, isDocxAttachment } from './agentTraining.ts';

export interface ExtractCaseDocumentParams {
  fileBase64: string;
  fileMimeType?: string;
  fileName: string;
}

export interface ExtractCaseDocumentResult {
  extractedText: string;
  detectedKind: 'docx' | 'zip' | 'pdf' | 'image' | 'text';
  filesProcessed: string[];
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

  if (isDocxAttachment(params.fileMimeType, fileName)) {
    const result = await mammoth.extractRawText({ buffer });
    const text = (result.value || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, MAX_TOTAL_OUTPUT_CHARS);
    return {
      extractedText: text || `[ملف Word: ${fileName} — لم يُعثر على نص قابل للاستخراج]`,
      detectedKind: 'docx',
      filesProcessed: [fileName],
    };
  }

  if (isZipAttachment(params.fileMimeType, fileName)) {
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
    const filesProcessed: string[] = [];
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

      filesProcessed.push(entryPath);
      if (innerText) {
        const block = `=== ملف داخل الأرشيف: ${entryPath} ===\n${innerText}`;
        const remaining = MAX_TOTAL_OUTPUT_CHARS - totalChars;
        const clipped = block.slice(0, remaining);
        sections.push(clipped);
        totalChars += clipped.length;
      }
    }

    if (filesProcessed.length === 0) {
      throw new Error(
        'لم يحتوي ملف ZIP على مستندات نصية أو Word (.docx) أو PDF/صور قابلة للاستخراج.'
      );
    }

    const extraNote =
      entryNames.length > MAX_ARCHIVE_FILES
        ? `\n\n[ملاحظة: تم فحص أول ${MAX_ARCHIVE_FILES} ملفاً من إجمالي ${entryNames.length} ملفاً داخل الأرشيف]`
        : '';

    return {
      extractedText: (sections.join('\n\n') + extraNote).slice(0, MAX_TOTAL_OUTPUT_CHARS),
      detectedKind: 'zip',
      filesProcessed,
    };
  }

  if (isPdfAttachment(params.fileMimeType, fileName)) {
    const text = await runGeminiOcrForBuffer(buffer, 'application/pdf', fileName);
    return {
      extractedText: text.slice(0, MAX_TOTAL_OUTPUT_CHARS),
      detectedKind: 'pdf',
      filesProcessed: [fileName],
    };
  }

  if (isImageAttachment(params.fileMimeType, fileName)) {
    const mime = normalizeImageOrPdfMime(params.fileMimeType, fileName);
    const text = await runGeminiOcrForBuffer(buffer, mime, fileName);
    return {
      extractedText: text.slice(0, MAX_TOTAL_OUTPUT_CHARS),
      detectedKind: 'image',
      filesProcessed: [fileName],
    };
  }

  if (isTextAttachment(params.fileMimeType, fileName)) {
    return {
      extractedText: buffer.toString('utf8').trim().slice(0, MAX_TOTAL_OUTPUT_CHARS),
      detectedKind: 'text',
      filesProcessed: [fileName],
    };
  }

  throw new Error('صيغة الملف غير مدعومة. الصيغ المدعومة: Word (.docx), ZIP, PDF, صور, TXT.');
}
