import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  CheckCircle2,
  Trash2,
  ExternalLink,
  Briefcase,
  BookMarked,
  AlertTriangle,
  Edit3,
  Link2,
  FileCode,
  Printer,
  Filter,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  auth,
  connectGoogleCalendar,
  getGoogleCalendarAccessToken,
  setGoogleCalendarAccessToken,
} from '../lib/firebase.ts';
import {
  SCHEDULE_PRIORITY_LABELS_AR,
  buildFilteredUpcomingSchedule,
  extractAvailableCourts,
  resolveAppointmentPriority,
  resolveHearingPriority,
  type SchedulePriorityLevel,
} from '../lib/caseAnalytics.ts';
import {
  buildCalendarDiaryPrintHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
  type CalendarDiaryExportItem,
} from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  extractGoogleEventDate,
  extractGoogleEventTime,
  listGoogleCalendarEvents,
  updateGoogleCalendarEvent,
  type GoogleCalendarEvent,
} from '../services/googleCalendarService.ts';
import {
  addCaseTask,
  deleteAppointment,
  linkAppointmentGoogleEvent,
  saveAppointment,
  updateAppointmentStatus,
  type FirmCaseScheduleBundle,
} from '../services/firmService.ts';
import {
  YEMENI_DEADLINE_RULES,
  calculateYemeniDeadline,
} from '../lib/yemeniDeadlines.ts';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AppointmentType,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
} from '../types/legal.ts';

interface CalendarDiaryViewProps {
  firm: Firm;
  currentMember: FirmMember;
  members: FirmMember[];
  clients: ClientRecord[];
  cases: LegalCase[];
  appointments: LegalAppointment[];
  caseSchedules: FirmCaseScheduleBundle;
  calendarTokenVersion: number;
  onCalendarTokenChanged: () => void;
  onRefresh: () => Promise<void>;
  onOpenCase: (caseId: string) => void;
}

