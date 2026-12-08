import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  type CaseDocument,
  type CaseHearing,
  type CaseStatus,
  type CaseTask,
  type LegalAppointment,
  type LegalCase,
  type TimelineEvent,
} from '../types/legal.ts';

export type CaseTimelineCategory = 'status' | 'schedule' | 'document' | 'task' | 'case';

export interface UnifiedCaseTimelineEntry {
  id: string;
  category: CaseTimelineCategory;
  categoryLabel: string;
  eventType: string;
  summary: string;
  detail?: string;
  actorName: string;
  timestampMs: number;
  dateLabel: string;
  timeLabel?: string;
  source: 'recorded' | 'auto';
}

export interface CaseTimelineCounts {
  total: number;
  status: number;
  schedule: number;
  document: number;
  task: number;
  case: number;
}

const HEARING_STATUS_AR: Record<CaseHearing['status'], string> = {
  scheduled: 'مجدولة',
  completed: 'منعقدة',
  postponed: 'مؤجلة',
};

const TASK_STATUS_AR: Record<CaseTask['status'], string> = {
  pending: 'قيد الانتظار',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتملة',
};

export function toTimelineDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const dt = new Date(`${trimmed}T09:00:00+03:00`);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const dt = new Date(trimmed);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      const dt = obj.toDate();
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const dt = new Date(obj.seconds * 1000);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
  }
  return null;
}

function formatDateAndTime(value: unknown, fallbackIsoDate?: string): {
  timestampMs: number;
  dateLabel: string;
  timeLabel?: string;
} {
  const dt = toTimelineDate(value);
  if (dt) {
    // Convert to Yemen local time (+03:00) consistently across client & Node tests
    const yemenMs = dt.getTime() + 3 * 60 * 60 * 1000;
    const yemenDt = new Date(yemenMs);
    const iso = yemenDt.toISOString();
    const dateLabel = iso.slice(0, 10);
    const timePart = iso.slice(11, 16);
    const hasExactTime = typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim());
    return {
      timestampMs: dt.getTime(),
      dateLabel,
      timeLabel: hasExactTime ? timePart : undefined,
    };
  }
  if (fallbackIsoDate && /^\d{4}-\d{2}-\d{2}/.test(fallbackIsoDate.trim())) {
    const cleanDate = fallbackIsoDate.trim().slice(0, 10);
    const parsed = toTimelineDate(cleanDate);
    return {
      timestampMs: parsed ? parsed.getTime() : 0,
      dateLabel: cleanDate,
    };
  }
  return {
    timestampMs: 0,
    dateLabel: '—',
  };
}

export function classifyTimelineEventType(eventType: string): {
  category: CaseTimelineCategory;
  categoryLabel: string;
} {
  if (
    eventType === 'status_changed' ||
    eventType === 'status_change'
  ) {
    return { category: 'status', categoryLabel: 'تغير الحالة' };
  }
  if (
    eventType === 'hearing_added' ||
    eventType === 'hearing_updated' ||
    eventType === 'hearing_status_changed' ||
    eventType === 'appointment_added' ||
    eventType === 'appointment_updated'
  ) {
    return { category: 'schedule', categoryLabel: 'موعد / جلسة' };
  }
  if (
    eventType === 'document_uploaded' ||
    eventType === 'document_updated' ||
    eventType === 'document_deleted'
  ) {
    return { category: 'document', categoryLabel: 'مستند مرفق' };
  }
  if (
    eventType === 'task_added' ||
    eventType === 'task_updated' ||
    eventType === 'task_status_changed'
  ) {
    return { category: 'task', categoryLabel: 'مهمة متابعة' };
  }
  return { category: 'case', categoryLabel: 'بيانات القضية' };
}

export function formatTimelineSummaryArabic(summary: string): string {
  let formatted = summary;
  for (const [key, label] of Object.entries(CASE_STATUS_LABELS_AR) as Array<[CaseStatus, string]>) {
    formatted = formatted
      .replace(`إلى: ${key}`, `إلى: ${label}`)
      .replace(`(${key})`, `(${label})`);
  }
  return formatted;
}

