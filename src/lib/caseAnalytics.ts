import {
  CASE_STATUS_LABELS_AR,
  type CaseHearing,
  type CaseStatus,
  type CaseTask,
  type LegalAppointment,
  type LegalCase,
} from '../types/legal.ts';

export interface CaseStatusBreakdownItem {
  key: CaseStatus;
  label: string;
  count: number;
  color: string;
}

export interface CaseCourtBreakdownItem {
  court: string;
  count: number;
}

export interface WeeklyCaseCompletionPoint {
  weekStart: string;
  label: string;
  openedCount: number;
  completedCount: number;
  completionRate: number;
}

export interface WeeklyHearingsPoint {
  weekStart: string;
  label: string;
  total: number;
  completed: number;
  scheduled: number;
  postponed: number;
}

const ACTIVE_STATUS_ORDER: Array<{ key: CaseStatus; color: string }> = [
  { key: 'active', color: '#0f172a' },
  { key: 'pleading', color: '#b45309' },
  { key: 'adjourned', color: '#64748b' },
  { key: 'judgment_pending', color: '#15803d' },
];

export function filterActiveCases(cases: LegalCase[]): LegalCase[] {
  return cases.filter((c) => c.status !== 'closed' && c.status !== 'archived');
}

export function buildActiveCasesByStatus(cases: LegalCase[]): CaseStatusBreakdownItem[] {
  const active = filterActiveCases(cases);
  const counts = new Map<CaseStatus, number>();
  for (const c of active) {
    counts.set(c.status, (counts.get(c.status) || 0) + 1);
  }
  return ACTIVE_STATUS_ORDER.map(({ key, color }) => ({
    key,
    label: CASE_STATUS_LABELS_AR[key],
    count: counts.get(key) || 0,
    color,
  })).filter((item) => item.count > 0);
}

export function buildActiveCasesByCourt(
  cases: LegalCase[],
  maxCourts = 6
): CaseCourtBreakdownItem[] {
  const active = filterActiveCases(cases);
  const counts = new Map<string, number>();
  for (const c of active) {
    const courtName = c.court?.trim() || 'محكمة غير محددة';
    counts.set(courtName, (counts.get(courtName) || 0) + 1);
  }

  const sorted = Array.from(counts.entries())
    .map(([court, count]) => ({ court, count }))
    .sort((a, b) => b.count - a.count || a.court.localeCompare(b.court, 'ar'));

  if (sorted.length <= maxCourts) {
    return sorted;
  }

  const top = sorted.slice(0, maxCourts - 1);
  const restCount = sorted.slice(maxCourts - 1).reduce((sum, item) => sum + item.count, 0);
  return [...top, { court: 'محاكم أخرى', count: restCount }];
}

