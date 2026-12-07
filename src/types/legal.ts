export type FirmRole =
  | 'owner'
  | 'partner'
  | 'lawyer'
  | 'paralegal'
  | 'admin_staff'
  | 'billing';

export const ROLE_LABELS_AR: Record<FirmRole, string> = {
  owner: 'مالك المكتب',
  partner: 'الشريك',
  lawyer: 'المحامي',
  paralegal: 'المساعد القانوني',
  admin_staff: 'الموظف الإداري',
  billing: 'مسؤول الفوترة',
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
  canManageBillingView: boolean;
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
    canManageBillingView: true,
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
    canManageBillingView: true,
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
    canManageBillingView: false,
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
    canManageBillingView: false,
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
    canManageBillingView: false,
  },
  billing: {
    canManageFirm: false,
    canManageMembers: false,
    canManageClients: false,
    canManageCases: false,
    canManageHearingsAndTasks: false,
    canCreateDrafts: false,
    canApproveDrafts: false,
    canRunAiAgents: false,
    canViewAuditLogs: false,
    canManageBillingView: true,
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
  ownerUid: string;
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

export interface LegalCase {
  id: string;
  caseNumber: string;
  title: string;
  caseType: string;
  court: string;
  circuit?: string;
  parties?: string[];
  clientId: string;
  clientName: string;
  leadLawyerUid: string;
  leadLawyerName: string;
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

export interface CaseDocument {
  id: string;
  caseId: string;
  title: string;
  category: string;
  fileName: string;
  mimeType?: string;
  extractedText?: string;
  uploadedByUid: string;
  uploadedByName: string;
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
  amendmentsNote?: string;
  relatedLaws?: string[];
  articles: LegalArticle[];
  fileName?: string;
  fileMimeType?: string;
  fileBase64?: string;
  fileSize?: number;
}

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
  amendmentsNote?: string;
  articleNumber: string;
  chapter?: string;
  text: string;
  score: number;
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
  | 'deadline';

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

export type InvoiceStatus = 'pending' | 'partial' | 'paid' | 'cancelled';

export const INVOICE_STATUS_LABELS_AR: Record<InvoiceStatus, string> = {
  pending: 'مستحقة',
  partial: 'مدفوعة جزئياً',
  paid: 'مدفوعة بالكامل',
  cancelled: 'ملغاة',
};

export interface LegalInvoice {
  id: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  caseId?: string;
  caseTitle?: string;
  description: string;
  amount: number;
  paidAmount: number;
  currency: 'YER' | 'SAR' | 'USD';
  dueDate: string;
  status: InvoiceStatus;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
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

