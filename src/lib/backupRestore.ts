import type {
  AgentId,
  AgentTrainingEntry,
  AgentTrainingSourceType,
  AppointmentType,
  CaseStatus,
  ClientRecord,
  CustomClause,
  CustomClauseCategory,
  FeeAgreement,
  FeePayment,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  PowerOfAttorney,
  PowerOfAttorneyAuthority,
  YemeniLegislation,
} from '../types/legal.ts';
import type { FirmBackupPayload } from './encryptedBackup.ts';

export interface NormalizedBackupCollections {
  clients: Record<string, unknown>[];
  cases: Record<string, unknown>[];
  drafts: Record<string, unknown>[];
  appointments: Record<string, unknown>[];
  customLaws: Record<string, unknown>[];
  customClauses: Record<string, unknown>[];
  agentTrainings: Record<string, unknown>[];
  powersOfAttorney: Record<string, unknown>[];
  feeAgreements: Record<string, unknown>[];
  feePayments: Record<string, unknown>[];
}

function asRecordArray(val: unknown): Record<string, unknown>[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
}

function str(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val.trim() : fallback;
}

export function normalizeBackupData(payload: FirmBackupPayload): NormalizedBackupCollections {
  const d = payload.data || {};
  return {
    clients: asRecordArray(d.clients),
    cases: asRecordArray(d.cases),
    drafts: asRecordArray(d.drafts),
    appointments: asRecordArray(d.appointments),
    customLaws: asRecordArray(d.customLaws),
    customClauses: asRecordArray(d.customClauses),
    agentTrainings: asRecordArray(d.agentTrainings),
    powersOfAttorney: asRecordArray(d.powersOfAttorney),
    feeAgreements: asRecordArray(d.feeAgreements),
    feePayments: asRecordArray(d.feePayments),
  };
}

export function serializeCustomLawArticlesText(raw: Record<string, unknown>): string {
  const direct = str(raw.articlesText);
  if (direct.length >= 5) {
    return direct.slice(0, 50000);
  }
  const articles = Array.isArray(raw.articles) ? raw.articles : [];
  const joined = articles
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return '';
      const rec = entry as Record<string, unknown>;
      const num = str(rec.articleNumber, String(idx + 1));
      const text = str(rec.text);
      return text ? `مادة (${num}): ${text}` : '';
    })
    .filter(Boolean)
    .join('\n');
  if (joined.length >= 5) {
    return joined.slice(0, 50000);
  }
  const titleFallback = str(raw.title, 'نص قانوني مضاف للمكتب');
  return `مادة (1): ${titleFallback}`.slice(0, 50000);
}

export function buildClientRestoreInput(
  raw: Record<string, unknown>,
  existingClientIds: Set<string>,
  currentUserUid: string
): {
  originalId: string;
  isExisting: boolean;
  payload: Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const isExisting = Boolean(originalId && existingClientIds.has(originalId));
  const clientType = raw.clientType === 'organization' ? 'organization' : 'individual';
  const status = raw.status === 'archived' ? 'archived' : 'active';
  const fullName = str(raw.fullName, 'موكل مستعاد').slice(0, 200);
  const safeName = fullName.length >= 2 ? fullName : 'موكل مستعاد';
  const clientNumber = str(raw.clientNumber, `CL-${Date.now().toString().slice(-5)}`).slice(0, 60);

  return {
    originalId,
    isExisting,
    payload: {
      ...(isExisting ? { id: originalId } : {}),
      clientNumber,
      fullName: safeName,
      clientType,
      phone: str(raw.phone).slice(0, 50),
      email: str(raw.email).slice(0, 200),
      address: str(raw.address).slice(0, 300),
      notes: str(raw.notes).slice(0, 4000),
      status,
      createdByUid: currentUserUid,
    },
  };
}

const VALID_CASE_STATUSES: CaseStatus[] = [
  'active',
  'pleading',
  'adjourned',
  'judgment_pending',
  'closed',
  'archived',
];

