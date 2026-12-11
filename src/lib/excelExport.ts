import JSZip from 'jszip';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  FEE_AGREEMENT_STATUS_LABELS_AR,
  FEE_AGREEMENT_TYPE_LABELS_AR,
  PAYMENT_METHOD_LABELS_AR,
  POA_AUTHORITY_LABELS_AR,
  POA_TYPE_LABELS_AR,
  type AuditLog,
  type ClientRecord,
  type FeeAgreement,
  type FeeCurrency,
  type FeePayment,
  type Firm,
  type FirmExpense,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type PowerOfAttorney,
} from '../types/legal.ts';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import { getPoaValidity } from './poaUtils.ts';

export type ExcelCellValue = string | number | boolean | null | undefined;

export interface ExcelWorksheetSpec {
  name: string;
  headers: string[];
  rows: ExcelCellValue[][];
  colWidths?: number[];
  freezeHeader?: boolean;
}

export type FirmReportSectionKey =
  | 'cases'
  | 'hearings_appointments'
  | 'clients_poa'
  | 'financials'
  | 'drafts'
  | 'audit';

export interface FirmActivityReportInput {
  firm: Firm;
  preparedByName: string;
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
  expenses?: FirmExpense[];
  fromDate?: string;
  toDate?: string;
  includeSections?: FirmReportSectionKey[];
}

const EXPENSE_CATEGORY_LABELS_AR: Record<FirmExpense['category'], string> = {
  court_fee: 'رسوم قضائية ومحاكم',
  expert_fee: 'أتعاب خبراء ومحاسبين',
  travel: 'انتقالات ومأموريات',
  translation: 'ترجمة وتصديق',
  misc: 'مصروفات إدارية متنوعة',
};

function sanitizeXmlText(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  // Strip XML 1.0 illegal control characters
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string, used: Set<string>, fallbackIndex: number): string {
  // Excel sheet names max 31 chars, cannot contain : \ / ? * [ ]
  let cleaned = raw.replace(/[:\\/?*\[\]]/g, ' ').trim();
  if (!cleaned) cleaned = `ورقة_${fallbackIndex + 1}`;
  cleaned = cleaned.slice(0, 31).trim();

  let candidate = cleaned;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function columnIndexToLetters(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function computeColumnWidths(sheet: ExcelWorksheetSpec): number[] {
  const widths = sheet.headers.map((h, colIdx) => {
    const preset = sheet.colWidths?.[colIdx];
    if (preset && preset > 0) return preset;
    let maxLen = h.length;
    for (const row of sheet.rows.slice(0, 200)) {
      const cell = row[colIdx];
      if (cell === null || cell === undefined) continue;
      const text = String(cell);
      const longestLine = text.split(/\r?\n/).reduce((m, line) => Math.max(m, line.length), 0);
      if (longestLine > maxLen) maxLen = longestLine;
    }
    return Math.min(54, Math.max(12, Math.round(maxLen * 1.18) + 4));
  });
  return widths;
}

function buildWorksheetXml(sheet: ExcelWorksheetSpec): string {
  const widths = computeColumnWidths(sheet);
  const colsXml = widths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const rowsXml: string[] = [];

  // Header row (Row 1, style s="1")
  const headerCells = sheet.headers
    .map((header, cIdx) => {
      const ref = `${columnIndexToLetters(cIdx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t>${sanitizeXmlText(header)}</t></is></c>`;
    })
    .join('');
  rowsXml.push(`<row r="1" ht="24" customHeight="1">${headerCells}</row>`);

  // Data rows
  sheet.rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const cellsXml = sheet.headers
      .map((_, cIdx) => {
        const ref = `${columnIndexToLetters(cIdx)}${rowNum}`;
        const val = row[cIdx];
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}" s="2"><v>${val}</v></c>`;
        }
        if (typeof val === 'boolean') {
          return `<c r="${ref}" t="inlineStr" s="0"><is><t>${val ? 'نعم' : 'لا'}</t></is></c>`;
        }
        const strVal = val === null || val === undefined ? '' : String(val);
        return `<c r="${ref}" t="inlineStr" s="0"><is><t>${sanitizeXmlText(strVal)}</t></is></c>`;
      })
      .join('');
    rowsXml.push(`<row r="${rowNum}">${cellsXml}</row>`);
  });

  const freezeXml =
    sheet.freezeHeader !== false
      ? `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>`
      : '';

  const lastCol = columnIndexToLetters(Math.max(0, sheet.headers.length - 1));
  const lastRow = Math.max(1, sheet.rows.length + 1);

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView rightToLeft="1" tabSelected="1" workbookViewId="0">
      ${freezeXml}
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0.##"/>
  </numFmts>
  <fonts count="2">
    <font>
      <sz val="11"/>
      <color rgb="FF0F172A"/>
      <name val="Arial"/>
    </font>
    <font>
      <b/>
      <sz val="11"/>
      <color rgb="FFFFFFFF"/>
      <name val="Arial"/>
    </font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill>
      <patternFill patternType="solid">
        <fgColor rgb="FF0F172A"/>
        <bgColor indexed="64"/>
      </patternFill>
    </fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/>
    </xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
  </cellXfs>