const ARABIC_WEEKDAYS = [
  'السبت',
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
];

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function formatDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const CalendarDiaryView: React.FC<CalendarDiaryViewProps> = ({
  firm,
  currentMember,
  members,
  clients,
  cases,
  appointments,
  caseSchedules,
  calendarTokenVersion,
  onCalendarTokenChanged,
  onRefresh,
  onOpenCase,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const todayIso = useMemo(() => formatDateIso(new Date()), []);

  const [viewMode, setViewMode] = useState<
    'all' | 'upcoming' | 'my_appointments' | 'diary' | 'deadlines'
  >('all');
  const [priorityFilter, setPriorityFilter] = useState<SchedulePriorityLevel | 'all'>('all');
  const [courtFilter, setCourtFilter] = useState<string>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'hearing' | 'task' | 'appointment'>('all');
  const [filterSearchQuery, setFilterSearchQuery] = useState('');
  const [includePastUpcoming, setIncludePastUpcoming] = useState(false);
  const [cursorMonth, setCursorMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(todayIso);

  // Google Calendar state
  const [googleEvents, setGoogleEvents] = useState<GoogleCalendarEvent[]>([]);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  // Appointment / Diary form state
  const [showForm, setShowForm] = useState(false);
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<AppointmentType>('meeting');
  const [formDate, setFormDate] = useState(todayIso);
  const [formStartTime, setFormStartTime] = useState('09:00');
  const [formEndTime, setFormEndTime] = useState('10:00');
  const [formLocation, setFormLocation] = useState('');
  const [formCaseId, setFormCaseId] = useState('');
  const [formClientId, setFormClientId] = useState('');
  const [formAssignedUid, setFormAssignedUid] = useState(currentMember.uid);
  const [formIsPersonal, setFormIsPersonal] = useState(false);
  const [formReminderMinutes, setFormReminderMinutes] = useState(60);
  const [formLegalBasis, setFormLegalBasis] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formGoogleEventId, setFormGoogleEventId] = useState('');
  const [formSyncGoogle, setFormSyncGoogle] = useState(false);
  const [savingForm, setSavingForm] = useState(false);

  // Quick deadline calculator state
  const [deadlineRuleId, setDeadlineRuleId] = useState(YEMENI_DEADLINE_RULES[0].id);
  const [deadlineStartDate, setDeadlineStartDate] = useState(todayIso);
  const [deadlineCaseId, setDeadlineCaseId] = useState('');
  const [deadlineSyncGoogle, setDeadlineSyncGoogle] = useState(false);

  // Mandatory explicit confirmation dialog state for mutating/deleting Google Calendar data
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [wordPreviewConfig, setWordPreviewConfig] = useState<{
    key: string;
    title: string;
    statusLabel: string;
    summaryRows: Array<{ label: string; value: string }>;
    tableColumns: string[];
    tableRows: string[][];
    content: string;
    fileNamePrefix: string;
  } | null>(null);

  const hasGoogleToken = useMemo(() => {
    void calendarTokenVersion;
    return Boolean(getGoogleCalendarAccessToken());
  }, [calendarTokenVersion]);

  const monthRangeIso = useMemo(() => {
    const start = new Date(Date.UTC(cursorMonth.getFullYear(), cursorMonth.getMonth(), 1, 0, 0, 0));
    const end = new Date(Date.UTC(cursorMonth.getFullYear(), cursorMonth.getMonth() + 1, 0, 23, 59, 59));
    return {
      timeMin: start.toISOString(),
      timeMax: end.toISOString(),
    };
  }, [cursorMonth]);

  const loadGoogleMonth = useCallback(async () => {
    const token = getGoogleCalendarAccessToken();
    if (!token) {
      setGoogleEvents([]);
      return;
    }
    setGoogleLoading(true);
    setGoogleError('');
    try {
      const items = await listGoogleCalendarEvents(
        token,
        monthRangeIso.timeMin,
        monthRangeIso.timeMax
      );
      setGoogleEvents(items);
    } catch (err) {
      if (err instanceof Error && err.message === 'GOOGLE_CALENDAR_AUTH_EXPIRED') {
        setGoogleCalendarAccessToken(null);
        onCalendarTokenChanged();
        setGoogleError('انتهت صلاحية جلسة Google Calendar. يرجى إعادة الربط للمزامنة.');
      } else {
        setGoogleError(err instanceof Error ? err.message : 'تعذر جلب أحداث تقويم Google.');
      }
    } finally {
      setGoogleLoading(false);
    }
  }, [monthRangeIso.timeMax, monthRangeIso.timeMin, onCalendarTokenChanged]);

  useEffect(() => {
    if (hasGoogleToken) {
      void loadGoogleMonth();
    }
  }, [hasGoogleToken, loadGoogleMonth]);

  const handleConnectGoogleCalendar = async () => {
    setGoogleError('');
    setActionMsg('');
    try {
      await connectGoogleCalendar();
      onCalendarTokenChanged();
      setActionMsg('تم ربط حساب Google Calendar بنجاح.');
    } catch (err) {
      setGoogleError(
        err instanceof Error ? err.message : 'تعذر إتمام الربط مع Google Calendar.'
      );
    }
  };

  // Build RTL month grid (Week starts Saturday: JS getDay() 6 -> index 0)
  const monthCells = useMemo(() => {
    const year = cursorMonth.getFullYear();
    const month = cursorMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const totalDays = new Date(year, month + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 1) % 7; // Saturday = 0

    const cells: Array<{ dateIso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateIso: null, dayNum: null });
    }
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        dateIso: formatDateIso(new Date(year, month, d)),
        dayNum: d,
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ dateIso: null, dayNum: null });
    }
    return cells;
  }, [cursorMonth]);

  const caseCourtMap = useMemo(
    () => new Map(cases.map((c) => [c.id, (c.court || '').trim()])),
    [cases]
  );

  const availableCourts = useMemo(
    () =>
      extractAvailableCourts({
        cases,
        hearings: caseSchedules.hearings,
        appointments,
      }),
    [appointments, caseSchedules.hearings, cases]
  );

  const hasActiveFilters =
    priorityFilter !== 'all' ||
    courtFilter !== 'all' ||
    kindFilter !== 'all' ||
    filterSearchQuery.trim().length > 0;

  const resetScheduleFilters = () => {
    setPriorityFilter('all');
    setCourtFilter('all');
    setKindFilter('all');
    setFilterSearchQuery('');
  };

  // Filtered appointments based on viewMode + priority + court + kind + search
  const visibleAppointments = useMemo(() => {
    const q = filterSearchQuery.trim().toLowerCase();
    return appointments.filter((a) => {
      if (viewMode === 'my_appointments') {
        const isMine =
          a.assignedToUid === currentMember.uid ||
          (a.isPersonal && a.createdByUid === currentMember.uid);
        if (!isMine) return false;
      }
      if (viewMode === 'diary') {
        const isDiary =
          a.appointmentType === 'diary_note' ||
          a.appointmentType === 'meeting' ||
          a.appointmentType === 'filing';
        if (!isDiary) return false;
      }
      if (kindFilter !== 'all' && kindFilter !== 'appointment') return false;
      if (priorityFilter !== 'all') {
        const p = resolveAppointmentPriority(a, todayIso);
        if (p !== priorityFilter) return false;
      }
      if (courtFilter !== 'all') {
        const effectiveCourt = (
          (a.caseId ? caseCourtMap.get(a.caseId) : '') ||
          a.location ||
          ''
        ).trim();
        if (effectiveCourt !== courtFilter) return false;
      }
      if (q) {
        const hay = `${a.title} ${a.caseNumber || ''} ${a.caseTitle || ''} ${a.clientName || ''} ${a.location || ''} ${a.notes || ''} ${a.legalBasis || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    appointments,
    caseCourtMap,
    courtFilter,
    currentMember.uid,
    filterSearchQuery,
    kindFilter,
    priorityFilter,
    todayIso,
    viewMode,
  ]);

  const filteredCaseHearings = useMemo(() => {
    if (viewMode !== 'all' && viewMode !== 'upcoming') return [];
    if (kindFilter !== 'all' && kindFilter !== 'hearing') return [];
    const q = filterSearchQuery.trim().toLowerCase();
    return caseSchedules.hearings.filter((h) => {
      if (priorityFilter !== 'all') {
        const p = resolveHearingPriority(h, todayIso);
        if (p !== priorityFilter) return false;
      }
      if (courtFilter !== 'all') {
        const effectiveCourt = (h.court || caseCourtMap.get(h.caseId) || '').trim();
        if (effectiveCourt !== courtFilter) return false;
      }
      if (q) {
        const hay = `${h.caseTitle} ${h.caseNumber} ${h.clientName} ${h.court || ''} ${h.notes || ''} ${h.nextAction || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    caseCourtMap,
    caseSchedules.hearings,
    courtFilter,
    filterSearchQuery,
    kindFilter,
    priorityFilter,
    todayIso,
    viewMode,
  ]);

  const filteredCaseTasks = useMemo(() => {
    if (viewMode !== 'all' && viewMode !== 'upcoming') return [];
    if (kindFilter !== 'all' && kindFilter !== 'task') return [];
    const q = filterSearchQuery.trim().toLowerCase();
    return caseSchedules.tasks.filter((t) => {
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (courtFilter !== 'all') {
        const effectiveCourt = (caseCourtMap.get(t.caseId) || '').trim();
        if (effectiveCourt !== courtFilter) return false;
      }
      if (q) {
        const hay = `${t.title} ${t.caseTitle} ${t.caseNumber} ${t.clientName} ${t.assigneeName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    caseCourtMap,
    caseSchedules.tasks,
    courtFilter,
    filterSearchQuery,
    kindFilter,
    priorityFilter,
    viewMode,
  ]);

  const filteredUpcomingSchedule = useMemo(
    () =>
      buildFilteredUpcomingSchedule({
        cases,
        hearings: caseSchedules.hearings,
        tasks: caseSchedules.tasks,
        appointments,
        todayYemenIso: todayIso,
        priorityFilter,
        courtFilter,
        kindFilter,
        searchQuery: filterSearchQuery,
        includePastAndCompleted: includePastUpcoming,
      }),
    [
      appointments,
      caseSchedules.hearings,
      caseSchedules.tasks,
      cases,
      courtFilter,
      filterSearchQuery,
      includePastUpcoming,
      kindFilter,
      priorityFilter,
      todayIso,
    ]
  );

  const linkedGoogleEventIds = useMemo(() => {
    return new Set(
      appointments.map((a) => a.googleCalendarEventId).filter((id): id is string => Boolean(id))
    );
  }, [appointments]);

  // Map counts per date for the calendar grid
  const countsByDate = useMemo(() => {
    const map = new Map<
      string,
      { hearings: number; appointments: number; tasks: number; google: number }
    >();
    const bump = (
      date: string | undefined,
      key: 'hearings' | 'appointments' | 'tasks' | 'google'
    ) => {
      if (!date) return;
      const cur = map.get(date) || { hearings: 0, appointments: 0, tasks: 0, google: 0 };
      cur[key] += 1;
      map.set(date, cur);
    };

    if (viewMode === 'all' || viewMode === 'upcoming') {
      for (const h of filteredCaseHearings) bump(h.hearingDate, 'hearings');
      for (const t of filteredCaseTasks) bump(t.dueDate, 'tasks');
    }
    for (const a of visibleAppointments) bump(a.date, 'appointments');
    if ((viewMode === 'all' || viewMode === 'upcoming' || viewMode === 'my_appointments') && !hasActiveFilters) {
      for (const g of googleEvents) {
        if (!linkedGoogleEventIds.has(g.id)) {
          bump(extractGoogleEventDate(g), 'google');
        }
      }
    }
    return map;
  }, [
    filteredCaseHearings,
    filteredCaseTasks,
    googleEvents,
    hasActiveFilters,
    linkedGoogleEventIds,
    viewMode,
    visibleAppointments,
  ]);

  const dayHearings = useMemo(
    () =>
      viewMode === 'all' || viewMode === 'upcoming'
        ? filteredCaseHearings.filter((h) => h.hearingDate === selectedDate)
        : [],
    [filteredCaseHearings, selectedDate, viewMode]
  );

  const dayTasks = useMemo(
    () =>
      viewMode === 'all' || viewMode === 'upcoming'
        ? filteredCaseTasks.filter((t) => t.dueDate === selectedDate)
        : [],
    [filteredCaseTasks, selectedDate, viewMode]
  );

  const dayAppointments = useMemo(
    () => visibleAppointments.filter((a) => a.date === selectedDate),
    [selectedDate, visibleAppointments]
  );

  const dayGoogleEvents = useMemo(
    () =>
      hasActiveFilters
        ? []
        : googleEvents.filter(
            (g) => extractGoogleEventDate(g) === selectedDate && !linkedGoogleEventIds.has(g.id)
          ),
    [googleEvents, hasActiveFilters, linkedGoogleEventIds, selectedDate]
  );

  const deadlineCalc = useMemo(() => {
    try {
      return calculateYemeniDeadline(deadlineRuleId, deadlineStartDate);
    } catch {
      return null;
    }
  }, [deadlineRuleId, deadlineStartDate]);

  const openNewAppointmentForm = (prefill?: Partial<{
    title: string;
    appointmentType: AppointmentType;
    date: string;
    startTime: string;
    location: string;
    notes: string;
    googleCalendarEventId: string;
    isPersonal: boolean;
  }>) => {
    setEditingAppointmentId(null);
    setFormTitle(prefill?.title || '');
    setFormType(prefill?.appointmentType || (viewMode === 'diary' ? 'diary_note' : 'meeting'));
    setFormDate(prefill?.date || selectedDate);
    setFormStartTime(prefill?.startTime || '09:00');
    setFormEndTime('10:00');
    setFormLocation(prefill?.location || '');
    setFormCaseId('');
    setFormClientId('');
    setFormAssignedUid(currentMember.uid);
    setFormIsPersonal(prefill?.isPersonal ?? viewMode === 'my_appointments');
    setFormReminderMinutes(60);
    setFormLegalBasis('');
    setFormNotes(prefill?.notes || '');
    setFormGoogleEventId(prefill?.googleCalendarEventId || '');
    setFormSyncGoogle(hasGoogleToken && !prefill?.googleCalendarEventId);
    setShowForm(true);
  };

  const openEditAppointmentForm = (apt: LegalAppointment) => {
    setEditingAppointmentId(apt.id);
    setFormTitle(apt.title);
    setFormType(apt.appointmentType);
    setFormDate(apt.date);
    setFormStartTime(apt.startTime || '');
    setFormEndTime(apt.endTime || '');
    setFormLocation(apt.location || '');
    setFormCaseId(apt.caseId || '');
    setFormClientId(apt.clientId || '');
    setFormAssignedUid(apt.assignedToUid);
    setFormIsPersonal(apt.isPersonal);
    setFormReminderMinutes(apt.reminderMinutes);
    setFormLegalBasis(apt.legalBasis || '');
    setFormNotes(apt.notes || '');
    setFormGoogleEventId(apt.googleCalendarEventId || '');
    setFormSyncGoogle(false);
    setShowForm(true);
  };

  const handleSaveAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDate) return;
    const selectedCaseObj = cases.find((c) => c.id === formCaseId);
    const selectedClientObj =
      clients.find((cl) => cl.id === (formClientId || selectedCaseObj?.clientId)) || undefined;
    const assignedMember =
      members.find((m) => m.uid === formAssignedUid) || currentMember;

    const persistAppointment = async (syncWithGoogle: boolean) => {
      setSavingForm(true);
      setGoogleError('');
      setActionMsg('');
      try {
        let gEventId = formGoogleEventId.trim();
        if (syncWithGoogle) {
          const token = getGoogleCalendarAccessToken();
          if (!token) {
            throw new Error('يرجى ربط Google Calendar أولاً للمزامنة.');
          }
          const payload = {
            summary: selectedCaseObj
              ? `${formTitle.trim()} — قضية ${selectedCaseObj.caseNumber}`
              : formTitle.trim(),
            description: [
              `المكتب: ${firm.name}`,
              `النوع: ${APPOINTMENT_TYPE_LABELS_AR[formType]}`,
              selectedCaseObj ? `القضية: ${selectedCaseObj.title} (${selectedCaseObj.caseNumber})` : '',
              selectedClientObj ? `الموكل: ${selectedClientObj.fullName}` : '',
              formLegalBasis ? `الأساس القانوني: ${formLegalBasis}` : '',
              formNotes ? `ملاحظات المفكرة:\n${formNotes}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
            location: formLocation.trim() || selectedCaseObj?.court || '',
            date: formDate,
            startTime: formStartTime || undefined,
            endTime: formEndTime || undefined,
            reminderMinutes: formReminderMinutes,
          };

          if (gEventId) {
            await updateGoogleCalendarEvent(token, gEventId, payload);
          } else {
            const created = await createGoogleCalendarEvent(token, payload);
            gEventId = created.id;
          }
        }

        await saveAppointment(
          firm.id,
          {
            id: editingAppointmentId || undefined,
            title: formTitle.trim(),
            appointmentType: formType,
            date: formDate,
            startTime: formStartTime || undefined,
            endTime: formEndTime || undefined,
            location: formLocation.trim() || undefined,
            notes: formNotes.trim() || undefined,
            legalBasis: formLegalBasis.trim() || undefined,
            caseId: selectedCaseObj?.id,
            caseNumber: selectedCaseObj?.caseNumber,
            caseTitle: selectedCaseObj?.title,
            clientId: selectedClientObj?.id,
            clientName: selectedClientObj?.fullName,
            assignedToUid: assignedMember.uid,
            assignedToName: assignedMember.displayName,
            isPersonal: formIsPersonal,
            reminderMinutes: Number(formReminderMinutes) || 60,
            status: 'scheduled',
            googleCalendarEventId: gEventId || undefined,
            createdByUid: currentMember.uid,
          },
          currentMember.email,
          { actorUid: currentMember.uid, actorName: currentMember.displayName }
        );

        setSelectedDate(formDate);
        setShowForm(false);
        await onRefresh();
        if (hasGoogleToken) {
          await loadGoogleMonth();
        }
        setActionMsg('تم حفظ الموعد في المفكرة القانونية بنجاح.');
      } catch (err) {
        if (err instanceof Error && err.message === 'GOOGLE_CALENDAR_AUTH_EXPIRED') {
          setGoogleCalendarAccessToken(null);
          onCalendarTokenChanged();
          setGoogleError('انتهت جلسة Google Calendar. يرجى إعادة الربط.');
        } else {
          setGoogleError(err instanceof Error ? err.message : 'تعذر حفظ الموعد.');
        }
      } finally {
        setSavingForm(false);
      }
    };

    // Mandatory explicit confirmation when updating an existing Google Calendar event
    if (formSyncGoogle && formGoogleEventId.trim()) {
      setConfirmDialog({
        title: 'تأكيد تحديث حدث في Google Calendar',
        message: `هل تريد تحديث الحدث "${formTitle.trim()}" بتاريخ ${formDate} داخل تقويم Google Calendar الخاص بك؟`,
        confirmLabel: 'تأكيد التحديث والمزامنة',
        onConfirm: async () => {
          await persistAppointment(true);
        },
      });
      return;
    }

    await persistAppointment(formSyncGoogle);
  };

  const handlePushHearingToGoogle = async (
    h: FirmCaseScheduleBundle['hearings'][number]
  ) => {
    const token = getGoogleCalendarAccessToken();
    if (!token) {
      setGoogleError('يرجى الضغط على زر ربط Google Calendar أعلاه لترحيل الجلسة.');
      return;
    }
    setGoogleError('');
    setActionMsg('');
    try {
      const created = await createGoogleCalendarEvent(token, {
        summary: `جلسة محكمة: ${h.caseTitle} (${h.caseNumber})`,
        description: [
          `المكتب: ${firm.name}`,
          `الموكل: ${h.clientName}`,
          h.notes ? `ملاحظات الجلسة: ${h.notes}` : '',
          h.nextAction ? `الإجراء المطلوب: ${h.nextAction}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        location: `${h.court || ''} ${h.circuit ? `(${h.circuit})` : ''}`.trim(),
        date: h.hearingDate,
        startTime: '09:00',
        endTime: '10:30',
        reminderMinutes: 1440,
      });

      await saveAppointment(
        firm.id,
        {
          title: `جلسة: ${h.caseTitle}`,
          appointmentType: 'hearing',
          date: h.hearingDate,
          startTime: '09:00',
          endTime: '10:30',
          location: h.court || '',
          notes: [h.notes, h.nextAction ? `الإجراء القادم: ${h.nextAction}` : '']
            .filter(Boolean)
            .join('\n'),
          caseId: h.caseId,
          caseNumber: h.caseNumber,
          caseTitle: h.caseTitle,
          clientName: h.clientName,
          assignedToUid: currentMember.uid,
          assignedToName: currentMember.displayName,
          isPersonal: false,
          reminderMinutes: 1440,
          status: h.status === 'completed' ? 'completed' : 'scheduled',
          googleCalendarEventId: created.id,
          createdByUid: currentMember.uid,
          },
          currentMember.email,
          { actorUid: currentMember.uid, actorName: currentMember.displayName }
        );

      await onRefresh();
      await loadGoogleMonth();
      setActionMsg(`تم ترحيل جلسة القضية ${h.caseNumber} إلى Google Calendar والمفكرة.`);
    } catch (err) {
      if (err instanceof Error && err.message === 'GOOGLE_CALENDAR_AUTH_EXPIRED') {
        setGoogleCalendarAccessToken(null);
        onCalendarTokenChanged();
        setGoogleError('انتهت جلسة Google Calendar. يرجى إعادة الربط.');
      } else {
        setGoogleError(err instanceof Error ? err.message : 'تعذر ترحيل الجلسة.');
      }
    }
  };

  const handleSyncAppointmentToGoogle = async (apt: LegalAppointment) => {
    const token = getGoogleCalendarAccessToken();
    if (!token) {
      setGoogleError('يرجى ربط Google Calendar أولاً للمزامنة.');
      return;
    }

    const executeSync = async (isUpdate: boolean) => {
      setGoogleError('');
      setActionMsg('');
      const payload = {
        summary: apt.caseNumber ? `${apt.title} — قضية ${apt.caseNumber}` : apt.title,
        description: [
          `المكتب: ${firm.name}`,
          `النوع: ${APPOINTMENT_TYPE_LABELS_AR[apt.appointmentType]}`,
          apt.caseTitle ? `القضية: ${apt.caseTitle}` : '',
          apt.clientName ? `الموكل: ${apt.clientName}` : '',
          apt.legalBasis ? `الأساس القانوني: ${apt.legalBasis}` : '',
          apt.notes || '',
        ]
          .filter(Boolean)
          .join('\n'),
        location: apt.location || '',
        date: apt.date,
        startTime: apt.startTime,
        endTime: apt.endTime,
        reminderMinutes: apt.reminderMinutes,
      };
      if (isUpdate && apt.googleCalendarEventId) {
        await updateGoogleCalendarEvent(token, apt.googleCalendarEventId, payload);
        setActionMsg(`تم تحديث الموعد "${apt.title}" في Google Calendar.`);
      } else {
        const created = await createGoogleCalendarEvent(token, payload);
        await linkAppointmentGoogleEvent(firm.id, apt.id, created.id);
        setActionMsg(`تمت إضافة الموعد "${apt.title}" إلى Google Calendar.`);
      }
      await onRefresh();
      await loadGoogleMonth();
    };

    if (apt.googleCalendarEventId) {
      setConfirmDialog({
        title: 'تأكيد تعديل حدث في Google Calendar',
        message: `سيتم تحديث بيانات الحدث "${apt.title}" بتاريخ ${apt.date} في تقويم Google Calendar الخاص بك.`,
        confirmLabel: 'تأكيد التحديث',
        onConfirm: async () => executeSync(true),
      });
    } else {
      try {
        await executeSync(false);
      } catch (err) {
        if (err instanceof Error && err.message === 'GOOGLE_CALENDAR_AUTH_EXPIRED') {
          setGoogleCalendarAccessToken(null);
          onCalendarTokenChanged();
          setGoogleError('انتهت جلسة Google Calendar. يرجى إعادة الربط.');
        } else {
          setGoogleError(err instanceof Error ? err.message : 'تعذر الترحيل إلى Google Calendar.');
        }
      }
    }
  };

  const handleDeleteAppointmentRequest = (apt: LegalAppointment) => {
    const hasLinkedGoogle = Boolean(apt.googleCalendarEventId && getGoogleCalendarAccessToken());
    setConfirmDialog({
      title: hasLinkedGoogle
        ? 'تأكيد حذف الموعد من المفكرة و Google Calendar'
        : 'تأكيد حذف الموعد من المفكرة القانونية',
      message: hasLinkedGoogle
        ? `هل أنت متأكد من حذف "${apt.title}" (${apt.date}) نهائياً من المفكرة القانونية ومن تقويم Google Calendar المرتبط؟`
        : `هل أنت متأكد من حذف "${apt.title}" (${apt.date}) نهائياً من المفكرة القانونية؟`,
      confirmLabel: 'حذف نهائي',
      danger: true,
      onConfirm: async () => {
        const token = getGoogleCalendarAccessToken();
        if (apt.googleCalendarEventId && token) {
          try {
            await deleteGoogleCalendarEvent(token, apt.googleCalendarEventId);
          } catch (err) {
            if (err instanceof Error && err.message === 'GOOGLE_CALENDAR_AUTH_EXPIRED') {
              setGoogleCalendarAccessToken(null);
              onCalendarTokenChanged();
            }
          }
        }
        await deleteAppointment(firm.id, apt.id);
        await onRefresh();
        if (hasGoogleToken) await loadGoogleMonth();
        setActionMsg('تم حذف الموعد.');
      },
    });
  };

  const handleDeleteGoogleOnlyEventRequest = (g: GoogleCalendarEvent) => {
    const dateStr = extractGoogleEventDate(g);
    setConfirmDialog({
      title: 'تأكيد حذف حدث من Google Calendar',
      message: `هل تريد حذف الحدث "${g.summary || 'بدون عنوان'}" (${dateStr}) من تقويم Google Calendar الخاص بك؟ لا يمكن التراجع عن هذا الإجراء.`,
      confirmLabel: 'حذف من Google Calendar',
      danger: true,
      onConfirm: async () => {
        const token = getGoogleCalendarAccessToken();
        if (!token) throw new Error('انتهت جلسة Google Calendar.');
        await deleteGoogleCalendarEvent(token, g.id);
        await loadGoogleMonth();
        setActionMsg('تم حذف الحدث من Google Calendar.');
      },
    });
  };

  const handleSaveCalculatedDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deadlineCalc) return;
    const caseObj = cases.find((c) => c.id === deadlineCaseId);
    setSavingForm(true);
    setGoogleError('');
    setActionMsg('');
    try {
      let googleEventId = '';
      if (deadlineSyncGoogle) {
        const token = getGoogleCalendarAccessToken();
        if (!token) {
          throw new Error('يرجى ربط Google Calendar أولاً للمزامنة.');
        }
        const created = await createGoogleCalendarEvent(token, {
          summary: caseObj
            ? `آخر موعد نظامي: ${deadlineCalc.rule.title} — قضية ${caseObj.caseNumber}`
            : `آخر موعد نظامي: ${deadlineCalc.rule.title}`,
          description: [
            `الأساس القانوني: ${deadlineCalc.rule.legalBasis} — ${deadlineCalc.rule.lawTitle}`,
            `تاريخ البدء: ${deadlineCalc.startDate}`,
            caseObj ? `القضية: ${caseObj.title} (${caseObj.caseNumber})` : '',
            deadlineCalc.rule.notes,
          ]
            .filter(Boolean)
            .join('\n'),
          date: deadlineCalc.dueDate,
          startTime: '08:30',
          endTime: '09:30',
          reminderMinutes: 1440,
        });
        googleEventId = created.id;
      }

      if (caseObj) {
        await addCaseTask(
          firm.id,
          caseObj.id,
          {
            title: `ميعاد: ${deadlineCalc.rule.title} (${deadlineCalc.rule.legalBasis})`,
            assigneeName: caseObj.leadLawyerName,
            dueDate: deadlineCalc.dueDate,
            priority:
              deadlineCalc.urgency === 'urgent' || deadlineCalc.urgency === 'expired'
                ? 'urgent'
                : 'high',
            status: 'pending',
            createdByUid: currentMember.uid,
          },
          currentMember.displayName
        );
      }

      await saveAppointment(
        firm.id,
        {
          title: `ميعاد: ${deadlineCalc.rule.title}`,
          appointmentType: 'deadline',
          date: deadlineCalc.dueDate,
          startTime: '08:30',
          endTime: '09:30',
          legalBasis: `${deadlineCalc.rule.legalBasis} — ${deadlineCalc.rule.lawTitle}`,
          notes: deadlineCalc.rule.notes,
          caseId: caseObj?.id,
          caseNumber: caseObj?.caseNumber,
          caseTitle: caseObj?.title,
          clientId: caseObj?.clientId,
          clientName: caseObj?.clientName,
          assignedToUid: currentMember.uid,
          assignedToName: currentMember.displayName,
          isPersonal: false,
          reminderMinutes: 1440,
          status: 'scheduled',
          googleCalendarEventId: googleEventId || undefined,
          createdByUid: currentMember.uid,
          },
          currentMember.email,
          { actorUid: currentMember.uid, actorName: currentMember.displayName }
        );

      setSelectedDate(deadlineCalc.dueDate);
      setCursorMonth(
        new Date(
          Number(deadlineCalc.dueDate.slice(0, 4)),
          Number(deadlineCalc.dueDate.slice(5, 7)) - 1,
          1
        )
      );
      await onRefresh();
      if (hasGoogleToken) await loadGoogleMonth();
      setActionMsg(`تم تثبيت الموعد النظامي بتاريخ ${deadlineCalc.dueDate} في التقويم والمفكرة.`);
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'تعذر حفظ الميعاد النظامي.');
    } finally {
      setSavingForm(false);
    }
  };

  const monthPrefix = useMemo(() => {
    const y = cursorMonth.getFullYear();
    const m = String(cursorMonth.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }, [cursorMonth]);

  const collectExportItems = useCallback(
    (scope: 'day' | 'month' | 'upcoming'): CalendarDiaryExportItem[] => {
      if (scope === 'upcoming') {
        return filteredUpcomingSchedule.map((item) => ({
          date: item.date,
          time: item.time || '—',
          categoryLabel: `${
            item.kind === 'hearing'
              ? 'جلسة محكمة'
              : item.kind === 'task'
              ? 'مهمة / ميعاد'
              : 'موعد قانوني'
          } (${SCHEDULE_PRIORITY_LABELS_AR[item.priority]})`,
          title: item.title,
          location: item.court,
          caseOrClient: [item.caseNumber ? `قضية ${item.caseNumber}` : '', item.clientName || '']
            .filter(Boolean)
            .join(' · '),
          notesOrAction: item.actionOrNotes || item.statusLabel,
        }));
      }

      const matchesScope = (dateStr?: string) =>
        Boolean(dateStr) &&
        (scope === 'day' ? dateStr === selectedDate : dateStr!.startsWith(monthPrefix));

      const items: CalendarDiaryExportItem[] = [];

      if (viewMode === 'all' || viewMode === 'upcoming') {
        for (const h of filteredCaseHearings) {
          if (!matchesScope(h.hearingDate)) continue;
          const prio = SCHEDULE_PRIORITY_LABELS_AR[resolveHearingPriority(h, todayIso)];
          items.push({
            date: h.hearingDate,
            time: 'صباحاً',
            categoryLabel: `جلسة محكمة (${prio})`,
            title: h.caseTitle,
            location: `${h.court || caseCourtMap.get(h.caseId) || 'محكمة'}${h.circuit ? ` (${h.circuit})` : ''}`,
            caseOrClient: `${h.caseNumber} · ${h.clientName}`,
            notesOrAction: h.nextAction || h.notes || 'متابعة الجلسة',
          });
        }
        for (const t of filteredCaseTasks) {
          if (!matchesScope(t.dueDate)) continue;
          items.push({
            date: t.dueDate!,
            time: '—',
            categoryLabel: `مهمة (${SCHEDULE_PRIORITY_LABELS_AR[t.priority]})`,
            title: t.title,
            location: caseCourtMap.get(t.caseId) || (t.assigneeName ? `المكلف: ${t.assigneeName}` : 'المكتب'),
            caseOrClient: t.caseNumber ? `قضية ${t.caseNumber}` : 'ملف قضية',
            notesOrAction: t.status === 'completed' ? 'منجزة' : 'قيد المتابعة',
          });
        }
      }

      for (const a of visibleAppointments) {
        if (!matchesScope(a.date)) continue;
        const prio = SCHEDULE_PRIORITY_LABELS_AR[resolveAppointmentPriority(a, todayIso)];
        items.push({
          date: a.date,
          time: a.startTime ? `${a.startTime}${a.endTime ? ` - ${a.endTime}` : ''}` : '—',
          categoryLabel: `${APPOINTMENT_TYPE_LABELS_AR[a.appointmentType] || 'موعد قانوني'} (${prio})`,
          title: a.title,
          location: (a.caseId ? caseCourtMap.get(a.caseId) : '') || a.location || '—',
          caseOrClient: [a.caseNumber ? `قضية ${a.caseNumber}` : '', a.clientName || '']
            .filter(Boolean)
            .join(' · '),
          notesOrAction: [a.legalBasis ? `السند: ${a.legalBasis}` : '', a.notes || '']
            .filter(Boolean)
            .join(' — '),
        });
      }

      if ((viewMode === 'all' || viewMode === 'my_appointments') && !hasActiveFilters) {
        for (const g of googleEvents) {
          if (linkedGoogleEventIds.has(g.id)) continue;
          const gDate = extractGoogleEventDate(g);
          if (!matchesScope(gDate)) continue;
          items.push({
            date: gDate,
            time: extractGoogleEventTime(g) || '—',
            categoryLabel: 'Google Calendar',
            title: g.summary || 'حدث مجدول',
            location: g.location || '—',
            caseOrClient: 'تقويم مرتبط',
            notesOrAction: g.description ? g.description.slice(0, 140) : '—',
          });
        }
      }

      items.sort((a, b) => {
        const cmp = a.date.localeCompare(b.date);
        if (cmp !== 0) return cmp;
        return a.time.localeCompare(b.time);
      });
      return items;
    },
    [
      caseCourtMap,
      filteredCaseHearings,
      filteredCaseTasks,
      filteredUpcomingSchedule,
      googleEvents,
      hasActiveFilters,
      linkedGoogleEventIds,
      monthPrefix,
      selectedDate,
      todayIso,
      viewMode,
      visibleAppointments,
    ]
  );

  const handleExportDiaryPdf = (scope: 'day' | 'month' | 'upcoming') => {
    setGoogleError('');
    const items = collectExportItems(scope);
    const scopeLabel =
      scope === 'day'
        ? `مفكرة يوم ${selectedDate}`
        : scope === 'upcoming'
        ? `الجدول المفلتر للجلسات والمهام القادمة`
        : `جدول شهر ${ARABIC_MONTHS[cursorMonth.getMonth()]} ${cursorMonth.getFullYear()}`;
    const title =
      scope === 'day'
        ? `المفكرة القانونية ليوم (${selectedDate})`
        : scope === 'upcoming'
        ? `كشف الجلسات والمهام القادمة المفلتر`
        : `كشف الجلسات والمواعيد لشهر ${ARABIC_MONTHS[cursorMonth.getMonth()]} ${cursorMonth.getFullYear()}`;
    const html = buildCalendarDiaryPrintHtml({
      letterhead: resolveFirmLetterhead(firm),
      title,
      scopeLabel,
      preparedBy: currentMember.displayName || currentMember.email,
      items,
    });
    printOfficialHtmlDocument(html, `${title} - ${firm.name}`);
  };

  const handleExportDiaryDocx = (scope: 'day' | 'month' | 'upcoming') => {
    const items = collectExportItems(scope);
    if (items.length === 0) {
      setGoogleError('لا توجد جلسات أو مواعيد مطابقة في هذا النطاق لتصديرها إلى Word.');
      return;
    }
    setGoogleError('');
    setActionMsg('');

    const scopeLabel =
      scope === 'day'
        ? `مفكرة يوم ${selectedDate}`
        : scope === 'upcoming'
        ? `الجلسات والمهام القادمة (${courtFilter === 'all' ? 'جميع المحاكم' : courtFilter})`
        : `جدول شهر ${ARABIC_MONTHS[cursorMonth.getMonth()]} ${cursorMonth.getFullYear()}`;
    const title =
      scope === 'day'
        ? `المفكرة القانونية ليوم ${selectedDate}`
        : scope === 'upcoming'
        ? `كشف الجلسات والمهام القادمة المفلتر`
        : `جدول الجلسات والمواعيد — ${ARABIC_MONTHS[cursorMonth.getMonth()]} ${cursorMonth.getFullYear()}`;

    const tableColumns = [
      'م',
      'التاريخ',
      'الوقت',
      'التصنيف والأهمية',
      'البيان / الموضوع',
      'المحكمة / المكان',
      'القضية / الموكل',
      'الإجراء / الملاحظات',
    ];
    const tableRows = items.map((item, idx) => [
      String(idx + 1),
      item.date,
      item.time || '—',
      item.categoryLabel,
      item.title,
      item.location || '—',
      item.caseOrClient || '—',
      item.notesOrAction || '—',
    ]);
    const content = items
      .map(
        (item, idx) =>
          `${idx + 1}. [${item.date}${item.time && item.time !== '—' ? ` ${item.time}` : ''}] (${item.categoryLabel}) ${item.title}${item.location !== '—' ? ` — ${item.location}` : ''}${item.caseOrClient ? ` — ${item.caseOrClient}` : ''}`
      )
      .join('\n');

    const fileNamePrefix =
      scope === 'day'
        ? `مفكرة-${selectedDate}`
        : scope === 'upcoming'
        ? `جدول-القادمة-${todayIso}`
        : `جدول-المفكرة-${monthPrefix}`;

    setWordPreviewConfig({
      key: `${scope}-${Date.now()}`,
      title,
      statusLabel: `${scopeLabel} · إجمالي البنود: ${items.length}`,
      summaryRows: [
        { label: 'اسم المكتب', value: firm.name },
        { label: 'نطاق الجدول', value: scopeLabel },
        {
          label: 'تصفية الأهمية',
          value:
            priorityFilter === 'all' ? 'كافة المستويات' : SCHEDULE_PRIORITY_LABELS_AR[priorityFilter],
        },
        {
          label: 'تصفية المحكمة',
          value: courtFilter === 'all' ? 'جميع المحاكم' : courtFilter,
        },
        { label: 'عدد المواعيد والجلسات', value: String(items.length) },
        { label: 'أعدّه', value: currentMember.displayName || currentMember.email },
      ],
      tableColumns,
      tableRows,
      content: `ملخص تفصيلي للمفكرة:\n${content}`,
      fileNamePrefix,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            التقويم والمفكرة القانونية
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ربط مباشر بين ملفات القضايا، مواعيدك القانونية الشخصية، المدد الإجرائية، وGoogle Calendar
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasGoogleToken ? (
            <button
              type="button"
              onClick={handleConnectGoogleCalendar}
              className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>ربط ومزامنة Google Calendar</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={googleLoading}
              onClick={() => void loadGoogleMonth()}
              className="px-3.5 py-2 text-xs font-medium bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-300 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950/80 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${googleLoading ? 'animate-spin' : ''}`} />
              <span>{googleLoading ? 'جارٍ المزامنة...' : 'Google Calendar متصل · تحديث'}</span>
            </button>
          )}

          {perms.canManageHearingsAndTasks && (
            <button
              type="button"
              onClick={() => openNewAppointmentForm()}
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>موعد جديد / قيد مفكرة</span>
            </button>
          )}
        </div>
      </div>

      {/* Segmented Mode Filter */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-full sm:w-fit border border-slate-200/70 dark:border-slate-700/70 overflow-x-auto">
        {[
          { id: 'all', label: 'التقويم الموحد' },
          { id: 'upcoming', label: `القادمة والفلترة (${filteredUpcomingSchedule.length})` },
          { id: 'my_appointments', label: 'مواعيدي القانونية' },
          { id: 'diary', label: 'المفكرة القانونية' },
          { id: 'deadlines', label: 'حاسبة المدد والجدولة' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setViewMode(tab.id as typeof viewMode)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              viewMode === tab.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Advanced Priority & Court Filters Bar */}
      {viewMode !== 'deadlines' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
              <Filter className="w-4 h-4 text-amber-800 dark:text-amber-400" />
              <span>فلترة متقدمة للجلسات والمهام بحسب درجة الأهمية والمحكمة</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                المطابق الآن:{' '}
                <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                  {filteredCaseHearings.length}
                </strong>{' '}
                جلسة ·{' '}
                <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                  {filteredCaseTasks.length}
                </strong>{' '}
                مهمة ·{' '}
                <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                  {visibleAppointments.length}
                </strong>{' '}
                موعد
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetScheduleFilters}
                  className="text-amber-800 dark:text-amber-400 hover:underline font-medium flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة ضبط الفلاتر</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                درجة الأهمية
              </label>
              <select
                value={priorityFilter}
                onChange={(e) =>
                  setPriorityFilter(e.target.value as SchedulePriorityLevel | 'all')
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">جميع درجات الأهمية</option>
                <option value="urgent">عاجلة (اليوم / خلال 48 ساعة / حرجة)</option>
                <option value="high">عالية (خلال أسبوع / مواعيد هامة)</option>
                <option value="medium">متوسطة</option>
                <option value="low">منخفضة / منجزة</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                المحكمة / الجهة القضائية
              </label>
              <select
                value={courtFilter}
                onChange={(e) => setCourtFilter(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">جميع المحاكم ({availableCourts.length})</option>
                {availableCourts.map((cName) => (
                  <option key={cName} value={cName}>
                    {cName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                تصنيف البند
              </label>
              <select
                value={kindFilter}
                onChange={(e) =>
                  setKindFilter(e.target.value as 'all' | 'hearing' | 'task' | 'appointment')
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">الكل (جلسات ومهام ومواعيد)</option>
                <option value="hearing">جلسات المحاكم فقط</option>
                <option value="task">المهام والمدد فقط</option>
                <option value="appointment">المواعيد الشخصية والقيود</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                بحث سريع ضمن المواعيد
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={filterSearchQuery}
                  onChange={(e) => setFilterSearchQuery(e.target.value)}
                  placeholder="رقم القضية، الموكل، المحكمة، الإجراء..."
                  className="w-full pr-8 pl-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {googleError && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {googleError}
        </div>
      )}
      {actionMsg && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg">
          {actionMsg}
        </div>
      )}

      {/* Upcoming Filtered Hearings & Tasks View */}
      {viewMode === 'upcoming' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                جدول الجلسات والمهام القادمة المفلتر ({filteredUpcomingSchedule.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                مرتبة تصاعدياً حسب أقرب موعد ودرجة الأهمية مع إمكانية التصدير المباشر
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ml-2">
                <input
                  type="checkbox"
                  checked={includePastUpcoming}
                  onChange={(e) => setIncludePastUpcoming(e.target.checked)}
                  className="accent-amber-700"
                />
                <span>إظهار المنجزة والسابقة</span>
              </label>
              <button
                type="button"
                onClick={() => handleExportDiaryDocx('upcoming')}
                className="px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg flex items-center gap-1.5"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>معاينة وتصدير المفلتر Word</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportDiaryPdf('upcoming')}
                className="px-3 py-1.5 text-xs font-medium bg-amber-800 hover:bg-amber-900 text-white rounded-lg flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة / PDF</span>
              </button>
            </div>
          </div>

          {filteredUpcomingSchedule.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <CalendarIcon className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p>لا توجد جلسات أو مهام قادمة تطابق معايير الفلترة الحالية.</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetScheduleFilters}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  عرض جميع المواعيد
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUpcomingSchedule.map((item) => {
                const prioColor =
                  item.priority === 'urgent'
                    ? 'text-red-700 dark:text-red-400'
                    : item.priority === 'high'
                    ? 'text-amber-800 dark:text-amber-400'
                    : item.priority === 'medium'
                    ? 'text-slate-700 dark:text-slate-300'
                    : 'text-emerald-700 dark:text-emerald-400';
                const kindLabel =
                  item.kind === 'hearing'
                    ? 'جلسة محكمة'
                    : item.kind === 'task'
                    ? 'مهمة / ميعاد'
                    : 'موعد / قيد';
                const relativeText =
                  item.daysDiff === null
                    ? ''
                    : item.daysDiff < 0
                    ? `متأخر منذ ${Math.abs(item.daysDiff)} يوم`
                    : item.daysDiff === 0
                    ? 'اليوم'
                    : item.daysDiff === 1
                    ? 'غداً'
                    : `بعد ${item.daysDiff} أيام`;

                return (
                  <div
                    key={item.id}
                    className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                          {item.date}
                          {item.time ? ` (${item.time})` : ''}
                        </span>
                        {relativeText && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={`font-semibold ${prioColor}`}>{relativeText}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{kindLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-bold ${prioColor}`}>
                          الأهمية: {SCHEDULE_PRIORITY_LABELS_AR[item.priority]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.statusLabel}</span>
                      </div>

                      <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>

                      <p className="text-slate-600 dark:text-slate-400">
                        المحكمة / الجهة: <strong className="text-slate-800 dark:text-slate-200">{item.court}</strong>
                        {item.caseNumber ? ` · قضية ${item.caseNumber}` : ''}
                        {item.clientName ? ` · الموكل: ${item.clientName}` : ''}
                      </p>

                      {item.actionOrNotes && (
                        <p className="text-amber-900 dark:text-amber-300">
                          الإجراء / البيان: {item.actionOrNotes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(item.date);
                          const y = Number(item.date.slice(0, 4));
                          const m = Number(item.date.slice(5, 7)) - 1;
                          if (Number.isFinite(y) && Number.isFinite(m)) {
                            setCursorMonth(new Date(y, m, 1));
                          }
                          setViewMode('all');
                        }}
                        className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        عرض بالتقويم
                      </button>
                      {item.caseId && (
                        <button
                          type="button"
                          onClick={() => onOpenCase(item.caseId!)}
                          className="px-3 py-1.5 bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1 transition-colors"
                        >
                          <Briefcase className="w-3.5 h-3.5" />
                          <span>ملف القضية</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Deadline Calculator Mode */}
      {viewMode === 'deadlines' && (
        <form
          onSubmit={handleSaveCalculatedDeadline}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              جدولة ميعاد إجرائي يمني في التقويم والمفكرة
            </h2>
            <p className="text-slate-500 dark:text-slate-400">
              احسب آخر ميعاد نظامي للاستئناف أو النقض أو الطعن، واربطه بملف القضية والتقويم مباشرة.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                الإجراء القانوني
              </label>
              <select
                value={deadlineRuleId}
                onChange={(e) => setDeadlineRuleId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {YEMENI_DEADLINE_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.days} يوماً — {r.legalBasis})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                تاريخ النطق / التبليغ
              </label>
              <input
                type="date"
                value={deadlineStartDate}
                onChange={(e) => setDeadlineStartDate(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                ربط بقضية (اختياري)
              </label>
              <select
                value={deadlineCaseId}
                onChange={(e) => setDeadlineCaseId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">موعد عام غير مرتبط بقضية</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caseNumber} — {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {deadlineCalc && (
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  آخر موعد نظامي:{' '}
                  <span className="font-mono-num text-amber-800 dark:text-amber-400">
                    {deadlineCalc.dueDate}
                  </span>
                </span>
                <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                  {deadlineCalc.remainingDays < 0
                    ? `منتهي منذ ${Math.abs(deadlineCalc.remainingDays)} يوماً`
                    : `متبقي ${deadlineCalc.remainingDays} يوماً`}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300">
                الأساس القانوني: {deadlineCalc.rule.legalBasis} — {deadlineCalc.rule.lawTitle}
              </p>
              <p className="text-slate-500 dark:text-slate-400">{deadlineCalc.rule.notes}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={deadlineSyncGoogle}
                disabled={!hasGoogleToken}
                onChange={(e) => setDeadlineSyncGoogle(e.target.checked)}
                className="accent-amber-700"
              />
              <span>ترحيل الميعاد تلقائياً إلى Google Calendar (مع تذكير قبل 24 ساعة)</span>
            </label>
            {perms.canManageHearingsAndTasks && (
              <button
                type="submit"
                disabled={savingForm || !deadlineCalc}
                className="px-4 py-2 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60 transition-colors"
              >
                {savingForm ? 'جارٍ التثبيت...' : 'تثبيت الميعاد في التقويم والمفكرة'}
              </button>
            )}
          </div>
        </form>
      )}

      {/* Create / Edit Appointment Form */}
      {showForm && (
        <form
          onSubmit={handleSaveAppointment}
          className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {editingAppointmentId ? 'تعديل الموعد القانوني' : 'إضافة موعد أو قيد في المفكرة القانونية'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              إغلاق
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                العنوان / البيان *
              </label>
              <input
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="مثال: جلسة مرافعة ختامية / اجتماع استشارة / قيد متابعة محضر تنفيذ"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                تصنيف الموعد *
              </label>
              <select
                value={formType}
                onChange={(e) => setFormType(e.target.value as AppointmentType)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {Object.entries(APPOINTMENT_TYPE_LABELS_AR).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                التاريخ *
              </label>
              <input
                type="date"
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                من الساعة
              </label>
              <input
                type="time"
                value={formStartTime}
                onChange={(e) => setFormStartTime(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                إلى الساعة
              </label>
              <input
                type="time"
                value={formEndTime}
                onChange={(e) => setFormEndTime(e.target.value)}
                className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                ربط بملف قضية
              </label>
              <select
                value={formCaseId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setFormCaseId(cid);
                  const found = cases.find((c) => c.id === cid);
                  if (found) setFormClientId(found.clientId);
                }}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">بدون قضية محددة</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caseNumber} — {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                الموكل المرتبط
              </label>
              <select
                value={formClientId}
                onChange={(e) => setFormClientId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">بدون موكل</option>
                {clients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                المسؤول عن المتابعة
              </label>
              <select
                value={formAssignedUid}
                onChange={(e) => setFormAssignedUid(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {members.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                المكان / المحكمة / القاعة
              </label>
              <input
                type="text"
                value={formLocation}
                onChange={(e) => setFormLocation(e.target.value)}
                placeholder="المحكمة الابتدائية / مكتب المحاماة..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                الأساس القانوني (اختياري)
              </label>
              <input
                type="text"
                value={formLegalBasis}
                onChange={(e) => setFormLegalBasis(e.target.value)}
                placeholder="مثال: المادة (279) مرافعات"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                التذكير المسبق
              </label>
              <select
                value={formReminderMinutes}
                onChange={(e) => setFormReminderMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={15}>قبل 15 دقيقة</option>
                <option value={60}>قبل ساعة واحدة</option>
                <option value={180}>قبل 3 ساعات</option>
                <option value={1440}>قبل يوم كامل (24 ساعة)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              ملاحظات المفكرة القانونية
            </label>
            <textarea
              rows={3}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="دوّن المستندات المطلوبة، الدفوع التحضيرية، أو خلاصة اللقاء..."
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={formIsPersonal}
                  onChange={(e) => setFormIsPersonal(e.target.checked)}
                  className="accent-amber-700"
                />
                <span>إدراج ضمن "مواعيدي القانونية الشخصية"</span>
              </label>
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={formSyncGoogle}
                  disabled={!hasGoogleToken}
                  onChange={(e) => setFormSyncGoogle(e.target.checked)}
                  className="accent-amber-700"
                />
                <span>
                  {formGoogleEventId
                    ? 'تحديث الحدث المرتبط في Google Calendar'
                    : 'ترحيل إلى Google Calendar عند الحفظ'}
                </span>
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="px-4 py-2 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60 transition-colors"
              >
                {savingForm ? 'جارٍ الحفظ...' : 'حفظ الموعد'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Split Workspace: Monthly Calendar Grid + Daily Legal Diary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Monthly Grid */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {ARABIC_MONTHS[cursorMonth.getMonth()]}{' '}
              <span className="font-mono-num">{cursorMonth.getFullYear()}</span>
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportDiaryDocx('month')}
                className="px-2.5 py-1 text-[11px] font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg flex items-center gap-1"
                title="معاينة وتصدير جدول الشهر بصيغة Word"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">الشهر Word</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportDiaryPdf('month')}
                className="px-2.5 py-1 text-[11px] font-medium bg-amber-800 hover:bg-amber-900 text-white rounded-lg flex items-center gap-1"
                title="طباعة أو حفظ جدول الشهر PDF"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">الشهر PDF</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursorMonth(
                    new Date(cursorMonth.getFullYear(), cursorMonth.getMonth() - 1, 1)
                  )
                }
                aria-label="الشهر السابق"
                className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCursorMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDate(todayIso);
                }}
                className="px-3 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                اليوم
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursorMonth(
                    new Date(cursorMonth.getFullYear(), cursorMonth.getMonth() + 1, 1)
                  )
                }
                aria-label="الشهر التالي"
                className="p-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 pb-1 border-b border-slate-100 dark:border-slate-800">
            {ARABIC_WEEKDAYS.map((wd) => (
              <div key={wd} className="py-1 truncate">
                {wd}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {monthCells.map((cell, idx) => {
              if (!cell.dateIso || !cell.dayNum) {
                return (
                  <div
                    key={`empty_${idx}`}
                    className="min-h-[60px] sm:h-20 rounded-lg bg-slate-50/40 dark:bg-slate-950/40"
                  />
                );
              }
              const counts = countsByDate.get(cell.dateIso);
              const isSelected = cell.dateIso === selectedDate;
              const isToday = cell.dateIso === todayIso;
              const totalCount =
                (counts?.hearings || 0) +
                (counts?.appointments || 0) +
                (counts?.tasks || 0) +
                (counts?.google || 0);

              return (
                <button
                  key={cell.dateIso}
                  type="button"
                  onClick={() => setSelectedDate(cell.dateIso!)}
                  className={`min-h-[60px] sm:h-20 p-1 sm:p-2 rounded-lg border text-right flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'border-slate-900 dark:border-amber-500 bg-amber-50/60 dark:bg-amber-950/35'
                      : isToday
                      ? 'border-amber-600/50 dark:border-amber-600/70 bg-white dark:bg-slate-900'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-mono-num font-semibold ${
                        isToday
                          ? 'text-amber-800 dark:text-amber-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {totalCount > 0 && (
                      <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                        {totalCount}
                      </span>
                    )}
                  </div>

                  {counts && (
                    <div className="space-y-0.5 text-[10px] leading-tight text-slate-600 dark:text-slate-400 truncate w-full">
                      {counts.hearings > 0 && (
                        <p className="text-amber-800 dark:text-amber-400 truncate">
                          جلسات: {counts.hearings}
                        </p>
                      )}
                      {counts.appointments + counts.tasks > 0 && (
                        <p className="text-slate-800 dark:text-slate-200 truncate">
                          مواعيد: {counts.appointments + counts.tasks}
                        </p>
                      )}
                      {counts.google > 0 && (
                        <p className="text-emerald-700 dark:text-emerald-400 truncate">
                          Google: {counts.google}
                        </p>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Agenda & Legal Diary */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BookMarked className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                <span>
                  مفكرة يوم <span className="font-mono-num">{selectedDate}</span>
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                الجلسات، المواعيد النظامية، المفكرة اليومية، وGoogle Calendar
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportDiaryDocx('day')}
                className="px-2.5 py-1.5 text-[11px] font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg flex items-center gap-1"
                title="معاينة وتصدير مفكرة اليوم بصيغة Word"
              >
                <FileCode className="w-3.5 h-3.5" />
                <span>Word</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportDiaryPdf('day')}
                className="px-2.5 py-1.5 text-[11px] font-medium bg-amber-800 hover:bg-amber-900 text-white rounded-lg flex items-center gap-1"
                title="طباعة أو تصدير مفكرة اليوم PDF"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              {perms.canManageHearingsAndTasks && (
                <button
                  type="button"
                  onClick={() => openNewAppointmentForm({ date: selectedDate })}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
                >
                  + قيد لهذا اليوم
                </button>
              )}
            </div>
          </div>

          {dayHearings.length === 0 &&
          dayTasks.length === 0 &&
          dayAppointments.length === 0 &&
          dayGoogleEvents.length === 0 ? (
            <div className="py-10 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400">
              <CalendarIcon className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p>لا توجد جلسات أو مواعيد مسجلة في هذا اليوم.</p>
              {perms.canManageHearingsAndTasks && (
                <button
                  type="button"
                  onClick={() => openNewAppointmentForm({ date: selectedDate })}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 transition-colors"
                >
                  إضافة موعد أو تدوينة قانونية
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Case Hearings */}
              {dayHearings.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                    جلسات المحاكم المرتبطة بالقضايا ({dayHearings.length})
                  </h3>
                  {dayHearings.map((h) => {
                    const hPrio = resolveHearingPriority(h, todayIso);
                    const hPrioColor =
                      hPrio === 'urgent'
                        ? 'text-red-700 dark:text-red-400'
                        : hPrio === 'high'
                        ? 'text-amber-800 dark:text-amber-400'
                        : 'text-slate-600 dark:text-slate-400';
                    return (
                    <div
                      key={h.id}
                      className="p-3 border border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/30 rounded-lg text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {h.caseTitle}
                        </span>
                        <span className="font-mono-num text-slate-600 dark:text-slate-400">
                          {h.caseNumber}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">
                        {h.court || caseCourtMap.get(h.caseId) || 'محكمة غير محددة'} · الموكل: {h.clientName} ·{' '}
                        <span className={`font-semibold ${hPrioColor}`}>
                          الأهمية: {SCHEDULE_PRIORITY_LABELS_AR[hPrio]}
                        </span>
                      </p>
                      {h.notes && <p className="text-slate-700 dark:text-slate-300">{h.notes}</p>}
                      {h.nextAction && (
                        <p className="text-amber-900 dark:text-amber-300">الإجراء: {h.nextAction}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenCase(h.caseId)}
                          className="text-slate-900 dark:text-slate-200 font-medium hover:underline flex items-center gap-1"
                        >
                          <Briefcase className="w-3.5 h-3.5" />
                          <span>فتح ملف القضية</span>
                        </button>
                        {hasGoogleToken && perms.canManageHearingsAndTasks && (
                          <button
                            type="button"
                            onClick={() => void handlePushHearingToGoogle(h)}
                            className="text-emerald-800 dark:text-emerald-400 font-medium hover:underline flex items-center gap-1"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>ترحيل إلى Google Calendar</span>
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}

              {/* Case Tasks / Deadlines */}
              {dayTasks.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    مهام ومدد القضايا المستحقة ({dayTasks.length})
                  </h3>
                  {dayTasks.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 rounded-lg text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-semibold ${
                            t.status === 'completed'
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {t.title}
                        </span>
                        <span className="font-mono-num text-slate-500 dark:text-slate-400">
                          {t.caseNumber}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400">
                        {t.caseTitle} · {caseCourtMap.get(t.caseId) || 'عام'} · الأولوية:{' '}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {SCHEDULE_PRIORITY_LABELS_AR[t.priority]}
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenCase(t.caseId)}
                        className="text-slate-800 dark:text-amber-400 font-medium hover:underline"
                      >
                        الانتقال إلى القضية
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Legal Appointments & Diary Notes */}
              {dayAppointments.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    المواعيد والمفكرة القانونية ({dayAppointments.length})
                  </h3>
                  {dayAppointments.map((apt) => (
                    <div
                      key={apt.id}
                      className="p-3.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 rounded-lg text-xs space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {APPOINTMENT_TYPE_LABELS_AR[apt.appointmentType]}
                            {apt.isPersonal ? ' · موعد شخصي' : ''}
                            {apt.startTime ? ` · ${apt.startTime}` : ''}
                          </div>
                          <p
                            className={`font-bold ${
                              apt.status === 'completed'
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {apt.title}
                          </p>
                        </div>
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 shrink-0">
                          {apt.status === 'completed'
                            ? 'منجز'
                            : apt.status === 'cancelled'
                            ? 'ملغى'
                            : 'مجدول'}
                        </span>
                      </div>

                      {(apt.caseTitle || apt.clientName || apt.location) && (
                        <p className="text-slate-600 dark:text-slate-400">
                          {[
                            apt.caseNumber ? `قضية ${apt.caseNumber}` : '',
                            apt.clientName ? `الموكل: ${apt.clientName}` : '',
                            apt.location ? `المكان: ${apt.location}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {apt.legalBasis && (
                        <p className="text-amber-800 dark:text-amber-400">
                          الأساس القانوني: {apt.legalBasis}
                        </p>
                      )}
                      {apt.notes && (
                        <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap bg-slate-50 dark:bg-slate-900 p-2.5 rounded border border-slate-100 dark:border-slate-800">
                          {apt.notes}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
                        {apt.caseId && (
                          <button
                            type="button"
                            onClick={() => onOpenCase(apt.caseId!)}
                            className="text-slate-900 dark:text-amber-400 font-medium hover:underline"
                          >
                            فتح القضية
                          </button>
                        )}
                        {perms.canManageHearingsAndTasks && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                await updateAppointmentStatus(
                                  firm.id,
                                  apt.id,
                                  apt.status === 'completed' ? 'scheduled' : 'completed'
                                );
                                await onRefresh();
                              }}
                              className="text-emerald-800 dark:text-emerald-400 hover:underline flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{apt.status === 'completed' ? 'إعادة فتح' : 'تم الإنجاز'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditAppointmentForm(apt)}
                              className="text-slate-700 dark:text-slate-300 hover:underline flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>تعديل</span>
                            </button>
                            {hasGoogleToken && (
                              <button
                                type="button"
                                onClick={() => void handleSyncAppointmentToGoogle(apt)}
                                className="text-slate-900 dark:text-slate-200 hover:underline flex items-center gap-1"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                <span>
                                  {apt.googleCalendarEventId
                                    ? 'تحديث في Google Calendar'
                                    : 'ترحيل إلى Google Calendar'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteAppointmentRequest(apt)}
                              className="text-red-700 dark:text-red-400 hover:underline flex items-center gap-1 mr-auto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Live Google Calendar Events (Not yet imported) */}
              {dayGoogleEvents.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                    أحداث Google Calendar ({dayGoogleEvents.length})
                  </h3>
                  {dayGoogleEvents.map((g) => {
                    const startT = extractGoogleEventTime(g);
                    return (
                      <div
                        key={g.id}
                        className="p-3 border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/30 rounded-lg text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {g.summary || 'حدث بدون عنوان'}
                          </span>
                          {startT && (
                            <span className="font-mono-num text-emerald-900 dark:text-emerald-300">
                              {startT}
                            </span>
                          )}
                        </div>
                        {g.location && (
                          <p className="text-slate-600 dark:text-slate-400">المكان: {g.location}</p>
                        )}
                        {g.description && (
                          <p className="text-slate-600 dark:text-slate-400 line-clamp-2">
                            {g.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          {perms.canManageHearingsAndTasks && (
                            <button
                              type="button"
                              onClick={() =>
                                openNewAppointmentForm({
                                  title: g.summary || 'موعد مستورد من Google Calendar',
                                  appointmentType: 'meeting',
                                  date: extractGoogleEventDate(g) || selectedDate,
                                  startTime: startT || '09:00',
                                  location: g.location || '',
                                  notes: g.description || '',
                                  googleCalendarEventId: g.id,
                                  isPersonal: true,
                                })
                              }
                              className="text-slate-900 dark:text-slate-200 font-medium hover:underline"
                            >
                              استيراد وربط بقضية في المفكرة
                            </button>
                          )}
                          {g.htmlLink && (
                            <a
                              href={g.htmlLink}
                              target="_blank"
                              rel="noreferrer"
                              className="text-emerald-800 dark:text-emerald-400 hover:underline flex items-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>عرض في Google</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteGoogleOnlyEventRequest(g)}
                            className="text-red-700 dark:text-red-400 hover:underline mr-auto"
                          >
                            حذف من Google
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explicit React Confirmation Modal for Google Calendar / Appointment Mutations */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/40 dark:bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  confirmDialog.danger
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {confirmDialog.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {confirmDialog.message}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                    setConfirmDialog(null);
                  } catch (err) {
                    setGoogleError(
                      err instanceof Error ? err.message : 'تعذر تنفيذ العملية المطلوبة.'
                    );
                    setConfirmDialog(null);
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-60 transition-colors ${
                  confirmDialog.danger
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-slate-900 dark:bg-amber-700 hover:bg-slate-800 dark:hover:bg-amber-600'
                }`}
              >
                {confirmBusy ? 'جارٍ التنفيذ...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
      {wordPreviewConfig && (
        <WordDocumentPreviewEditorModal
          key={wordPreviewConfig.key}
          isOpen={Boolean(wordPreviewConfig)}
          onClose={() => setWordPreviewConfig(null)}
          initialTitle={wordPreviewConfig.title}
          initialDocType="مفكرة وجدول مواعيد قضائية"
          initialContent={wordPreviewConfig.content}
          initialCitations={[]}
          initialStatus="approved"
          statusLabel={wordPreviewConfig.statusLabel}
          initialHideDraftBanner={true}
          summaryRows={wordPreviewConfig.summaryRows}
          tableColumns={wordPreviewConfig.tableColumns}
          tableRows={wordPreviewConfig.tableRows}
          letterhead={resolveFirmLetterhead(firm)}
          fileNamePrefix={wordPreviewConfig.fileNamePrefix}
        />
      )}
    </div>
  );
};