export function buildCaseRestoreInput(
  raw: Record<string, unknown>,
  existingCaseMap: Map<string, LegalCase>,
  clientIdMap: Map<string, string>,
  existingClientIds: Set<string>,
  currentUserUid: string,
  fallbackLawyerName: string
): {
  originalId: string;
  isExisting: boolean;
  skipReason?: 'archived' | 'missing_client';
  payload?: Omit<LegalCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const existing = originalId ? existingCaseMap.get(originalId) : undefined;
  if (existing?.status === 'archived') {
    return { originalId, isExisting: true, skipReason: 'archived' };
  }

  const rawClientId = str(raw.clientId);
  const mappedClientId = clientIdMap.get(rawClientId) || (existingClientIds.has(rawClientId) ? rawClientId : '');
  if (!mappedClientId) {
    return { originalId, isExisting: Boolean(existing), skipReason: 'missing_client' };
  }

  const rawStatus = str(raw.status) as CaseStatus;
  const status: CaseStatus = VALID_CASE_STATUSES.includes(rawStatus) ? rawStatus : 'active';
  const title = str(raw.title, 'قضية مستعادة').slice(0, 250);
  const caseType = str(raw.caseType, 'مدني').slice(0, 80);
  const court = str(raw.court, 'المحكمة المختصة').slice(0, 150);
  const registrationDate = str(raw.registrationDate, new Date().toISOString().slice(0, 10)).slice(0, 40);

  return {
    originalId,
    isExisting: Boolean(existing),
    payload: {
      ...(existing ? { id: existing.id } : {}),
      caseNumber: str(raw.caseNumber, `C-${Date.now().toString().slice(-5)}`).slice(0, 80),
      title: title.length >= 2 ? title : 'قضية مستعادة',
      caseType: caseType.length >= 2 ? caseType : 'مدني',
      court: court.length >= 2 ? court : 'المحكمة المختصة',
      circuit: str(raw.circuit).slice(0, 150),
      judgeName: str(raw.judgeName).slice(0, 150),
      parties: Array.isArray(raw.parties)
        ? raw.parties.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 10)
        : [],
      tags: Array.isArray(raw.tags)
        ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 10)
        : [],
      clientId: mappedClientId,
      clientName: str(raw.clientName, 'موكل المكتب').slice(0, 200),
      leadLawyerUid: str(raw.leadLawyerUid, currentUserUid).slice(0, 128),
      leadLawyerName: str(raw.leadLawyerName, fallbackLawyerName).slice(0, 150),
      followUpMode: raw.followUpMode === 'trainee' ? 'trainee' : 'lawyer',
      followUpByUid: str(raw.followUpByUid).slice(0, 128),
      followUpByName: str(raw.followUpByName).slice(0, 150),
      requiredLawyerAction: str(raw.requiredLawyerAction).slice(0, 500),
      nextHearingDate: str(raw.nextHearingDate).slice(0, 40),
      registrationDate: registrationDate.length >= 4 ? registrationDate : new Date().toISOString().slice(0, 10),
      status,
      factsSummary: str(raw.factsSummary).slice(0, 20000),
      createdByUid: currentUserUid,
    },
  };
}

