import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import { searchLegalLibrary } from './searchEngine.ts';
import type {
  HybridSearchResponse,
  LegislationType,
  YemeniLegislation,
} from '../types/legal.ts';

/**
 * Runs 100% browser-side hybrid (semantic Arabic + literal + article) legislative search
 * when the Express/Gemini backend is not running (e.g., Firebase Hosting Spark free plan).
 */
export function runClientHybridLegalSearch(params: {
  query?: string;
  articleNumber?: string;
  lawName?: string;
  legislationType?: LegislationType | 'all';
  year?: number | 'all';
  verificationStatus?: 'verified' | 'needs_review' | 'all';
  mode?: 'hybrid' | 'literal' | 'semantic' | 'article';
  customLaws?: YemeniLegislation[];
  limit?: number;
  includeRagSummary?: boolean;
}): HybridSearchResponse {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const mode = params.mode || 'hybrid';
  const customLaws = params.customLaws || [];

  const results = searchLegalLibrary({
    query: params.query || '',
    articleNumber: params.articleNumber,
    lawName: params.lawName,
    legislationType: params.legislationType,
    year: params.year,
    verificationStatus: params.verificationStatus,
    mode,
    customLaws,
    limit: params.limit || 25,
  });

  const allLaws = [...YEMENI_LEGISLATION_LIBRARY, ...customLaws];
  const totalIndexedArticles = allLaws.reduce((sum, law) => sum + law.articles.length, 0);
  const latencyMs = Math.max(
    1,
    Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
  );

  let ragAnswer: HybridSearchResponse['ragAnswer'] = null;
  if (params.includeRagSummary) {
    const topCitations = results.slice(0, 5);
    const detailedLines =
      topCitations.length > 0
        ? topCitations
            .map(
              (r, idx) =>
                `${idx + 1}. ${r.lawTitle} رقم (${r.lawNumber}) لسنة ${r.year}م — المادة (${r.articleNumber}):\n${r.text}`
            )
            .join('\n\n')
        : 'لم يُعثر على مواد مطابقة في المكتبة التشريعية المحلية. جرّب تعديل الكلمات المفتاحية أو رقم المادة.';

    ragAnswer = {
      summary:
        topCitations.length > 0
          ? `تم استرجاع (${results.length}) مادة قانونية يمنية مطابقة عبر محرك البحث التشريعي المحلي (وضع Firebase Spark المجاني).`
          : 'لم يتم العثور على نتائج مطابقة في النصوص التشريعية المتاحة.',
      detailedResult: detailedLines,
      citedArticles: topCitations.map(
        (r) => `${r.lawTitle} رقم (${r.lawNumber}) لسنة ${r.year}م — المادة (${r.articleNumber})`
      ),
      warnings: [
        'تم إعداد هذه الخلاصة من محرك البحث التشريعي المحلي المعتمد (Spark) دون اتصال بخادم الذكاء الاصطناعي الخارجي.',
      ],
    };
  }

  return {
    results,
    total: results.length,
    ragAnswer,
    searchMeta: {
      mode,
      embeddingModel: 'local-arabic-bm25-spark',
      ragModel: params.includeRagSummary ? 'local-grounded-summary' : undefined,
      semanticUsed: mode === 'hybrid' || mode === 'semantic',
      totalIndexedArticles,
      latencyMs,
    },
  };
}
