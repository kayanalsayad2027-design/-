import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingUp } from 'lucide-react';
import {
  buildWeeklyCaseCompletionSeries,
  buildWeeklyHearingsSeries,
} from '../lib/caseAnalytics.ts';
import { useUiPreferences } from '../lib/uiPreferences.tsx';
import type { CaseHearing, LegalAppointment, LegalCase } from '../types/legal.ts';

interface WeeklyActivityChartProps {
  cases: LegalCase[];
  hearings: CaseHearing[];
  appointments: LegalAppointment[];
  onNavigateCases: () => void;
  onNavigateCalendar: () => void;
}

interface UnifiedTimeRow {
  label: string;
  weekStart: string;
  primaryValue: number;
  secondaryValue: number;
  extraValue?: number;
}

interface CustomTooltipProps {
  active?: boolean;
  mode: 'hearings' | 'completion';
  payload?: Array<{
    payload?: UnifiedTimeRow;
  }>;
}

const ArabicTimelineTooltip: React.FC<CustomTooltipProps> = ({
  active,
  mode,
  payload,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const row = payload[0].payload;

  return (
    <div
      dir="rtl"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 shadow-sm text-xs space-y-1"
    >
      <p className="font-semibold text-slate-900 dark:text-slate-100">
        {row.label} ({row.weekStart})
      </p>
      {mode === 'hearings' ? (
        <div className="space-y-0.5 text-slate-700 dark:text-slate-300">
          <p>
            إجمالي الجلسات:{' '}
            <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
              {row.primaryValue}
            </span>
          </p>
          <p>
            جلسات منعقدة / مكتملة:{' '}
            <span className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
              {row.secondaryValue}
            </span>
          </p>
          <p>
            جلسات مجدولة:{' '}
            <span className="font-mono-num font-semibold text-amber-800 dark:text-amber-400">
              {row.extraValue ?? 0}
            </span>
          </p>
        </div>
      ) : (
        <div className="space-y-0.5 text-slate-700 dark:text-slate-300">
          <p>
            قضايا منجزة (مغلقة/مؤرشفة):{' '}
            <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
              {row.primaryValue}
            </span>
          </p>
          <p>
            قضايا مسجلة جديدة:{' '}
            <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
              {row.secondaryValue}
            </span>
          </p>
          <p>
            معدل الإنجاز الأسبوعي:{' '}
            <span className="font-mono-num font-semibold text-amber-800 dark:text-amber-400">
              {row.extraValue ?? 0}%
            </span>
          </p>
        </div>
      )}
    </div>
  );
};

export const WeeklyActivityChart: React.FC<WeeklyActivityChartProps> = ({
  cases,
  hearings,
  appointments,
  onNavigateCases,
  onNavigateCalendar,
}) => {
  const { isDark } = useUiPreferences();
  const [mode, setMode] = useState<'hearings' | 'completion'>('hearings');

  const hearingsSeries = useMemo(
    () => buildWeeklyHearingsSeries(hearings, appointments),
    [appointments, hearings]
  );

  const completionSeries = useMemo(
    () => buildWeeklyCaseCompletionSeries(cases),
    [cases]
  );

  const chartRows = useMemo<UnifiedTimeRow[]>(() => {
    if (mode === 'hearings') {
      return hearingsSeries.map((pt) => ({
        label: pt.label,
        weekStart: pt.weekStart,
        primaryValue: pt.total,
        secondaryValue: pt.completed,
        extraValue: pt.scheduled,
      }));
    }
    return completionSeries.map((pt) => ({
      label: pt.label,
      weekStart: pt.weekStart,
      primaryValue: pt.completedCount,
      secondaryValue: pt.openedCount,
      extraValue: pt.completionRate,
    }));
  }, [completionSeries, hearingsSeries, mode]);

  const totalHearingsInWindow = useMemo(
    () => hearingsSeries.reduce((acc, item) => acc + item.total, 0),
    [hearingsSeries]
  );
  const totalCompletedCasesInWindow = useMemo(
    () => completionSeries.reduce((acc, item) => acc + item.completedCount, 0),
    [completionSeries]
  );
  const totalOpenedCasesInWindow = useMemo(
    () => completionSeries.reduce((acc, item) => acc + item.openedCount, 0),
    [completionSeries]
  );

  const overallCompletionPct = useMemo(() => {
    if (cases.length === 0) return 0;
    const closedCount = cases.filter(
      (c) => c.status === 'closed' || c.status === 'archived'
    ).length;
    return Math.round((closedCount / cases.length) * 100);
  }, [cases]);

  const hasAnyData =
    mode === 'hearings'
      ? totalHearingsInWindow > 0
      : totalCompletedCasesInWindow > 0 || totalOpenedCasesInWindow > 0;

  const primaryStroke =
    mode === 'hearings'
      ? isDark
        ? '#e2e8f0'
        : '#0f172a'
      : isDark
      ? '#34d399'
      : '#15803d';
  const secondaryStroke = isDark ? '#f59e0b' : '#b45309';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              المؤشر الزمني الأسبوعي للأداء
            </h2>
          </div>
          {mode === 'hearings' ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              جلسات 8 أسابيع:{' '}
              <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                {totalHearingsInWindow}
              </span>{' '}
              جلسة · تشمل الجلسات المنعقدة والمجدولة
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              منجز خلال 8 أسابيع:{' '}
              <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                {totalCompletedCasesInWindow}
              </span>{' '}
              قضية · نسبة الإغلاق الكلية{' '}
              <span className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                {overallCompletionPct}%
              </span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setMode('hearings')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'hearings'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            الجلسات أسبوعياً
          </button>
          <button
            type="button"
            onClick={() => setMode('completion')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'completion'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            إنجاز القضايا
          </button>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="py-10 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
          <p>
            {mode === 'hearings'
              ? 'لا توجد جلسات مسجلة في نافذة الـ 8 أسابيع الحالية لعرض المنحنى الزمني.'
              : 'لا توجد قضايا مسجلة أو منجزة خلال الـ 8 أسابيع الماضية لعرض المعدل الأسبوعي.'}
          </p>
          <button
            type="button"
            onClick={mode === 'hearings' ? onNavigateCalendar : onNavigateCases}
            className="px-4 py-2 font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-700 dark:hover:bg-amber-600 rounded-lg"
          >
            {mode === 'hearings' ? 'جدولة جلسة في التقويم' : 'فتح سجل القضايا'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div dir="ltr" className="w-full h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartRows}
                margin={{ top: 12, right: 16, left: 4, bottom: 12 }}
              >
                <defs>
                  <linearGradient id="ylaPrimaryGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={primaryStroke} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={primaryStroke} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="ylaSecondaryGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={secondaryStroke} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={secondaryStroke} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? '#334155' : '#e2e8f0'}
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: isDark ? '#cbd5e1' : '#334155', fontSize: 11 }}
                  axisLine={{ stroke: isDark ? '#475569' : '#cbd5e1' }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
                <Tooltip content={<ArabicTimelineTooltip mode={mode} />} />
                <Area
                  type="monotone"
                  dataKey="primaryValue"
                  name={mode === 'hearings' ? 'إجمالي الجلسات' : 'قضايا منجزة'}
                  stroke={primaryStroke}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#ylaPrimaryGrad)"
                  dot={{ r: 3.5, strokeWidth: 1.5, fill: isDark ? '#0f172a' : '#ffffff' }}
                  activeDot={{ r: 5 }}
                />
                <Area
                  type="monotone"
                  dataKey="secondaryValue"
                  name={mode === 'hearings' ? 'جلسات منعقدة' : 'قضايا مسجلة'}
                  stroke={secondaryStroke}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  fillOpacity={1}
                  fill="url(#ylaSecondaryGrad)"
                  dot={{ r: 3, strokeWidth: 1.5, fill: isDark ? '#0f172a' : '#ffffff' }}
                  activeDot={{ r: 4.5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span
                  className="inline-block w-3 h-0.5"
                  style={{ backgroundColor: primaryStroke }}
                />
                <span>
                  {mode === 'hearings' ? 'إجمالي الجلسات الأسبوعي' : 'القضايا المنجزة'}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className="inline-block w-3 h-0.5"
                  style={{ backgroundColor: secondaryStroke }}
                />
                <span>
                  {mode === 'hearings' ? 'الجلسات المنعقدة' : 'القضايا المسجلة'}
                </span>
              </span>
            </div>
            <span className="text-slate-500 dark:text-slate-400">الأسبوع القضائي يبدأ من السبت</span>
          </div>
        </div>
      )}
    </div>
  );
};
