import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import type {
  LegislationType,
  LegalSearchResult,
  YemeniLegislation,
} from '../types/legal.ts';

/**
 * Normalizes Arabic text for accurate literal & hybrid legal search:
 * - strips diacritics (tashkeel) and tatweel
 * - unifies Alef forms (أ إ آ -> ا), Teh Marbuta (ة -> ه), Alef Maksura (ى -> ي)
 */
export function normalizeArabic(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const LEGAL_SYNONYMS: Record<string, string[]> = {
  استئناف: ['طعن', 'ميعاد', 'حكم', 'ابتدائية', 'محكمة'],
  عقد: ['ايجاب', 'قبول', 'متعاقدين', 'التزام', 'تعويض'],
  حبس: ['قبض', 'تلبس', 'نيابة', 'تحقيق', 'حجز'],
  تعويض: ['ضرر', 'مسؤولية', 'تقصيرية', 'تعسفي', 'فعل'],
  فصل: ['عمل', 'تعسفي', 'عامل', 'صاحب عمل'],
  تحكيم: ['بطلان', 'اتفاق', 'محكم', 'مكتوب'],
  دعوى: ['عريضة', 'قيد', 'مدعي', 'اختصاص', 'دفوع'],
  نفقة: ['زوجة', 'اولاد', 'حضانة', 'منفق'],
};

export interface LegalSearchOptions {
  query: string;
  articleNumber?: string;
  lawName?: string;
  legislationType?: LegislationType | 'all';
  year?: number | 'all';
  verificationStatus?: 'verified' | 'needs_review' | 'all';
  mode?: 'hybrid' | 'literal' | 'semantic' | 'article';
  customLaws?: YemeniLegislation[];
  limit?: number;
}

export function searchLegalLibrary(options: LegalSearchOptions): LegalSearchResult[] {
  const {
    query = '',
    articleNumber = '',
    lawName = '',
    legislationType = 'all',
    year = 'all',
    verificationStatus = 'all',
    mode = 'hybrid',
    customLaws = [],
    limit = 20,
  } = options;

  const corpus: YemeniLegislation[] = [...YEMENI_LEGISLATION_LIBRARY, ...customLaws];
  const normQuery = normalizeArabic(query);
  const normLawName = normalizeArabic(lawName);
  const cleanArticle = articleNumber.trim().replace(/[^\d]/g, '');

  const baseTokens = normQuery ? normQuery.split(' ').filter((t) => t.length > 1) : [];
  const expandedTokens = new Set<string>(baseTokens);
  if (mode === 'hybrid' || mode === 'semantic') {
    for (const token of baseTokens) {
      for (const [key, syns] of Object.entries(LEGAL_SYNONYMS)) {
        if (normalizeArabic(key) === token || syns.some((s) => normalizeArabic(s) === token)) {
          expandedTokens.add(normalizeArabic(key));
          syns.forEach((s) => expandedTokens.add(normalizeArabic(s)));
        }
      }
    }
  }

  const results: LegalSearchResult[] = [];

  for (const law of corpus) {
    if (legislationType !== 'all' && law.legislationType !== legislationType) continue;
    if (year !== 'all' && law.year !== year) continue;
    if (verificationStatus !== 'all' && law.verificationStatus !== verificationStatus) continue;

    const normTitle = normalizeArabic(law.title);
    const normLawNum = normalizeArabic(law.lawNumber);
    if (normLawName && !normTitle.includes(normLawName) && !normLawNum.includes(normLawName)) {
      continue;
    }

    for (const art of law.articles) {
      if (cleanArticle && art.articleNumber !== cleanArticle) {
        continue;
      }

      const normText = normalizeArabic(art.text);
      const normChapter = normalizeArabic(art.chapter ?? '');
      let score = 0;

      if (cleanArticle && art.articleNumber === cleanArticle) {
        score += 100;
      }

      if (normLawName && normTitle.includes(normLawName)) {
        score += 25;
      }

      if (normQuery) {
        if (normText.includes(normQuery)) {
          score += 60;
        }
        if (normTitle.includes(normQuery)) {
          score += 30;
        }
        if (normChapter.includes(normQuery)) {
          score += 20;
        }

        for (const token of baseTokens) {
          if (normText.includes(token)) score += 14;
          if (normTitle.includes(token)) score += 10;
          if (normChapter.includes(token)) score += 8;
        }

        if (mode === 'hybrid' || mode === 'semantic') {
          for (const syn of expandedTokens) {
            if (!baseTokens.includes(syn) && normText.includes(syn)) {
              score += 5;
            }
          }
        }
      } else {
        // Browsing/filtering without text query
        score += 1;
      }

      if (score > 0) {
        results.push({
          lawId: law.id,
          lawTitle: law.title,
          lawNumber: law.lawNumber,
          year: law.year,
          legislationType: law.legislationType,
          source: law.source,
          publishedDate: law.publishedDate,
          effectiveDate: law.effectiveDate,
          verificationStatus: law.verificationStatus,
          versionDate: law.versionDate,
          amendmentsNote: law.amendmentsNote,
          articleNumber: art.articleNumber,
          chapter: art.chapter,
          text: art.text,
          score,
        });
      }
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