export function buildDraftRestoreInput(
  raw: Record<string, unknown>,
  existingDraftMap: Map<string, LegalDraft>,
  clientIdMap: Map<string, string>,
  caseIdMap: Map<string, string>,
  currentUserUid: string
): {
  isExisting: boolean;
  skipReason?: 'approved';
  payload?: {
    id?: string;
    caseId?: string;
    clientId?: string;
    docType: string;
    title: string;
    content: string;
    citations?: string[];
    version: number;
    changeId?: string;
    createdByUid: string;
  };
} {
  const originalId = str(raw.id);
  const existing = originalId ? existingDraftMap.get(originalId) : undefined;
  if (existing?.status === 'approved') {
    return { isExisting: true, skipReason: 'approved' };
  }

  const rawCaseId = str(raw.caseId);
  const rawClientId = str(raw.clientId);
  const resolvedCaseId = rawCaseId ? caseIdMap.get(rawCaseId) || rawCaseId : undefined;
  const resolvedClientId = rawClientId ? clientIdMap.get(rawClientId) || rawClientId : undefined;
  const title = str(raw.title, 'مسودة مستعادة').slice(0, 250);
  const docType = str(raw.docType, 'مذكرة قانونية').slice(0, 80);

  return {
    isExisting: Boolean(existing),
    payload: {
      ...(existing ? { id: existing.id } : {}),
      ...(resolvedCaseId ? { caseId: resolvedCaseId.slice(0, 128) } : {}),
      ...(resolvedClientId ? { clientId: resolvedClientId.slice(0, 128) } : {}),
      docType: docType.length >= 2 ? docType : 'مذكرة قانونية',
      title: title.length >= 2 ? title : 'مسودة مستعادة',
      content: str(raw.content).slice(0, 60000),
      citations: Array.isArray(raw.citations)
        ? raw.citations.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 20)
        : [],
      version: existing ? Math.max(1, Number(existing.version) || 1) : 1,
      createdByUid: currentUserUid,
    },
  };
}

const VALID_APPOINTMENT_TYPES: AppointmentType[] = ['hearing', 'deadline', 'meeting', 'filing', 'diary_note'];

export function buildAppointmentRestoreInput(
  raw: Record<string, unknown>,
  existingIds: Set<string>,
  clientIdMap: Map<string, string>,
  caseIdMap: Map<string, string>,
  currentUserUid: string,
  fallbackAssigneeName: string
): {
  isExisting: boolean;
  payload: Omit<LegalAppointment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const isExisting = Boolean(originalId && existingIds.has(originalId));
  const rawType = str(raw.appointmentType) as AppointmentType;
  const appointmentType: AppointmentType = VALID_APPOINTMENT_TYPES.includes(rawType) ? rawType : 'diary_note';
  const rawStatus = str(raw.status);
  const status: LegalAppointment['status'] =
    rawStatus === 'completed' || rawStatus === 'cancelled' ? rawStatus : 'scheduled';

  const rawCaseId = str(raw.caseId);
  const rawClientId = str(raw.clientId);
  const resolvedCaseId = rawCaseId ? caseIdMap.get(rawCaseId) || rawCaseId : undefined;
  const resolvedClientId = rawClientId ? clientIdMap.get(rawClientId) || rawClientId : undefined;
  const title = str(raw.title, 'موعد قانوني مستعاد').slice(0, 250);
  const reminderNum = Number(raw.reminderMinutes);
  const reminderMinutes = Number.isFinite(reminderNum)
    ? Math.max(0, Math.min(43200, Math.round(reminderNum)))
    : 60;

  return {
    isExisting,
    payload: {
      ...(isExisting ? { id: originalId } : {}),
      title: title.length >= 2 ? title : 'موعد قانوني مستعاد',
      appointmentType,
      date: str(raw.date, new Date().toISOString().slice(0, 10)).slice(0, 40),
      ...(str(raw.startTime) ? { startTime: str(raw.startTime).slice(0, 20) } : {}),
      ...(str(raw.endTime) ? { endTime: str(raw.endTime).slice(0, 20) } : {}),
      ...(str(raw.location) ? { location: str(raw.location).slice(0, 250) } : {}),
      ...(str(raw.notes) ? { notes: str(raw.notes).slice(0, 4000) } : {}),
      ...(str(raw.legalBasis) ? { legalBasis: str(raw.legalBasis).slice(0, 250) } : {}),
      ...(resolvedCaseId ? { caseId: resolvedCaseId.slice(0, 128) } : {}),
      ...(str(raw.caseNumber) ? { caseNumber: str(raw.caseNumber).slice(0, 80) } : {}),
      ...(str(raw.caseTitle) ? { caseTitle: str(raw.caseTitle).slice(0, 250) } : {}),
      ...(resolvedClientId ? { clientId: resolvedClientId.slice(0, 128) } : {}),
      ...(str(raw.clientName) ? { clientName: str(raw.clientName).slice(0, 200) } : {}),
      assignedToUid: str(raw.assignedToUid, currentUserUid).slice(0, 128),
      assignedToName: str(raw.assignedToName, fallbackAssigneeName).slice(0, 150),
      isPersonal: Boolean(raw.isPersonal),
      reminderMinutes,
      status,
      ...(str(raw.googleCalendarEventId) ? { googleCalendarEventId: str(raw.googleCalendarEventId).slice(0, 200) } : {}),
      createdByUid: currentUserUid,
    },
  };
}

