import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  FileBadge,
  FileCode,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Printer,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  buildFirmExecutiveReportPrintHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import {
  buildFirmActivityReportWorkbook,
  downloadXlsxWorkbook,
  extractIsoDateFromTimestamp,
  isDateWithinRange,
  type FirmReportSectionKey,
} from '../lib/excelExport.ts';
import { loadFirmExpenses } from './FirmExpensesPanel.tsx';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import {
  CASE_STATUS_LABELS_AR,
  FEE_CURRENCY_LABELS_AR,
  type AuditLog,
  type ClientRecord,
  type FeeAgreement,
  type FeeCurrency,
  type FeePayment,
  type Firm,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type PowerOfAttorney,
} from '../types/legal.ts';

interface FirmReportsViewProps {
  firm: Firm;
  currentMember: FirmMember;
  members?: FirmMember[];
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  auditLogs: AuditLog[];
  appointments: LegalAppointment[];
  caseSchedules: FirmCaseScheduleBundle;
  powersOfAttorney?: PowerOfAttorney[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
}

type PeriodPreset = 'all' | '30d' | '90d' | 'this_year' | 'custom';

const SECTION_LABELS: Array<{ key: FirmReportSectionKey; label: string }> = [
  { key: 'cases', label: 'سجل القضايا' },
  { key: 'hearings_appointments', label: 'الجلسات والمواعيد والمهام' },
  { key: 'clients_poa', label: 'الموكلون والوكالات الشرعية' },
  { key: 'financials', label: 'الأتعاب وسندات القبض والمصروفات' },
  { key: 'drafts', label: 'المحررات والعقود' },
  { key: 'audit', label: 'سجل النشاط والتدقيق' },
];

export const FirmReportsView: React.FC<FirmReportsViewProps> = ({
  firm,
  currentMember,
  members = [],
  clients,
  cases,
  drafts,
  auditLogs,
  appointments,
  caseSchedules,
  powersOfAttorney = [],
  feeAgreements = [],
  feePayments = [],
}) => {
  const [wordPreviewOpen, setWordPreviewOpen] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportSuccessMsg, setExportSuccessMsg] = useState('');
  const [exportErrorMsg, setExportErrorMsg] = useState('');

