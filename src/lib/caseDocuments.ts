import type { CaseDocument, CaseDocumentAttachmentType } from '../types/legal.ts';
import { detectAttachmentType } from './caseAttachments.ts';

export const CASE_DOCUMENT_CATEGORIES = [
  'صحيفة دعوى / لائحة',
  'مذكرة دفاع / جوابية',
  'عقد واتفاقية',
  'حكم أو قرار قضائي',
  'سند ملكية / بصيرة',
  'وكالة شرعية / تفويض',
  'محضر جلسة / معاينة',
  'مستند مالي / شيك / فاتورة',
  'إنذار / إخطار رسمي',
  'مراسلات ومستندات أخرى',
] as const;

export type CaseDocumentCategory = (typeof CASE_DOCUMENT_CATEGORIES)[number];

export interface CaseDocumentKeyEntities {
  parties: string[];
  dates: string[];
  amounts: string[];
  references: string[];
}

export interface CaseDocumentAiAnalysis {
  category: string;
  suggestedTitle: string;
  summary: string;
  reason: string;
  keyEntities: CaseDocumentKeyEntities;
}

const GENERIC_CATEGORY_TOKENS = new Set([
  '',
  'مستند',
  'عقد / مستند',
  'أخرى',
  'عام',
  'ملف',
  'غير مصنف',
]);

export function isGenericDocumentCategory(category?: string): boolean {
  const normalized = (category || '').trim();
  return GENERIC_CATEGORY_TOKENS.has(normalized);
}

export function normalizeCaseDocumentCategory(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'مراسلات ومستندات أخرى';

  const exact = CASE_DOCUMENT_CATEGORIES.find((cat) => cat === trimmed);
  if (exact) return exact;

  const lower = trimmed.toLowerCase();
  if (lower.includes('صحيفة') || lower.includes('دعوى') || lower.includes('لائحة')) {
    return 'صحيفة دعوى / لائحة';
  }
  if (lower.includes('مذكرة') || lower.includes('جواب') || lower.includes('دفاع') || lower.includes('تعقيب')) {
    return 'مذكرة دفاع / جوابية';
  }
  if (lower.includes('عقد') || lower.includes('اتفاق')) {
    return 'عقد واتفاقية';
  }
  if (lower.includes('حكم') || lower.includes('قرار') || lower.includes('أمر')) {
    return 'حكم أو قرار قضائي';
  }
  if (lower.includes('ملكية') || lower.includes('بصيرة') || lower.includes('صك') || lower.includes('عقار')) {
    return 'سند ملكية / بصيرة';
  }
  if (lower.includes('وكالة') || lower.includes('تفويض') || lower.includes('توكيل')) {
    return 'وكالة شرعية / تفويض';
  }
  if (lower.includes('محضر') || lower.includes('معاينة') || lower.includes('جلسة')) {
    return 'محضر جلسة / معاينة';
  }
  if (
    lower.includes('مالي') ||
    lower.includes('شيك') ||
    lower.includes('فاتورة') ||
    lower.includes('سند قبض') ||
    lower.includes('إيصال') ||
    lower.includes('حوالة')
  ) {
    return 'مستند مالي / شيك / فاتورة';
  }
  if (lower.includes('إنذار') || lower.includes('إخطار') || lower.includes('إعلان')) {
    return 'إنذار / إخطار رسمي';
  }

  return trimmed.slice(0, 80);
}

export function countDocumentWords(text?: string): number {
  const clean = (text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

export interface CaseDocumentStats {
  totalCount: number;
  extractedCount: number;
  storedSupplementsCount: number;
  categoriesCount: number;
  unclassifiedCount: number;
  categoryCounts: Array<{ category: string; count: number }>;
  attachmentTypeCounts: Record<CaseDocumentAttachmentType, number>;
}

export function computeCaseDocumentStats(documents: CaseDocument[]): CaseDocumentStats {
  const countsMap = new Map<string, number>();
  let extractedCount = 0;
  let storedSupplementsCount = 0;
  let unclassifiedCount = 0;
  const attachmentTypeCounts: Record<CaseDocumentAttachmentType, number> = {
    word: 0,
    pdf: 0,
    image: 0,
    archive: 0,
    text: 0,
  };

  for (const doc of documents) {
    if (doc.extractedText && doc.extractedText.trim().length > 0) {
      extractedCount += 1;
    }
    if (doc.hasStoredFile) {
      storedSupplementsCount += 1;
    }
    const attType = doc.attachmentType ?? detectAttachmentType(doc.fileName, doc.mimeType);
    attachmentTypeCounts[attType] = (attachmentTypeCounts[attType] || 0) + 1;

    const cat = (doc.category || '').trim() || 'غير مصنف';
    if (isGenericDocumentCategory(cat)) {
      unclassifiedCount += 1;
    }
    countsMap.set(cat, (countsMap.get(cat) || 0) + 1);
  }

  const categoryCounts = Array.from(countsMap.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'ar'));

  return {
    totalCount: documents.length,
    extractedCount,
    storedSupplementsCount,
    categoriesCount: countsMap.size,
    unclassifiedCount,
    categoryCounts,
    attachmentTypeCounts,
  };
}

export function filterCaseDocuments(
  documents: CaseDocument[],
  params: {
    searchQuery?: string;
    categoryFilter?: string;
    attachmentTypeFilter?: 'all' | CaseDocumentAttachmentType;
  }
): CaseDocument[] {
  const q = (params.searchQuery || '').trim().toLowerCase();
  const cat = (params.categoryFilter || 'all').trim();
  const attFilter = params.attachmentTypeFilter || 'all';

  return documents.filter((d) => {
    const docCat = (d.category || '').trim() || 'غير مصنف';
    if (cat !== 'all' && docCat !== cat) {
      return false;
    }
    if (attFilter !== 'all') {
      const docType = d.attachmentType ?? detectAttachmentType(d.fileName, d.mimeType);
      if (docType !== attFilter) {
        return false;
      }
    }
    if (!q) return true;
    return (
      d.title.toLowerCase().includes(q) ||
      docCat.toLowerCase().includes(q) ||
      d.fileName.toLowerCase().includes(q) ||
      (d.uploadedByName || '').toLowerCase().includes(q) ||
      (d.extractedText || '').toLowerCase().includes(q)
    );
  });
}
