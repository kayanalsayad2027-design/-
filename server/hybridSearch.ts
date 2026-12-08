import { createHash } from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import {
  cosineSimilarity,
  filterEligibleArticles,
  mergeHybridSearchResults,
  searchLegalLibrary,
  type EligibleArticleCandidate,
  type SemanticCandidateMatch,
} from '../src/lib/searchEngine.ts';
import type {
  HybridSearchResponse,
  LegislationType,
  LegalSearchResult,
  YemeniLegislation,
} from '../src/types/legal.ts';

const EMBEDDING_MODEL = 'gemini-embedding-2';
const RAG_SYNTHESIS_MODEL = 'gemini-4-hydrogen';
const MAX_CACHE_ENTRIES = 1500;

const articleEmbeddingCache = new Map<string, number[]>();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح Gemini API غير مضبوط على الخادم لتشغيل البحث الدلالي (RAG).');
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

function buildArticleCacheKey(candidate: EligibleArticleCandidate): string {
  const digest = createHash('sha1')
    .update(
      `${candidate.law.title}|${candidate.article.chapter || ''}|${candidate.article.text}`
    )
    .digest('hex')
    .slice(0, 12);
  const updated = candidate.baseResult.lastUpdatedDate;
  return `${candidate.law.id}::${candidate.article.articleNumber}::${updated}::${digest}`;
}

function formatArticleForEmbedding(candidate: EligibleArticleCandidate): string {
  const { law, article } = candidate;
  return [
    `${law.title} (رقم ${law.lawNumber} لسنة ${law.year})`,
    article.chapter ? `الباب/الفصل: ${article.chapter}` : '',
    `المادة (${article.articleNumber}): ${article.text}`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function ensureCandidateEmbeddings(
  ai: GoogleGenAI,
  candidates: EligibleArticleCandidate[]
): Promise<Map<string, number[]>> {
  const resultMap = new Map<string, number[]>();
  const uncached: Array<{ key: string; text: string }> = [];

  for (const candidate of candidates) {
    const key = buildArticleCacheKey(candidate);
    const cached = articleEmbeddingCache.get(key);
    if (cached) {
      resultMap.set(key, cached);
    } else {
      uncached.push({ key, text: formatArticleForEmbedding(candidate) });
    }
  }

  if (uncached.length > 0) {
    const BATCH_SIZE = 20;
    for (let i = 0; i < uncached.length; i += BATCH_SIZE) {
      const batch = uncached.slice(i, i + BATCH_SIZE);
      const embedRes = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: batch.map((item) => item.text),
      });
      const embeddings = embedRes.embeddings ?? [];
      batch.forEach((item, idx) => {
        const vector = embeddings[idx]?.values;
        if (Array.isArray(vector) && vector.length > 0) {
          if (articleEmbeddingCache.size >= MAX_CACHE_ENTRIES) {
            const firstKey = articleEmbeddingCache.keys().next().value;
            if (firstKey) articleEmbeddingCache.delete(firstKey);
          }
          articleEmbeddingCache.set(item.key, vector);
          resultMap.set(item.key, vector);
        }
      });
    }
  }

  return resultMap;
}

export interface HybridLegalSearchParams {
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
}

