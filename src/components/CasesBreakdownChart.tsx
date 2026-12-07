import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import {
  buildActiveCasesByCourt,
  buildActiveCasesByStatus,
  filterActiveCases,
} from '../lib/caseAnalytics.ts';
import { useUiPreferences } from '../lib/uiPreferences.tsx';
import type { LegalCase } from '../types/legal.ts';

interface CasesBreakdownChartProps {
  cases: LegalCase[];
  onCreateCase: () => void;
}

interface UnifiedChartRow {
  name: string;
  count: number;
  color: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    value?: number;
    payload?: UnifiedChartRow;
  }>;
}

const ArabicChartTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const title = item.payload?.name || '';
  const count = item.value ?? 0;

  return (
    <div
      dir="rtl"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 shadow-sm text-xs space-y-0.5"
    >
      <p className="font-semibold text-slate-900 dark:text-slate-100">{title}</p>
      <p className="text-slate-600 dark:text-slate-300">
        عدد القضايا النشطة:{' '}
        <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">{count}</span>
      </p>
    </div>
  );
};

export const CasesBreakdownChart: React.FC<CasesBreakdownChartProps> = ({
  cases,
  onCreateCase,
}) => {
  const { isDark } = useUiPreferences();
  const [groupBy, setGroupBy] = useState<'status' | 'court'>('status');

  const activeCount = useMemo(() => filterActiveCases(cases).length, [cases]);
  const statusData = useMemo(() => buildActiveCasesByStatus(cases), [cases]);
  const courtData = useMemo(() => buildActiveCasesByCourt(cases, 6), [cases]);

  const activeChartData = useMemo<UnifiedChartRow[]>(() => {
    if (groupBy === 'status') {
      return statusData.map((s) => ({
        name: s.label,
        count: s.count,
        color: isDark && s.key === 'active' ? '#e2e8f0' : s.color,
      }));
    }
    return courtData.map((c, idx) => ({
      name: c.court,
      count: c.count,
      color: idx === 0 ? (isDark ? '#e2e8f0' : '#0f172a') : '#d97706',
    }));
  }, [courtData, groupBy, isDark, statusData]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              توزيع القضايا النشطة
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي القضايا الجارية:{' '}
            <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
              {activeCount}
            </span>{' '}
            قضية · باستثناء المغلقة والمؤرشفة
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setGroupBy('status')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              groupBy === 'status'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            حسب الحالة
          </button>
          <button
            type="button"
            onClick={() => setGroupBy('court')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              groupBy === 'court'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            حسب المحكمة
          </button>
        </div>
      </div>

      {activeCount === 0 || activeChartData.length === 0 ? (
        <div className="py-10 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
          <p>لا توجد قضايا نشطة مسجلة لعرض التوزيع البياني حالياً.</p>
          <button
            type="button"
            onClick={onCreateCase}
            className="px-4 py-2 font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-700 dark:hover:bg-amber-600 rounded-lg"
          >
            تسجيل أول قضية
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div dir="ltr" className="w-full h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeChartData}
                margin={{ top: 12, right: 16, left: 4, bottom: 12 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? '#334155' : '#e2e8f0'}
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fill: isDark ? '#cbd5e1' : '#334155', fontSize: 11 }}
                  axisLine={{ stroke: isDark ? '#475569' : '#cbd5e1' }}
                  tickLine={false}
                  interval={0}
                  tickFormatter={(value: string) =>
                    value.length > 18 ? `${value.slice(0, 17)}…` : value
                  }
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
                <Tooltip
                  cursor={{ fill: isDark ? '#1e293b' : '#f8fafc' }}
                  content={<ArabicChartTooltip />}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={48}>
                  {activeChartData.map((entry, idx) => (
                    <Cell key={`bar_${idx}`} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            {activeChartData.map((item, idx) => (
              <div
                key={`${item.name}_${idx}`}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/70 rounded-lg"
              >
                <span className="text-slate-700 dark:text-slate-200 truncate">{item.name}</span>
                <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100 shrink-0">
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