export function extractIsoDate(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      const dt = obj.toDate();
      if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return new Date(obj.seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return null;
}

function parseUtcDate(isoDate: string): Date | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = parseUtcDate(isoDate);
  if (!dt) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the Saturday-start week ISO date (YYYY-MM-DD) for Yemeni judicial weeks.
 */
export function getWeekStartIso(isoDate: string): string {
  const dt = parseUtcDate(isoDate);
  if (!dt) return isoDate;
  const day = dt.getUTCDay(); // 0=Sun .. 6=Sat
  const daysSinceSaturday = (day + 1) % 7;
  dt.setUTCDate(dt.getUTCDate() - daysSinceSaturday);
  return dt.toISOString().slice(0, 10);
}

function formatWeekLabel(weekStartIso: string, currentWeekStartIso: string): string {
  if (weekStartIso === currentWeekStartIso) return 'هذا الأسبوع';
  const nextWeek = addDaysIso(currentWeekStartIso, 7);
  if (weekStartIso === nextWeek) return 'الأسبوع القادم';
  return weekStartIso.slice(5).replace('-', '/');
}

export function buildWeeklyCaseCompletionSeries(
  cases: LegalCase[],
  referenceDateIso = new Date().toISOString().slice(0, 10),
  weeksCount = 8
): WeeklyCaseCompletionPoint[] {
  const currentWeekStart = getWeekStartIso(referenceDateIso);
  const weekStarts: string[] = [];
  for (let i = weeksCount - 1; i >= 0; i--) {
    weekStarts.push(addDaysIso(currentWeekStart, -i * 7));
  }

  const buckets = new Map<string, { openedCount: number; completedCount: number }>();
  for (const ws of weekStarts) {
    buckets.set(ws, { openedCount: 0, completedCount: 0 });
  }

  for (const c of cases) {
    const openedDate = extractIsoDate(c.registrationDate) || extractIsoDate(c.createdAt);
    if (openedDate) {
      const ws = getWeekStartIso(openedDate);
      const bucket = buckets.get(ws);
      if (bucket) bucket.openedCount += 1;
    }

    if (c.status === 'closed' || c.status === 'archived') {
      const doneDate =
        extractIsoDate(c.updatedAt) ||
        extractIsoDate(c.registrationDate) ||
        extractIsoDate(c.createdAt);
      if (doneDate) {
        const ws = getWeekStartIso(doneDate);
        const bucket = buckets.get(ws);
        if (bucket) bucket.completedCount += 1;
      }
    }
  }

  return weekStarts.map((ws) => {
    const b = buckets.get(ws)!;
    const completionRate =
      b.openedCount > 0
        ? Math.min(100, Math.round((b.completedCount / b.openedCount) * 100))
        : b.completedCount > 0
        ? 100
        : 0;
    return {
      weekStart: ws,
      label: formatWeekLabel(ws, currentWeekStart),
      openedCount: b.openedCount,
      completedCount: b.completedCount,
      completionRate,
    };
  });
}

export function buildWeeklyHearingsSeries(
  hearings: CaseHearing[],
  appointments: LegalAppointment[] = [],
  referenceDateIso = new Date().toISOString().slice(0, 10),
  weeksCount = 8
): WeeklyHearingsPoint[] {
  const currentWeekStart = getWeekStartIso(referenceDateIso);
  // Include 6 past weeks + current week + next week for practical court visibility
  const endWeekStart = addDaysIso(currentWeekStart, 7);
  const weekStarts: string[] = [];
  for (let i = weeksCount - 1; i >= 0; i--) {
    weekStarts.push(addDaysIso(endWeekStart, -i * 7));
  }

  const buckets = new Map<
    string,
    { completed: number; scheduled: number; postponed: number }
  >();
  for (const ws of weekStarts) {
    buckets.set(ws, { completed: 0, scheduled: 0, postponed: 0 });
  }

  for (const h of hearings) {
    const iso = extractIsoDate(h.hearingDate);
    if (!iso) continue;
    const bucket = buckets.get(getWeekStartIso(iso));
    if (!bucket) continue;
    if (h.status === 'completed') bucket.completed += 1;
    else if (h.status === 'postponed') bucket.postponed += 1;
    else bucket.scheduled += 1;
  }

  for (const apt of appointments) {
    if (apt.appointmentType !== 'hearing' || apt.status === 'cancelled') continue;
    const iso = extractIsoDate(apt.date);
    if (!iso) continue;
    const bucket = buckets.get(getWeekStartIso(iso));
    if (!bucket) continue;
    if (apt.status === 'completed') bucket.completed += 1;
    else bucket.scheduled += 1;
  }

  return weekStarts.map((ws) => {
    const b = buckets.get(ws)!;
    return {
      weekStart: ws,
      label: formatWeekLabel(ws, currentWeekStart),
      total: b.completed + b.scheduled + b.postponed,
      completed: b.completed,
      scheduled: b.scheduled,
      postponed: b.postponed,
    };
  });
}

export interface Upcoming48HourHearing {
  id: string;
  source: 'case_hearing' | 'appointment';
  title: string;
  date: string;
  time: string;
  court: string;
  circuit?: string;
  caseId?: string;
  caseNumber?: string;
  clientName?: string;
  notes?: string;
  timestampMs: number;
  hoursRemaining: number;
  urgencyLabel: string;
  googleCalendarEventId?: string;
}

function parseYemenTimestampMs(dateIso: string, timeHm?: string): number | null {
  const cleanDate = extractIsoDate(dateIso);
  if (!cleanDate) return null;
  const validTime = timeHm && /^\d{2}:\d{2}$/.test(timeHm.trim()) ? timeHm.trim() : '09:00';
  const parsed = Date.parse(`${cleanDate}T${validTime}:00+03:00`);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatRemainingArabic(hoursRemaining: number, sameYemenDay: boolean): string {
  if (hoursRemaining <= 0) {
    return 'اليوم · موعد قريب جداً';
  }
  if (hoursRemaining < 1) {
    return 'خلال أقل من ساعة';
  }
  if (hoursRemaining < 24) {
    return `${sameYemenDay ? 'اليوم' : 'غداً'} · بعد ${hoursRemaining} ساعة`;
  }
  return `غداً · بعد ${hoursRemaining} ساعة`;
}

export function getUpcoming48HourHearings(params: {
  hearings: Array<CaseHearing & { caseNumber?: string; caseTitle?: string; clientName?: string }>;
  appointments?: LegalAppointment[];
  nowMs?: number;
}): Upcoming48HourHearing[] {
  const { hearings, appointments = [], nowMs = Date.now() } = params;
  const windowMinMs = nowMs - 2 * 3600_000; // keep morning hearings up to 2h after start
  const windowMaxMs = nowMs + 48 * 3600_000;
  const todayYemenIso = new Date(nowMs + 3 * 3600_000).toISOString().slice(0, 10);

  const items: Upcoming48HourHearing[] = [];

  for (const h of hearings) {
    if (h.status !== 'scheduled') continue;
    const rawTimeMatch = h.hearingDate.match(/T(\d{2}:\d{2})/);
    const time = rawTimeMatch ? rawTimeMatch[1] : '09:00';
    const tsMs = parseYemenTimestampMs(h.hearingDate, time);
    if (tsMs === null || tsMs < windowMinMs || tsMs > windowMaxMs) continue;

    const cleanDate = extractIsoDate(h.hearingDate)!;
    const hoursRemaining = Math.max(0, Math.round((tsMs - nowMs) / 3600_000));
    items.push({
      id: `hr_${h.id}`,
      source: 'case_hearing',
      title: h.caseTitle ? `جلسة: ${h.caseTitle}` : 'جلسة قضائية',
      date: cleanDate,
      time,
      court: h.court || 'المحكمة المختصة',
      circuit: h.circuit,
      caseId: h.caseId,
      caseNumber: h.caseNumber,
      clientName: h.clientName,
      notes: h.notes,
      timestampMs: tsMs,
      hoursRemaining,
      urgencyLabel: formatRemainingArabic(hoursRemaining, cleanDate === todayYemenIso),
    });
  }

  for (const apt of appointments) {
    if (apt.appointmentType !== 'hearing' || apt.status !== 'scheduled') continue;
    const time = apt.startTime && /^\d{2}:\d{2}$/.test(apt.startTime) ? apt.startTime : '09:00';
    const tsMs = parseYemenTimestampMs(apt.date, time);
    if (tsMs === null || tsMs < windowMinMs || tsMs > windowMaxMs) continue;

    const cleanDate = extractIsoDate(apt.date)!;
    const hoursRemaining = Math.max(0, Math.round((tsMs - nowMs) / 3600_000));
    items.push({
      id: `apt_${apt.id}`,
      source: 'appointment',
      title: apt.title,
      date: cleanDate,
      time,
      court: apt.location || 'المحكمة المختصة',
      caseId: apt.caseId,
      caseNumber: apt.caseNumber,
      clientName: apt.clientName,
      notes: apt.notes,
      timestampMs: tsMs,
      hoursRemaining,
      urgencyLabel: formatRemainingArabic(hoursRemaining, cleanDate === todayYemenIso),
      googleCalendarEventId: apt.googleCalendarEventId,
    });
  }

  return items.sort((a, b) => a.timestampMs - b.timestampMs);
}

export type CaseHealthLevel = 'green' | 'yellow' | 'red';

export interface CaseHealthAssessment {
  level: CaseHealthLevel;
  labelAr: string;
  summaryAr: string;
  reasons: string[];
  pendingTasksCount: number;
  overdueTasksCount: number;
  urgentTasksCount: number;
  nextHearingDays: number | null;
  nextHearingDate: string | null;
}

function calendarDaysBetweenIso(targetIso: string, baseIso: string): number | null {
  const t = parseUtcDate(targetIso);
  const b = parseUtcDate(baseIso);
  if (!t || !b) return null;
  return Math.round((t.getTime() - b.getTime()) / 86_400_000);
}

export function assessCaseHealth(params: {
  legalCase: LegalCase;
  hearings: CaseHearing[];
  tasks: CaseTask[];
  appointments?: LegalAppointment[];
  nowMs?: number;
}): CaseHealthAssessment {
  const { legalCase, hearings, tasks, appointments = [], nowMs = Date.now() } = params;
  const todayYemenIso = new Date(nowMs + 3 * 3600_000).toISOString().slice(0, 10);

  const pendingTasks = tasks.filter(
    (t) => t.caseId === legalCase.id && t.status !== 'completed'
  );
  let overdueTasksCount = 0;
  let imminentTasksCount = 0;
  let urgentTasksCount = 0;

  for (const t of pendingTasks) {
    if (t.priority === 'urgent') urgentTasksCount += 1;
    const dueIso = extractIsoDate(t.dueDate);
    if (dueIso) {
      const diff = calendarDaysBetweenIso(dueIso, todayYemenIso);
      if (diff !== null) {
        if (diff < 0) overdueTasksCount += 1;
        else if (diff <= 1) imminentTasksCount += 1;
      }
    }
  }

  // Collect scheduled hearings and statutory deadlines linked to this case
  const upcomingDates: Array<{ date: string; diff: number; kind: 'hearing' | 'deadline' }> = [];
  for (const h of hearings) {
    if (h.caseId !== legalCase.id || h.status !== 'scheduled') continue;
    const iso = extractIsoDate(h.hearingDate);
    if (!iso) continue;
    const diff = calendarDaysBetweenIso(iso, todayYemenIso);
    if (diff !== null) upcomingDates.push({ date: iso, diff, kind: 'hearing' });
  }
  for (const apt of appointments) {
    if (
      apt.caseId !== legalCase.id ||
      apt.status !== 'scheduled' ||
      (apt.appointmentType !== 'hearing' && apt.appointmentType !== 'deadline')
    ) {
      continue;
    }
    const iso = extractIsoDate(apt.date);
    if (!iso) continue;
    const diff = calendarDaysBetweenIso(iso, todayYemenIso);
    if (diff !== null) {
      upcomingDates.push({
        date: iso,
        diff,
        kind: apt.appointmentType === 'deadline' ? 'deadline' : 'hearing',
      });
    }
  }

  const directHearingIso = extractIsoDate(legalCase.nextHearingDate);
  if (
    directHearingIso &&
    !upcomingDates.some((d) => d.kind === 'hearing' && d.date === directHearingIso)
  ) {
    const diff = calendarDaysBetweenIso(directHearingIso, todayYemenIso);
    if (diff !== null) {
      upcomingDates.push({ date: directHearingIso, diff, kind: 'hearing' });
    }
  }

  upcomingDates.sort((a, b) => a.diff - b.diff);
  const nearest = upcomingDates[0] || null;
  const nextHearingDays = nearest ? nearest.diff : null;
  const nextHearingDate = nearest ? nearest.date : null;

  if (legalCase.status === 'closed' || legalCase.status === 'archived') {
    if (pendingTasks.length === 0) {
      return {
        level: 'green',
        labelAr: 'مستقرة',
        summaryAr:
          legalCase.status === 'archived'
            ? 'ملف مؤرشف ومستقر'
            : 'ملف مغلق ولا توجد مهام معلقة',
        reasons: ['ملف القضية مغلق أو مؤرشف دون التزامات مفتوحة'],
        pendingTasksCount: 0,
        overdueTasksCount: 0,
        urgentTasksCount: 0,
        nextHearingDays: null,
        nextHearingDate: null,
      };
    }
  }

  const reasons: string[] = [];
  let level: CaseHealthLevel = 'green';

  // Evaluate hearing/deadline proximity
  if (nearest) {
    const itemLabel = nearest.kind === 'deadline' ? 'موعد نهائي' : 'جلسة';
    if (nearest.diff < 0) {
      level = 'red';
      reasons.push(`${itemLabel} متأخرة عن الموعد (${nearest.date})`);
    } else if (nearest.diff === 0) {
      level = 'red';
      reasons.push(`${itemLabel} اليوم (${nearest.date})`);
    } else if (nearest.diff === 1) {
      level = 'red';
      reasons.push(`${itemLabel} غداً (${nearest.date})`);
    } else if (nearest.diff === 2) {
      level = 'red';
      reasons.push(`${itemLabel} خلال يومين (${nearest.date})`);
    } else if (nearest.diff <= 7) {
      if (level === 'green') level = 'yellow';
      reasons.push(`أقرب ${itemLabel} خلال ${nearest.diff} أيام (${nearest.date})`);
    }
  }

  // Evaluate pending & overdue tasks
  if (overdueTasksCount > 0) {
    level = 'red';
    reasons.push(
      overdueTasksCount === 1
        ? 'مهمة متأخرة عن تاريخ الاستحقاق'
        : `${overdueTasksCount} مهام متأخرة عن تاريخ الاستحقاق`
    );
  }
  if (imminentTasksCount > 0) {
    level = 'red';
    reasons.push(
      imminentTasksCount === 1
        ? 'مهمة مستحقة خلال 24 ساعة'
        : `${imminentTasksCount} مهام مستحقة خلال 24 ساعة`
    );
  }
  if (urgentTasksCount > 0) {
    level = 'red';
    reasons.push(
      urgentTasksCount === 1
        ? 'توجد مهمة ذات أولوية عاجلة'
        : `${urgentTasksCount} مهام ذات أولوية عاجلة`
    );
  }
  if (pendingTasks.length >= 3) {
    level = 'red';
    reasons.push(`${pendingTasks.length} مهام معلقة تتطلب إنجازاً`);
  } else if (pendingTasks.length > 0 && overdueTasksCount === 0 && imminentTasksCount === 0 && urgentTasksCount === 0) {
    if (level === 'green') level = 'yellow';
    reasons.push(
      pendingTasks.length === 1
        ? 'مهمة واحدة معلقة'
        : 'مهمتان معلقتان قيد المتابعة'
    );
  }

  if (legalCase.status === 'adjourned' && !nearest) {
    if (level === 'green') level = 'yellow';
    reasons.push('القضية مؤجلة ولم يُجدول موعد الجلسة القادمة');
  }

  if (reasons.length === 0) {
    if (nearest) {
      reasons.push(`أقرب جلسة بعد ${nearest.diff} يوماً ولا توجد مهام معلقة`);
    } else {
      reasons.push('لا توجد جلسات وشيكة أو مهام معلقة');
    }
  }

  const labelAr =
    level === 'red' ? 'حرج' : level === 'yellow' ? 'متابعة' : 'سليم';

  return {
    level,
    labelAr,
    summaryAr: reasons[0],
    reasons,
    pendingTasksCount: pendingTasks.length,
    overdueTasksCount,
    urgentTasksCount,
    nextHearingDays,
    nextHearingDate,
  };
}

export type SchedulePriorityLevel = 'urgent' | 'high' | 'medium' | 'low';

export const SCHEDULE_PRIORITY_LABELS_AR: Record<SchedulePriorityLevel, string> = {
  urgent: 'عاجلة',
  high: 'عالية',
  medium: 'متوسطة',
  low: 'منخفضة',
};

const PRIORITY_WEIGHT: Record<SchedulePriorityLevel, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function getYemenTodayIso(): string {
  return new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
}

export function resolveHearingPriority(
  hearing: Pick<CaseHearing, 'hearingDate' | 'status'>,
  todayYemenIso = getYemenTodayIso()
): SchedulePriorityLevel {
  if (hearing.status === 'completed') return 'low';
  const iso = extractIsoDate(hearing.hearingDate);
  if (!iso) return 'medium';
  const diff = calendarDaysBetweenIso(iso, todayYemenIso);
  if (diff === null) return 'medium';
  if (hearing.status === 'scheduled' && diff <= 2) return 'urgent';
  if (hearing.status === 'scheduled' && diff <= 7) return 'high';
  return 'medium';
}

export function resolveAppointmentPriority(
  apt: Pick<LegalAppointment, 'appointmentType' | 'date' | 'status'>,
  todayYemenIso = getYemenTodayIso()
): SchedulePriorityLevel {
  if (apt.status === 'completed' || apt.status === 'cancelled') return 'low';
  const iso = extractIsoDate(apt.date);
  const diff = iso ? calendarDaysBetweenIso(iso, todayYemenIso) : null;
  if (apt.appointmentType === 'deadline') {
    if (diff !== null && diff <= 7) return 'urgent';
    return 'high';
  }
  if (apt.appointmentType === 'hearing') {
    if (diff !== null && diff <= 2) return 'urgent';
    if (diff !== null && diff <= 7) return 'high';
    return 'medium';
  }
  if (apt.appointmentType === 'filing') {
    if (diff !== null && diff <= 2) return 'urgent';
    return 'high';
  }
  if (diff !== null && diff <= 1) return 'high';
  return 'medium';
}

export function extractAvailableCourts(params: {
  cases: LegalCase[];
  hearings: Array<CaseHearing & { caseId: string }>;
  appointments: LegalAppointment[];
}): string[] {
  const courts = new Set<string>();
  for (const c of params.cases) {
    if (c.court && c.court.trim()) courts.add(c.court.trim());
  }
  for (const h of params.hearings) {
    if (h.court && h.court.trim()) courts.add(h.court.trim());
  }
  for (const a of params.appointments) {
    if (a.appointmentType === 'hearing' && a.location && a.location.trim()) {
      courts.add(a.location.trim());
    }
  }
  return Array.from(courts).sort((a, b) => a.localeCompare(b, 'ar'));
}

export interface UpcomingScheduleItem {
  id: string;
  kind: 'hearing' | 'task' | 'appointment';
  date: string;
  time?: string;
  title: string;
  caseId?: string;
  caseNumber?: string;
  caseTitle?: string;
  clientName?: string;
  court: string;
  priority: SchedulePriorityLevel;
  statusLabel: string;
  actionOrNotes?: string;
  daysDiff: number | null;
}

export function buildFilteredUpcomingSchedule(params: {
  cases: LegalCase[];
  hearings: Array<CaseHearing & { caseNumber: string; caseTitle: string; clientName: string }>;
  tasks: Array<CaseTask & { caseNumber: string; caseTitle: string; clientName: string }>;
  appointments: LegalAppointment[];
  todayYemenIso?: string;
  priorityFilter?: SchedulePriorityLevel | 'all';
  courtFilter?: string;
  kindFilter?: 'all' | 'hearing' | 'task' | 'appointment';
  searchQuery?: string;
  includePastAndCompleted?: boolean;
}): UpcomingScheduleItem[] {
  const todayIso = params.todayYemenIso || getYemenTodayIso();
  const priorityFilter = params.priorityFilter || 'all';
  const courtFilter = (params.courtFilter || 'all').trim();
  const kindFilter = params.kindFilter || 'all';
  const q = (params.searchQuery || '').trim().toLowerCase();
  const caseCourtMap = new Map(params.cases.map((c) => [c.id, c.court?.trim() || '']));

  const items: UpcomingScheduleItem[] = [];

  if (kindFilter === 'all' || kindFilter === 'hearing') {
    for (const h of params.hearings) {
      if (!params.includePastAndCompleted && h.status === 'completed') continue;
      const iso = extractIsoDate(h.hearingDate) || h.hearingDate;
      const diff = iso ? calendarDaysBetweenIso(iso, todayIso) : null;
      if (!params.includePastAndCompleted && diff !== null && diff < 0 && h.status !== 'scheduled') {
        continue;
      }
      const court = (h.court || caseCourtMap.get(h.caseId) || 'محكمة غير محددة').trim();
      const priority = resolveHearingPriority(h, todayIso);
      items.push({
        id: `h_${h.id}`,
        kind: 'hearing',
        date: iso,
        title: `جلسة: ${h.caseTitle}`,
        caseId: h.caseId,
        caseNumber: h.caseNumber,
        caseTitle: h.caseTitle,
        clientName: h.clientName,
        court,
        priority,
        statusLabel:
          h.status === 'scheduled' ? 'مجدولة' : h.status === 'completed' ? 'منعقدة' : 'مؤجلة',
        actionOrNotes: h.nextAction || h.notes,
        daysDiff: diff,
      });
    }
  }

  if (kindFilter === 'all' || kindFilter === 'task') {
    for (const t of params.tasks) {
      if (!params.includePastAndCompleted && t.status === 'completed') continue;
      const iso = extractIsoDate(t.dueDate) || t.dueDate || todayIso;
      const diff = t.dueDate ? calendarDaysBetweenIso(iso, todayIso) : null;
      const court = (caseCourtMap.get(t.caseId) || 'غير مرتبط بمحكمة').trim();
      items.push({
        id: `t_${t.id}`,
        kind: 'task',
        date: iso,
        title: t.title,
        caseId: t.caseId,
        caseNumber: t.caseNumber,
        caseTitle: t.caseTitle,
        clientName: t.clientName,
        court,
        priority: t.priority,
        statusLabel:
          t.status === 'completed'
            ? 'مكتملة'
            : t.status === 'in_progress'
            ? 'قيد التنفيذ'
            : 'معلقة',
        actionOrNotes: t.assigneeName ? `المكلف: ${t.assigneeName}` : undefined,
        daysDiff: diff,
      });
    }
  }

  if (kindFilter === 'all' || kindFilter === 'appointment') {
    for (const a of params.appointments) {
      if (!params.includePastAndCompleted && (a.status === 'completed' || a.status === 'cancelled')) {
        continue;
      }
      const iso = extractIsoDate(a.date) || a.date;
      const diff = iso ? calendarDaysBetweenIso(iso, todayIso) : null;
      if (!params.includePastAndCompleted && diff !== null && diff < 0) continue;
      const court = (
        (a.caseId ? caseCourtMap.get(a.caseId) : '') ||
        a.location ||
        'المكتب / غير محدد'
      ).trim();
      const priority = resolveAppointmentPriority(a, todayIso);
      items.push({
        id: `a_${a.id}`,
        kind: 'appointment',
        date: iso,
        time: a.startTime,
        title: a.title,
        caseId: a.caseId,
        caseNumber: a.caseNumber,
        caseTitle: a.caseTitle,
        clientName: a.clientName,
        court,
        priority,
        statusLabel:
          a.status === 'completed' ? 'منجز' : a.status === 'cancelled' ? 'ملغى' : 'مجدول',
        actionOrNotes: a.legalBasis || a.notes,
        daysDiff: diff,
      });
    }
  }

  const filtered = items.filter((item) => {
    if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
    if (courtFilter !== 'all' && item.court !== courtFilter) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.court.toLowerCase().includes(q) ||
      (item.caseNumber || '').toLowerCase().includes(q) ||
      (item.caseTitle || '').toLowerCase().includes(q) ||
      (item.clientName || '').toLowerCase().includes(q) ||
      (item.actionOrNotes || '').toLowerCase().includes(q)
    );
  });

  filtered.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
  });

  return filtered;
}