const VALID_CLAUSE_CATEGORIES: CustomClauseCategory[] = [
  'preamble',
  'formal_defense',
  'legal_basis',
  'requests',
  'contract_clause',
  'general',
];

export function buildCustomClauseRestoreInput(
  raw: Record<string, unknown>,
  existingIds: Set<string>,
  currentUserUid: string,
  fallbackAuthorName: string
): {
  isExisting: boolean;
  payload: Omit<CustomClause, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const isExisting = Boolean(originalId && existingIds.has(originalId));
  const rawCat = str(raw.category) as CustomClauseCategory;
  const category: CustomClauseCategory = VALID_CLAUSE_CATEGORIES.includes(rawCat) ? rawCat : 'general';
  const title = str(raw.title, 'بند قانوني مستعاد').slice(0, 200);
  const content = str(raw.content, 'نص البند القانوني').slice(0, 15000);

  return {
    isExisting,
    payload: {
      ...(isExisting ? { id: originalId } : {}),
      title: title.length >= 2 ? title : 'بند قانوني مستعاد',
      category,
      content: content.length >= 2 ? content : 'نص البند القانوني',
      createdByUid: currentUserUid,
      createdByName: str(raw.createdByName, fallbackAuthorName).slice(0, 150),
    },
  };
}

const VALID_TRAINING_TARGETS: Array<AgentId | 'all'> = [
  'all',
  'orchestrator',
  'research',
  'drafting',
  'case_analysis',
  'defense_strategy',
  'contract_review',
  'ocr',
  'legal_review',
  'deadline',
  'petition_evaluator',
];

const VALID_TRAINING_SOURCES: AgentTrainingSourceType[] = ['prompt', 'image', 'pdf', 'docx', 'audio'];

export function buildAgentTrainingRestoreInput(
  raw: Record<string, unknown>,
  existingIds: Set<string>,
  currentUserUid: string,
  fallbackAuthorName: string
): {
  isExisting: boolean;
  payload: Omit<AgentTrainingEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const isExisting = Boolean(originalId && existingIds.has(originalId));
  const rawTarget = str(raw.targetAgentId) as AgentId | 'all';
  const targetAgentId: AgentId | 'all' = VALID_TRAINING_TARGETS.includes(rawTarget) ? rawTarget : 'all';
  const rawSource = str(raw.sourceType) as AgentTrainingSourceType;
  const sourceType: AgentTrainingSourceType = VALID_TRAINING_SOURCES.includes(rawSource) ? rawSource : 'prompt';

  const title = str(raw.title, 'توجيه تدريبي مستعاد').slice(0, 200);
  const promptInstruction = str(raw.promptInstruction).slice(0, 8000);
  const extractedKnowledge = str(raw.extractedKnowledge).slice(0, 30000);

  return {
    isExisting,
    payload: {
      ...(isExisting ? { id: originalId } : {}),
      targetAgentId,
      title: title.length >= 2 ? title : 'توجيه تدريبي مستعاد',
      sourceType,
      ...(str(raw.fileName) ? { fileName: str(raw.fileName).slice(0, 250) } : {}),
      ...(str(raw.mimeType) ? { mimeType: str(raw.mimeType).slice(0, 150) } : {}),
      promptInstruction: promptInstruction || (extractedKnowledge ? '' : title),
      extractedKnowledge,
      isActive: raw.isActive !== false,
      createdByUid: currentUserUid,
      createdByName: str(raw.createdByName, fallbackAuthorName).slice(0, 150),
    },
  };
}

