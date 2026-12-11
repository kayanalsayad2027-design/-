export type FirmRole =
  | 'owner'
  | 'partner'
  | 'lawyer'
  | 'paralegal'
  | 'trainee'
  | 'admin_staff';

export const ROLE_LABELS_AR: Record<FirmRole, string> = {
  owner: 'مالك المكتب',
  partner: 'الشريك',
  lawyer: 'المحامي',
  paralegal: 'المساعد القانوني',
  trainee: 'متدرب قانوني',
  admin_staff: 'الموظف الإداري',
};

export interface RolePermissionSet {
  canManageFirm: boolean;
  canManageMembers: boolean;
  canManageClients: boolean;
  canManageCases: boolean;
  canManageHearingsAndTasks: boolean;
  canCreateDrafts: boolean;
  canApproveDrafts: boolean;
  canRunAiAgents: boolean;
  canViewAuditLogs: boolean;
}

export const ROLE_PERMISSIONS: Record<FirmRole, RolePermissionSet> = {
  owner: {
    canManageFirm: true,
    canManageMembers: true,
    canManageClients: true,
    canManageCases: true,
    canManageHearingsAndTasks: true,
    canCreateDrafts: true,
    canApproveDrafts: true,
    canRunAiAgents: true,
    canViewAuditLogs: true,
  },
  partner: {
    canManageFirm: true,
    canManageMembers: true,
    canManageClients: true,
    canManageCases: true,
    canManageHearingsAndTasks: true,
    canCreateDrafts: true,
    canApproveDrafts: true,
    canRunAiAgents: true,
    canViewAuditLogs: true,
  },
  lawyer: {
    canManageFirm: false,
    canManageMembers: false,
    canManageClients: true,
    canManageCases: true,
    canManageHearingsAndTasks: true,
    canCreateDrafts: true,
    canApproveDrafts: true,
    canRunAiAgents: true,
    canViewAuditLogs: false,
  },
  paralegal: {
    canManageFirm: false,
    canManageMembers: false,
    canManageClients: true,
    canManageCases: true,
    canManageHearingsAndTasks: true,
    canCreateDrafts: true,
    canApproveDrafts: false,
    canRunAiAgents: true,
    canViewAuditLogs: false,
  },
  trainee: {
    canManageFirm: false,
    canManageMembers: false,
    canManageClients: true,
    canManageCases: true,
    canManageHearingsAndTasks: true,
    canCreateDrafts: true,
    canApproveDrafts: false,
    canRunAiAgents: true,
    canViewAuditLogs: false,
  },
  admin_staff: {
    canManageFirm: false,
    canManageMembers: false,
    canManageClients: true,
    canManageCases: false,
    canManageHearingsAndTasks: true,
    canCreateDrafts: false,
    canApproveDrafts: false,
    canRunAiAgents: false,
    canViewAuditLogs: false,
  },
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  activeFirmId?: string;
  mfaEnabled: boolean;
  mfaPinHash?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Firm {
  id: string;
  name: string;
  licenseNumber?: string;
  city: string;
  address?: string;
  phone?: string;
  letterheadSubtitle?: string;
  letterheadFooterNote?: string;
  letterheadStampText?: string;
  letterheadLogoBase64?: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CustomClauseCategory =
  | 'preamble'
  | 'formal_defense'
  | 'legal_basis'
  | 'requests'
  | 'contract_clause'
  | 'general';

export const CUSTOM_CLAUSE_CATEGORY_LABELS_AR: Record<CustomClauseCategory, string> = {
  preamble: 'ديباجة وافتتاحية',
  formal_defense: 'دفع شكلي / موضوعي',
  legal_basis: 'تأصيل وتسبيب شرعي وقانوني',
  requests: 'طلبات ختامية',
  contract_clause: 'بند عقدي / اتفاقية',
  general: 'صياغة عامة',
};

export interface CustomClause {
  id: string;
  title: string;
  category: CustomClauseCategory;
  content: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FirmMember {
  uid: string;
  email: string;
  displayName: string;
  role: FirmRole;
  status: 'active' | 'suspended';
  inviteCode?: string;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface FirmInvite {
  id: string;
  firmId: string;
  firmName: string;
  email: string;
  role: Exclude<FirmRole, 'owner'>;
  inviteCode: string;
  invitedByUid: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt?: unknown;
}

export interface DeviceSession {
  id: string;
  uid: string;
  deviceName: string;
  status: 'active' | 'revoked';
  lastSeenAt?: unknown;
  createdAt?: unknown;
}

export interface ClientRecord {
  id: string;
  clientNumber: string;
  fullName: string;
  clientType: 'individual' | 'organization';
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  status: 'active' | 'archived';
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CaseStatus =
  | 'active'
  | 'pleading'
  | 'adjourned'
  | 'judgment_pending'
  | 'closed'
  | 'archived';

export const CASE_STATUS_LABELS_AR: Record<CaseStatus, string> = {
  active: 'نشطة',
  pleading: 'قيد المرافعة',
  adjourned: 'مؤجلة',
  judgment_pending: 'محجوزة للحكم',
  closed: 'مغلقة',
  archived: 'مؤرشفة',
};

export type CaseFollowUpMode = 'lawyer' | 'trainee';

export const CASE_FOLLOWUP_MODE_LABELS_AR: Record<CaseFollowUpMode, string> = {
  lawyer: 'المحامي نفسه',
  trainee: 'أحد المتدربين لديه',
};

export interface LegalCase {
  id: string;
  caseNumber: string;
  title: string;
  caseType: string;
  court: string;
  circuit?: string;
  judgeName?: string;
  parties?: string[];
  tags?: string[];
  clientId: string;
  clientName: string;
  leadLawyerUid: string;
  leadLawyerName: string;
  followUpMode?: CaseFollowUpMode;
  followUpByUid?: string;
  followUpByName?: string;
  requiredLawyerAction?: string;
  nextHearingDate?: string;
  registrationDate: string;
  status: CaseStatus;
  factsSummary?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CaseHearing {
  id: string;
  caseId: string;
  hearingDate: string;
  court?: string;
  circuit?: string;
  notes?: string;
  nextAction?: string;
  status: 'scheduled' | 'completed' | 'postponed';
  createdByUid: string;
  createdAt?: unknown;
}

export interface CaseTask {
  id: string;
  caseId: string;
  title: string;
  assigneeName?: string;
  dueDate?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'pending' | 'in_progress' | 'completed';
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CaseDocumentAttachmentType = 'word' | 'pdf' | 'image' | 'archive' | 'text';

export interface CaseDocument {
  id: string;
  caseId: string;
  title: string;
  category: string;
  fileName: string;
  mimeType?: string;
  extractedText?: string;
  attachmentType?: CaseDocumentAttachmentType;
  fileSizeBytes?: number;
  hasStoredFile?: boolean;
  chunkCount?: number;
  uploadedByUid: string;
  uploadedByName: string;
  createdAt?: unknown;
}

export interface CaseDocumentChunk {
  id: string;
  docId: string;
  index: number;
  data: string;
  createdByUid: string;
  createdAt?: unknown;
}

export interface TimelineEvent {
  id: string;
  caseId: string;
  eventType: string;
  summary: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export type LegislationType =
  | 'constitution'
  | 'law'
  | 'regulation'
  | 'decree'
  | 'judicial_principle'
  | 'amendment';

export interface LegalArticle {
  articleNumber: string;
  chapter?: string;
  text: string;
}

export interface YemeniLegislation {
  id: string;
  title: string;
  lawNumber: string;
  year: number;
  legislationType: LegislationType;
  source: string;
  publishedDate: string;
  effectiveDate?: string;
  verificationStatus: 'verified' | 'needs_review';
  versionDate: string;
  lastUpdatedDate: string;
  amendmentsNote?: string;
  relatedLaws?: string[];
  articles: LegalArticle[];
  fileName?: string;
  fileMimeType?: string;
  fileBase64?: string;
  fileSize?: number;
}

export type SearchMatchSource = 'hybrid' | 'semantic' | 'literal' | 'article';

export interface LegalSearchResult {
  lawId: string;
  lawTitle: string;
  lawNumber: string;
  year: number;
  legislationType: LegislationType;
  source: string;
  publishedDate: string;
  effectiveDate?: string;
  verificationStatus: 'verified' | 'needs_review';
  versionDate: string;
  lastUpdatedDate: string;
  amendmentsNote?: string;
  articleNumber: string;
  chapter?: string;
  text: string;
  score: number;
  matchSource?: SearchMatchSource;
  literalScore?: number;
  semanticScore?: number;
}

export interface HybridSearchResponse {
  results: LegalSearchResult[];
  total: number;
  ragAnswer?: {
    summary: string;
    detailedResult: string;
    citedArticles: string[];
    warnings: string[];
  } | null;
  searchMeta: {
    mode: 'hybrid' | 'literal' | 'semantic' | 'article';
    embeddingModel: string;
    ragModel?: string;
    semanticUsed: boolean;
    totalIndexedArticles: number;
    latencyMs: number;
  };
}

export type LegalDocType =
  | 'صحيفة دعوى'
  | 'مذكرة جوابية'
  | 'مذكرة دفاع'
  | 'مذكرة استئناف'
  | 'طلب قضائي'
  | 'مذكرة تعقيب'
  | 'إنذار قانوني'
  | 'عقد واتفاقية';

export interface LegalDraft {
  id: string;
  caseId?: string;
  clientId?: string;
  docType: LegalDocType | string;
  title: string;
  content: string;
  citations?: string[];
  status: 'draft' | 'approved';
  version: number;
  changeId?: string;
  approvedByUid?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DraftVersion {
  id: string;
  version: number;
  content: string;
  changeNote?: string;
  savedByUid: string;
  savedByName: string;
  createdAt?: unknown;
}

export type AgentId =
  | 'orchestrator'
  | 'research'
  | 'drafting'
  | 'case_analysis'
  | 'defense_strategy'
  | 'contract_review'
  | 'ocr'
  | 'legal_review'
  | 'deadline'
  | 'petition_evaluator';

export interface AgentDescriptor {
  id: AgentId;
  nameAr: string;
  nameEn: string;
  specialty: string;
  permissions: string;
}

export interface AgentExecutionResponse {
  agentId: AgentId;
  agentNameAr: string;
  status: 'completed' | 'error';
  summary: string;
  structuredOutput: Record<string, unknown>;
  citations: LegalSearchResult[];
  requiresLawyerApproval: boolean;
  warnings: string[];
  executedAt: string;
}

export interface AgentLog {
  id: string;
  agentName: string;
  promptSummary: string;
  outputSummary?: string;
  status: 'completed' | 'error';
  actorUid: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  actorUid: string;
  actorEmail?: string;
  details?: string;
  createdAt?: unknown;
}

export interface OfflineDraftMutation {
  changeId: string;
  firmId: string;
  draftId: string;
  baseVersion: number;
  title: string;
  docType: string;
  caseId?: string;
  clientId?: string;
  content: string;
  citations: string[];
  savedAtIso: string;
}

export type AppointmentType =
  | 'hearing'
  | 'deadline'
  | 'meeting'
  | 'filing'
  | 'diary_note';

export const APPOINTMENT_TYPE_LABELS_AR: Record<AppointmentType, string> = {
  hearing: 'جلسة محكمة',
  deadline: 'ميعاد نظامي / طعن',
  meeting: 'اجتماع / استشارة موكل',
  filing: 'إيداع أو متابعة إجراء',
  diary_note: 'قيد في المفكرة القانونية',
};

export interface LegalAppointment {
  id: string;
  title: string;
  appointmentType: AppointmentType;
  date: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  notes?: string;
  legalBasis?: string;
  caseId?: string;
  caseNumber?: string;
  caseTitle?: string;
  clientId?: string;
  clientName?: string;
  assignedToUid: string;
  assignedToName: string;
  isPersonal: boolean;
  reminderMinutes: number;
  status: 'scheduled' | 'completed' | 'cancelled';
  googleCalendarEventId?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AgentTrainingSourceType = 'prompt' | 'image' | 'pdf' | 'docx' | 'audio';

export const AGENT_TRAINING_SOURCE_LABELS_AR: Record<AgentTrainingSourceType, string> = {
  prompt: 'برومبت وتوجيه نصي',
  image: 'صورة مستند',
  pdf: 'ملف PDF',
  docx: 'مستند Word',
  audio: 'تسجيل / ملف صوتي',
};

export interface AgentTrainingEntry {
  id: string;
  targetAgentId: AgentId | 'all';
  title: string;
  sourceType: AgentTrainingSourceType;
  fileName?: string;
  mimeType?: string;
  promptInstruction: string;
  extractedKnowledge: string;
  isActive: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TraineeWorkStatus =
  | 'assigned'
  | 'in_progress'
  | 'submitted'
  | 'revision_requested'
  | 'approved';

export const TRAINEE_WORK_STATUS_LABELS_AR: Record<TraineeWorkStatus, string> = {
  assigned: 'مكلّف بها',
  in_progress: 'قيد التنفيذ',
  submitted: 'بانتظار مراجعة المالك',
  revision_requested: 'تحتاج تعديل',
  approved: 'معتمدة ومنجزة',
};

export interface TraineeWorkItem {
  id: string;
  traineeUid: string;
  traineeName: string;
  title: string;
  instructions: string;
  caseId?: string;
  caseNumber?: string;
  caseTitle?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  dueDate?: string;
  status: TraineeWorkStatus;
  traineeReport?: string;
  ownerFeedback?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TraineeMessage {
  id: string;
  traineeUid: string;
  traineeName: string;
  senderUid: string;
  senderName: string;
  senderRole: FirmRole;
  body: string;
  priority: 'normal' | 'urgent';
  caseId?: string;
  caseNumber?: string;
  workItemId?: string;
  readByOwner: boolean;
  readByTrainee: boolean;
  createdAt?: unknown;
}

export type WorkRuleCategory =
  | 'attendance'
  | 'case_handling'
  | 'drafting_standards'
  | 'confidentiality'
  | 'trainees'
  | 'communications'
  | 'general';

export const WORK_RULE_CATEGORY_LABELS_AR: Record<WorkRuleCategory, string> = {
  attendance: 'الحضور والانضباط والدوام',
  case_handling: 'إدارة القضايا وحضور الجلسات',
  drafting_standards: 'معايير الصياغة ومراجعة العرائض',
  confidentiality: 'السرية المهنية وأمن المعلومات',
  trainees: 'ضوابط تدريب المتدربين وإشرافهم',
  communications: 'التواصل مع الموكلين والمحاكم',
  general: 'تعليمات إدارية عامة',
};

export type WorkRuleAudience =
  | 'all'
  | 'lawyers_and_trainees'
  | 'trainees_only'
  | 'admin_staff';

export const WORK_RULE_AUDIENCE_LABELS_AR: Record<WorkRuleAudience, string> = {
  all: 'جميع أعضاء المكتب',
  lawyers_and_trainees: 'المحامون والمتدربون',
  trainees_only: 'المتدربون والمساعدون فقط',
  admin_staff: 'الطاقم الإداري',
};

export type WorkRuleEnforcement = 'mandatory' | 'important' | 'advisory';

export const WORK_RULE_ENFORCEMENT_LABELS_AR: Record<WorkRuleEnforcement, string> = {
  mandatory: 'إلزامي قاطع',
  important: 'توجيه مهم',
  advisory: 'إرشادي وتنظيمي',
};

export interface FirmWorkRule {
  id: string;
  title: string;
  category: WorkRuleCategory;
  audience: WorkRuleAudience;
  enforcement: WorkRuleEnforcement;
  content: string;
  effectiveDate?: string;
  isPinned: boolean;
  isActive: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WorkScheduleItemType = 'hearing' | 'work' | 'followup' | 'filing';

export const WORK_SCHEDULE_TYPE_LABELS_AR: Record<WorkScheduleItemType, string> = {
  hearing: 'جلسة محكمة',
  work: 'عمل مكتبي / إجرائي',
  followup: 'متابعة قضائية / إدارية',
  filing: 'إيداع / تقديم مذكرة',
};

export type WorkScheduleStatus = 'scheduled' | 'in_progress' | 'completed' | 'postponed';

export const WORK_SCHEDULE_STATUS_LABELS_AR: Record<WorkScheduleStatus, string> = {
  scheduled: 'مجدول',
  in_progress: 'قيد المتابعة',
  completed: 'منجز',
  postponed: 'مؤجل',
};

export interface FirmWorkScheduleItem {
  id: string;
  itemType: WorkScheduleItemType;
  title: string;
  scheduledDate: string;
  scheduledTime?: string;
  court: string;
  circuit?: string;
  assignedLawyerUid?: string;
  assignedLawyerName: string;
  requiredAction: string;
  caseId?: string;
  caseNumber?: string;
  caseTitle?: string;
  status: WorkScheduleStatus;
  sentToTraineesNote?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ConsultationCategory =
  | 'commercial'
  | 'labor'
  | 'real_estate'
  | 'civil'
  | 'criminal'
  | 'personal_status'
  | 'arbitration';

export const CONSULTATION_CATEGORY_LABELS_AR: Record<ConsultationCategory, string> = {
  commercial: 'عقود وشركات تجارية',
  labor: 'منازعات وعقود العمل',
  real_estate: 'عقارات وإيجارات',
  civil: 'معاملات مدنية والتزامات',
  criminal: 'دفاع وجنايات تجارية',
  personal_status: 'أحوال شخصية وأسرية',
  arbitration: 'تحكيم وتنفيذ أحكام',
};

export type ConsultationStatus = 'published' | 'draft' | 'verified';

export const CONSULTATION_STATUS_LABELS_AR: Record<ConsultationStatus, string> = {
  verified: 'معتمدة وموثقة',
  published: 'منشورة بالمكتب',
  draft: 'مسودة قيد المراجعة',
};

export interface LegalConsultation {
  id: string;
  category: ConsultationCategory;
  title: string;
  question: string;
  expertAnswer: string;
  yemeniLawBasis: string;
  authorUid: string;
  authorName: string;
  clientId?: string;
  clientName?: string;
  caseId?: string;
  caseNumber?: string;
  tags: string[];
  status: ConsultationStatus;
  createdDate: string;
  isStarterTemplate?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JudicialPrecedent {
  id: string;
  circuit: string; // الدائرة التجارية، الدائرة المدنية، إلخ
  decisionNumber: string;
  year: number;
  principleTitle: string;
  principleSummary: string;
  legalBasis: string;
  tags: string[];
  publishedDate: string;
}

export interface FirmExpense {
  id: string;
  caseId?: string;
  caseNumber?: string;
  title: string;
  category: 'court_fee' | 'expert_fee' | 'travel' | 'translation' | 'misc';
  amount: number;
  currency: 'YER' | 'USD';
  paidBy: string;
  date: string;
  notes?: string;
  createdByUid: string;
}

export interface WhatsAppReminderLog {
  id: string;
  clientName: string;
  phone: string;
  message: string;
  sentAt: string;
  status: 'sent' | 'pending';
}

export interface LegalBookmark {
  id: string;
  lawId: string;
  lawTitle: string;
  lawNumber: string;
  year: number;
  legislationType: LegislationType;
  articleNumber: string;
  chapter?: string;
  text: string;
  source: string;
  lastUpdatedDate: string;
  verificationStatus: 'verified' | 'needs_review';
  note?: string;
  bookmarkedAt: string;
}

export interface CourtFeeItem {
  id: string;
  claimType: 'civil_commercial' | 'labor' | 'real_estate' | 'execution' | 'summary';
  claimAmount: number;
  currency: 'YER' | 'USD';
  baseFee: number;
  expertDeposit?: number;
  stampAndStationery: number;
  totalFee: number;
  calculatedAt: string;
  notes?: string;
}

export interface ClientPortalToken {
  id: string;
  clientId: string;
  clientName: string;
  pinCode: string;
  activeCasesCount: number;
  expiresAt: string;
  lastAccessAt?: string;
}

export interface PetitionWizardData {
  id: string;
  templateType: 'petition' | 'defense' | 'appeal' | 'warning' | 'contract';
  title: string;
  clientName: string;
  opponentName: string;
  courtName: string;
  claimSubject: string;
  legalBasis: string;
  requestedRelief: string;
  generatedContent: string;
  createdAt: string;
}

// --- Client Billing, Fee Agreements & Receipts ---
export type FeeCurrency = 'YER' | 'USD' | 'SAR';

export const FEE_CURRENCY_LABELS_AR: Record<FeeCurrency, string> = {
  YER: 'ريال يمني',
  USD: 'دولار أمريكي',
  SAR: 'ريال سعودي',
};

export type FeeAgreementType = 'fixed' | 'milestone' | 'retainer' | 'percentage';

export const FEE_AGREEMENT_TYPE_LABELS_AR: Record<FeeAgreementType, string> = {
  fixed: 'أتعاب مقطوعة شاملة',
  milestone: 'أتعاب على مراحل / دفعات',
  retainer: 'عقد استشارات وتمثيل دوري',
  percentage: 'نسبة متفق عليها من المحكوم به',
};

export type FeeAgreementStatus = 'active' | 'partially_paid' | 'paid' | 'cancelled';

export const FEE_AGREEMENT_STATUS_LABELS_AR: Record<FeeAgreementStatus, string> = {
  active: 'ساري ولم يُسدد بعد',
  partially_paid: 'مسدد جزئياً',
  paid: 'مسدد بالكامل',
  cancelled: 'ملغى',
};

export type PaymentMethodType = 'cash' | 'bank_transfer' | 'cheque' | 'wallet';

export const PAYMENT_METHOD_LABELS_AR: Record<PaymentMethodType, string> = {
  cash: 'نقداً (صندوق المكتب)',
  bank_transfer: 'حوالة / إيداع بنكي',
  cheque: 'شيك مصرفي',
  wallet: 'محفظة إلكترونية / صرافة',
};

export interface FeeAgreement {
  id: string;
  agreementNumber: string;
  clientId: string;
  clientName: string;
  caseId?: string;
  caseNumber?: string;
  title: string;
  agreementType: FeeAgreementType;
  totalAmount: number;
  currency: FeeCurrency;
  status: FeeAgreementStatus;
  signedDate: string;
  dueDate?: string;
  notes?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeePayment {
  id: string;
  receiptNumber: string;
  agreementId: string;
  agreementTitle?: string;
  clientId: string;
  clientName: string;
  caseId?: string;
  caseNumber?: string;
  amount: number;
  currency: FeeCurrency;
  paymentMethod: PaymentMethodType;
  paymentDate: string;
  receivedByName: string;
  notes?: string;
  createdByUid: string;
  createdAt?: unknown;
}

// --- Powers of Attorney Registry ---
export type PowerOfAttorneyType = 'general' | 'special' | 'corporate';

export const POA_TYPE_LABELS_AR: Record<PowerOfAttorneyType, string> = {
  general: 'وكالة عامة',
  special: 'وكالة خاصة بقضية / معاملة',
  corporate: 'وكالة شركة / مؤسسة تجارية',
};

export type PowerOfAttorneyAuthority =
  | 'litigation'
  | 'settlement'
  | 'admission'
  | 'collection'
  | 'waiver'
  | 'appeal'
  | 'cassation'
  | 'arbitration'
  | 'delegation';

export const POA_AUTHORITY_LABELS_AR: Record<PowerOfAttorneyAuthority, string> = {
  litigation: 'المرافعة والمدافعة وتقديم العرائض',
  settlement: 'الصلح والتسوية الودية',
  admission: 'الإقرار واليمين',
  collection: 'قبض المبالغ والشيكات والتنفيذ',
  waiver: 'التنازل والإسقاط والترك',
  appeal: 'الاستئناف أمام محاكم الاستئناف',
  cassation: 'الطعن بالنقض أمام المحكمة العليا',
  arbitration: 'الاتفاق على التحكيم وتعيين المحكمين',
  delegation: 'حق توكيل الغير',
};

export interface PowerOfAttorney {
  id: string;
  poaNumber: string;
  poaType: PowerOfAttorneyType;
  clientId: string;
  clientName: string;
  attorneyNames: string;
  issuingAuthority: string;
  issueDate: string;
  expiryDate?: string;
  status: 'active' | 'revoked';
  authorities: PowerOfAttorneyAuthority[];
  caseId?: string;
  caseNumber?: string;
  notes?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// --- Shareable Encrypted Client Portal Links ---
export interface ClientPortalLink {
  id: string;
  clientId: string;
  clientName: string;
  label: string;
  pinCode: string;
  includeFees: boolean;
  includePoa: boolean;
  expiresAt: string;
  isActive: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicClientPortalPayload {
  firmName: string;
  firmCity: string;
  firmPhone?: string;
  clientName: string;
  clientNumber: string;
  generatedAtIso: string;
  expiresAt: string;
  cases: Array<{
    caseNumber: string;
    title: string;
    caseType: string;
    court: string;
    circuit?: string;
    statusLabel: string;
    leadLawyerName: string;
    nextHearingDate?: string;
    requiredLawyerAction?: string;
  }>;
  hearings: Array<{
    caseNumber?: string;
    hearingDate: string;
    court?: string;
    notes?: string;
    status: string;
  }>;
  poas?: Array<{
    poaNumber: string;
    poaTypeLabel: string;
    issuingAuthority: string;
    expiryDate?: string;
    validityLabel: string;
  }>;
  feeSummary?: {
    byCurrency: Array<{
      currency: FeeCurrency;
      totalAgreed: number;
      totalPaid: number;
      remaining: number;
    }>;
  };
}

export interface PublicClientPortalRecord {
  id: string;
  firmId: string;
  firmName: string;
  expiresAt: string;
  isActive: boolean;
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
