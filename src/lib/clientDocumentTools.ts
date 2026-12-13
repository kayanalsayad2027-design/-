import JSZip from 'jszip';
import {
  CASE_DOCUMENT_CATEGORIES,
  normalizeCaseDocumentCategory,
  type CaseDocumentAiAnalysis,
} from './caseDocuments.ts';
import { escapeHtml } from './letterhead.ts';

const MAX_ARCHIVE_FILES = 25;
const MAX_TOTAL_OUTPUT_CHARS = 48_000;

function stripDataUrlPrefix(input: string): string {
  const idx = input.indexOf(',');
  return idx >= 0 ? input.slice(idx + 1) : input;
}

export function base64ToUint8ArrayClient(base64Input: string): Uint8Array {
  const clean = stripDataUrlPrefix(base64Input).replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractParagraphsFromWordXml(documentXml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = documentXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  for (const pXml of pMatches) {
    const withLineBreaks = pXml
      .replace(/<w:tab\b[^>]*\/>/g, ' ')
      .replace(/<w:br\b[^>]*\/>/g, '\n');
    const tMatches = withLineBreaks.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    const joined = tMatches
      .map((tag) => decodeXmlEntities(tag.replace(/^<w:t\b[^>]*>/, '').replace(/<\/w:t>$/, '')))
      .join('');
    const cleaned = joined.replace(/[ \t]+/g, ' ').trim();
    if (cleaned) {
      paragraphs.push(cleaned);
    }
  }
  return paragraphs;
}

export async function extractDocxTextInBrowser(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    return '';
  }
  const xml = await docXmlFile.async('string');
  const paragraphs = extractParagraphsFromWordXml(xml);
  return paragraphs.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TOTAL_OUTPUT_CHARS);
}

export async function renderDocxPreviewHtmlInBrowser(
  fileBase64: string,
  fileName?: string
): Promise<string> {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    return '<div class="p-4 text-sm text-slate-700 leading-relaxed"><p>هذا المستند بصيغة Word القديمة (.doc). يمكنك تحميل الملف الأصلي وفتحه مباشرة عبر Microsoft Word أو تحويله إلى (.docx) للمعاينة الكاملة داخل المتصفح.</p></div>';
  }
  const bytes = base64ToUint8ArrayClient(fileBase64);
  if (bytes.byteLength === 0) {
    throw new Error('ملف Word فارغ أو تالف.');
  }
  const zip = await JSZip.loadAsync(bytes);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    return '<div class="p-4 text-sm text-slate-600"><p>تعذر قراءة محتوى ملف Word داخل المتصفح.</p></div>';
  }
  const xml = await docXmlFile.async('string');
  const paragraphs = extractParagraphsFromWordXml(xml);
  if (paragraphs.length === 0) {
    return '<div class="p-4 text-sm text-slate-600"><p>ملف Word لا يحتوي على محتوى نصي ظاهر للمعاينة.</p></div>';
  }

  return paragraphs
    .map((p, idx) =>
      idx === 0 && p.length <= 120
        ? `<h3 class="text-base font-bold text-slate-900 mb-3">${escapeHtml(p)}</h3>`
        : `<p class="mb-2 leading-relaxed text-slate-800">${escapeHtml(p)}</p>`
    )
    .join('\n');
}

function isDocxNameOrMime(mime?: string, name?: string): boolean {
  const m = (mime || '').toLowerCase();
  const n = (name || '').toLowerCase();
  return (
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    n.endsWith('.docx')
  );
}

function isZipNameOrMime(mime?: string, name?: string): boolean {
  const m = (mime || '').toLowerCase();
  const n = (name || '').toLowerCase();
  return (
    m === 'application/zip' ||
    m === 'application/x-zip-compressed' ||
    m === 'multipart/x-zip' ||
    n.endsWith('.zip')
  );
}

function isTextNameOrMime(mime?: string, name?: string): boolean {
  const m = (mime || '').toLowerCase();
  const n = (name || '').toLowerCase();
  return m.startsWith('text/') || /\.(txt|md|csv|json|rtf)$/.test(n);
}

/**
 * Deterministic Arabic legal document classifier that runs locally in the browser
 * when Express / Gemini AI backend is unavailable (Firebase Spark static mode).
 */
