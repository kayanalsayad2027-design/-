import { SUPREME_COURT_PRECEDENTS } from '../data/judicialPrecedents.ts';
import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import {
  CASE_STATUS_LABELS_AR,
  FEE_AGREEMENT_STATUS_LABELS_AR,
  POA_TYPE_LABELS_AR,
  type CaseHearing,
  type ClientRecord,
  type FeeAgreement,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type PowerOfAttorney,
  type YemeniLegislation,
} from '../types/legal.ts';

export type GlobalSearchCategory =
  | 'all'
  | 'case'
  | 'client'
  | 'draft'
  | 'poa'
  | 'fee'
  | 'schedule'
  | 'law'
  | 'precedent';

export const GLOBAL_SEARCH_CATEGORY_LABELS: Record<GlobalSearchCategory, string> = {
  all: 'الكل',
  case: 'القضايا',
  client: 'الموكلون',
  draft: 'المسودات والمذكرات',
  poa: 'الوكالات الشرعية',
  fee: 'الأتعاب والفواتير',
  schedule: 'الجلسات والمواعيد',
  law: 'التشريعات والقوانين',
  precedent: 'السوابق القضائية',
};

export interface GlobalSearchItem {
  id: string;
  category: Exclude<GlobalSearchCategory, 'all'>;
  title: string;
  subtitle: string;
  badge?: string;
  targetTab:
    | 'cases'
    | 'clients'
    | 'editor'
    | 'poa_registry'
    | 'fee_management'
    | 'calendar'
    | 'library'
    | 'precedents';
  caseId?: string;
  draftId?: string;
  score: number;
}

export function normalizeArabicText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ـ/g, '')
    .trim();
}

function matchScore(queryNorm: string, ...fields: Array<string | undefined>): number {
  if (!queryNorm) return 1;
  const combined = normalizeArabicText(fields.filter(Boolean).join(' '));
  if (!combined) return 0;
  if (combined.includes(queryNorm)) {
    const first = normalizeArabicText(fields[0] || '');
    return first.startsWith(queryNorm) ? 10 : first.includes(queryNorm) ? 7 : 4;
  }
  const tokens = queryNorm.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tok) => combined.includes(tok))) {
    return 3;
  }
  return 0;
}