  // Period & Section Filters
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [customFromDate, setCustomFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [customToDate, setCustomToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedSections, setSelectedSections] = useState<FirmReportSectionKey[]>([
    'cases',
    'hearings_appointments',
    'clients_poa',
    'financials',
    'drafts',
    'audit',
  ]);

  const expenses = useMemo(() => loadFirmExpenses(firm.id), [firm.id]);

  const { fromDate, toDate, periodLabel } = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (periodPreset === 'all') {
      return { fromDate: undefined, toDate: undefined, periodLabel: 'كامل سجل نشاط المكتب' };
    }
    if (periodPreset === '30d') {
      const start = new Date();
      start.setDate(start.getDate() - 30);
      const f = start.toISOString().slice(0, 10);
      return { fromDate: f, toDate: todayIso, periodLabel: `آخر 30 يوماً (${f} ← ${todayIso})` };
    }
    if (periodPreset === '90d') {
      const start = new Date();
      start.setDate(start.getDate() - 90);
      const f = start.toISOString().slice(0, 10);
      return { fromDate: f, toDate: todayIso, periodLabel: `آخر 90 يوماً (${f} ← ${todayIso})` };
    }
    if (periodPreset === 'this_year') {
      const f = `${new Date().getFullYear()}-01-01`;
      return { fromDate: f, toDate: todayIso, periodLabel: `العام الجاري (${f} ← ${todayIso})` };
    }
    return {
      fromDate: customFromDate || undefined,
      toDate: customToDate || undefined,
      periodLabel: `من ${customFromDate || 'البداية'} إلى ${customToDate || 'اليوم'}`,
    };
  }, [periodPreset, customFromDate, customToDate]);

  const toggleSection = (key: FirmReportSectionKey) => {
    setSelectedSections((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key];
    });
  };

  const filteredCases = useMemo(
    () =>
      fromDate || toDate
        ? cases.filter((c) => isDateWithinRange(c.registrationDate, fromDate, toDate))
        : cases,
    [cases, fromDate, toDate]
  );

  const filteredHearings = useMemo(
    () =>
      fromDate || toDate
        ? caseSchedules.hearings.filter((h) => isDateWithinRange(h.hearingDate, fromDate, toDate))
        : caseSchedules.hearings,
    [caseSchedules.hearings, fromDate, toDate]
  );

  const filteredAppointments = useMemo(
    () =>
      fromDate || toDate
        ? appointments.filter((a) => isDateWithinRange(a.date, fromDate, toDate))
        : appointments,
    [appointments, fromDate, toDate]
  );

  const filteredTasks = useMemo(
    () =>
      fromDate || toDate
        ? caseSchedules.tasks.filter((t) =>
            isDateWithinRange(t.dueDate || extractIsoDateFromTimestamp(t.createdAt), fromDate, toDate)
          )
        : caseSchedules.tasks,
    [caseSchedules.tasks, fromDate, toDate]
  );

  const filteredDrafts = useMemo(
    () =>
      fromDate || toDate
        ? drafts.filter((d) =>
            isDateWithinRange(
              extractIsoDateFromTimestamp(d.updatedAt) || extractIsoDateFromTimestamp(d.createdAt),
              fromDate,
              toDate
            )
          )
        : drafts,
    [drafts, fromDate, toDate]
  );

  const filteredPoas = useMemo(
    () =>
      fromDate || toDate
        ? powersOfAttorney.filter((p) => isDateWithinRange(p.issueDate, fromDate, toDate))
        : powersOfAttorney,
    [powersOfAttorney, fromDate, toDate]
  );

  const filteredAgreements = useMemo(
    () =>
      fromDate || toDate
        ? feeAgreements.filter((a) => isDateWithinRange(a.signedDate, fromDate, toDate))
        : feeAgreements,
    [feeAgreements, fromDate, toDate]
  );

  const filteredPayments = useMemo(
    () =>
      fromDate || toDate
        ? feePayments.filter((p) => isDateWithinRange(p.paymentDate, fromDate, toDate))
        : feePayments,
    [feePayments, fromDate, toDate]
  );

  const filteredExpenses = useMemo(
    () =>
      fromDate || toDate
        ? expenses.filter((e) => isDateWithinRange(e.date, fromDate, toDate))
        : expenses,
    [expenses, fromDate, toDate]
  );

  const filteredAuditLogs = useMemo(
    () =>
      fromDate || toDate
        ? auditLogs.filter((l) => isDateWithinRange(extractIsoDateFromTimestamp(l.createdAt), fromDate, toDate))
        : auditLogs,
    [auditLogs, fromDate, toDate]
  );

  const activeCases = useMemo(
    () => filteredCases.filter((c) => c.status !== 'closed' && c.status !== 'archived'),
    [filteredCases]
  );
  const activeClients = useMemo(() => clients.filter((c) => c.status === 'active'), [clients]);
  const activeMembersCount = useMemo(
    () => members.filter((m) => m.status === 'active').length,
    [members]
  );

  const upcomingHearingsCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const hCount = filteredHearings.filter((h) => h.status === 'scheduled' && h.hearingDate >= today).length;
    const aCount = filteredAppointments.filter((a) => a.status === 'scheduled' && a.date >= today).length;
    return hCount + aCount;
  }, [filteredHearings, filteredAppointments]);

  const casesByType = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of filteredCases) {
      const t = c.caseType || 'أخرى';
      map.set(t, (map.get(t) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredCases]);

  const courtsList = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of filteredCases) {
      const ct = c.court || 'محكمة غير محددة';
      map.set(ct, (map.get(ct) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([court, count]) => ({ court, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filteredCases]);

  const completedHearingsList = useMemo(() => {
    const list: Array<{ date: string; caseNumber: string; caseTitle: string; court: string; notes: string }> = [];
    const caseMap = new Map(cases.map((c) => [c.id, c]));
    for (const h of filteredHearings) {
      if (h.status === 'completed') {
        const c = caseMap.get(h.caseId);
        list.push({
          date: h.hearingDate,
          caseNumber: c?.caseNumber || '—',
          caseTitle: c?.title || h.caseId,
          court: h.court || c?.court || '—',
          notes: h.notes || h.nextAction || '—',
        });
      }
    }
    for (const a of filteredAppointments) {
      if (a.appointmentType === 'hearing' && a.status === 'completed') {
        list.push({
          date: a.date,
          caseNumber: a.caseNumber || '—',
          caseTitle: a.title,
          court: a.location || '—',
          notes: a.notes || '—',
        });
      }
    }
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredHearings, filteredAppointments, cases]);

  const casesByStatus = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of filteredCases) {
      const label = CASE_STATUS_LABELS_AR[c.status] || c.status;
      map.set(label, (map.get(label) || 0) + 1);
    }
    return Array.from(map.entries()).map(([statusLabel, count]) => ({ statusLabel, count }));
  }, [filteredCases]);

  const financialSummaryRows = useMemo(() => {
    const currencies: FeeCurrency[] = ['YER', 'USD', 'SAR'];
    return currencies
      .map((currency) => {
        const agreed = filteredAgreements
          .filter((a) => a.currency === currency && a.status !== 'cancelled')
          .reduce((s, a) => s + (Number(a.totalAmount) || 0), 0);
        const collected = filteredPayments
          .filter((p) => p.currency === currency)
          .reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const expTotal = filteredExpenses
          .filter((e) => e.currency === currency)
          .reduce((s, e) => s + (Number(e.amount) || 0), 0);
        return {
          currency,
          agreed,
          collected,
          expenses: expTotal,
          net: collected - expTotal,
        };
      })
      .filter((r) => r.agreed > 0 || r.collected > 0 || r.expenses > 0);
  }, [filteredAgreements, filteredPayments, filteredExpenses]);

  const recentAuditSummary = useMemo(() => {
    return filteredAuditLogs.slice(0, 10).map((log) => {
      const dateStr = extractIsoDateFromTimestamp(log.createdAt);
      const prefix = dateStr ? `[${dateStr}] ` : '';
      return `${prefix}${log.details || log.action}`;
    });
  }, [filteredAuditLogs]);

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const executiveReportDoc = useMemo(() => {
    const sections = [
      `نطاق التقرير: ${periodLabel}`,
      'أولاً: توزيع القضايا حسب النوع القانوني\n' +
        (casesByType.length === 0
          ? '• لا توجد قضايا مسجلة في النطاق المحدد.'
          : casesByType.map((i) => `• ${i.type}: ${i.count} قضية`).join('\n')),
      'ثانياً: توزيع القضايا حسب الحالة\n' +
        (casesByStatus.length === 0
          ? '• لا توجد قضايا مسجلة في النطاق المحدد.'
          : casesByStatus.map((i) => `• ${i.statusLabel}: ${i.count} قضية`).join('\n')),
      'ثالثاً: أبرز المحاكم والجهات القضائية\n' +
        (courtsList.length === 0
          ? '• لا توجد محاكم مسجلة.'
          : courtsList.map((i) => `• ${i.court}: ${i.count} قضية`).join('\n')),
      'رابعاً: الملخص المالي والأتعاب والمصروفات\n' +
        (financialSummaryRows.length === 0
          ? '• لا توجد حركات مالية مسجلة في النطاق المحدد.'
          : financialSummaryRows
              .map(
                (r) =>
                  `• (${r.currency}): أتعاب متفق عليها ${r.agreed.toLocaleString('en-US')} · محصل ${r.collected.toLocaleString('en-US')} · مصروفات ${r.expenses.toLocaleString('en-US')} · الصافي ${r.net.toLocaleString('en-US')}`
              )
              .join('\n')),
      'خامساً: ملخص سجل العمليات والنشاط الأخير\n' +
        (recentAuditSummary.length === 0
          ? '• لا توجد أحداث مسجلة.'
          : recentAuditSummary.map((s) => `• ${s}`).join('\n')),
    ];

    return {
      title: `تقرير نشاط المكتب الشامل — ${firm.name}`,
      summaryRows: [
        { label: 'فترة التقرير', value: periodLabel },
        { label: 'القضايا (النشطة / الإجمالي)', value: `${activeCases.length} / ${filteredCases.length}` },
        { label: 'الموكلون والوكالات', value: `${activeClients.length} موكل · ${filteredPoas.length} وكالة` },
        { label: 'المحررات والعقود', value: `${filteredDrafts.length}` },
        { label: 'الجلسات والمهام', value: `${upcomingHearingsCount} قادمة · ${completedHearingsList.length} منجزة · ${filteredTasks.length} مهمة` },
        { label: 'مُعد التقرير', value: currentMember.displayName || 'مالك المكتب' },
      ],
      tableColumns: ['التاريخ', 'رقم القضية', 'الموضوع', 'المحكمة', 'النتيجة / الملاحظات'],
      tableRows: completedHearingsList.slice(0, 25).map((h) => [
        h.date,
        h.caseNumber,
        h.caseTitle,
        h.court,
        h.notes,
      ]),
      content: sections.join('\n\n────────────────────────\n\n'),
    };
  }, [
    firm.name,
    periodLabel,
    filteredCases.length,
    activeCases.length,
    activeClients.length,
    filteredPoas.length,
    filteredDrafts.length,
    upcomingHearingsCount,
    completedHearingsList,
    filteredTasks.length,
    currentMember.displayName,
    casesByType,
    casesByStatus,
    courtsList,
    financialSummaryRows,
    recentAuditSummary,
  ]);

  const handlePrintPdfReport = () => {
    setExportErrorMsg('');
    const includeSet = new Set(selectedSections);
    const html = buildFirmExecutiveReportPrintHtml({
      letterhead,
      firmName: firm.name,
      preparedByName: currentMember.displayName || 'مالك المكتب',
      periodLabel,
      activeCasesCount: activeCases.length,
      totalCasesCount: filteredCases.length,
      activeClientsCount: activeClients.length,
      draftsCount: includeSet.has('drafts') ? filteredDrafts.length : drafts.length,
      upcomingHearingsCount,
      completedHearingsCount: completedHearingsList.length,
      poasCount: includeSet.has('clients_poa') ? filteredPoas.length : undefined,
      teamMembersCount: activeMembersCount > 0 ? activeMembersCount : undefined,
      tasksCount: includeSet.has('hearings_appointments') ? filteredTasks.length : undefined,
      financialSummaryRows: includeSet.has('financials') ? financialSummaryRows : [],
      casesList: includeSet.has('cases')
        ? filteredCases.map((c) => ({
            caseNumber: c.caseNumber,
            title: c.title,
            clientName: c.clientName,
            court: c.court,
            statusLabel: CASE_STATUS_LABELS_AR[c.status] || c.status,
          }))
        : [],
      casesByType,
      casesByStatus,
      courtsList,
      completedHearingsList: includeSet.has('hearings_appointments') ? completedHearingsList : [],
      recentAuditSummary: includeSet.has('audit') ? recentAuditSummary : [],
    });
    printOfficialHtmlDocument(html, `تقرير-نشاط-المكتب-${firm.name}`);
  };

  const handleExportExcelReport = async () => {
    setExportingExcel(true);
    setExportSuccessMsg('');
    setExportErrorMsg('');
    try {
      const sheets = buildFirmActivityReportWorkbook({
        firm,
        preparedByName: currentMember.displayName || 'مالك المكتب',
        members,
        clients,
        cases,
        drafts,
        auditLogs,
        appointments,
        caseSchedules,
        powersOfAttorney,
        feeAgreements,
        feePayments,
        expenses,
        fromDate,
        toDate,
        includeSections: selectedSections,
      });

      const dateStamp = new Date().toISOString().slice(0, 10);
      await downloadXlsxWorkbook(sheets, `تقرير-نشاط-${firm.name}-${dateStamp}`);
      setExportSuccessMsg(
        `تم تصدير ملف Excel شامل (${sheets.length} أوراق عمل بتصميم RTL) لمراجعته خارج المنصة.`
      );
      window.setTimeout(() => setExportSuccessMsg(''), 5000);
    } catch (err) {
      setExportErrorMsg(err instanceof Error ? err.message : 'تعذر تصدير ملف Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            تقارير نشاط المكتب الشاملة والأداء التنفيذي
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            تصدير تقارير المكتب الكاملة (القضايا، الجلسات، الوكالات، الأتعاب، وسجل التدقيق) بصيغتي Excel (.xlsx) وPDF الرسمي
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingExcel}
            onClick={handleExportExcelReport}
            className="px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white rounded-xl flex items-center gap-2 shadow-sm transition-colors disabled:opacity-60"
          >
            {exportingExcel ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4" />
            )}
            <span>تصدير Excel شامل (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdfReport}
            className="px-4 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-xl hover:bg-amber-900 flex items-center gap-2 shadow-sm transition-colors"
          >
            <Printer className="w-4 h-4" />
            <span>تصدير / طباعة PDF الرسمي</span>
          </button>

          <button
            type="button"
            onClick={() => setWordPreviewOpen(true)}
            className="px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2 shadow-xs transition-colors"
          >
            <FileCode className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>معاينة A4 (Word / PDF)</span>
          </button>
        </div>
      </div>

      {exportSuccessMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{exportSuccessMsg}</span>
        </div>
      )}

      {exportErrorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-300">
          {exportErrorMsg}
        </div>
      )}

      {/* Report Scope & Section Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Filter className="w-4 h-4 text-amber-800 dark:text-amber-400" />
            <span>تخصيص نطاق الفترة وأقسام التقرير المصدّر:</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'كامل السجل' },
                { id: '30d', label: 'آخر 30 يوم' },
                { id: '90d', label: 'آخر 90 يوم' },
                { id: 'this_year', label: 'هذا العام' },
                { id: 'custom', label: 'فترة مخصصة' },
              ] as Array<{ id: PeriodPreset; label: string }>
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setPeriodPreset(preset.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  periodPreset === preset.id
                    ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {periodPreset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                من تاريخ
              </label>
              <input
                type="date"
                value={customFromDate}
                onChange={(e) => setCustomFromDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                إلى تاريخ
              </label>
              <input
                type="date"
                value={customToDate}
                onChange={(e) => setCustomToDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 font-mono-num"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            أقسام ملف Excel / PDF:
          </span>
          {SECTION_LABELS.map((sec) => {
            const checked = selectedSections.includes(sec.key);
            return (
              <label
                key={sec.key}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${
                  checked
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-medium'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleSection(sec.key)}
                  className="accent-amber-700"
                />
                <span>{sec.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>القضايا النشطة</span>
            <Briefcase className="w-4 h-4 text-amber-800 dark:text-amber-400" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {activeCases.length}
          </p>
          <p className="text-xs text-slate-500">من إجمالي {filteredCases.length} قضية بالنطاق</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>الموكلون النشطون</span>
            <Users className="w-4 h-4 text-slate-700 dark:text-slate-300" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {activeClients.length}
          </p>
          <p className="text-xs text-slate-500">فريق العمل: {activeMembersCount || 1} عضو</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>الوكالات الشرعية</span>
            <FileBadge className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {filteredPoas.length}
          </p>
          <p className="text-xs text-slate-500">صكوك وكالات موثقة</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>المحررات والعقود</span>
            <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {filteredDrafts.length}
          </p>
          <p className="text-xs text-slate-500">مسودات وعقود وعرائض</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>الجلسات والمهام</span>
            <CalendarDays className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
            {upcomingHearingsCount}
          </p>
          <p className="text-xs text-slate-500">
            {completedHearingsList.length} منجزة · {filteredTasks.length} مهمة
          </p>
        </div>
      </div>

      {/* Financial Activity Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>الملخص المالي للنشاط (الأتعاب والتحصيل والمصروفات)</span>
          </h3>
          <span className="text-[11px] text-slate-500 font-mono-num">
            {filteredAgreements.length} اتفاقية · {filteredPayments.length} سند قبض · {filteredExpenses.length} قيد مصروف
          </span>
        </div>

        {financialSummaryRows.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            لا توجد اتفاقيات أتعاب أو سندات قبض أو مصروفات مسجلة ضمن الفترة المحددة.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {financialSummaryRows.map((row) => (
              <div
                key={row.currency}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
              >
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {FEE_CURRENCY_LABELS_AR[row.currency]} ({row.currency})
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>الأتعاب المتفق عليها:</span>
                  <span className="font-mono-num font-bold">{row.agreed.toLocaleString('en-US')}</span>
                </div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>المحصل الفعلي:</span>
                  <span className="font-mono-num font-bold">{row.collected.toLocaleString('en-US')}</span>
                </div>
                <div className="flex justify-between text-rose-700 dark:text-rose-400">
                  <span>المصروفات المسجلة:</span>
                  <span className="font-mono-num font-bold">{row.expenses.toLocaleString('en-US')}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-slate-100">
                  <span>الصافي التقديري:</span>
                  <span className="font-mono-num">{row.net.toLocaleString('en-US')}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Breakdowns Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-amber-800 dark:text-amber-400" />
            <span>توزيع القضايا حسب النوع القانوني</span>
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {casesByType.length === 0 ? (
              <p className="py-4 text-center text-slate-500">لا توجد قضايا مسجلة في النطاق المحدد.</p>
            ) : (
              casesByType.map((item) => (
                <div key={item.type} className="py-2.5 flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{item.type}</span>
                  <span className="font-mono-num font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                    {item.count} قضية
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-800 dark:text-amber-400" />
            <span>أبرز المحاكم والجهات القضائية</span>
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {courtsList.length === 0 ? (
              <p className="py-4 text-center text-slate-500">لا توجد محاكم مسجلة في النطاق المحدد.</p>
            ) : (
              courtsList.map((item) => (
                <div key={item.court} className="py-2.5 flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{item.court}</span>
                  <span className="font-mono-num font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                    {item.count} قضية
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Activity Audit Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-800 dark:text-amber-400" />
            <span>سجل نشاط العمليات الأخير في المكتب</span>
          </h3>
          <span className="text-[11px] text-slate-500 font-mono-num">
            إجمالي الأحداث: {filteredAuditLogs.length}
          </span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {recentAuditSummary.length === 0 ? (
            <p className="py-4 text-center text-slate-500">لا توجد أحداث مسجلة في سجل التدقيق ضمن الفترة.</p>
          ) : (
            recentAuditSummary.map((summary, idx) => (
              <div key={idx} className="py-2.5 flex items-center gap-3 text-slate-700 dark:text-slate-300">
                <span className="w-2 h-2 rounded-full bg-amber-600 shrink-0" />
                <span className="leading-relaxed">{summary}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {wordPreviewOpen && (
        <WordDocumentPreviewEditorModal
          isOpen={wordPreviewOpen}
          onClose={() => setWordPreviewOpen(false)}
          initialTitle={executiveReportDoc.title}
          initialDocType="التقرير التنفيذي الشامل لنشاط المكتب"
          initialContent={executiveReportDoc.content}
          initialStatus="approved"
          statusLabel="تقرير نشاط شامل معتمد بالمكتب"
          initialHideDraftBanner={true}
          summaryRows={executiveReportDoc.summaryRows}
          tableColumns={
            executiveReportDoc.tableColumns.length > 0 && executiveReportDoc.tableRows.length > 0
              ? executiveReportDoc.tableColumns
              : undefined
          }
          tableRows={executiveReportDoc.tableRows.length > 0 ? executiveReportDoc.tableRows : undefined}
          letterhead={letterhead}
          fileNamePrefix="تقرير-نشاط-المكتب"
        />
      )}
    </div>
  );
};