</styleSheet>`;

export async function buildXlsxWorkbookBlob(sheets: ExcelWorksheetSpec[]): Promise<Blob> {
  const safeSheets =
    sheets.length > 0
      ? sheets
      : [{ name: 'ملخص', headers: ['البيان', 'القيمة'], rows: [['لا توجد بيانات', '—']] }];

  const usedNames = new Set<string>();
  const normalizedSheets = safeSheets.map((s, idx) => ({
    ...s,
    name: sanitizeSheetName(s.name, usedNames, idx),
  }));

  const zip = new JSZip();

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  const sheetOverrides = normalizedSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`
  );

  const sheetDefs = normalizedSheets
    .map(
      (s, i) =>
        `<sheet name="${sanitizeXmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetDefs}</sheets>
</workbook>`
  );

  const sheetRels = normalizedSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels}
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file('xl/styles.xml', STYLES_XML);

  normalizedSheets.forEach((sheet, idx) => {
    zip.file(`xl/worksheets/sheet${idx + 1}.xml`, buildWorksheetXml(sheet));
  });

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function downloadXlsxWorkbook(
  sheets: ExcelWorksheetSpec[],
  fileNameBase: string
): Promise<void> {
  const blob = await buildXlsxWorkbookBlob(sheets);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const cleanName = fileNameBase.replace(/[\\/:*?"<>|]/g, '-').trim() || 'تقرير-نشاط-المكتب';
  link.href = url;
  link.download = cleanName.endsWith('.xlsx') ? cleanName : `${cleanName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function extractIsoDateFromTimestamp(ts: unknown): string {
  if (!ts) return '';
  try {
    if (typeof ts === 'string') {
      const trimmed = ts.trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
      return '';
    }
    if (typeof ts === 'number') {
      const d = new Date(ts);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
    }
    if (
      typeof ts === 'object' &&
      ts !== null &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
    }
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
      const secs = Number((ts as { seconds: unknown }).seconds);
      if (Number.isFinite(secs)) return new Date(secs * 1000).toISOString().slice(0, 10);
    }
  } catch {
    return '';
  }
  return '';
}

export function isDateWithinRange(dateIso: string | undefined, fromDate?: string, toDate?: string): boolean {
  if (!fromDate && !toDate) return true;
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}/.test(dateIso)) return false;
  const d = dateIso.slice(0, 10);
  if (fromDate && d < fromDate) return false;
  if (toDate && d > toDate) return false;
  return true;
}

export function buildFirmActivityReportWorkbook(input: FirmActivityReportInput): ExcelWorksheetSpec[] {
  const {
    firm,
    preparedByName,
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
    expenses = [],
    fromDate,
    toDate,
    includeSections = [
      'cases',
      'hearings_appointments',
      'clients_poa',
      'financials',
      'drafts',
      'audit',
    ],
  } = input;

  const sectionSet = new Set<FirmReportSectionKey>(includeSections);
  const caseById = new Map(cases.map((c) => [c.id, c]));

  const filteredCases =
    fromDate || toDate
      ? cases.filter((c) => isDateWithinRange(c.registrationDate, fromDate, toDate))
      : cases;

  const filteredHearings =
    fromDate || toDate
      ? caseSchedules.hearings.filter((h) => isDateWithinRange(h.hearingDate, fromDate, toDate))
      : caseSchedules.hearings;

  const filteredAppointments =
    fromDate || toDate
      ? appointments.filter((a) => isDateWithinRange(a.date, fromDate, toDate))
      : appointments;

  const filteredTasks =
    fromDate || toDate
      ? caseSchedules.tasks.filter((t) =>
          isDateWithinRange(t.dueDate || extractIsoDateFromTimestamp(t.createdAt), fromDate, toDate)
        )
      : caseSchedules.tasks;

  const filteredPoas =
    fromDate || toDate
      ? powersOfAttorney.filter((p) => isDateWithinRange(p.issueDate, fromDate, toDate))
      : powersOfAttorney;

  const filteredAgreements =
    fromDate || toDate
      ? feeAgreements.filter((a) => isDateWithinRange(a.signedDate, fromDate, toDate))
      : feeAgreements;

  const filteredPayments =
    fromDate || toDate
      ? feePayments.filter((p) => isDateWithinRange(p.paymentDate, fromDate, toDate))
      : feePayments;

  const filteredExpenses =
    fromDate || toDate
      ? expenses.filter((e) => isDateWithinRange(e.date, fromDate, toDate))
      : expenses;

  const filteredAuditLogs =
    fromDate || toDate
      ? auditLogs.filter((l) => isDateWithinRange(extractIsoDateFromTimestamp(l.createdAt), fromDate, toDate))
      : auditLogs;

  const filteredDrafts =
    fromDate || toDate
      ? drafts.filter((d) =>
          isDateWithinRange(
            extractIsoDateFromTimestamp(d.updatedAt) || extractIsoDateFromTimestamp(d.createdAt),
            fromDate,
            toDate
          )
        )
      : drafts;

  const activeCasesCount = filteredCases.filter((c) => c.status !== 'closed' && c.status !== 'archived').length;
  const activeClientsCount = clients.filter((c) => c.status === 'active').length;

  const currencies: FeeCurrency[] = ['YER', 'USD', 'SAR'];
  const financeTotalsRows: ExcelCellValue[][] = currencies
    .map((cur) => {
      const agreed = filteredAgreements
        .filter((a) => a.currency === cur && a.status !== 'cancelled')
        .reduce((s, a) => s + (Number(a.totalAmount) || 0), 0);
      const collected = filteredPayments
        .filter((p) => p.currency === cur)
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const expTotal = filteredExpenses
        .filter((e) => e.currency === cur)
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      if (agreed === 0 && collected === 0 && expTotal === 0) return null;
      return [
        `الإجمالي المالي (${cur})`,
        `المتفق عليه: ${agreed.toLocaleString('en-US')} | المحصل: ${collected.toLocaleString('en-US')} | المصروفات: ${expTotal.toLocaleString('en-US')} | الصافي: ${(collected - expTotal).toLocaleString('en-US')}`,
      ] as ExcelCellValue[];
    })
    .filter((r): r is ExcelCellValue[] => r !== null);

  const periodLabel =
    fromDate || toDate
      ? `من ${fromDate || 'البداية'} إلى ${toDate || 'اليوم'}`
      : 'كامل سجل نشاط المكتب';

  const summaryRows: ExcelCellValue[][] = [
    ['اسم المكتب', firm.name],
    ['المدينة / المقر', firm.city || 'الجمهورية اليمنية'],
    ['فترة التقرير', periodLabel],
    ['مُعد التقرير', preparedByName],
    ['تاريخ التصدير', new Date().toISOString().slice(0, 10)],
    ['عدد أعضاء الفريق النشطين', members.filter((m) => m.status === 'active').length || '—'],
    ['إجمالي القضايا (ضمن الفترة)', filteredCases.length],
    ['القضايا النشطة قيد المتابعة', activeCasesCount],
    ['إجمالي الموكلين النشطين', activeClientsCount],
    ['الوكالات الشرعية المسجلة', filteredPoas.length],
    ['الجلسات والمرافعات المسجلة', filteredHearings.length],
    ['المواعيد والقيود بالمفكرة', filteredAppointments.length],
    ['المهام الإجرائية', filteredTasks.length],
    ['المحررات والعقود والمسودات', filteredDrafts.length],
    ['سندات القبض المحصلة', filteredPayments.length],
    ['قيود المصروفات القضائية والإدارية', filteredExpenses.length],
    ['أحداث سجل التدقيق والنشاط', filteredAuditLogs.length],
    ...financeTotalsRows,
  ];

  const sheets: ExcelWorksheetSpec[] = [
    {
      name: 'الملخص التنفيذي',
      headers: ['البند / المؤشر', 'القيمة / البيان'],
      rows: summaryRows,
      colWidths: [34, 52],
    },
  ];

  if (sectionSet.has('cases')) {
    sheets.push({
      name: 'سجل القضايا',
      headers: [
        'رقم القضية',
        'عنوان القضية',
        'النوع القانوني',
        'المحكمة',
        'الدائرة',
        'القاضي',
        'الموكل',
        'المحامي المسؤول',
        'المتابعة',
        'تاريخ الجلسة القادمة',
        'الإجراء المطلوب',
        'الحالة',
        'تاريخ القيد',
      ],
      rows: filteredCases.map((c) => [
        c.caseNumber,
        c.title,
        c.caseType,
        c.court,
        c.circuit || '—',
        c.judgeName || '—',
        c.clientName,
        c.leadLawyerName,
        c.followUpByName || c.leadLawyerName,
        c.nextHearingDate || '—',
        c.requiredLawyerAction || '—',
        CASE_STATUS_LABELS_AR[c.status] || c.status,
        c.registrationDate || '—',
      ]),
    });
  }

  if (sectionSet.has('hearings_appointments')) {
    const scheduleRows: ExcelCellValue[][] = [];

    for (const h of filteredHearings) {
      const c = caseById.get(h.caseId);
      scheduleRows.push([
        h.hearingDate,
        'جلسة محكمة',
        c?.caseNumber || '—',
        c?.title || h.caseId,
        h.court || c?.court || '—',
        h.status === 'completed' ? 'منجزة' : h.status === 'postponed' ? 'مؤجلة' : 'مجدولة',
        h.nextAction || h.notes || '—',
      ]);
    }

    for (const a of filteredAppointments) {
      scheduleRows.push([
        a.date,
        APPOINTMENT_TYPE_LABELS_AR[a.appointmentType] || 'موعد',
        a.caseNumber || '—',
        a.title,
        a.location || '—',
        a.status === 'completed' ? 'مكتمل' : a.status === 'cancelled' ? 'ملغى' : 'مجدول',
        a.notes || a.assignedToName || '—',
      ]);
    }

    for (const t of filteredTasks) {
      const c = caseById.get(t.caseId);
      scheduleRows.push([
        t.dueDate || extractIsoDateFromTimestamp(t.createdAt) || '—',
        'مهمة إجرائية',
        c?.caseNumber || '—',
        t.title,
        t.assigneeName || '—',
        t.status === 'completed' ? 'منجزة' : t.status === 'in_progress' ? 'قيد التنفيذ' : 'معلقة',
        `الأولوية: ${t.priority}`,
      ]);
    }

    scheduleRows.sort((a, b) => String(b[0] || '').localeCompare(String(a[0] || '')));

    sheets.push({
      name: 'الجلسات والمواعيد',
      headers: ['التاريخ', 'النوع', 'رقم القضية', 'الموضوع / العنوان', 'المحكمة / المكلف', 'الحالة', 'الملاحظات / الإجراء'],
      rows: scheduleRows,
    });
  }

  if (sectionSet.has('clients_poa')) {
    sheets.push({
      name: 'الموكلون',
      headers: ['رقم الموكل', 'الاسم الكامل', 'الصفة', 'الهاتف', 'البريد الإلكتروني', 'العنوان', 'الحالة'],
      rows: clients.map((cl) => [
        cl.clientNumber || '—',
        cl.fullName,
        cl.clientType === 'organization' ? 'شركة / مؤسسة' : 'فرد',
        cl.phone || '—',
        cl.email || '—',
        cl.address || '—',
        cl.status === 'active' ? 'نشط' : 'مؤرشف',
      ]),
    });

    if (filteredPoas.length > 0 || powersOfAttorney.length > 0) {
      sheets.push({
        name: 'الوكالات الشرعية',
        headers: [
          'رقم الوكالة',
          'النوع',
          'الموكل',
          'الوكلاء',
          'جهة التوثيق',
          'تاريخ الإصدار',
          'تاريخ الانتهاء',
          'الحالة',
          'القضية المرتبطة',
          'الصلاحيات',
        ],
        rows: filteredPoas.map((poa) => [
          poa.poaNumber,
          POA_TYPE_LABELS_AR[poa.poaType] || poa.poaType,
          poa.clientName,
          poa.attorneyNames,
          poa.issuingAuthority,
          poa.issueDate,
          poa.expiryDate || 'مفتوحة',
          getPoaValidity(poa).label,
          poa.caseNumber || 'عامة',
          poa.authorities.map((a) => POA_AUTHORITY_LABELS_AR[a] || a).join('، '),
        ]),
      });
    }
  }

  if (sectionSet.has('financials')) {
    const financeRows: ExcelCellValue[][] = [];

    for (const ag of filteredAgreements) {
      financeRows.push([
        'اتفاقية أتعاب',
        ag.agreementNumber,
        ag.signedDate,
        ag.clientName,
        ag.caseNumber || '—',
        `${ag.title} (${FEE_AGREEMENT_TYPE_LABELS_AR[ag.agreementType] || ag.agreementType})`,
        Number(ag.totalAmount) || 0,
        ag.currency,
        FEE_AGREEMENT_STATUS_LABELS_AR[ag.status] || ag.status,
      ]);
    }

    for (const pay of filteredPayments) {
      financeRows.push([
        'سند قبض',
        pay.receiptNumber,
        pay.paymentDate,
        pay.clientName,
        pay.caseNumber || '—',
        `${pay.agreementTitle || 'دفعة أتعاب'} (${PAYMENT_METHOD_LABELS_AR[pay.paymentMethod] || pay.paymentMethod})`,
        Number(pay.amount) || 0,
        pay.currency,
        `مستلم: ${pay.receivedByName}`,
      ]);
    }

    for (const exp of filteredExpenses) {
      financeRows.push([
        'مصروف مكتب/قضية',
        exp.id.slice(0, 10),
        exp.date,
        exp.paidBy,
        exp.caseNumber || '—',
        `${exp.title} (${EXPENSE_CATEGORY_LABELS_AR[exp.category] || exp.category})`,
        Number(exp.amount) || 0,
        exp.currency,
        exp.notes || 'مصروف مسجل',
      ]);
    }

    sheets.push({
      name: 'الأتعاب والمصروفات',
      headers: [
        'نوع الحركة',
        'الرقم المرجعي',
        'التاريخ',
        'الموكل / الدافع',
        'رقم القضية',
        'البيان والتفاصيل',
        'المبلغ',
        'العملة',
        'الحالة / الملاحظات',
      ],
      rows: financeRows,
    });
  }

  if (sectionSet.has('drafts')) {
    sheets.push({
      name: 'المحررات والعقود',
      headers: ['عنوان المحرر', 'النوع', 'رقم القضية', 'الإصدار', 'الحالة', 'تاريخ الإنشاء / التحديث'],
      rows: filteredDrafts.map((d) => {
        const c = d.caseId ? caseById.get(d.caseId) : undefined;
        return [
          d.title,
          d.docType,
          c?.caseNumber || '—',
          Number(d.version) || 1,
          d.status === 'approved' ? 'معتمد نهائياً' : 'مسودة',
          extractIsoDateFromTimestamp(d.updatedAt) || extractIsoDateFromTimestamp(d.createdAt) || '—',
        ];
      }),
    });
  }

  if (sectionSet.has('audit')) {
    sheets.push({
      name: 'سجل النشاط والتدقيق',
      headers: ['التاريخ', 'العملية', 'نوع السجل', 'المنفذ', 'التفاصيل'],
      rows: filteredAuditLogs.map((log) => [
        extractIsoDateFromTimestamp(log.createdAt) || '—',
        log.action,
        log.resourceType,
        log.actorEmail || log.actorUid,
        log.details || '—',
      ]),
    });
  }

  return sheets;
}
