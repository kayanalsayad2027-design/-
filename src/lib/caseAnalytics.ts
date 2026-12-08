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



