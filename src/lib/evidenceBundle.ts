import {
  escapeHtml,
  renderLetterheadFooterHtml,
  renderLetterheadHeaderHtml,
  resolveFirmLetterhead,
} from './letterhead.ts';
import type { CaseDocument, Firm, LegalCase } from '../types/legal.ts';

export type ExhibitNature =
  | 'أصل'
  | 'صورة طبق الأصل'
  | 'صورة ضوئية'
  | 'مستخرج رسمي';

export const EXHIBIT_NATURES: ExhibitNature[] = [
  'أصل',
  'صورة طبق الأصل',
  'صورة ضوئية',
  'مستخرج رسمي',
];

export const EVIDENTIARY_PURPOSE_PRESETS: string[] = [
  'إثبات العلاقة التعاقدية والتزامات الأطراف',
  'إثبات سداد المبالغ / المطالبة المالية',
  'إثبات الملكية والحيازة الشرعية',
  'نفي الإدعاء وإثبات الدفع الشكلي / الموضوعي',
  'إثبات التبليغ والإنذار القانوني السابق',
  'تأييد الضرر وموجبات التعويض',
];

export interface EvidenceBundleEntry {
  id: string;
  title: string;
  nature: ExhibitNature;
  docDate: string;
  evidentiaryPurpose: string;
  sourceDocId?: string;
}

export function createInitialBundleEntries(docs: CaseDocument[]): EvidenceBundleEntry[] {
  return docs.map((d) => ({
    id: `ex_${d.id}`,
    title: d.title || d.fileName,
    nature: 'صورة ضوئية',
    docDate: '',
    evidentiaryPurpose: `دعم موقف الموكل في ${d.category || 'الدعوى'}`,
    sourceDocId: d.id,
  }));
}

export function buildEvidenceBundleWordData(params: {
  legalCase: LegalCase;
  entries: EvidenceBundleEntry[];
  bundleTitle: string;
  submittingPartyRole: string;
}): {
  title: string;
  content: string;
  summaryRows: Array<{ label: string; value: string }>;
  tableColumns: string[];
  tableRows: string[][];
} {
  const { legalCase, entries, bundleTitle, submittingPartyRole } = params;

  const summaryRows = [
    { label: 'المحكمة المختصة', value: `${legalCase.court}${legalCase.circuit ? ` — ${legalCase.circuit}` : ''}` },
    { label: 'رقم القضية', value: legalCase.caseNumber },
    { label: 'موضوع الدعوى', value: legalCase.title },
    { label: 'مقدم الحافظة', value: `${legalCase.clientName} (${submittingPartyRole})` },
    { label: 'المحامي الوكيل', value: legalCase.leadLawyerName },
    { label: 'عدد المستندات المرفقة', value: `${entries.length} مستند` },
  ];

  const tableColumns = [
    'م',
    'بيان وتوصيف المستند',
    'صفة المستند',
    'تاريخه',
    'وجه الاستدلال',
  ];

  const tableRows = entries.map((entry, idx) => [
    String(idx + 1),
    entry.title,
    entry.nature,
    entry.docDate || '—',
    entry.evidentiaryPurpose || '—',
  ]);

  const content = [
    `${bundleTitle}`,
    `مقدمة إلى عدالة محكمة ${legalCase.court}${legalCase.circuit ? ` (${legalCase.circuit})` : ''} الموقرة`,
    `في القضية رقم (${legalCase.caseNumber}) — ${legalCase.title}`,
    `المقدمة من: ${legalCase.clientName} (${submittingPartyRole}) بواسطة محاميه/ ${legalCase.leadLawyerName}`,
    ``,
    `تحية طيبة وبعد،،،`,
    `يتشرف مقدم هذه الحافظة بأن يطوي لعدالتكم كشفاً مفهرساً ومرتباً بالمستندات والأدلة المؤيدة لدفاعه وطلباته، وعددها (${entries.length}) مستنداً وفقاً للجدول المرفق أدناه، راجياً ضمها إلى ملف القضية والاعتماد عليها في الفصل فيها بما يوافق الشرع والقانون.`,
  ].join('\n');

  return {
    title: bundleTitle,
    content,
    summaryRows,
    tableColumns,
    tableRows,
  };
}

export function buildEvidenceBundlePrintHtml(params: {
  firm?: Firm | null;
  legalCase: LegalCase;
  entries: EvidenceBundleEntry[];
  bundleTitle: string;
  submittingPartyRole: string;
}): string {
  const lh = resolveFirmLetterhead(params.firm);
  const { legalCase, entries, bundleTitle, submittingPartyRole } = params;

  const rowsHtml = entries
    .map(
      (entry, index) => `
      <tr>
        <td style="text-align:center;font-family:monospace;font-weight:700;">${index + 1}</td>
        <td><strong>${escapeHtml(entry.title)}</strong></td>
        <td>${escapeHtml(entry.nature)}</td>
        <td style="font-family:monospace;">${escapeHtml(entry.docDate || '—')}</td>
        <td>${escapeHtml(entry.evidentiaryPurpose || '—')}</td>
      </tr>`
    )
    .join('');

  return `
    ${renderLetterheadHeaderHtml(lh)}
    <div class="badge-line badge-ok">
      حافظة مستندات قضائية مفهرسة · القضية رقم ${escapeHtml(legalCase.caseNumber)}
    </div>
    <h1>${escapeHtml(bundleTitle)}</h1>
    <table>
      <tbody>
        <tr><th style="width:24%">المحكمة المختصة</th><td>${escapeHtml(legalCase.court)}${legalCase.circuit ? ` — ${escapeHtml(legalCase.circuit)}` : ''}</td></tr>
        <tr><th>رقم القضية وموضوعها</th><td>${escapeHtml(legalCase.caseNumber)} — ${escapeHtml(legalCase.title)}</td></tr>
        <tr><th>مقدم الحافظة وصفته</th><td>${escapeHtml(legalCase.clientName)} (${escapeHtml(submittingPartyRole)})</td></tr>
        <tr><th>المحامي الوكيل</th><td>${escapeHtml(legalCase.leadLawyerName)}</td></tr>
        <tr><th>إجمالي المستندات</th><td>${entries.length} مستند مرفق</td></tr>
      </tbody>
    </table>
    <h2>فهرس المستندات وبيان وجه الاستدلال</h2>
    <table>
      <thead>
        <tr>
          <th style="width:7%;text-align:center;">م</th>
          <th style="width:28%;">بيان المستند</th>
          <th style="width:16%;">صفة المستند</th>
          <th style="width:13%;">تاريخه</th>
          <th style="width:36%;">وجه الاستدلال</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="5" style="text-align:center;">لا توجد مستندات مدرجة.</td></tr>'}
      </tbody>
    </table>
    ${renderLetterheadFooterHtml(lh)}
  `;
}