export async function runHybridLegalSearch(
  params: HybridLegalSearchParams
): Promise<HybridSearchResponse> {
  const startedAt = Date.now();
  const {
    query = '',
    articleNumber = '',
    lawName = '',
    legislationType = 'all',
    year = 'all',
    verificationStatus = 'all',
    mode = 'hybrid',
    customLaws = [],
    limit = 30,
    includeRagSummary = false,
  } = params;

  const trimmedQuery = query.trim();
  const cleanArticle = articleNumber.trim().replace(/[^\d]/g, '');

  const candidates = filterEligibleArticles({
    articleNumber,
    lawName,
    legislationType,
    year,
    verificationStatus,
    customLaws,
  });

  const literalResults = searchLegalLibrary({
    query: trimmedQuery,
    articleNumber,
    lawName,
    legislationType,
    year,
    verificationStatus,
    mode,
    customLaws,
    limit: Math.max(limit, 30),
  });

  const shouldUseSemantic =
    trimmedQuery.length > 0 &&
    (mode === 'hybrid' || mode === 'semantic') &&
    candidates.length > 0;

  let finalResults: LegalSearchResult[] = literalResults.slice(0, limit);
  let semanticUsed = false;

  if (shouldUseSemantic) {
    const ai = getGeminiClient();
    const [vectorMap, queryEmbedRes] = await Promise.all([
      ensureCandidateEmbeddings(ai, candidates),
      ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: [trimmedQuery],
      }),
    ]);

    const queryVector = queryEmbedRes.embeddings?.[0]?.values;
    if (!Array.isArray(queryVector) || queryVector.length === 0) {
      throw new Error('تعذر توليد المتجه الدلالي لاستعلام البحث عبر محرك RAG.');
    }

    const semanticMatches: SemanticCandidateMatch[] = [];
    for (const candidate of candidates) {
      const key = buildArticleCacheKey(candidate);
      const artVector = vectorMap.get(key);
      if (artVector) {
        const similarity = cosineSimilarity(queryVector, artVector);
        semanticMatches.push({
          result: candidate.baseResult,
          similarity,
        });
      }
    }

    finalResults = mergeHybridSearchResults({
      literalResults,
      semanticMatches,
      mode,
      hasArticleFilter: Boolean(cleanArticle),
      semanticMinSimilarity: mode === 'semantic' ? 0.35 : 0.42,
      limit,
    });
    semanticUsed = true;
  }

  let ragAnswer: HybridSearchResponse['ragAnswer'] = null;

  if (includeRagSummary && trimmedQuery.length > 0) {
    const ai = getGeminiClient();
    const topCitations = finalResults.slice(0, 8);
    const ragContextBlock =
      topCitations.length > 0
        ? topCitations
            .map(
              (c, idx) =>
                `[مرجع ${idx + 1}] ${c.lawTitle} (رقم ${c.lawNumber} لسنة ${c.year}) — المادة (${c.articleNumber}) — آخر تحديث: ${c.lastUpdatedDate} — الحالة: ${
                  c.verificationStatus === 'verified' ? 'نص موثق' : 'يتطلب مطابقة الجريدة الرسمية'
                } — المصدر: ${c.source}\nالنص: "${c.text}"`
            )
            .join('\n\n')
        : 'لم تتوفر مواد قانونية مطابقة في المكتبة الموثقة الحالية لهذا الاستعلام.';

    const response = await ai.models.generateContent({
      model: RAG_SYNTHESIS_MODEL,
      contents: `استعلام المحامي:
${trimmedQuery}
${cleanArticle ? `\nرقم المادة المحدد: ${cleanArticle}` : ''}
${lawName.trim() ? `\nالقانون المحدد: ${lawName.trim()}` : ''}

[النصوص القانونية المسترجعة عبر محرك البحث الهجين RAG]:
${ragContextBlock}`,
      config: {
        systemInstruction: `أنت مستشار البحث القانوني الموثق في التشريعات اليمنية.
التزم حصرياً بالنصوص القانونية الواردة في [النصوص القانونية المسترجعة عبر محرك البحث الهجين RAG].
يُمنع منعاً باتاً اختراع أي رقم مادة أو اسم قانون غير موجود في السياق المسترجع.
أشر إلى تاريخ آخر تحديث للنصوص ذات الصلة عند اللزوم، وإذا كانت النصوص لا تغطي السؤال صرّح بذلك بوضوح في warnings والملخص.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'ملخص تنفيذي موجز وموثق بالنتائج المسترجعة.',
            },
            detailedResult: {
              type: Type.STRING,
              description: 'شرح قانوني منظم مستند فقط إلى المواد المسترجعة.',
            },
            citedArticles: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'قائمة المواد المستند إليها مع اسم القانون وتاريخ آخر تحديث.',
            },
            warnings: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'تنبيهات التحقق أو نقص النصوص في المكتبة الحالية.',
            },
          },
          required: ['summary', 'detailedResult', 'citedArticles', 'warnings'],
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    try {
      const parsed = JSON.parse(rawText) as {
        summary?: string;
        detailedResult?: string;
        citedArticles?: unknown[];
        warnings?: unknown[];
      };
      const warningsList = Array.isArray(parsed.warnings)
        ? parsed.warnings.map(String)
        : [];
      if (topCitations.length === 0) {
        warningsList.unshift(
          'تنبيه مرجعي: لم تتوفر مادة قانونية مطابقة في المكتبة الموثقة الحالية؛ يرجى مراجعة النصوص الرسمية وإضافتها للمكتبة.'
        );
      }
      ragAnswer = {
        summary: String(parsed.summary ?? ''),
        detailedResult: String(parsed.detailedResult ?? parsed.summary ?? ''),
        citedArticles: Array.isArray(parsed.citedArticles)
          ? parsed.citedArticles.map(String)
          : [],
        warnings: warningsList,
      };
    } catch {
      ragAnswer = {
        summary: rawText.slice(0, 300),
        detailedResult: rawText,
        citedArticles: [],
        warnings: ['تم إرجاع ملخص نصي مباشر من محرك RAG.'],
      };
    }
  }

  return {
    results: finalResults,
    total: finalResults.length,
    ragAnswer,
    searchMeta: {
      mode,
      embeddingModel: EMBEDDING_MODEL,
      ...(includeRagSummary ? { ragModel: RAG_SYNTHESIS_MODEL } : {}),
      semanticUsed,
      totalIndexedArticles: candidates.length,
      latencyMs: Date.now() - startedAt,
    },
  };
}
