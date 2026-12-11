import type { CaseDocumentAttachmentType } from '../types/legal.ts';

export const MAX_SUPPLEMENT_RAW_BYTES = 6 * 1024 * 1024; // 6 MB raw binary ceiling (~19 chunks)
export const BASE64_CHUNK_CHARS = 420_000;
export const MAX_DOCUMENT_CHUNKS = 24;

export const ATTACHMENT_TYPE_LABELS_AR: Record<CaseDocumentAttachmentType, string> = {
  word: 'مستند Word',
  pdf: 'ملف PDF',
  image: 'صورة مرفقة',
  archive: 'أرشيف مضغوط',
  text: 'ملف نصي',
};

export function detectAttachmentType(
  fileName: string,
  mimeType?: string
): CaseDocumentAttachmentType {
  const lower = (fileName || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (
    mime.includes('wordprocessingml') ||
    mime === 'application/msword' ||
    /\.(docx?|rtf)$/.test(lower)
  ) {
    return 'word';
  }
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return 'pdf';
  }
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) {
    return 'image';
  }
  if (mime.includes('zip') || lower.endsWith('.zip')) {
    return 'archive';
  }
  return 'text';
}

export function inferAttachmentMimeType(fileName: string, providedMime?: string): string {
  const clean = (providedMime || '').trim();
  if (clean && clean !== 'application/octet-stream') return clean;

  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
  return 'application/octet-stream';
}

export function formatFileSizeAr(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} بايت`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} ك.ب`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} م.ب`;
}

export function stripDataUrlHeader(input: string): string {
  const idx = input.indexOf(',');
  return idx >= 0 ? input.slice(idx + 1) : input;
}

export function splitBase64IntoChunks(
  base64Input: string,
  chunkSize = BASE64_CHUNK_CHARS
): string[] {
  const clean = stripDataUrlHeader(base64Input).replace(/\s+/g, '');
  if (!clean) return [];
  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += chunkSize) {
    chunks.push(clean.slice(i, i + chunkSize));
  }
  if (chunks.length > MAX_DOCUMENT_CHUNKS) {
    throw new Error('حجم الملف المرفق يتجاوز الحد الأقصى للتخزين السحابي الآمن (حوالي 6 ميجابايت).');
  }
  return chunks;
}

export function joinBase64Chunks(chunks: Array<{ index: number; data: string }>): string {
  return [...chunks]
    .sort((a, b) => a.index - b.index)
    .map((c) => c.data)
    .join('');
}

export function base64ToUint8Array(base64Input: string): Uint8Array {
  const clean = stripDataUrlHeader(base64Input).trim();
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

export function base64ToBlob(base64Input: string, mimeType: string): Blob {
  const bytes = base64ToUint8Array(base64Input);
  return new Blob([bytes.buffer as ArrayBuffer], {
    type: mimeType || 'application/octet-stream',
  });
}

export async function readFileAsBase64(file: File): Promise<{
  base64: string;
  mimeType: string;
  sizeBytes: number;
}> {
  if (file.size > MAX_SUPPLEMENT_RAW_BYTES * 2) {
    throw new Error('حجم الملف يتجاوز 12 ميجابايت. يرجى ضغط الملف أو تقسيمه.');
  }
  const mimeType = inferAttachmentMimeType(file.name, file.type);

  // Compress large camera/scanned images (> 1.4 MB) smoothly in browser while keeping crisp legibility
  if (
    typeof document !== 'undefined' &&
    mimeType.startsWith('image/') &&
    mimeType !== 'image/gif' &&
    file.size > 1_400_000
  ) {
    try {
      const compressed = await compressImageInBrowser(file);
      if (compressed && compressed.sizeBytes < file.size) {
        return compressed;
      }
    } catch {
      // Fallback to original file bytes if canvas compression fails
    }
  }

  if (file.size > MAX_SUPPLEMENT_RAW_BYTES) {
    throw new Error(
      `حجم الملف (${formatFileSizeAr(file.size)}) يتجاوز الحد الأقصى للحفظ الكامل داخل ملف القضية (6 م.ب).`
    );
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return {
    base64: btoa(binary),
    mimeType,
    sizeBytes: file.size,
  };
}

async function compressImageInBrowser(file: File): Promise<{
  base64: string;
  mimeType: string;
  sizeBytes: number;
} | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة'));
      el.src = objectUrl;
    });

    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const b64 = stripDataUrlHeader(dataUrl);
    const approxBytes = Math.round((b64.length * 3) / 4);
    if (approxBytes > MAX_SUPPLEMENT_RAW_BYTES) return null;
    return {
      base64: b64,
      mimeType: 'image/jpeg',
      sizeBytes: approxBytes,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