export function classifyCaseDocumentLocally(params: {
  text: string;
  title?: string;
  fileName?: string;
}): CaseDocumentAiAnalysis {
  const combined = `${params.title || ''}\n${params.fileName || ''}\n${params.text || ''}`;
  const lower = combined.toLowerCase();

  let category: string = CASE_DOCUMENT_CATEGORIES[9];
  let reason = 'تصنيف تلقائي محلي استناداً إلى دلالات النص واسم الملف.';

  if (/(مذكرة\s*(?:رد|دفاع|جوابية|ختامية|تعقيب)|رد\s+على\s+(?:الدعوى|الاستئناف)|حافظة\s+مستندات|دفوع)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[1]; // 'مذكرة دفاع / جوابية'
    reason = 'يتضمن المستند صياغة دفاعية أو مذكرة رد قضائية.';
  } else if (/(صحيفة\s+دعوى|عريضة\s+(?:دعوى|استئناف|طعن)|لائحة\s+(?:دعوى|اتهام|استئناف))/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[0]; // 'صحيفة دعوى / لائحة'
    reason = 'وردت مصطلحات إجرائية دالة على عريضة أو صحيفة دعوى.';
  } else if (/(حكم\s+(?:قضائي|ابتدائي|استئنافي|نهائي)|منطوق\s+الحكم|قرار\s+محكمة|حيثيات\s+الحكم|أمر\s+على\s+عريضة)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[3]; // 'حكم أو قرار قضائي'
    reason = 'يشير النص إلى منطوق أو قرار صادر عن محكمة.';
  } else if (/(وكالة\s+شرعية|توكيل\s+رسمي|عقد\s+وكالة|الموكل|الوكيل|قلم\s+التوثيق)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[5]; // 'وكالة شرعية / تفويض'
    reason = 'وردت دلالات صريحة على توكيل أو تفويض شرعي.';
  } else if (/(بصيرة|صك\s+ملكية|وثيقة\s+ملكية|حجة\s+استحكام|أرض\s+حدودها)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[4]; // 'سند ملكية / بصيرة'
    reason = 'يتضمن المستند بيانات ملكية عقارية أو بصيرة شرعية.';
  } else if (/(إنذار|إخطار\s+(?:رسمي|قانوني)|إعلان\s+قضائي|إشعار\s+عدلي)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[8]; // 'إنذار / إخطار رسمي'
    reason = 'يتضمن النص إخطاراً أو إنذاراً قانونياً رسمياً.';
  } else if (/(محضر\s+(?:جلسة|معاينة|تحقيق|ضبط|استدلال)|تقرير\s+(?:خبرة|خبير))/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[6]; // 'محضر جلسة / معاينة'
    reason = 'يشير المستند إلى محضر جلسة أو معاينة أو تقرير فني.';
  } else if (/(شيك|سند\s+(?:قبض|صرف|لأمر)|إيصال|فاتورة|حوالة\s+بنكية|كشف\s+حساب)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[7]; // 'مستند مالي / شيك / فاتورة'
    reason = 'يحتوي المستند على بيانات مالية أو شيكات أو إيصالات قبض.';
  } else if (/(عقد\s+|اتفاقية|الطرف\s+الأول|الطرف\s+الثاني|البند\s+الأول)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[2]; // 'عقد واتفاقية'
    reason = 'يتضمن المستند بنوداً والتزامات تعاقدية بين أطراف.';
  } else if (/(المدعي|المدعى\s+عليه|دعوى\s+موضوعها)/.test(combined)) {
    category = CASE_DOCUMENT_CATEGORIES[0]; // 'صحيفة دعوى / لائحة'
    reason = 'وردت إشارة إجرائية إلى أطراف خصومة قضائية.';
  } else if (lower.endsWith('.txt')) {
    category = CASE_DOCUMENT_CATEGORIES[9];
  }

  const normalizedCategory = normalizeCaseDocumentCategory(category);
  const dates = Array.from(
    new Set(combined.match(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g) || [])
  ).slice(0, 6);
  const amounts = Array.from(
    new Set(combined.match(/\b\d[\d,.]{2,}\s*(?:ريال|YER|SAR|USD|\$|دولار)\b/gi) || [])
  ).slice(0, 6);
  const references = Array.from(
    new Set(combined.match(/(?:المادة\s*\(?\d+\)?|رقم\s*[:#]?\s*\d+(?:\/\d+)?)/g) || [])
  ).slice(0, 6);

  const firstMeaningfulLine =
    (params.text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length >= 4 && l.length <= 120) ||
    params.title ||
    params.fileName ||
    normalizedCategory;

  const summarySource = (params.text || '').replace(/\s+/g, ' ').trim();
  const summary = summarySource
    ? summarySource.slice(0, 220) + (summarySource.length > 220 ? '...' : '')
    : `${normalizedCategory} — ${(params.fileName || params.title || '').trim()}`;

  return {
    category: normalizedCategory,
    suggestedTitle: firstMeaningfulLine.slice(0, 140),
    summary,
    reason,
    keyEntities: {
      parties: [],
      dates,
      amounts,
      references,
    },
  };
}

export async function extractCaseDocumentInBrowser(params: {
  fileBase64: string;
  fileMimeType?: string;
  fileName: string;
  autoClassify?: boolean;
}): Promise<{
  extractedText: string;
  detectedKind: 'docx' | 'zip' | 'pdf' | 'image' | 'text';
  filesProcessed: string[];
  classification?: CaseDocumentAiAnalysis;
  classificationError?: string;
  usedLocalSparkFallback: boolean;
}> {
  const fileName = (params.fileName || 'document').slice(0, 250);
  const bytes = base64ToUint8ArrayClient(params.fileBase64);
  if (bytes.byteLength === 0) {
    throw new Error('الملف المرفق فارغ أو تالف.');
  }

  let extractedText = '';
  let detectedKind: 'docx' | 'zip' | 'pdf' | 'image' | 'text' = 'text';
  let filesProcessed: string[] = [fileName];

  if (isDocxNameOrMime(params.fileMimeType, fileName)) {
    const text = await extractDocxTextInBrowser(bytes);
    extractedText = text || `[ملف Word: ${fileName} — لم يُعثر على نص قابل للاستخراج]`;
    detectedKind = 'docx';
  } else if (isZipNameOrMime(params.fileMimeType, fileName)) {
    const zip = await JSZip.loadAsync(bytes);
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
      throw new Error('الأرشيف المضغوط (ZIP) فارغ أو لا يحتوي على ملفات مدعومة.');
    }

    const sections: string[] = [];
    const processed: string[] = [];
    let totalChars = 0;
    const decoder = new TextDecoder('utf-8');

    for (const entryPath of entryNames.slice(0, MAX_ARCHIVE_FILES)) {
      if (totalChars >= MAX_TOTAL_OUTPUT_CHARS) break;
      const entry = zip.files[entryPath];
      const innerBytes = await entry.async('uint8array');
      const shortName = entryPath.split('/').pop() || entryPath;
      let innerText = '';

      if (isDocxNameOrMime(undefined, shortName)) {
        innerText = await extractDocxTextInBrowser(innerBytes);
      } else if (isTextNameOrMime(undefined, shortName)) {
        innerText = decoder.decode(innerBytes).trim();
      } else {
        continue;
      }

      processed.push(entryPath);
      if (innerText) {
        const block = `=== ملف داخل الأرشيف: ${entryPath} ===\n${innerText}`;
        const clipped = block.slice(0, MAX_TOTAL_OUTPUT_CHARS - totalChars);
        sections.push(clipped);
        totalChars += clipped.length;
      }
    }

    extractedText =
      sections.join('\n\n') ||
      `[أرشيف ZIP: ${fileName} — يحتوي على ${entryNames.length} ملفاً دون نصوص Word/TXT قابلة للقراءة محلياً]`;
    detectedKind = 'zip';
    filesProcessed = processed.length > 0 ? processed : [fileName];
  } else if (isTextNameOrMime(params.fileMimeType, fileName)) {
    const decoder = new TextDecoder('utf-8');
    extractedText = decoder.decode(bytes).trim().slice(0, MAX_TOTAL_OUTPUT_CHARS);
    detectedKind = 'text';
  } else if (
    (params.fileMimeType || '').toLowerCase() === 'application/pdf' ||
    fileName.toLowerCase().endsWith('.pdf')
  ) {
    detectedKind = 'pdf';
    extractedText = `[ملف PDF: ${fileName} — تم إرفاقه وحفظه بنجاح. يتطلب استخراج النص الضوئي (OCR) تفعيل الخادم الذكي، ويمكنك إضافة ملخص يدوي في خانة النص المستخرج.]`;
  } else if (
    (params.fileMimeType || '').toLowerCase().startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName)
  ) {
    detectedKind = 'image';
    extractedText = `[صورة مرفقة: ${fileName} — تم إرفاقها وحفظها بنجاح. قراءة النص من الصور (OCR) تتطلب الخادم الذكي، ويمكنك إضافة وصف للمستند.]`;
  } else if (
    (params.fileMimeType || '').toLowerCase() === 'application/msword' ||
    fileName.toLowerCase().endsWith('.doc')
  ) {
    detectedKind = 'docx';
    extractedText = `[ملف Word بصيغة قديمة (.doc): ${fileName} — تم إرفاق الملف الأصلي بنجاح ويمكن تحميله من ملف القضية]`;
  } else {
    throw new Error('صيغة الملف غير مدعومة. الصيغ المدعومة: Word (.docx/.doc), ZIP, PDF, صور, TXT.');
  }

  return {
    extractedText,
    detectedKind,
    filesProcessed,
    ...(params.autoClassify
      ? { classification: classifyCaseDocumentLocally({ text: extractedText, fileName }) }
      : {}),
    usedLocalSparkFallback: true,
  };
}