const VALID_LEGISLATION_TYPES: YemeniLegislation['legislationType'][] = [
  'constitution',
  'law',
  'regulation',
  'decree',
  'judicial_principle',
  'amendment',
];

export function buildCustomLawRestoreInput(
  raw: Record<string, unknown>,
  existingLaws: YemeniLegislation[],
  currentUserUid: string
): {
  skipReason?: 'duplicate';
  payload?: {
    title: string;
    lawNumber?: string;
    year: number;
    legislationType: YemeniLegislation['legislationType'];
    source: string;
    publishedDate?: string;
    effectiveDate?: string;
    verificationStatus: 'verified' | 'needs_review';
    articlesText: string;
    createdByUid: string;
  };
} {
  const originalId = str(raw.id);
  const title = str(raw.title, 'تشريع مخصص').slice(0, 250);
  const rawYear = Number(raw.year);
  const year = Number.isFinite(rawYear) ? Math.max(1960, Math.min(2100, Math.round(rawYear))) : new Date().getFullYear();

  const isDuplicate = existingLaws.some(
    (law) => (originalId && law.id === originalId) || (law.title.trim() === title && law.year === year)
  );
  if (isDuplicate) {
    return { skipReason: 'duplicate' };
  }

  const rawLegType = str(raw.legislationType) as YemeniLegislation['legislationType'];
  const legislationType = VALID_LEGISLATION_TYPES.includes(rawLegType) ? rawLegType : 'law';
  const source = str(raw.source, 'نسخة احتياطية للمكتب').slice(0, 250);
  const verificationStatus = raw.verificationStatus === 'needs_review' ? 'needs_review' : 'verified';

  return {
    payload: {
      title: title.length >= 2 ? title : 'تشريع مخصص',
      ...(str(raw.lawNumber) ? { lawNumber: str(raw.lawNumber).slice(0, 80) } : {}),
      year,
      legislationType,
      source: source.length >= 2 ? source : 'مكتبة المكتب',
      ...(str(raw.publishedDate) ? { publishedDate: str(raw.publishedDate).slice(0, 40) } : {}),
      ...(str(raw.effectiveDate) ? { effectiveDate: str(raw.effectiveDate).slice(0, 40) } : {}),
      verificationStatus,
      articlesText: serializeCustomLawArticlesText(raw),
      createdByUid: currentUserUid,
    },
  };
}