export function buildCaseTimelineEntries(params: {
  legalCase: LegalCase;
  timeline?: TimelineEvent[];
  hearings?: CaseHearing[];
  tasks?: CaseTask[];
  documents?: CaseDocument[];
  appointments?: LegalAppointment[];
}): UnifiedCaseTimelineEntry[] {
  const {
    legalCase,
    timeline = [],
    hearings = [],
    tasks = [],
    documents = [],
    appointments = [],
  } = params;

  const entries: UnifiedCaseTimelineEntry[] = [];
  const recordedSummaries = timeline.map((ev) => ev.summary || '');
  const hasRecordedEventType = (type: string) => timeline.some((ev) => ev.eventType === type);

  // 1. All recorded timeline subcollection events
  for (const ev of timeline) {
    const { category, categoryLabel } = classifyTimelineEventType(ev.eventType);
    const dtInfo = formatDateAndTime(ev.createdAt, legalCase.registrationDate);
    entries.push({
      id: ev.id,
      category,
      categoryLabel,
      eventType: ev.eventType,
      summary: formatTimelineSummaryArabic(ev.summary),
      actorName: ev.actorName || 'النظام',
      timestampMs: dtInfo.timestampMs,
      dateLabel: dtInfo.dateLabel,
      timeLabel: dtInfo.timeLabel,
      source: 'recorded',
    });
  }

  // 2. Automatically synthesize linked calendar appointments not already recorded in timeline
  const linkedAppointments = appointments.filter((a) => a.caseId === legalCase.id);
  for (const apt of linkedAppointments) {
    const alreadyLoggedAsAppointment = timeline.some(
      (ev) =>
        (ev.eventType === 'appointment_added' || ev.eventType === 'appointment_updated') &&
        ev.summary.includes(apt.title) &&
        ev.summary.includes(apt.date)
    );
    const alreadyLoggedAsCompanionHearing =
      apt.appointmentType === 'hearing' &&
      apt.title === `جلسة: ${legalCase.title}` &&
      timeline.some(
        (ev) => ev.eventType === 'hearing_added' && ev.summary.includes(apt.date)
      );

    if (!alreadyLoggedAsAppointment && !alreadyLoggedAsCompanionHearing) {
      const dtInfo = formatDateAndTime(apt.createdAt || apt.date, apt.date);
      const typeLabel = APPOINTMENT_TYPE_LABELS_AR[apt.appointmentType] || 'موعد قانوني';
      const detailParts = [
        `التاريخ: ${apt.date}`,
        apt.startTime ? `الوقت: ${apt.startTime}` : '',
        apt.location || '',
      ].filter(Boolean);
      entries.push({
        id: `auto_apt_${apt.id}`,
        category: 'schedule',
        categoryLabel: 'موعد / جلسة',
        eventType: 'appointment_added',
        summary: `إضافة موعد (${typeLabel}): ${apt.title}`,
        detail: detailParts.join(' · '),
        actorName: apt.assignedToName || legalCase.leadLawyerName,
        timestampMs: dtInfo.timestampMs,
        dateLabel: dtInfo.dateLabel,
        timeLabel: apt.startTime || dtInfo.timeLabel,
        source: 'auto',
      });
    }
  }

  // 3. Automatically synthesize hearings not already represented in timeline
  for (const hr of hearings) {
    const alreadyLogged = timeline.some(
      (ev) => ev.eventType === 'hearing_added' && ev.summary.includes(hr.hearingDate)
    );
    if (!alreadyLogged) {
      const dtInfo = formatDateAndTime(hr.createdAt || hr.hearingDate, hr.hearingDate);
      const detailParts = [
        `حالة الجلسة: ${HEARING_STATUS_AR[hr.status]}`,
        hr.court || '',
        hr.nextAction ? `الإجراء: ${hr.nextAction}` : '',
      ].filter(Boolean);
      entries.push({
        id: `auto_hr_${hr.id}`,
        category: 'schedule',
        categoryLabel: 'موعد / جلسة',
        eventType: 'hearing_added',
        summary: `جدولة جلسة بتاريخ ${hr.hearingDate}${hr.notes ? ` — ${hr.notes.slice(0, 80)}` : ''}`,
        detail: detailParts.join(' · '),
        actorName: legalCase.leadLawyerName,
        timestampMs: dtInfo.timestampMs,
        dateLabel: dtInfo.dateLabel,
        timeLabel: dtInfo.timeLabel,
        source: 'auto',
      });
    }
  }

  // 4. Automatically synthesize attached documents not already represented in timeline
  for (const docItem of documents) {
    const alreadyLogged = timeline.some(
      (ev) =>
        ev.eventType === 'document_uploaded' &&
        (ev.summary.includes(docItem.fileName) || ev.summary.includes(docItem.title))
    );
    if (!alreadyLogged) {
      const dtInfo = formatDateAndTime(docItem.createdAt, legalCase.registrationDate);
      entries.push({
        id: `auto_doc_${docItem.id}`,
        category: 'document',
        categoryLabel: 'مستند مرفق',
        eventType: 'document_uploaded',
        summary: `إرفاق مستند: ${docItem.title} (${docItem.fileName})`,
        detail: `التصنيف: ${docItem.category}`,
        actorName: docItem.uploadedByName || legalCase.leadLawyerName,
        timestampMs: dtInfo.timestampMs,
        dateLabel: dtInfo.dateLabel,
        timeLabel: dtInfo.timeLabel,
        source: 'auto',
      });
    }
  }

  // 5. Automatically synthesize tasks not already represented in timeline
  for (const t of tasks) {
    const alreadyLogged = recordedSummaries.some(
      (s) => s.includes(t.title) && s.includes('مهمة')
    );
    if (!alreadyLogged) {
      const dtInfo = formatDateAndTime(t.createdAt || t.dueDate, legalCase.registrationDate);
      entries.push({
        id: `auto_tsk_${t.id}`,
        category: 'task',
        categoryLabel: 'مهمة متابعة',
        eventType: 'task_added',
        summary: `إضافة مهمة: ${t.title}`,
        detail: [
          `الحالة: ${TASK_STATUS_AR[t.status]}`,
          t.dueDate ? `الاستحقاق: ${t.dueDate}` : '',
          t.assigneeName ? `المكلّف: ${t.assigneeName}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        actorName: t.assigneeName || legalCase.leadLawyerName,
        timestampMs: dtInfo.timestampMs,
        dateLabel: dtInfo.dateLabel,
        timeLabel: dtInfo.timeLabel,
        source: 'auto',
      });
    }
  }

  // 6. Automatically ensure initial case_opened milestone exists
  if (!hasRecordedEventType('case_opened')) {
    const dtInfo = formatDateAndTime(
      legalCase.createdAt || legalCase.registrationDate,
      legalCase.registrationDate
    );
    entries.push({
      id: `auto_open_${legalCase.id}`,
      category: 'case',
      categoryLabel: 'بيانات القضية',
      eventType: 'case_opened',
      summary: `فتح ملف القضية رقم ${legalCase.caseNumber}: ${legalCase.title}`,
      detail: `الحالة الأولية / الحالية: ${CASE_STATUS_LABELS_AR[legalCase.status]}`,
      actorName: legalCase.leadLawyerName,
      timestampMs: dtInfo.timestampMs,
      dateLabel: dtInfo.dateLabel,
      timeLabel: dtInfo.timeLabel,
      source: 'auto',
    });
  }

  // Sort newest first, keeping recorded events first on equal timestamps
  return entries.sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs;
    if (a.source !== b.source) return a.source === 'recorded' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

export function summarizeCaseTimelineCounts(
  entries: UnifiedCaseTimelineEntry[]
): CaseTimelineCounts {
  const counts: CaseTimelineCounts = {
    total: entries.length,
    status: 0,
    schedule: 0,
    document: 0,
    task: 0,
    case: 0,
  };
  for (const e of entries) {
    counts[e.category] += 1;
  }
  return counts;
}
