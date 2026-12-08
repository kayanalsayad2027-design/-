import {
  CASE_STATUS_LABELS_AR,
  INVOICE_STATUS_LABELS_AR,
  type CaseDocument,
  type CaseHearing,
  type CaseTask,
  type ClientRecord,
  type Firm,
  type LegalCase,
  type LegalInvoice,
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
  iframeDoc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docTitle)}</title>
<style>
  @page { size: A4; margin: 16mm 18mm 18mm 18mm; }
  body { font-family: 'Cairo', 'Tajawal', 'Arial', sans-serif; color: #0f172a; line-height: 1.7; font-size: 13.5px; margin: 0; }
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
</html>`);
  iframeDoc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 1200);
  }, 260);
}

function renderLetterheadHeaderHtml(letterhead: FirmLetterheadConfig): string {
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

function renderLetterheadFooterHtml(letterhead: FirmLetterheadConfig): string {
  return `
    <div class="footer-sign">
      <div>التاريخ: ${escapeHtml(new Date().toLocaleDateString('ar-YE'))}</div>
      <div class="stamp-box">${escapeHtml(letterhead.stampText)}</div>
    </div>
    <div class="footer-note">${escapeHtml(letterhead.footerNote)}</div>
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

export function buildInvoicePrintHtml(params: {
  letterhead: FirmLetterheadConfig;
  invoice: LegalInvoice;
}): string {
  const { invoice } = params;
  const remaining = Math.max(0, invoice.amount - invoice.paidAmount);
  const statusLabel = INVOICE_STATUS_LABELS_AR[invoice.status] || invoice.status;
  return `
    ${renderLetterheadHeaderHtml(params.letterhead)}
    <div class="badge-line ${invoice.status === 'paid' ? 'badge-ok' : 'badge-warn'}">
      فاتورة / سند أتعاب رسمي · الحالة: ${escapeHtml(statusLabel)}
    </div>
    <h1>إشعار أتعاب وسند قيد مالي رقم (${escapeHtml(invoice.invoiceNumber)})</h1>
    <table>
      <tbody>
        <tr><th style="width:28%">اسم الموكل</th><td>${escapeHtml(invoice.clientName)}</td></tr>
        <tr><th>القضية المرتبطة</th><td>${escapeHtml(invoice.caseTitle || 'استشارة / خدمات قانونية عامة')}</td></tr>
        <tr><th>البيان والوصف</th><td>${escapeHtml(invoice.description)}</td></tr>
        <tr><th>تاريخ الاستحقاق</th><td>${escapeHtml(invoice.dueDate)}</td></tr>
        <tr><th>إجمالي المبلغ</th><td><strong>${escapeHtml(invoice.amount.toLocaleString('en-US'))} ${escapeHtml(invoice.currency)}</strong></td></tr>
        <tr><th>المبلغ المسدد</th><td style="color:#15803d"><strong>${escapeHtml(invoice.paidAmount.toLocaleString('en-US'))} ${escapeHtml(invoice.currency)}</strong></td></tr>
        <tr><th>المتبقي المستحق</th><td style="color:#b45309"><strong>${escapeHtml(remaining.toLocaleString('en-US'))} ${escapeHtml(invoice.currency)}</strong></td></tr>
      </tbody>
    </table>
    ${renderLetterheadFooterHtml(params.letterhead)}
  `;
}

export function buildClientStatementPrintHtml(params: {
  letterhead: FirmLetterheadConfig;
  client: ClientRecord;
  invoices: LegalInvoice[];
}): string {
  const { client, invoices } = params;
  const totalsByCurrency: Record<string, { total: number; paid: number; remaining: number }> = {};
  for (const inv of invoices) {
    if (inv.status === 'cancelled') continue;
    if (!totalsByCurrency[inv.currency]) {
      totalsByCurrency[inv.currency] = { total: 0, paid: 0, remaining: 0 };
    }
    totalsByCurrency[inv.currency].total += inv.amount;
    totalsByCurrency[inv.currency].paid += inv.paidAmount;
    totalsByCurrency[inv.currency].remaining += Math.max(0, inv.amount - inv.paidAmount);
  }

  const rowsHtml = invoices
    .map((inv) => {
      const rem = Math.max(0, inv.amount - inv.paidAmount);
      return `<tr>
        <td>${escapeHtml(inv.invoiceNumber)}</td>
        <td>${escapeHtml(inv.description)}</td>
        <td>${escapeHtml(inv.dueDate)}</td>
        <td>${escapeHtml(inv.amount.toLocaleString('en-US'))} ${escapeHtml(inv.currency)}</td>
        <td>${escapeHtml(inv.paidAmount.toLocaleString('en-US'))} ${escapeHtml(inv.currency)}</td>
        <td>${escapeHtml(rem.toLocaleString('en-US'))} ${escapeHtml(inv.currency)}</td>
        <td>${escapeHtml(INVOICE_STATUS_LABELS_AR[inv.status] || inv.status)}</td>
      </tr>`;
    })
    .join('');

  const summaryRows = Object.entries(totalsByCurrency)
    .map(
      ([cur, val]) => `<tr>
        <td><strong>${escapeHtml(cur)}</strong></td>
        <td>${escapeHtml(val.total.toLocaleString('en-US'))} ${escapeHtml(cur)}</td>
        <td style="color:#15803d">${escapeHtml(val.paid.toLocaleString('en-US'))} ${escapeHtml(cur)}</td>
        <td style="color:#b45309"><strong>${escapeHtml(val.remaining.toLocaleString('en-US'))} ${escapeHtml(cur)}</strong></td>
      </tr>`
    )
    .join('');

  return `
    ${renderLetterheadHeaderHtml(params.letterhead)}
    <h1>كشف حساب موكل مفصل</h1>
    <table>
      <tbody>
        <tr><th style="width:24%">اسم الموكل</th><td>${escapeHtml(client.fullName)}</td><th style="width:20%">رقم الملف</th><td>${escapeHtml(client.clientNumber)}</td></tr>
        <tr><th>رقم الهاتف</th><td>${escapeHtml(client.phone || '—')}</td><th>العنوان</th><td>${escapeHtml(client.address || '—')}</td></tr>
      </tbody>
    </table>
    <h2>تفاصيل الفواتير والدفعات (${invoices.length})</h2>
    <table>
      <thead>
        <tr>
          <th>رقم الفاتورة</th><th>البيان</th><th>الاستحقاق</th><th>الإجمالي</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || '<tr><td colspan="7">لا توجد فواتير مسجلة</td></tr>'}</tbody>
    </table>
    <h2>ملخص الأرصدة حسب العملة</h2>
    <table>
      <thead><tr><th>العملة</th><th>إجمالي المطالبة</th><th>إجمالي المسدد</th><th>الرصيد المتبقي</th></tr></thead>
      <tbody>${summaryRows || '<tr><td colspan="4">—</td></tr>'}</tbody>
    </table>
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

export function buildInvoiceReminderMessage(params: {
  firmName: string;
  invoice: LegalInvoice;
}): string {
  const remaining = Math.max(0, params.invoice.amount - params.invoice.paidAmount);
  return `الأخ/الأخت الفاضل ${params.invoice.clientName} المحترم،
تحية طيبة من ${params.firmName}.
نود تذكيركم بلطف بمستحقات فاتورة الأتعاب رقم (${params.invoice.invoiceNumber}) الخاصة بـ: ${params.invoice.description}،
حيث يبلغ الرصيد المتبقي (${remaining.toLocaleString('en-US')} ${params.invoice.currency}) بتاريخ استحقاق ${params.invoice.dueDate}.
يرجى التنسيق معنا عند الإمكان أو تزويدنا بإشعار الحوالة، مع خالص التقدير.`;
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