export function buildPowerOfAttorneyRestoreInput(
  raw: Record<string, unknown>,
  existingIds: Set<string>,
  clientIdMap: Map<string, string>,
  caseIdMap: Map<string, string>,
  currentUserUid: string,
  fallbackAuthorName: string
): {
  isExisting: boolean;
  payload: Omit<PowerOfAttorney, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const isExisting = Boolean(originalId && existingIds.has(originalId));
  const rawClientId = str(raw.clientId);
  const resolvedClientId = (clientIdMap.get(rawClientId) || rawClientId || 'unknown_client').slice(0, 128);
  const rawCaseId = str(raw.caseId);
  const resolvedCaseId = rawCaseId ? (caseIdMap.get(rawCaseId) || rawCaseId).slice(0, 128) : undefined;
  const poaType: PowerOfAttorney['poaType'] =
    raw.poaType === 'general' || raw.poaType === 'corporate' ? raw.poaType : 'special';
  const status: PowerOfAttorney['status'] = raw.status === 'revoked' ? 'revoked' : 'active';
  const attorneyNames = str(raw.attorneyNames, fallbackAuthorName).slice(0, 400);
  const issuingAuthority = str(raw.issuingAuthority, 'قلم التوثيق المختص').slice(0, 250);

  const validAuthorities: PowerOfAttorneyAuthority[] = [
    'litigation',
    'settlement',
    'admission',
    'collection',
    'waiver',
    'appeal',
    'cassation',
    'arbitration',
    'delegation',
  ];

  return {
    isExisting,
    payload: {
      ...(isExisting ? { id: originalId } : {}),
      poaNumber: str(raw.poaNumber, `POA-${Date.now().toString().slice(-5)}`).slice(0, 80),
      poaType,
      clientId: resolvedClientId,
      clientName: str(raw.clientName, 'موكل المكتب').slice(0, 200),
      attorneyNames: attorneyNames.length >= 2 ? attorneyNames : 'محامي المكتب',
      issuingAuthority: issuingAuthority.length >= 2 ? issuingAuthority : 'قلم التوثيق المختص',
      issueDate: str(raw.issueDate, new Date().toISOString().slice(0, 10)).slice(0, 40),
      ...(str(raw.expiryDate) ? { expiryDate: str(raw.expiryDate).slice(0, 40) } : {}),
      status,
      authorities: Array.isArray(raw.authorities)
        ? raw.authorities
            .filter((a): a is PowerOfAttorneyAuthority => typeof a === 'string' && validAuthorities.includes(a as PowerOfAttorneyAuthority))
            .slice(0, 12)
        : [],
      ...(resolvedCaseId ? { caseId: resolvedCaseId } : {}),
      ...(str(raw.caseNumber) ? { caseNumber: str(raw.caseNumber).slice(0, 80) } : {}),
      ...(str(raw.notes) ? { notes: str(raw.notes).slice(0, 4000) } : {}),
      createdByUid: currentUserUid,
      createdByName: str(raw.createdByName, fallbackAuthorName).slice(0, 150),
    },
  };
}

export function buildFeeAgreementRestoreInput(
  raw: Record<string, unknown>,
  existingIds: Set<string>,
  clientIdMap: Map<string, string>,
  caseIdMap: Map<string, string>,
  currentUserUid: string,
  fallbackAuthorName: string
): {
  originalId: string;
  isExisting: boolean;
  payload: Omit<FeeAgreement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
} {
  const originalId = str(raw.id);
  const isExisting = Boolean(originalId && existingIds.has(originalId));
  const rawClientId = str(raw.clientId);
  const resolvedClientId = (clientIdMap.get(rawClientId) || rawClientId || 'unknown_client').slice(0, 128);
  const rawCaseId = str(raw.caseId);
  const resolvedCaseId = rawCaseId ? (caseIdMap.get(rawCaseId) || rawCaseId).slice(0, 128) : undefined;
  const agreementType: FeeAgreement['agreementType'] =
    raw.agreementType === 'milestone' || raw.agreementType === 'retainer' || raw.agreementType === 'percentage'
      ? raw.agreementType
      : 'fixed';
  const currency: FeeAgreement['currency'] =
    raw.currency === 'USD' || raw.currency === 'SAR' ? raw.currency : 'YER';
  const status: FeeAgreement['status'] =
    raw.status === 'partially_paid' || raw.status === 'paid' || raw.status === 'cancelled'
      ? raw.status
      : 'active';
  const title = str(raw.title, 'اتفاقية أتعاب مستعادة').slice(0, 250);
  const totalAmount = Math.max(0, Math.min(10_000_000_000, Number(raw.totalAmount) || 0));

  return {
    originalId,
    isExisting,
    payload: {
      ...(isExisting ? { id: originalId } : {}),
      agreementNumber: str(raw.agreementNumber, `FEE-${Date.now().toString().slice(-5)}`).slice(0, 60),
      clientId: resolvedClientId,
      clientName: str(raw.clientName, 'موكل المكتب').slice(0, 200),
      ...(resolvedCaseId ? { caseId: resolvedCaseId } : {}),
      ...(str(raw.caseNumber) ? { caseNumber: str(raw.caseNumber).slice(0, 80) } : {}),
      title: title.length >= 2 ? title : 'اتفاقية أتعاب مستعادة',
      agreementType,
      totalAmount,
      currency,
      status,
      signedDate: str(raw.signedDate, new Date().toISOString().slice(0, 10)).slice(0, 40),
      ...(str(raw.dueDate) ? { dueDate: str(raw.dueDate).slice(0, 40) } : {}),
      ...(str(raw.notes) ? { notes: str(raw.notes).slice(0, 4000) } : {}),
      createdByUid: currentUserUid,
      createdByName: str(raw.createdByName, fallbackAuthorName).slice(0, 150),
    },
  };
}