export interface Critical24hAlertItem {
  id: string;
  kind: 'hearing' | 'task' | 'deadline';
  kindLabelAr: string;
  title: string;
  date: string;
  time: string;
  court: string;
  circuit?: string;
  caseId?: string;
  caseNumber?: string;
  clientName?: string;
  assigneeName?: string;
  notes?: string;
  priority: 'urgent' | 'high';
  timestampMs: number;
  hoursRemaining: number;
  minutesRemaining: number;
  isOverdue: boolean;
  countdownLabel: string;
}

function formatCritical24hCountdown(minutesRemaining: number, isOverdue: boolean): string {
  if (isOverdue) {
    return 'متأخر عن الموعد · يتطلب إجراءً فورياً';
  }
  if (minutesRemaining <= 5) {
    return 'حرج · الموعد الآن';
  }
  if (minutesRemaining < 60) {
    return `حرج · متبقي ${minutesRemaining} دقيقة`;
  }
  const hours = Math.round(minutesRemaining / 60);
  if (hours <= 1) {
    return 'حرج · متبقي ساعة واحدة';
  }
  if (hours === 2) {
    return 'حرج · متبقي ساعتان';
  }
  return `حرج · متبقي ${hours} ساعة`;
}

export function getCritical24HourAlerts(params: {
  hearings: Array<CaseHearing & { caseNumber?: string; caseTitle?: string; clientName?: string }>;
  tasks: Array<CaseTask & { caseNumber?: string; caseTitle?: string; clientName?: string }>;
  appointments?: LegalAppointment[];
  cases?: LegalCase[];
  nowMs?: number;
}): Critical24hAlertItem[] {
  const { hearings, tasks, appointments = [], cases = [], nowMs = Date.now() } = params;
  const caseMap = new Map(cases.map((c) => [c.id, c]));
  const maxAheadMs = nowMs + 24 * 3600_000;
  const minHearingOverdueMs = nowMs - 4 * 3600_000;
  const minTaskOverdueMs = nowMs - 72 * 3600_000;

  const items: Critical24hAlertItem[] = [];

  for (const h of hearings) {
    if (h.status !== 'scheduled') continue;
    const rawTimeMatch = h.hearingDate.match(/T(\d{2}:\d{2})/);
    const time = rawTimeMatch ? rawTimeMatch[1] : '09:00';
    const tsMs = parseYemenTimestampMs(h.hearingDate, time);
    if (tsMs === null || tsMs < minHearingOverdueMs || tsMs > maxAheadMs) continue;

    const linkedCase = caseMap.get(h.caseId);
    const cleanDate = extractIsoDate(h.hearingDate) || h.hearingDate;
    const diffMs = tsMs - nowMs;
    const isOverdue = diffMs < 0;
    const minutesRemaining = Math.max(0, Math.round(diffMs / 60_000));
    const hoursRemaining = Math.max(0, Math.round(diffMs / 3600_000));

    items.push({
      id: `crit_hr_${h.id}`,
      kind: 'hearing',
      kindLabelAr: 'جلسة محكمة حرجة',
      title: h.caseTitle || linkedCase?.title ? `جلسة: ${h.caseTitle || linkedCase?.title}` : 'جلسة قضائية',
      date: cleanDate,
      time,
      court: h.court || linkedCase?.court || 'المحكمة المختصة',
      circuit: h.circuit || linkedCase?.circuit,
      caseId: h.caseId,
      caseNumber: h.caseNumber || linkedCase?.caseNumber,
      clientName: h.clientName || linkedCase?.clientName,
      notes: h.nextAction || h.notes,
      priority: 'urgent',
      timestampMs: tsMs,
      hoursRemaining,
      minutesRemaining,
      isOverdue,
      countdownLabel: formatCritical24hCountdown(minutesRemaining, isOverdue),
    });
  }

  for (const t of tasks) {
    if (t.status === 'completed') continue;
    if (!t.dueDate) continue;

    const rawTimeMatch = t.dueDate.match(/T(\d{2}:\d{2})/);
    const time = rawTimeMatch ? rawTimeMatch[1] : '17:00';
    const tsMs = parseYemenTimestampMs(t.dueDate, time);
    if (tsMs === null || tsMs > maxAheadMs) continue;

    const isHighOrUrgent = t.priority === 'urgent' || t.priority === 'high';
    if (!isHighOrUrgent) continue;
    if (tsMs < minTaskOverdueMs) continue;

    const linkedCase = caseMap.get(t.caseId);
    const cleanDate = extractIsoDate(t.dueDate) || t.dueDate;
    const diffMs = tsMs - nowMs;
    const isOverdue = diffMs < 0;
    const minutesRemaining = Math.max(0, Math.round(diffMs / 60_000));
    const hoursRemaining = Math.max(0, Math.round(diffMs / 3600_000));

    items.push({
      id: `crit_tsk_${t.id}`,
      kind: 'task',
      kindLabelAr: t.priority === 'urgent' ? 'مهمة عاجلة' : 'مهمة عالية الأهمية',
      title: t.title,
      date: cleanDate,
      time,
      court: linkedCase?.court || 'متابعة ملف القضية',
      circuit: linkedCase?.circuit,
      caseId: t.caseId,
      caseNumber: t.caseNumber || linkedCase?.caseNumber,
      clientName: t.clientName || linkedCase?.clientName,
      assigneeName: t.assigneeName,
      notes: linkedCase?.requiredLawyerAction,
      priority: t.priority === 'urgent' || isOverdue || hoursRemaining <= 6 ? 'urgent' : 'high',
      timestampMs: tsMs,
      hoursRemaining,
      minutesRemaining,
      isOverdue,
      countdownLabel: formatCritical24hCountdown(minutesRemaining, isOverdue),
    });
  }

  for (const apt of appointments) {
    if (apt.status !== 'scheduled') continue;
    if (
      apt.appointmentType !== 'hearing' &&
      apt.appointmentType !== 'deadline' &&
      apt.appointmentType !== 'filing'
    ) {
      continue;
    }

    const time = apt.startTime && /^\d{2}:\d{2}$/.test(apt.startTime) ? apt.startTime : '09:00';
    const tsMs = parseYemenTimestampMs(apt.date, time);
    if (tsMs === null || tsMs < minHearingOverdueMs || tsMs > maxAheadMs) continue;

    const linkedCase = apt.caseId ? caseMap.get(apt.caseId) : undefined;
    const cleanDate = extractIsoDate(apt.date) || apt.date;
    const diffMs = tsMs - nowMs;
    const isOverdue = diffMs < 0;
    const minutesRemaining = Math.max(0, Math.round(diffMs / 60_000));
    const hoursRemaining = Math.max(0, Math.round(diffMs / 3600_000));
    const isDeadlineOrFiling = apt.appointmentType === 'deadline' || apt.appointmentType === 'filing';

    items.push({
      id: `crit_apt_${apt.id}`,
      kind: isDeadlineOrFiling ? 'deadline' : 'hearing',
      kindLabelAr:
        apt.appointmentType === 'deadline'
          ? 'مهلة قانونية حرجة'
          : apt.appointmentType === 'filing'
          ? 'موعد إيداع عاجل'
          : 'جلسة محكمة حرجة',
      title: apt.title,
      date: cleanDate,
      time,
      court: apt.location || linkedCase?.court || 'المحكمة المختصة',
      circuit: linkedCase?.circuit,
      caseId: apt.caseId,
      caseNumber: apt.caseNumber || linkedCase?.caseNumber,
      clientName: apt.clientName || linkedCase?.clientName,
      assigneeName: apt.assignedToName,
      notes: apt.legalBasis || apt.notes,
      priority: 'urgent',
      timestampMs: tsMs,
      hoursRemaining,
      minutesRemaining,
      isOverdue,
      countdownLabel: formatCritical24hCountdown(minutesRemaining, isOverdue),
    });
  }

  return items.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if (a.priority !== b.priority) return a.priority === 'urgent' ? -1 : 1;
    return a.timestampMs - b.timestampMs;
  });
}





