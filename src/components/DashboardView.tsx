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
} from 'lucide-react';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import { CasesBreakdownChart } from './CasesBreakdownChart.tsx';
import { WeeklyActivityChart } from './WeeklyActivityChart.tsx';
import { UpcomingHearings48hSection } from './UpcomingHearings48hSection.tsx';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  type AuditLog,
  type ClientRecord,
  type Firm,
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
  | 'agents'
  | 'editor'
  | 'billing'
  | 'firm';

interface DashboardViewProps {
  firm: Firm;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  auditLogs: AuditLog[];
  invoices?: LegalInvoice[];
  appointments?: LegalAppointment[];
  caseSchedules?: FirmCaseScheduleBundle;
  canManageBilling?: boolean;
  onNavigate: (tab: NavTab) => void;
  onOpenCase: (caseId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  firm,
  clients,
  cases,
  drafts,
  auditLogs,
  invoices = [],
  appointments = [],
  caseSchedules = { hearings: [], tasks: [] },
  canManageBilling = false,
  onNavigate,
  onOpenCase,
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

      {/* Upcoming Judicial Hearings (Next 48 Hours + Auto-Reminders) */}
      <UpcomingHearings48hSection
        caseSchedules={caseSchedules}
        appointments={appointments}
        onOpenCase={onOpenCase}
        onNavigateCalendar={() => onNavigate('calendar')}
      />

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