export function buildFeePaymentRestoreInput(
  raw: Record<string, unknown>,
  existingPayments: FeePayment[],
  agreementIdMap: Map<string, string>,
  clientIdMap: Map<string, string>,
  caseIdMap: Map<string, string>,
  currentUserUid: string,
  fallbackReceiverName: string
): {
  skipReason?: 'duplicate' | 'invalid_amount' | 'missing_agreement';
  payload?: Omit<FeePayment, 'id' | 'createdAt'>;
} {
  const originalId = str(raw.id);
  const receiptNumber = str(raw.receiptNumber, `RC-${Date.now().toString().slice(-5)}`).slice(0, 60);
  const paymentDate = str(raw.paymentDate, new Date().toISOString().slice(0, 10)).slice(0, 40);
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { skipReason: 'invalid_amount' };
  }

  const isDuplicate = existingPayments.some(
    (p) =>
      (originalId && p.id === originalId) ||
      (p.receiptNumber === receiptNumber && p.paymentDate === paymentDate && Math.abs(p.amount - amount) < 0.01)
  );
  if (isDuplicate) {
    return { skipReason: 'duplicate' };
  }

  const rawAgreementId = str(raw.agreementId);
  const resolvedAgreementId = (agreementIdMap.get(rawAgreementId) || rawAgreementId).slice(0, 128);
  if (!resolvedAgreementId) {
    return { skipReason: 'missing_agreement' };
  }

  const rawClientId = str(raw.clientId);
  const resolvedClientId = (clientIdMap.get(rawClientId) || rawClientId || 'unknown_client').slice(0, 128);
  const rawCaseId = str(raw.caseId);
  const resolvedCaseId = rawCaseId ? (caseIdMap.get(rawCaseId) || rawCaseId).slice(0, 128) : undefined;
  const currency: FeePayment['currency'] =
    raw.currency === 'USD' || raw.currency === 'SAR' ? raw.currency : 'YER';
  const paymentMethod: FeePayment['paymentMethod'] =
    raw.paymentMethod === 'bank_transfer' || raw.paymentMethod === 'cheque' || raw.paymentMethod === 'wallet'
      ? raw.paymentMethod
      : 'cash';

  return {
    payload: {
      receiptNumber,
      agreementId: resolvedAgreementId,
      ...(str(raw.agreementTitle) ? { agreementTitle: str(raw.agreementTitle).slice(0, 250) } : {}),
      clientId: resolvedClientId,
      clientName: str(raw.clientName, 'موكل المكتب').slice(0, 200),
      ...(resolvedCaseId ? { caseId: resolvedCaseId } : {}),
      ...(str(raw.caseNumber) ? { caseNumber: str(raw.caseNumber).slice(0, 80) } : {}),
      amount: Math.min(10_000_000_000, amount),
      currency,
      paymentMethod,
      paymentDate,
      receivedByName: str(raw.receivedByName, fallbackReceiverName).slice(0, 150),
      ...(str(raw.notes) ? { notes: str(raw.notes).slice(0, 2000) } : {}),
      createdByUid: currentUserUid,
    },
  };
}