export function runGlobalSearch(params: {
  query: string;
  category?: GlobalSearchCategory;
  cases: LegalCase[];
  clients: ClientRecord[];
  drafts: LegalDraft[];
  poas: PowerOfAttorney[];
  feeAgreements: FeeAgreement[];
  appointments: LegalAppointment[];
  hearings: CaseHearing[];
  customLaws: YemeniLegislation[];
  limit?: number;
}): GlobalSearchItem[] {
  const queryNorm = normalizeArabicText(params.query);
  const category = params.category || 'all';
  const results: GlobalSearchItem[] = [];

  const allow = (cat: Exclude<GlobalSearchCategory, 'all'>) =>
    category === 'all' || category === cat;

  if (allow('case')) {
    for (const c of params.cases) {
      const score = matchScore(
        queryNorm,
        c.caseNumber,
        c.title,
        c.clientName,
        c.court,
        c.caseType,
        c.leadLawyerName
      );
      if (score > 0) {
        results.push({
          id: `case_${c.id}`,
          category: 'case',
          title: `${c.caseNumber} — ${c.title}`,
          subtitle: `${c.clientName} · ${c.court}`,
          badge: CASE_STATUS_LABELS_AR[c.status] || c.status,
          targetTab: 'cases',
          caseId: c.id,
          score: score + 2,
        });
      }
    }
  }

  if (allow('client')) {
    for (const cl of params.clients) {
      const score = matchScore(queryNorm, cl.fullName, cl.clientNumber, cl.phone, cl.email);
      if (score > 0) {
        results.push({
          id: `client_${cl.id}`,
          category: 'client',
          title: cl.fullName,
          subtitle: `رقم الملف: ${cl.clientNumber}${cl.phone ? ` · ${cl.phone}` : ''}`,
          badge: cl.clientType === 'organization' ? 'شركة / جهة' : 'فرد',
          targetTab: 'clients',
          score: score + 1,
        });
      }
    }
  }

  if (allow('draft')) {
    for (const d of params.drafts) {
      const score = matchScore(queryNorm, d.title, d.docType, d.content.slice(0, 600));
      if (score > 0) {
        results.push({
          id: `draft_${d.id}`,
          category: 'draft',
          title: d.title,
          subtitle: `${d.docType} · الإصدار ${d.version}`,
          badge: d.status === 'approved' ? 'معتمدة' : 'مسودة',
          targetTab: 'editor',
          draftId: d.id,
          score,
        });
      }
    }
  }

  if (allow('poa')) {
    for (const poa of params.poas) {
      const score = matchScore(
        queryNorm,
        poa.poaNumber,
        poa.clientName,
        poa.attorneyNames,
        poa.issuingAuthority
      );
      if (score > 0) {
        results.push({
          id: `poa_${poa.id}`,
          category: 'poa',
          title: `وكالة #${poa.poaNumber} — ${poa.clientName}`,
          subtitle: `${POA_TYPE_LABELS_AR[poa.poaType]} · ${poa.issuingAuthority}`,
          badge: poa.status === 'active' ? 'سارية' : 'ملغاة',
          targetTab: 'poa_registry',
          score,
        });
      }
    }
  }

  if (allow('fee')) {
    for (const ag of params.feeAgreements) {
      const score = matchScore(
        queryNorm,
        ag.agreementNumber,
        ag.clientName,
        ag.title,
        ag.caseNumber
      );
      if (score > 0) {
        results.push({
          id: `fee_${ag.id}`,
          category: 'fee',
          title: `${ag.agreementNumber} — ${ag.clientName}`,
          subtitle: `${ag.title} (${ag.totalAmount} ${ag.currency})`,
          badge: FEE_AGREEMENT_STATUS_LABELS_AR[ag.status],
          targetTab: 'fee_management',
          score,
        });
      }
    }
  }

  if (allow('schedule')) {
    for (const ap of params.appointments) {
      const score = matchScore(queryNorm, ap.title, ap.date, ap.location, ap.caseNumber, ap.clientName);
      if (score > 0) {
        results.push({
          id: `appt_${ap.id}`,
          category: 'schedule',
          title: ap.title,
          subtitle: `${ap.date}${ap.location ? ` · ${ap.location}` : ''}`,
          badge: 'موعد',
          targetTab: 'calendar',
          score,
        });
      }
    }
    for (const h of params.hearings) {
      const score = matchScore(queryNorm, h.hearingDate, h.court, h.notes, h.nextAction);
      if (score > 0) {
        results.push({
          id: `hearing_${h.id}`,
          category: 'schedule',
          title: `جلسة ${h.hearingDate}`,
          subtitle: [h.court, h.notes].filter(Boolean).join(' · ') || 'جلسة محكمة',
          badge: 'جلسة',
          targetTab: 'cases',
          caseId: h.caseId,
          score,
        });
      }
    }
  }

  if (allow('law')) {
    const allLaws = [...YEMENI_LEGISLATION_LIBRARY, ...params.customLaws];
    for (const law of allLaws) {
      const lawScore = matchScore(queryNorm, law.title, law.lawNumber, String(law.year));
      if (lawScore > 0) {
        results.push({
          id: `law_${law.id}`,
          category: 'law',
          title: law.title,
          subtitle: `${law.lawNumber || ''} · سنة ${law.year}م`,
          badge: 'تشريع يمني',
          targetTab: 'library',
          score: lawScore - 1,
        });
      }
      if (queryNorm.length >= 2) {
        for (const art of law.articles.slice(0, 40)) {
          const artScore = matchScore(queryNorm, art.text, art.articleNumber);
          if (artScore > 0) {
            results.push({
              id: `art_${law.id}_${art.articleNumber}`,
              category: 'law',
              title: `${law.title} — المادة (${art.articleNumber})`,
              subtitle: art.text.slice(0, 110) + (art.text.length > 110 ? '...' : ''),
              badge: 'نص مادة',
              targetTab: 'library',
              score: artScore - 1,
            });
          }
        }
      }
    }
  }

  if (allow('precedent')) {
    for (const p of SUPREME_COURT_PRECEDENTS) {
      const score = matchScore(
        queryNorm,
        p.principleTitle,
        p.decisionNumber,
        p.circuit,
        p.principleSummary,
        p.tags.join(' ')
      );
      if (score > 0) {
        results.push({
          id: `prec_${p.id}`,
          category: 'precedent',
          title: `${p.decisionNumber} (${p.year}) — ${p.principleTitle}`,
          subtitle: `${p.circuit} · ${p.principleSummary.slice(0, 90)}...`,
          badge: 'سابقة قضائية',
          targetTab: 'precedents',
          score: score - 1,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, params.limit ?? 30);
}
