import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import type {
  LegalArticle,
  LegislationType,
  LegalSearchResult,
  SearchMatchSource,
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

export interface EligibleArticleCandidate {
  law: YemeniLegislation;
  article: LegalArticle;
  baseResult: LegalSearchResult;
}

export function resolveLegislationLastUpdatedDate(law: YemeniLegislation): string {
  return law.lastUpdatedDate || law.versionDate || law.publishedDate || String(law.year);
}

export function filterEligibleArticles(
  options: Pick<
    LegalSearchOptions,
    'articleNumber' | 'lawName' | 'legislationType' | 'year' | 'verificationStatus' | 'customLaws'
  >
): EligibleArticleCandidate[] {
  const {
    articleNumber = '',
    lawName = '',
    legislationType = 'all',
    year = 'all',
    verificationStatus = 'all',
    customLaws = [],
  } = options;

  const corpus: YemeniLegislation[] = [...YEMENI_LEGISLATION_LIBRARY, ...customLaws];
  const normLawName = normalizeArabic(lawName);
  const cleanArticle = articleNumber.trim().replace(/[^\d]/g, '');
  const candidates: EligibleArticleCandidate[] = [];

  for (const law of corpus) {
    if (legislationType !== 'all' && law.legislationType !== legislationType) continue;
    if (year !== 'all' && law.year !== year) continue;
    if (verificationStatus !== 'all' && law.verificationStatus !== verificationStatus) continue;

    const normTitle = normalizeArabic(law.title);
    const normLawNum = normalizeArabic(law.lawNumber);
    if (normLawName && !normTitle.includes(normLawName) && !normLawNum.includes(normLawName)) {
      continue;
    }

    const lastUpdatedDate = resolveLegislationLastUpdatedDate(law);

    for (const art of law.articles) {
      if (cleanArticle && art.articleNumber !== cleanArticle) {
        continue;
      }

      candidates.push({
        law,
        article: art,
        baseResult: {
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
          lastUpdatedDate,
          amendmentsNote: law.amendmentsNote,
          articleNumber: art.articleNumber,
          chapter: art.chapter,
          text: art.text,
          score: 0,
        },
      });
    }
  }

  return candidates;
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

  const candidates = filterEligibleArticles({
    articleNumber,
    lawName,
    legislationType,
    year,
    verificationStatus,
    customLaws,
  });

  const results: LegalSearchResult[] = [];

  for (const { law, article: art, baseResult } of candidates) {
    const normTitle = normalizeArabic(law.title);
    const normLawNum = normalizeArabic(law.lawNumber);
    const normText = normalizeArabic(art.text);
    const normChapter = normalizeArabic(art.chapter ?? '');
    let score = 0;
    let usedSynonym = false;

    if (cleanArticle && art.articleNumber === cleanArticle) {
      score += 100;
    }

    if (normLawName && (normTitle.includes(normLawName) || normLawNum.includes(normLawName))) {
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
            usedSynonym = true;
          }
        }
      }
    } else {
      score += 1;
    }

    if (score > 0) {
      let matchSource: SearchMatchSource = 'literal';
      if (cleanArticle && art.articleNumber === cleanArticle) {
        matchSource = 'article';
      } else if (mode === 'semantic' && usedSynonym) {
        matchSource = 'semantic';
      } else if (mode === 'hybrid' && usedSynonym) {
        matchSource = 'hybrid';
      }

      results.push({
        ...baseResult,
        score,
        literalScore: score,
        matchSource,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Computes cosine similarity in [-1, 1] between two numeric embedding vectors.
 */
export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA.length || !vecB.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom || !Number.isFinite(denom)) return 0;
  return dot / denom;
}

export interface SemanticCandidateMatch {
  result: LegalSearchResult;
  similarity: number;
}

/**
 * Merges literal / article search hits with semantic RAG embedding matches using
 * Reciprocal Rank Fusion (RRF) + weighted score fusion, keeping exact article matches pinned.
 */
export function mergeHybridSearchResults(params: {
  literalResults: LegalSearchResult[];
  semanticMatches: SemanticCandidateMatch[];
  mode: 'hybrid' | 'literal' | 'semantic' | 'article';
  hasArticleFilter?: boolean;
  semanticMinSimilarity?: number;
  limit?: number;
}): LegalSearchResult[] {
  const {
    literalResults,
    semanticMatches,
    mode,
    hasArticleFilter = false,
    semanticMinSimilarity = 0.42,
    limit = 30,
  } = params;

  if (mode === 'literal' || mode === 'article') {
    return literalResults.slice(0, limit);
  }

  const RRF_K = 60;
  const sortedSemantic = [...semanticMatches]
    .filter((m) => m.similarity >= semanticMinSimilarity)
    .sort((a, b) => b.similarity - a.similarity);

  interface EntryAcc {
    result: LegalSearchResult;
    literalRank: number | null;
    semanticRank: number | null;
    literalScore: number;
    semanticSimilarity: number;
  }

  const map = new Map<string, EntryAcc>();
  const makeKey = (r: LegalSearchResult) => `${r.lawId}::${r.articleNumber}`;

  literalResults.forEach((res, idx) => {
    const key = makeKey(res);
    map.set(key, {
      result: res,
      literalRank: idx + 1,
      semanticRank: null,
      literalScore: res.literalScore ?? res.score,
      semanticSimilarity: 0,
    });
  });

  sortedSemantic.forEach((match, idx) => {
    const key = makeKey(match.result);
    const existing = map.get(key);
    if (existing) {
      existing.semanticRank = idx + 1;
      existing.semanticSimilarity = Math.max(existing.semanticSimilarity, match.similarity);
    } else if (mode === 'hybrid' || mode === 'semantic') {
      map.set(key, {
        result: match.result,
        literalRank: null,
        semanticRank: idx + 1,
        literalScore: 0,
        semanticSimilarity: match.similarity,
      });
    }
  });

  const maxLiteral = literalResults.reduce(
    (max, r) => Math.max(max, r.literalScore ?? r.score),
    1
  );

  const fused: LegalSearchResult[] = [];
  for (const item of map.values()) {
    const rrfLiteral = item.literalRank ? 1 / (RRF_K + item.literalRank) : 0;
    const rrfSemantic = item.semanticRank ? 1 / (RRF_K + item.semanticRank) : 0;

    const normLit = item.literalScore > 0 ? Math.min(item.literalScore / maxLiteral, 1) : 0;
    const normSem = Math.max(0, Math.min(item.semanticSimilarity, 1));

    let compositeScore = 0;
    if (mode === 'semantic') {
      compositeScore = Math.round((normSem * 75 + rrfSemantic * RRF_K * 25) * 10) / 10;
    } else {
      // Hybrid weighting: RRF rank agreement + normalized literal & semantic scores
      const rrfBonus = (rrfLiteral + rrfSemantic) * RRF_K * 25;
      const articlePinBoost = hasArticleFilter && item.literalRank !== null ? 40 : 0;
      compositeScore =
        Math.round((normLit * 35 + normSem * 40 + rrfBonus + articlePinBoost) * 10) / 10;
    }

    let matchSource: SearchMatchSource = 'literal';
    if (hasArticleFilter && item.literalRank !== null) {
      matchSource = 'article';
    } else if (item.literalRank !== null && item.semanticRank !== null) {
      matchSource = 'hybrid';
    } else if (item.semanticRank !== null) {
      matchSource = 'semantic';
    } else {
      matchSource = 'literal';
    }

    fused.push({
      ...item.result,
      score: compositeScore,
      literalScore: item.literalScore > 0 ? item.literalScore : undefined,
      semanticScore:
        item.semanticSimilarity > 0
          ? Math.round(item.semanticSimilarity * 100)
          : undefined,
      matchSource,
    });
  }

  return fused.sort((a, b) => b.score - a.score).slice(0, limit);
}
