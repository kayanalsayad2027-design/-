import { computeLineDiff, type DiffLine } from './lineDiff.ts';

export interface SideBySideDiffRow {
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  leftText: string;
  rightText: string;
  kind: 'same' | 'modified' | 'added' | 'removed';
}

export interface SmartDiffAnalysis {
  unifiedLines: DiffLine[];
  sideBySideRows: SideBySideDiffRow[];
  stats: {
    addedLines: number;
    removedLines: number;
    unchangedLines: number;
    similarityPercent: number;
  };
}

export function buildSmartDiff(leftText: string, rightText: string): SmartDiffAnalysis {
  const unifiedLines = computeLineDiff(leftText, rightText);

  let addedLines = 0;
  let removedLines = 0;
  let unchangedLines = 0;

  for (const line of unifiedLines) {
    if (line.type === 'added') addedLines += 1;
    else if (line.type === 'removed') removedLines += 1;
    else unchangedLines += 1;
  }

  const totalUnits = unchangedLines + Math.max(addedLines, removedLines);
  const similarityPercent =
    totalUnits === 0 ? 100 : Math.round((unchangedLines / totalUnits) * 100);

  // Pair contiguous removed+added runs as 'modified' side-by-side rows
  const sideBySideRows: SideBySideDiffRow[] = [];
  let leftNum = 1;
  let rightNum = 1;
  let idx = 0;

  while (idx < unifiedLines.length) {
    const cur = unifiedLines[idx];
    if (cur.type === 'same') {
      sideBySideRows.push({
        leftLineNumber: leftNum++,
        rightLineNumber: rightNum++,
        leftText: cur.text,
        rightText: cur.text,
        kind: 'same',
      });
      idx += 1;
      continue;
    }

    const removedRun: string[] = [];
    const addedRun: string[] = [];
    while (idx < unifiedLines.length && unifiedLines[idx].type !== 'same') {
      if (unifiedLines[idx].type === 'removed') removedRun.push(unifiedLines[idx].text);
      else addedRun.push(unifiedLines[idx].text);
      idx += 1;
    }

    const pairCount = Math.max(removedRun.length, addedRun.length);
    for (let k = 0; k < pairCount; k += 1) {
      const hasL = k < removedRun.length;
      const hasR = k < addedRun.length;
      sideBySideRows.push({
        leftLineNumber: hasL ? leftNum++ : null,
        rightLineNumber: hasR ? rightNum++ : null,
        leftText: hasL ? removedRun[k] : '',
        rightText: hasR ? addedRun[k] : '',
        kind: hasL && hasR ? 'modified' : hasR ? 'added' : 'removed',
      });
    }
  }

  return {
    unifiedLines,
    sideBySideRows,
    stats: {
      addedLines,
      removedLines,
      unchangedLines,
      similarityPercent,
    },
  };
}

export function buildDiffReportWordData(params: {
  comparisonMode: 'contract' | 'judgment';
  leftTitle: string;
  rightTitle: string;
  analysis: SmartDiffAnalysis;
  aiAssessment?: string;
}): {
  title: string;
  content: string;
  summaryRows: Array<{ label: string; value: string }>;
  tableColumns: string[];
  tableRows: string[][];
} {
  const { comparisonMode, leftTitle, rightTitle, analysis, aiAssessment } = params;
  const modeLabel =
    comparisonMode === 'contract'
      ? 'تقرير مقارنة وتحليل تعديلات عقد'
      : 'تقرير مقارنة حكم / مذكرة قضائية';

  const summaryRows = [
    { label: 'نوع المقارنة', value: modeLabel },
    { label: 'الوثيقة الأساسية (أ)', value: leftTitle },
    { label: 'الوثيقة المقارنة (ب)', value: rightTitle },
    { label: 'نسبة التطابق النصي', value: `${analysis.stats.similarityPercent}%` },
    { label: 'الفقرات المضافة', value: String(analysis.stats.addedLines) },
    { label: 'الفقرات المحذوفة', value: String(analysis.stats.removedLines) },
  ];

  const changedRows = analysis.sideBySideRows.filter((r) => r.kind !== 'same');

  const tableColumns = ['نوع التغيير', 'النص في الوثيقة (أ)', 'النص في الوثيقة (ب)'];
  const tableRows = changedRows.slice(0, 80).map((row) => [
    row.kind === 'added' ? 'إضافة جديدة' : row.kind === 'removed' ? 'حذف' : 'تعديل نصي',
    row.leftText || '—',
    row.rightText || '—',
  ]);

  const contentParts = [
    `${modeLabel}: (${leftTitle}) مقابل (${rightTitle})`,
    `أسفرت المقارنة النصية الآلية عن نسبة تطابق قدرها (${analysis.stats.similarityPercent}%) مع رصد (${analysis.stats.addedLines}) سطراً مضافاً و(${analysis.stats.removedLines}) سطراً محذوفاً.`,
  ];

  if (aiAssessment?.trim()) {
    contentParts.push('', 'التحليل القانوني الذكي للفروقات والمخاطر:', aiAssessment.trim());
  }

  return {
    title: `${modeLabel} — ${leftTitle}`,
    content: contentParts.join('\n'),
    summaryRows,
    tableColumns,
    tableRows,
  };
}
