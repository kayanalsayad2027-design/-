import React from 'react';
import {
  Briefcase,
  Users,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  Plus,
  Search,
  FilePenLine,
  Bot,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Bell,
} from 'lucide-react';
import { assessCaseHealth, type CaseHealthAssessment } from '../lib/caseAnalytics.ts';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import { CasesBreakdownChart } from './CasesBreakdownChart.tsx';
import { WeeklyActivityChart } from './WeeklyActivityChart.tsx';
import { UpcomingHearings48hSection } from './UpcomingHearings48hSection.tsx';
import { toTimelineDate } from '../lib/caseTimeline.ts';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  type AuditLog,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type LegalInvoice,
} from '../types/legal.ts';

export type NavTab =
  | 'dashboard'
  | 'clients'
  | 'cases'
  | 'calendar'
  | 'library'
  | 'consultations'
  | 'agents'
  | 'editor'
  | 'contracts'
  | 'billing'
  | 'firm'
  | 'settings'
  | 'support';

interface DashboardViewProps {
  firm: Firm;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  auditLogs: AuditLog[];
  invoices?: LegalInvoice[];
  appointments?: LegalAppointment[];
  caseSchedules?: FirmCaseScheduleBundle;
  currentMember?: FirmMember;
  canManageBilling?: boolean;
  onNavigate: (tab: NavTab) => void;
  onOpenCase: (caseId: string) => void;
  onOpenCasesByHealth?: (level: 'all' | 'red' | 'yellow' | 'green') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  firm,
  clients,
  cases,
  drafts,
  auditLogs,
  invoices = [],
  appointments = [],
  caseSchedules = { hearings: [], tasks: [], timelineEvents: [] },
  currentMember,
  canManageBilling = false,
  onNavigate,
  onOpenCase,
  onOpenCasesByHealth,
}) => {
  const activeCases = cases.filter((c) => c.status !== 'closed' && c.status !== 'archived');
  const activeClients = clients.filter((c) => c.status === 'active');
  const pendingDrafts = drafts.filter((d) => d.status === 'draft');
  const pendingInvoicesCount = invoices.filter(
    (inv) => inv.status === 'pending' || inv.status === 'partial'
  ).length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const upcomingItems = [
    ...appointments
      .filter((a) => a.status === 'scheduled' && a.date >= todayIso)
      .map((a) => ({
        id: a.id,
        date: a.date,
        title: a.title,
        sub: `${APPOINTMENT_TYPE_LABELS_AR[a.appointmentType]}${a.caseNumber ? ` · قضية ${a.caseNumber}` : ''}`,
        caseId: a.caseId,
      })),
    ...caseSchedules.hearings
      .filter((h) => h.status === 'scheduled' && h.hearingDate >= todayIso)
      .map((h) => ({
        id: `hr_${h.id}`,
        date: h.hearingDate,
        title: `جلسة: ${h.caseTitle}`,
        sub: `${h.court || ''} · قضية ${h.caseNumber}`,
        caseId: h.caseId,
      })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  const healthAssessments = React.useMemo(() => {
    const map = new Map<string, CaseHealthAssessment>();
    for (const c of cases) {
      map.set(
        c.id,
        assessCaseHealth({
          legalCase: c,
          hearings: caseSchedules.hearings.filter((h) => h.caseId === c.id),
          tasks: caseSchedules.tasks.filter((t) => t.caseId === c.id),
          appointments: appointments.filter((a) => a.caseId === c.id),
        })
      );
    }
    return map;
  }, [cases, caseSchedules.hearings, caseSchedules.tasks, appointments]);

  const redCases = cases.filter((c) => healthAssessments.get(c.id)?.level === 'red');
  const yellowCases = cases.filter((c) => healthAssessments.get(c.id)?.level === 'yellow');
  const greenCases = cases.filter((c) => healthAssessments.get(c.id)?.level === 'green');
  const priorityAlertCases = [...redCases, ...yellowCases].slice(0, 4);

  const timelineAlerts = React.useMemo(() => {
    const rawEvents = caseSchedules.timelineEvents || [];
    const isManagement =
      currentMember?.role === 'owner' ||
      currentMember?.role === 'partner' ||
      currentMember?.role === 'admin_staff';
    const filtered = rawEvents.filter((ev) => {
      if (isManagement || !currentMember) return true;
      return ev.leadLawyerUid === currentMember.uid || ev.followUpByUid === currentMember.uid;
    });
    const eventsToUse = filtered.length > 0 ? filtered : rawEvents;
    return [...eventsToUse]
      .sort((a, b) => {
        const timeA = toTimelineDate(a.createdAt)?.getTime() || 0;
        const timeB = toTimelineDate(b.createdAt)?.getTime() || 0;
        return timeB - timeA;
      })
      .slice(0, 8);
  }, [caseSchedules.timelineEvents, currentMember]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">لوحة التحكم الرئيسية</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {firm.name} · {firm.city} · بيانات حية ومباشرة من قاعدة البيانات
          </p>
        </div>
      </div>

      {/* Quick Action Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('cases')}
          className="p-3 bg-slate-900 dark:bg-amber-700 text-white rounded-xl hover:bg-slate-800 dark:hover:bg-amber-600 transition-colors flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>إنشاء قضية</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('calendar')}
          className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap"
        >
          <CalendarDays className="w-4 h-4 shrink-0 text-amber-800 dark:text-amber-400" />
          <span>التقويم والمفكرة</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('clients')}
          className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap"
        >
          <Users className="w-4 h-4 shrink-0 text-slate-700 dark:text-slate-300" />
          <span>إضافة موكل</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('editor')}
          className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap"
        >
          <FilePenLine className="w-4 h-4 shrink-0 text-slate-700 dark:text-slate-300" />
          <span>إنشاء عريضة</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('library')}
          className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap"
        >
          <Search className="w-4 h-4 shrink-0 text-slate-700 dark:text-slate-300" />
          <span>البحث القانوني</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('agents')}
          className="p-3 bg-amber-800 dark:bg-amber-600 text-white rounded-xl hover:bg-amber-900 dark:hover:bg-amber-500 transition-colors flex items-center justify-center gap-2 text-xs font-medium whitespace-nowrap"
        >
          <Bot className="w-4 h-4 shrink-0" />
          <span>المساعد الذكي</span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>القضايا النشطة</span>
            <Briefcase className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">{activeCases.length}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">من إجمالي {cases.length} قضية مسجلة</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>الموكلون النشطون</span>
            <Users className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">{activeClients.length}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">سجل الموكلين المعزول للمكتب</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>مسودات قيد المراجعة</span>
            <FilePenLine className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">{pendingDrafts.length}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">تنتظر اعتماد المحامي</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 transition-colors">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>القضايا المحجوزة للحكم</span>
            <CalendarClock className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {cases.filter((c) => c.status === 'judgment_pending').length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">متابعة مواعيد النطق والطعن</p>
        </div>
      </div>

      {/* Case Timeline Updates & Important Documents Notifications */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-amber-800 dark:text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                إشعارات وتنبيهات سجل الأحداث (التحديثات والمستندات)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                آخر التحديثات، المستندات المرفقة، وتغيرات الحالة في القضايا التي تتابعها
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 text-xs font-bold font-mono-num rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
            {timelineAlerts.length} تنبيهات حديثة
          </span>
        </div>

        {timelineAlerts.length === 0 ? (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 text-center">
            لا توجد تحديثات أو مستندات جديدة مسجلة في سجل الأحداث بالقضايا الحالية.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {timelineAlerts.map((ev) => {
              const dt = toTimelineDate(ev.createdAt);
              const dateStr = dt ? dt.toISOString().slice(0, 10) : '—';
              const isDoc = ev.eventType.includes('document');
              const isStatus = ev.eventType.includes('status');
              return (
                <button
                  key={ev.id || `${ev.caseId}_${ev.summary}`}
                  type="button"
                  onClick={() => onOpenCase(ev.caseId)}
                  className="text-right p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors flex items-start justify-between gap-3 group"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                        isDoc
                          ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300'
                          : isStatus
                          ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                      }`}>
                        {isDoc ? 'مستند هام' : isStatus ? 'تحديث حالة' : 'حركة قضية'}
                      </span>
                      <span className="font-mono-num text-slate-500 dark:text-slate-400">
                        قضية {ev.caseNumber}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors leading-relaxed">
                      {ev.summary}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      الموكل: {ev.clientName} · بواسطة: {ev.actorName}
                    </p>
                  </div>
                  <span className="font-mono-num text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                    {dateStr}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Upcoming Judicial Hearings (Next 48 Hours + Auto-Reminders) */}
      <UpcomingHearings48hSection
        caseSchedules={caseSchedules}
        appointments={appointments}
        onOpenCase={onOpenCase}
        onNavigateCalendar={() => onNavigate('calendar')}
      />

      {/* Case Health & Risk Radar Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-800 dark:text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                مؤشر صحة القضايا والتنبيهات المبكرة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                رصد القضايا التي تقترب جلساتها أو لديها مهام متأخرة أو عاجلة معلقة
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onOpenCasesByHealth ? onOpenCasesByHealth('red') : onNavigate('cases')}
              className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 font-semibold hover:bg-red-100 dark:hover:bg-red-950/70 flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-red-500" />
              <span>حرج:</span>
              <span className="font-mono-num">{redCases.length}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCasesByHealth ? onOpenCasesByHealth('yellow') : onNavigate('cases')}
              className="px-3 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-semibold hover:bg-amber-100 dark:hover:bg-amber-950/70 flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span>متابعة:</span>
              <span className="font-mono-num">{yellowCases.length}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCasesByHealth ? onOpenCasesByHealth('green') : onNavigate('cases')}
              className="px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/70 flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>سليمة:</span>
              <span className="font-mono-num">{greenCases.length}</span>
            </button>
          </div>
        </div>

        {priorityAlertCases.length === 0 ? (
          <div className="p-4 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>جميع القضايا النشطة حالياً في وضع سليم ولا توجد مواعيد حرجة أو مهام متأخرة.</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {priorityAlertCases.map((c) => {
              const health = healthAssessments.get(c.id);
              const isRed = health?.level === 'red';
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenCase(c.id)}
                  className={`text-right p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                    isRed
                      ? 'bg-red-50/60 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 hover:bg-red-100/70'
                      : 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 hover:bg-amber-100/70'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isRed ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      />
                      <span className="truncate">{c.title}</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                      قضية <span className="font-mono-num">{c.caseNumber}</span> · {c.clientName}
                    </p>
                    <p
                      className={`text-[11px] font-medium truncate ${
                        isRed ? 'text-red-800 dark:text-red-300' : 'text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {health?.summaryAr}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded ${
                      isRed
                        ? 'bg-red-600 text-white'
                        : 'bg-amber-600 text-white'
                    }`}
                  >
                    {health?.labelAr}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Dashboard Analytics Charts (Recharts) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <CasesBreakdownChart cases={cases} onCreateCase={() => onNavigate('cases')} />
        <WeeklyActivityChart
          cases={cases}
          hearings={caseSchedules.hearings}
          appointments={appointments}
          onNavigateCases={() => onNavigate('cases')}
          onNavigateCalendar={() => onNavigate('calendar')}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Latest Cases */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">آخر القضايا المضافة</h2>
            <button
              type="button"
              onClick={() => onNavigate('cases')}
              className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline"
            >
              عرض الكل
            </button>
          </div>
          {cases.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد قضايا مسجلة بعد. ابدأ بإنشاء أول قضية من الاختصارات أعلاه.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {cases.slice(0, 5).map((cs) => (
                <button
                  key={cs.id}
                  type="button"
                  onClick={() => onOpenCase(cs.id)}
                  className="w-full text-right py-3 px-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{cs.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {cs.clientName} · {cs.court}
                    </p>
                  </div>
                  <div className="text-left shrink-0 text-xs">
                    <p className="font-mono-num text-slate-700 dark:text-slate-300">{cs.caseNumber}</p>
                    <p className="text-slate-500 dark:text-slate-400">{CASE_STATUS_LABELS_AR[cs.status]}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Latest Drafts & Firm Activity */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">آخر المحررات ونشاط المكتب</h2>
            <button
              type="button"
              onClick={() => onNavigate('editor')}
              className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline"
            >
              فتح المحرر
            </button>
          </div>
          <div className="space-y-3">
            {drafts.slice(0, 3).map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-xs"
              >
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{d.title}</p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {d.docType} · الإصدار {d.version}
                  </p>
                </div>
                <span className={d.status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-400'}>
                  {d.status === 'approved' ? 'معتمد' : 'مسودة'}
                </span>
              </div>
            ))}
            {auditLogs.slice(0, 4).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between py-1.5 text-xs text-slate-600 dark:text-slate-300"
              >
                <span className="truncate">{log.details || log.action}</span>
                <span className="text-slate-400 dark:text-slate-500 shrink-0 mr-2">{log.actorEmail}</span>
              </div>
            ))}
            {drafts.length === 0 && auditLogs.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                سيظهر هنا نشاط المكتب وآخر المحررات بمجرد البدء.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Upcoming Legal Calendar & Diary Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">أجندة المواعيد والجلسات القادمة</h2>
          <button
            type="button"
            onClick={() => onNavigate('calendar')}
            className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline"
          >
            فتح التقويم والمفكرة القانونية ←
          </button>
        </div>
        {upcomingItems.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            لا توجد مواعيد أو جلسات قادمة مسجلة حالياً. يمكنك إضافة مواعيدك أو مزامنة Google Calendar من صفحة التقويم والمفكرة.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {upcomingItems.map((item) => (
              <div
                key={item.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{item.title}</p>
                  <p className="text-slate-500 dark:text-slate-400 truncate">{item.sub}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono-num text-amber-800 dark:text-amber-400 font-medium">{item.date}</span>
                  {item.caseId && (
                    <button
                      type="button"
                      onClick={() => onOpenCase(item.caseId!)}
                      className="text-slate-700 dark:text-slate-200 hover:underline"
                    >
                      القضية
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Procedural Reminder & Billing Shortcut */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-slate-700 dark:text-slate-300">
          <CheckSquare className="w-5 h-5 text-amber-800 dark:text-amber-400 shrink-0" />
          <span>
            تذكير مهني: احسب مواعيد الاستئناف والنقض والطعون (60 يوماً مدني م.279، 15 يوماً جزائي م.417)
            وثبّتها مباشرة في التقويم والمفكرة القانونية.
          </span>
        </div>
        {canManageBilling && (
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="text-xs font-medium text-slate-900 dark:text-slate-100 hover:underline whitespace-nowrap"
          >
            الفواتير المستحقة ({pendingInvoicesCount}) ←
          </button>
        )}
      </div>
    </div>
  );
};
