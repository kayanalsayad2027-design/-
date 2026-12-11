import {
  CASE_STATUS_LABELS_AR,
  type CaseDocument,
  type CaseHearing,
  type CaseTask,
  type Firm,
  type LegalCase,
  type TimelineEvent,
} from '../types/legal.ts';
import type { CaseHealthAssessment } from './caseAnalytics.ts';

export interface FirmLetterheadConfig {
  firmName: string;
  subtitle: string;
  footerNote: string;
  stampText: string;
  logoBase64: string;
}

export const LETTERHEAD_STORAGE_KEY = 'yla_letterhead_config_v1';

const SAFE_LOGO_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

export function isValidSafeLogoDataUrl(value?: string): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 250_000) return false;
  return SAFE_LOGO_REGEX.test(trimmed);
}

export function normalizeLogoDataUrlString(value?: string): string {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  return isValidSafeLogoDataUrl(trimmed) ? trimmed : '';
}

export function loadLocalLetterheadFallback(): Partial<FirmLetterheadConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LETTERHEAD_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<FirmLetterheadConfig>;
  } catch {
    return {};
  }
}

export function saveLocalLetterheadFallback(config: FirmLetterheadConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LETTERHEAD_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveFirmLetterhead(firm?: Firm | null): FirmLetterheadConfig {
  const local = loadLocalLetterheadFallback();
  const defaultSubtitle = firm
    ? `مكتب المحاماة والاستشارات القانونية — ${firm.city}${firm.phone ? ` · هاتف: ${firm.phone}` : ''}`
    : 'مكتب المحاماة والاستشارات القانونية والتوثيق';
  const defaultFooter = firm
    ? `${firm.name}${firm.licenseNumber ? ` · ترخيص رقم: ${firm.licenseNumber}` : ''}${firm.address ? ` · ${firm.address}` : ''}`
    : 'جميع الحقوق محفوظة · الجمهورية اليمنية';

  const firmLogo = normalizeLogoDataUrlString(firm?.letterheadLogoBase64);
  const localLogo = normalizeLogoDataUrlString(local.logoBase64);

  return {
    firmName: firm?.name || local.firmName || 'مكتب المحاماة والاستشارات القانونية',
    subtitle:
      (typeof firm?.letterheadSubtitle === 'string' && firm.letterheadSubtitle.trim()) ||
      local.subtitle ||
      defaultSubtitle,
    footerNote:
      (typeof firm?.letterheadFooterNote === 'string' && firm.letterheadFooterNote.trim()) ||
      local.footerNote ||
      defaultFooter,
    stampText:
      (typeof firm?.letterheadStampText === 'string' && firm.letterheadStampText.trim()) ||
      local.stampText ||
      'ختم المكتب / توقيع المحامي',
    logoBase64: firmLogo || localLogo || '',
  };
}

export async function compressLogoImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الشعار.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined') {
    return normalizeLogoDataUrlString(dataUrl);
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 220;
      const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(24, Math.round((img.width || 120) * ratio));
      const h = Math.max(24, Math.round((img.height || 120) * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('تعذر تهيئة معالج الصورة.'));
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      let out = canvas.toDataURL('image/png');
      if (out.length > 220_000) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        out = canvas.toDataURL('image/jpeg', 0.85);
      }
      if (!isValidSafeLogoDataUrl(out)) {
        reject(new Error('حجم الشعار بعد الضغط ما زال أكبر من الحد المسموح (250 كيلوبايت).'));
        return;
      }
      resolve(out);
    };
    img.onerror = () => reject(new Error('صيغة صورة الشعار غير صالحة.'));
    img.src = dataUrl;
  });
}

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function wrapOfficialA4HtmlDocument(bodyInnerHtml: string, docTitle: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docTitle)}</title>
<style>
  @page { size: A4; margin: 16mm 18mm 18mm 18mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Cairo', 'Tajawal', 'Arial', sans-serif;
    color: #0f172a;
    background: #ffffff;
    line-height: 1.75;
    font-size: 13.5px;
    margin: 0;
    padding: 18mm 16mm;
  }
  @media print {
    body { padding: 0; }
  }
  .header { border-bottom: 2px solid #b45309; padding-bottom: 10px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .header-main { flex: 1; text-align: center; }
  .firm-name { font-size: 19px; font-weight: 800; color: #b45309; }
  .firm-sub { font-size: 11.5px; color: #475569; margin-top: 2px; }
  .logo { max-height: 64px; max-width: 110px; object-fit: contain; }
  .badge-line { text-align: center; font-size: 11px; padding: 5px 10px; border-radius: 6px; margin-bottom: 14px; font-weight: 700; }
  .badge-ok { background: #ecfdf5; color: #166534; border: 1px solid #bbf7d0; }
  .badge-warn { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
  h1 { text-align: center; font-size: 18px; margin: 8px 0 14px 0; color: #0f172a; }
  h2 { font-size: 14.5px; margin: 18px 0 8px 0; color: #92400e; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 16px 0; font-size: 12.5px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right; vertical-align: top; }
  th { background: #f8fafc; font-weight: 700; color: #334155; }
  .body-text { white-space: pre-wrap; text-align: justify; font-size: 14px; line-height: 1.85; }
  .citations { margin-top: 20px; border-top: 1px solid #cbd5e1; padding-top: 10px; font-size: 12.5px; }
  .footer-sign { margin-top: 28px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 12px; color: #334155; }
  .stamp-box { border: 1px dashed #b45309; padding: 10px 18px; border-radius: 6px; text-align: center; font-weight: 700; color: #b45309; }
  .footer-note { margin-top: 18px; border-top: 1px dashed #cbd5e1; padding-top: 8px; text-align: center; font-size: 11px; color: #64748b; }
</style>
</head>
<body>
${bodyInnerHtml}
</body>
</html>`;
}

export function printOfficialHtmlDocument(bodyInnerHtml: string, docTitle: string): void {
  if (typeof document === 'undefined') return;
  const existingFrame = document.getElementById('yla-official-print-frame');
  if (existingFrame) existingFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'yla-official-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentWindow?.document;
  if (!iframeDoc) {
    iframe.remove();
    return;
  }

  iframeDoc.open();
  iframeDoc.write(wrapOfficialA4HtmlDocument(bodyInnerHtml, docTitle));
  iframeDoc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 1200);
  }, 260);
}

export function estimateA4PageCount(params: {
  content?: string;
  summaryRowsCount?: number;
  tableRowsCount?: number;
  citationsCount?: number;
}): number {
  const clean = (params.content || '').trim();
  const lineCount = clean ? clean.split(/\r?\n/).reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / 72)), 0) : 0;
  const extraUnits =
    (params.summaryRowsCount || 0) * 1.4 +
    (params.tableRowsCount || 0) * 1.5 +
    (params.citationsCount || 0) * 1.2;
  const totalLines = lineCount + extraUnits;
  return Math.max(1, Math.ceil(totalLines / 34));
}

export function renderLetterheadHeaderHtml(letterhead: FirmLetterheadConfig): string {
  const safeLogo = normalizeLogoDataUrlString(letterhead.logoBase64);
  return `
    <div class="header">
      ${safeLogo ? `<img src="${escapeHtml(safeLogo)}" class="logo" alt="logo" />` : '<div style="width:72px"></div>'}
      <div class="header-main">
        <div class="firm-name">${escapeHtml(letterhead.firmName)}</div>
        <div class="firm-sub">${escapeHtml(letterhead.subtitle)}</div>
      </div>
      <div style="width:72px"></div>
    </div>
  `;
}

export function renderLetterheadFooterHtml(letterhead: FirmLetterheadConfig): string {
  return `
    <div class="footer-sign">
      <div>التاريخ: ${escapeHtml(new Date().toLocaleDateString('ar-YE'))}</div>
      <div class="stamp-box">${escapeHtml(letterhead.stampText)}</div>
    </div>
    <div class="footer-note">${escapeHtml(letterhead.footerNote)}</div>
  `;
}

export function buildDocumentA4BodyHtml(params: {
  letterhead: FirmLetterheadConfig;
  docType: string;
  title: string;
  status?: 'draft' | 'approved';
  statusLabel?: string;
  hideDraftBanner?: boolean;
  version?: number;
  summaryRows?: Array<{ label: string; value: string }>;
  tableColumns?: string[];
  tableRows?: string[][];
  content: string;
  citations?: string[];
  showLetterhead?: boolean;
}): string {
  const showLh = params.showLetterhead !== false;
  const statusVal = params.status === 'approved' ? 'approved' : 'draft';
  const badgeClass = statusVal === 'approved' ? 'badge-ok' : 'badge-warn';
  const verSuffix = typeof params.version === 'number' ? ` · الإصدار رقم ${params.version}` : '';
  const badgeText =
    params.statusLabel ||
    (statusVal === 'approved'
      ? `مستند قانوني معتمد ورسمي${verSuffix}`
      : `مسودة استرشادية خاضعة للمراجعة والاعتماد${verSuffix}`);

  const summaryHtml =
    params.summaryRows && params.summaryRows.length > 0
      ? `<table><tbody>${params.summaryRows
          .map(
            (r) =>
              `<tr><th style="width:32%">${escapeHtml(r.label)}</th><td>${escapeHtml(r.value || '—')}</td></tr>`
          )
          .join('')}</tbody></table>`
      : '';

  const tableHtml =
    params.tableColumns &&
    params.tableColumns.length > 0 &&
    params.tableRows &&
    params.tableRows.length > 0
      ? `<table><thead><tr>${params.tableColumns
          .map((col) => `<th>${escapeHtml(col)}</th>`)
          .join('')}</tr></thead><tbody>${params.tableRows
          .map(
            (row) =>
              `<tr>${row.map((cell) => `<td>${escapeHtml(cell || '—')}</td>`).join('')}</tr>`
          )
          .join('')}</tbody></table>`
      : '';

  const citations = params.citations || [];
  const citationsHtml =
    citations.length > 0
      ? `<div class="citations"><strong>الأسانيد والمراجع القانونية المعتمدة:</strong><ul>${citations
          .map((c) => `<li>${escapeHtml(c)}</li>`)
          .join('')}</ul></div>`
      : '';

  return `
    ${showLh ? renderLetterheadHeaderHtml(params.letterhead) : ''}
    ${!params.hideDraftBanner ? `<div class="badge-line ${badgeClass}">${escapeHtml(badgeText)}</div>` : ''}
    <h1>${escapeHtml(params.docType)} — ${escapeHtml(params.title)}</h1>
    ${summaryHtml}
    ${tableHtml}
    <div class="body-text">${escapeHtml(params.content)}</div>
    ${citationsHtml}
    ${showLh ? renderLetterheadFooterHtml(params.letterhead) : ''}
  `;
}

export function buildLegalDraftPrintHtml(params: {
  letterhead: FirmLetterheadConfig;
  docType: string;
  title: string;
  status: 'draft' | 'approved';
  version: number;
  content: string;
  citations: string[];
}): string {
  const badgeClass = params.status === 'approved' ? 'badge-ok' : 'badge-warn';
  const badgeText =
    params.status === 'approved'
      ? `مستند قانوني معتمد · الإصدار رقم ${params.version}`
      : `مسودة أولية غير معتمدة · الإصدار رقم ${params.version} (تخضع لاعتماد المحامي)`;

  return `
    ${renderLetterheadHeaderHtml(params.letterhead)}
    <div class="badge-line ${badgeClass}">${escapeHtml(badgeText)}</div>
    <h1>${escapeHtml(params.docType)} — ${escapeHtml(params.title)}</h1>
    <div class="body-text">${escapeHtml(params.content)}</div>
    ${
      params.citations.length > 0
        ? `<div class="citations"><strong>الأسانيد والمراجع القانونية:</strong><ul>${params.citations
            .map((c) => `<li>${escapeHtml(c)}</li>`)
            .join('')}</ul></div>`
        : ''
    }
    ${renderLetterheadFooterHtml(params.letterhead)}
  `;
}

export function buildCaseDossierPrintHtml(params: {
  letterhead: FirmLetterheadConfig;
  legalCase: LegalCase;
  health: CaseHealthAssessment;
  hearings: CaseHearing[];
  tasks: CaseTask[];
  documents: CaseDocument[];
  timeline: TimelineEvent[];
}): string {
  const { legalCase, health, hearings, tasks, documents, timeline } = params;
  const statusLabel = CASE_STATUS_LABELS_AR[legalCase.status] || legalCase.status;
  const followUpLabel =
    legalCase.followUpMode === 'trainee'
      ? `متدرب / مساعد قانوني: ${legalCase.followUpByName || 'غير محدد'}`
      : `المحامي: ${legalCase.followUpByName || legalCase.leadLawyerName}`;
  const effectiveHearingDate = legalCase.nextHearingDate || health.nextHearingDate || '—';

  return `
    ${renderLetterheadHeaderHtml(params.letterhead)}
    <div class="badge-line ${health.level === 'green' ? 'badge-ok' : 'badge-warn'}">
      مؤشر صحة القضية: ${escapeHtml(health.labelAr)} — ${escapeHtml(health.summaryAr)}
    </div>
    <h1>ملف القضية الشامل: ${escapeHtml(legalCase.title)}</h1>
    <table>
      <tbody>
        <tr><th style="width:22%">رقم القضية</th><td>${escapeHtml(legalCase.caseNumber)}</td><th style="width:22%">حالة القضية</th><td>${escapeHtml(statusLabel)}</td></tr>
        <tr><th>الموكل</th><td>${escapeHtml(legalCase.clientName)}</td><th>المحامي المسؤول</th><td>${escapeHtml(legalCase.leadLawyerName)}</td></tr>
        <tr><th>المتابعة من قبل</th><td>${escapeHtml(followUpLabel)}</td><th>القاضي ناظر القضية</th><td>${escapeHtml(legalCase.judgeName || '—')}</td></tr>
        <tr><th>المحكمة</th><td>${escapeHtml(legalCase.court)}</td><th>الدائرة / الشعبة</th><td>${escapeHtml(legalCase.circuit || '—')}</td></tr>
        <tr><th>نوع القضية</th><td>${escapeHtml(legalCase.caseType)}</td><th>موعد الجلسة القادمة</th><td>${escapeHtml(effectiveHearingDate)}</td></tr>
        <tr><th>تاريخ القيد</th><td>${escapeHtml(legalCase.registrationDate)}</td><th>الأطراف</th><td>${escapeHtml((legalCase.parties || []).join(' · ') || '—')}</td></tr>
        <tr><th>الإجراء المطلوب من المحامي</th><td colspan="3"><strong>${escapeHtml(legalCase.requiredLawyerAction || 'لا يوجد إجراء مسجل حالياً')}</strong></td></tr>
      </tbody>
    </table>
    <h2>وقائع القضية وملخصها</h2>
    <div class="body-text">${escapeHtml(legalCase.factsSummary || 'لم يُدوّن ملخص وقائع بعد.')}</div>
    <h2>الجلسات المسجلة (${hearings.length})</h2>
    <table>
      <thead><tr><th>التاريخ</th><th>المحكمة</th><th>الحالة</th><th>الإجراء القادم / الملاحظات</th></tr></thead>
      <tbody>
        ${
          hearings
            .map(
              (h) => `<tr>
                <td>${escapeHtml(h.hearingDate)}</td>
                <td>${escapeHtml(h.court || legalCase.court)}</td>
                <td>${escapeHtml(h.status === 'scheduled' ? 'مجدولة' : h.status === 'completed' ? 'منعقدة' : 'مؤجلة')}</td>
                <td>${escapeHtml([h.nextAction, h.notes].filter(Boolean).join(' — ') || '—')}</td>
              </tr>`
            )
            .join('') || '<tr><td colspan="4">لا توجد جلسات مسجلة</td></tr>'
        }
      </tbody>
    </table>
    <h2>المهام الإجرائية (${tasks.length})</h2>
    <table>
      <thead><tr><th>المهمة</th><th>الأولوية</th><th>تاريخ الاستحقاق</th><th>الحالة</th></tr></thead>
      <tbody>
        ${
          tasks
            .map(
              (t) => `<tr>
                <td>${escapeHtml(t.title)}</td>
                <td>${escapeHtml(t.priority)}</td>
                <td>${escapeHtml(t.dueDate || '—')}</td>
                <td>${escapeHtml(t.status === 'completed' ? 'منجزة' : t.status === 'in_progress' ? 'قيد التنفيذ' : 'معلقة')}</td>
              </tr>`
            )
            .join('') || '<tr><td colspan="4">لا توجد مهام مسجلة</td></tr>'
        }
      </tbody>
    </table>
    <h2>أرشيف المستندات (${documents.length})</h2>
    <table>
      <thead><tr><th>العنوان</th><th>الفئة</th><th>اسم الملف</th><th>مقتطف النص المستخرج</th></tr></thead>
      <tbody>
        ${
          documents
            .map(
              (d) => `<tr>
                <td>${escapeHtml(d.title)}</td>
                <td>${escapeHtml(d.category)}</td>
                <td>${escapeHtml(d.fileName)}</td>
                <td>${escapeHtml((d.extractedText || '').slice(0, 260) || '—')}</td>
              </tr>`
            )
            .join('') || '<tr><td colspan="4">لا توجد مستندات مرفقة</td></tr>'
        }
      </tbody>
    </table>
    <h2>أحدث أحداث الخط الزمني (${timeline.slice(0, 15).length})</h2>
    <table>
      <thead><tr><th>الحدث</th><th>بواسطة</th></tr></thead>
      <tbody>
        ${
          timeline
            .slice(0, 15)
            .map((tl) => `<tr><td>${escapeHtml(tl.summary)}</td><td>${escapeHtml(tl.actorName)}</td></tr>`)
            .join('') || '<tr><td colspan="2">لا توجد أحداث مسجلة</td></tr>'
        }
      </tbody>
    </table>
    ${renderLetterheadFooterHtml(params.letterhead)}
  `;
}

export function buildHearingReminderMessage(params: {
  firmName: string;
  legalCase: LegalCase;
  nextHearing: CaseHearing;
}): string {
  return `الأخ/الأخت الفاضل ${params.legalCase.clientName} المحترم،
تحية طيبة من ${params.firmName}.
نحيطكم علماً بموعد الجلسة القادمة في قضيتكم رقم (${params.legalCase.caseNumber} - ${params.legalCase.title}) أمام (${params.nextHearing.court || params.legalCase.court})،
وذلك بتاريخ ${params.nextHearing.hearingDate}${params.nextHearing.nextAction ? ` لمتابعة: ${params.nextHearing.nextAction}` : ''}.
نرجو التواصل في حال الحاجة لمراجعة أي مستندات قبل الموعد، مع أطيب التحيات.`;
}

export function buildClientCaseFollowUpMessage(params: {
  firmName: string;
  clientName: string;
  activeCasesCount: number;
  nextHearingDate?: string;
  nextCaseNumber?: string;
}): string {
  const hearingPart = params.nextHearingDate
    ? `\nوأقرب جلسة مجدولة لدينا للقضية (${params.nextCaseNumber || ''}) ستكون بتاريخ ${params.nextHearingDate}.`
    : '';
  return `الأخ/الأخت الفاضل ${params.clientName} المحترم،
تحية طيبة من ${params.firmName}.
نتابع معكم مستجدات ملفاتكم القانونية النشطة لدينا (${params.activeCasesCount} قضايا).${hearingPart}
مكتبنا رهن إشارتكم لأي استفسار أو مستندات إضافية، ودمتم بخير.`;
}

export function buildCaseDossierDocxContent(params: {
  legalCase: LegalCase;
  health: CaseHealthAssessment;
  hearings: CaseHearing[];
  tasks: CaseTask[];
  documents: CaseDocument[];
  timeline: TimelineEvent[];
}): string {
  const { legalCase, health, hearings, tasks, documents, timeline } = params;
  const parts: string[] = [];
  const followUpLabel =
    legalCase.followUpMode === 'trainee'
      ? `أحد المتدربين لديه (${legalCase.followUpByName || 'غير محدد'})`
      : `المحامي نفسه (${legalCase.followUpByName || legalCase.leadLawyerName})`;
  const effectiveHearingDate = legalCase.nextHearingDate || health.nextHearingDate || 'غير محدد';

  parts.push(
    `أولاً: بطاقة المتابعة الميدانية ومؤشر صحة القضية\nحالة القضية: ${CASE_STATUS_LABELS_AR[legalCase.status] || legalCase.status} · مؤشر الصحة: ${health.labelAr}\nتتم متابعة القضية من قبل: ${followUpLabel}\nالقاضي الذي لديه القضية: ${legalCase.judgeName || 'غير محدد'}\nموعد الجلسة: ${effectiveHearingDate}\nأطراف القضية: ${(legalCase.parties || []).join(' · ') || '—'}\nالإجراء المطلوب من المحامي: ${legalCase.requiredLawyerAction || 'لا يوجد إجراء مسجل حالياً'}\nالمهام المعلقة: ${health.pendingTasksCount} · ملخص الصحة: ${health.summaryAr}`
  );
  if (health.reasons.length > 0) {
    parts.push(`الأسباب والتوصيات:\n${health.reasons.map((r) => `- ${r}`).join('\n')}`);
  }

  parts.push(`ثانياً: وقائع القضية وملخصها\n${legalCase.factsSummary || 'لم يُدوّن ملخص وقائع بعد.'}`);

  parts.push(
    `ثالثاً: الجلسات المسجلة (${hearings.length})\n` +
      (hearings.length > 0
        ? hearings
            .map(
              (h, idx) =>
                `${idx + 1}. التاريخ: ${h.hearingDate} | المحكمة: ${h.court || legalCase.court} | الحالة: ${h.status === 'scheduled' ? 'مجدولة' : h.status === 'completed' ? 'منعقدة' : 'مؤجلة'}${h.nextAction ? ` | المطلوب: ${h.nextAction}` : ''}${h.notes ? ` | ملاحظات: ${h.notes}` : ''}`
            )
            .join('\n')
        : 'لا توجد جلسات مسجلة.')
  );

  parts.push(
    `رابعاً: المهام الإجرائية (${tasks.length})\n` +
      (tasks.length > 0
        ? tasks
            .map(
              (t, idx) =>
                `${idx + 1}. ${t.title} — الأولوية: ${t.priority} — الاستحقاق: ${t.dueDate || 'غير محدد'} — الحالة: ${t.status === 'completed' ? 'منجزة' : t.status === 'in_progress' ? 'قيد التنفيذ' : 'معلقة'}`
            )
            .join('\n')
        : 'لا توجد مهام مسجلة.')
  );

  parts.push(
    `خامساً: أرشيف المستندات (${documents.length})\n` +
      (documents.length > 0
        ? documents
            .map(
              (d, idx) =>
                `${idx + 1}. ${d.title} (${d.category} · ${d.fileName})${d.extractedText ? `\nمقتطف: ${d.extractedText.slice(0, 800)}` : ''}`
            )
            .join('\n\n')
        : 'لا توجد مستندات مرفقة.')
  );

  parts.push(
    `سادساً: أحدث أحداث الخط الزمني (${timeline.slice(0, 15).length})\n` +
      (timeline.length > 0
        ? timeline
            .slice(0, 15)
            .map((tl, idx) => `${idx + 1}. ${tl.summary} (بواسطة: ${tl.actorName})`)
            .join('\n')
        : 'لا توجد أحداث مسجلة.')
  );

  return parts.join('\n\n────────────────────────\n\n');
}

export interface CalendarDiaryExportItem {
  date: string;
  time: string;
  categoryLabel: string;
  title: string;
  location: string;
  caseOrClient: string;
  notesOrAction: string;
}

export function buildCalendarDiaryPrintHtml(params: {
  letterhead: FirmLetterheadConfig;
  title: string;
  scopeLabel: string;
  preparedBy: string;
  items: CalendarDiaryExportItem[];
}): string {
  const { letterhead, title, scopeLabel, preparedBy, items } = params;
  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td style="text-align:center">${idx + 1}</td>
        <td>${escapeHtml(item.date)}</td>
        <td>${escapeHtml(item.time || '—')}</td>
        <td>${escapeHtml(item.categoryLabel)}</td>
        <td><strong>${escapeHtml(item.title)}</strong></td>
        <td>${escapeHtml(item.location || '—')}</td>
        <td>${escapeHtml(item.caseOrClient || '—')}</td>
        <td>${escapeHtml(item.notesOrAction || '—')}</td>
      </tr>`
    )
    .join('');

  return `
    ${renderLetterheadHeaderHtml(letterhead)}
    <div class="badge-line badge-ok">${escapeHtml(scopeLabel)} · إجمالي البنود: ${items.length}</div>
    <h1>${escapeHtml(title)}</h1>
    <table>
      <tbody>
        <tr><th style="width:24%">المكتب</th><td>${escapeHtml(letterhead.firmName)}</td></tr>
        <tr><th>نطاق الكشف</th><td>${escapeHtml(scopeLabel)}</td></tr>
        <tr><th>أعدّه</th><td>${escapeHtml(preparedBy)}</td></tr>
      </tbody>
    </table>
    <h2>جدول الجلسات والمواعيد والمدد النظامية</h2>
    <table>
      <thead>
        <tr>
          <th style="width:5%">م</th>
          <th style="width:11%">التاريخ</th>
          <th style="width:8%">الوقت</th>
          <th style="width:12%">التصنيف</th>
          <th style="width:20%">البيان / الموضوع</th>
          <th style="width:14%">المحكمة / المكان</th>
          <th style="width:14%">القضية / الموكل</th>
          <th style="width:16%">الإجراء / الملاحظات</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="8" style="text-align:center">لا توجد مواعيد في هذا النطاق.</td></tr>'}
      </tbody>
    </table>
    ${renderLetterheadFooterHtml(letterhead)}
  `;
}

export function buildFirmExecutiveReportPrintHtml(params: {
  letterhead: FirmLetterheadConfig;
  firmName: string;
  preparedByName: string;
  periodLabel?: string;
  activeCasesCount: number;
  totalCasesCount: number;
  activeClientsCount: number;
  draftsCount: number;
  upcomingHearingsCount: number;
  completedHearingsCount: number;
  poasCount?: number;
  teamMembersCount?: number;
  tasksCount?: number;
  financialSummaryRows?: Array<{
    currency: string;
    agreed: number;
    collected: number;
    expenses: number;
    net: number;
  }>;
  casesList?: Array<{
    caseNumber: string;
    title: string;
    clientName: string;
    court: string;
    statusLabel: string;
  }>;
  casesByType: Array<{ type: string; count: number }>;
  casesByStatus: Array<{ statusLabel: string; count: number }>;
  courtsList: Array<{ court: string; count: number }>;
  completedHearingsList: Array<{ date: string; caseNumber: string; caseTitle: string; court: string; notes: string }>;
  recentAuditSummary: string[];
}): string {
  const {
    letterhead,
    firmName,
    preparedByName,
    periodLabel,
    activeCasesCount,
    totalCasesCount,
    activeClientsCount,
    draftsCount,
    upcomingHearingsCount,
    completedHearingsCount,
    poasCount,
    teamMembersCount,
    tasksCount,
    financialSummaryRows = [],
    casesList = [],
    casesByType,
    casesByStatus,
    courtsList,
    completedHearingsList,
    recentAuditSummary,
  } = params;

  const typeRows = casesByType
    .map((item) => `<tr><td>${escapeHtml(item.type)}</td><td style="text-align:center">${item.count}</td></tr>`)
    .join('');

  const statusRows = casesByStatus
    .map((item) => `<tr><td>${escapeHtml(item.statusLabel)}</td><td style="text-align:center">${item.count}</td></tr>`)
    .join('');

  const courtRows = courtsList
    .map((item) => `<tr><td>${escapeHtml(item.court)}</td><td style="text-align:center">${item.count}</td></tr>`)
    .join('');

  const hearingRows = completedHearingsList
    .slice(0, 15)
    .map(
      (h) => `<tr>
        <td>${escapeHtml(h.date)}</td>
        <td>${escapeHtml(h.caseNumber)}</td>
        <td>${escapeHtml(h.caseTitle)}</td>
        <td>${escapeHtml(h.court)}</td>
        <td>${escapeHtml(h.notes || '—')}</td>
      </tr>`
    )
    .join('');

  const financeHtml =
    financialSummaryRows.length > 0
      ? `
    <h2>الملخص المالي والأتعاب والمصروفات</h2>
    <table>
      <thead>
        <tr>
          <th>العملة</th>
          <th style="text-align:center">الأتعاب المتفق عليها</th>
          <th style="text-align:center">المحصل الفعلي</th>
          <th style="text-align:center">المصروفات المسجلة</th>
          <th style="text-align:center">صافي التدفق</th>
        </tr>
      </thead>
      <tbody>
        ${financialSummaryRows
          .map(
            (r) => `<tr>
              <td><strong>${escapeHtml(r.currency)}</strong></td>
              <td style="text-align:center">${r.agreed.toLocaleString('en-US')}</td>
              <td style="text-align:center">${r.collected.toLocaleString('en-US')}</td>
              <td style="text-align:center">${r.expenses.toLocaleString('en-US')}</td>
              <td style="text-align:center"><strong>${r.net.toLocaleString('en-US')}</strong></td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`
      : '';

  const casesTableHtml =
    casesList.length > 0
      ? `
    <h2>ملخص سجل القضايا (${casesList.length})</h2>
    <table>
      <thead>
        <tr>
          <th style="width:14%">رقم القضية</th>
          <th style="width:30%">عنوان القضية</th>
          <th style="width:20%">الموكل</th>
          <th style="width:22%">المحكمة</th>
          <th style="width:14%">الحالة</th>
        </tr>
      </thead>
      <tbody>
        ${casesList
          .slice(0, 20)
          .map(
            (c) => `<tr>
              <td>${escapeHtml(c.caseNumber)}</td>
              <td>${escapeHtml(c.title)}</td>
              <td>${escapeHtml(c.clientName)}</td>
              <td>${escapeHtml(c.court)}</td>
              <td>${escapeHtml(c.statusLabel)}</td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`
      : '';

  const auditRows = recentAuditSummary
    .map((s) => `<li>${escapeHtml(s)}</li>`)
    .join('');

  return `
    ${renderLetterheadHeaderHtml(letterhead)}
    <div class="badge-line badge-ok">تقرير نشاط المكتب الشامل وإحصائيات القضايا والأتعاب والجلسات · ${escapeHtml(firmName)}</div>
    <h1>التقرير التنفيذي الشامل لنشاط المكتب والملفات القانونية</h1>
    <table>
      <tbody>
        <tr><th style="width:22%">المكتب القانوني</th><td>${escapeHtml(firmName)}</td><th style="width:22%">تاريخ الإصدار</th><td>${escapeHtml(new Date().toLocaleDateString('ar-YE'))}</td></tr>
        <tr><th>أعدّه</th><td>${escapeHtml(preparedByName)}</td><th>نطاق التقرير</th><td>${escapeHtml(periodLabel || 'كامل سجل نشاط المكتب')}</td></tr>
      </tbody>
    </table>

    <h2>مؤشرات الأداء الرئيسية (KPIs)</h2>
    <table>
      <thead>
        <tr><th>المؤشر</th><th>العدد / القيمة</th><th>الوصف التوضيحي</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>القضايا النشطة</strong></td><td style="text-align:center"><strong>${activeCasesCount}</strong></td><td>القضايا قيد المرافعة أو المتابعة من إجمالي ${totalCasesCount} قضية مسجلة</td></tr>
        <tr><td><strong>الجلسات المنجزة</strong></td><td style="text-align:center"><strong>${completedHearingsCount}</strong></td><td>إجمالي الجلسات القضائية والمرافعات التي تم إنجازها واكتمالها</td></tr>
        <tr><td><strong>الموكلون النشطون</strong></td><td style="text-align:center"><strong>${activeClientsCount}</strong></td><td>سجل الموكلين والأفراد والشركات</td></tr>
        <tr><td><strong>المحررات والعرائض</strong></td><td style="text-align:center"><strong>${draftsCount}</strong></td><td>المسودات والعقود والمذكرات المسجلة</td></tr>
        <tr><td><strong>الجلسات القادمة</strong></td><td style="text-align:center"><strong>${upcomingHearingsCount}</strong></td><td>الجلسات والمواعيد المجدولة خلال الفترة القادمة</td></tr>
        ${typeof poasCount === 'number' ? `<tr><td><strong>الوكالات الشرعية</strong></td><td style="text-align:center"><strong>${poasCount}</strong></td><td>الوكالات الموثقة والمرتبطة بالموكلين والقضايا</td></tr>` : ''}
        ${typeof tasksCount === 'number' ? `<tr><td><strong>المهام الإجرائية</strong></td><td style="text-align:center"><strong>${tasksCount}</strong></td><td>مهام المتابعة وتجهيز الملفات والمذكرات</td></tr>` : ''}
        ${typeof teamMembersCount === 'number' ? `<tr><td><strong>أعضاء الفريق</strong></td><td style="text-align:center"><strong>${teamMembersCount}</strong></td><td>المحامون والمستشارون والمتدربون النشطون بالمكتب</td></tr>` : ''}
      </tbody>
    </table>

    ${financeHtml}

    <div style="display:flex; gap:14px;">
      <div style="flex:1;">
        <h2>توزيع القضايا حسب النوع</h2>
        <table>
          <thead><tr><th>نوع القضية</th><th style="width:25%; text-align:center">العدد</th></tr></thead>
          <tbody>${typeRows || '<tr><td colspan="2" style="text-align:center">لا توجد بيانات</td></tr>'}</tbody>
        </table>
      </div>
      <div style="flex:1;">
        <h2>توزيع القضايا حسب الحالة</h2>
        <table>
          <thead><tr><th>حالة القضية</th><th style="width:25%; text-align:center">العدد</th></tr></thead>
          <tbody>${statusRows || '<tr><td colspan="2" style="text-align:center">لا توجد بيانات</td></tr>'}</tbody>
        </table>
      </div>
    </div>

    <h2>أبرز المحاكم والجهات القضائية</h2>
    <table>
      <thead><tr><th>المحكمة / الجهة القضائية</th><th style="width:20%; text-align:center">عدد القضايا</th></tr></thead>
      <tbody>${courtRows || '<tr><td colspan="2" style="text-align:center">لا توجد بيانات</td></tr>'}</tbody>
    </table>

    ${casesTableHtml}

    <h2>سجل الجلسات والمرافعات المنجزة (${completedHearingsList.length})</h2>
    <table>
      <thead>
        <tr>
          <th style="width:14%">التاريخ</th>
          <th style="width:15%">رقم القضية</th>
          <th style="width:25%">اسم القضية</th>
          <th style="width:22%">المحكمة</th>
          <th style="width:24%">ملاحظات / الإجراء</th>
        </tr>
      </thead>
      <tbody>
        ${hearingRows || '<tr><td colspan="5" style="text-align:center">لا توجد جلسات منجزة مسجلة في السجل.</td></tr>'}
      </tbody>
    </table>

    <h2>أبرز أحداث ونشاط المكتب الأخيرة</h2>
    <ul>${auditRows || '<li>لا توجد أنشطة مسجلة حديثاً.</li>'}</ul>

    ${renderLetterheadFooterHtml(letterhead)}
  `;
}



