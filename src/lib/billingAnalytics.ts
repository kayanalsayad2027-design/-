import {
  FEE_AGREEMENT_STATUS_LABELS_AR,
  FEE_AGREEMENT_TYPE_LABELS_AR,
  FEE_CURRENCY_LABELS_AR,
  PAYMENT_METHOD_LABELS_AR,
  type FeeAgreement,
  type FeeAgreementStatus,
  type FeeCurrency,
  type FeePayment,
  type Firm,
  type FirmExpense,
} from '../types/legal.ts';
import {
  escapeHtml,
  renderLetterheadFooterHtml,
  renderLetterheadHeaderHtml,
  resolveFirmLetterhead,
} from './letterhead.ts';

export interface AgreementBalanceSummary {
  agreement: FeeAgreement;
  paidAmount: number;
  remainingAmount: number;
  progressPercent: number;
  paymentsCount: number;
  suggestedStatus: FeeAgreementStatus;
}

export interface CurrencyFinancialSummary {
  currency: FeeCurrency;
  totalAgreed: number;
  totalPaid: number;
  totalRemaining: number;
  totalExpenses: number;
  netCashFlow: number;
  agreementsCount: number;
  paymentsCount: number;
}

export function formatCurrencyAmount(amount: number, currency: FeeCurrency): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
  return `${formatted} ${currency}`;
}

export function computeAgreementBalance(
  agreement: FeeAgreement,
  payments: FeePayment[]
): AgreementBalanceSummary {
  const related = payments.filter((p) => p.agreementId === agreement.id);
  const paidAmount = related.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const remainingAmount = Math.max(0, (Number(agreement.totalAmount) || 0) - paidAmount);
  const progressPercent =
    agreement.totalAmount > 0
      ? Math.min(100, Math.round((paidAmount / agreement.totalAmount) * 100))
      : paidAmount > 0
        ? 100
        : 0;

  let suggestedStatus: FeeAgreementStatus = agreement.status;
  if (agreement.status !== 'cancelled') {
    if (agreement.totalAmount > 0 && paidAmount >= agreement.totalAmount) {
      suggestedStatus = 'paid';
    } else if (paidAmount > 0) {
      suggestedStatus = 'partially_paid';
    } else {
      suggestedStatus = 'active';
    }
  }

  return {
    agreement,
    paidAmount,
    remainingAmount,
    progressPercent,
    paymentsCount: related.length,
    suggestedStatus,
  };
}

export function summarizeBillingByCurrency(params: {
  agreements: FeeAgreement[];
  payments: FeePayment[];
  expenses: FirmExpense[];
}): CurrencyFinancialSummary[] {
  const currencies: FeeCurrency[] = ['YER', 'USD', 'SAR'];

  return currencies
    .map((currency) => {
      const currencyAgreements = params.agreements.filter(
        (a) => a.currency === currency && a.status !== 'cancelled'
      );
      const currencyPayments = params.payments.filter((p) => p.currency === currency);
      const currencyExpenses = params.expenses.filter(
        (e) => e.currency === currency
      );

      const totalAgreed = currencyAgreements.reduce((s, a) => s + (Number(a.totalAmount) || 0), 0);
      const totalPaid = currencyPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const totalRemaining = Math.max(0, totalAgreed - totalPaid);
      const totalExpenses = currencyExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const netCashFlow = totalPaid - totalExpenses;

      return {
        currency,
        totalAgreed,
        totalPaid,
        totalRemaining,
        totalExpenses,
        netCashFlow,
        agreementsCount: currencyAgreements.length,
        paymentsCount: currencyPayments.length,
      };
    })
    .filter(
      (item) =>
        item.agreementsCount > 0 ||
        item.paymentsCount > 0 ||
        item.totalExpenses > 0 ||
        item.currency === 'YER'
    );
}

export function buildReceiptPrintHtml(params: {
  firm?: Firm | null;
  payment: FeePayment;
  agreement?: FeeAgreement | null;
  balanceAfterPayment?: AgreementBalanceSummary | null;
}): string {
  const lh = resolveFirmLetterhead(params.firm);
  const { payment, agreement, balanceAfterPayment } = params;

  return `
    ${renderLetterheadHeaderHtml(lh)}
    <div class="badge-line badge-ok">
      سند قبض مالي معتمد · رقم السند: ${escapeHtml(payment.receiptNumber)} · التاريخ: ${escapeHtml(payment.paymentDate)}
    </div>
    <h1>سند قبض أتعاب محاماة ومصاريف قضائية</h1>
    <div style="background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin:10px 0 16px 0;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div style="font-size:12px;color:#78350f;font-weight:700;">المبلغ المستلم</div>
        <div style="font-size:12px;color:#451a03;">طريقة السداد: ${escapeHtml(PAYMENT_METHOD_LABELS_AR[payment.paymentMethod])}</div>
      </div>
      <div style="font-size:20px;font-weight:800;color:#92400e;font-family:monospace;">
        ${escapeHtml(formatCurrencyAmount(payment.amount, payment.currency))}
      </div>
    </div>
    <table>
      <tbody>
        <tr><th style="width:32%">استلمنا من الفاضل / الجهة</th><td>${escapeHtml(payment.clientName)}</td></tr>
        <tr><th>رقم وتوصيف اتفاقية الأتعاب</th><td>${escapeHtml(agreement ? `${agreement.agreementNumber} — ${agreement.title}` : (payment.agreementTitle || payment.agreementId))}</td></tr>
        ${payment.caseNumber ? `<tr><th>القضية المرتبطة</th><td>${escapeHtml(payment.caseNumber)}</td></tr>` : ''}
        <tr><th>المستلم نيابة عن المكتب</th><td>${escapeHtml(payment.receivedByName)}</td></tr>
        ${
          balanceAfterPayment
            ? `<tr><th>ملخص حساب الاتفاقية</th><td>الإجمالي: ${escapeHtml(formatCurrencyAmount(balanceAfterPayment.agreement.totalAmount, payment.currency))} · المسدد: ${escapeHtml(formatCurrencyAmount(balanceAfterPayment.paidAmount, payment.currency))} · المتبقي: ${escapeHtml(formatCurrencyAmount(balanceAfterPayment.remainingAmount, payment.currency))}</td></tr>`
            : ''
        }
        <tr><th>بيان وملاحظات الدفعة</th><td>${escapeHtml(payment.notes || 'دفعة من أتعاب التمثيل والمرافعة القانونية المتفق عليها.')}</td></tr>
      </tbody>
    </table>
    ${renderLetterheadFooterHtml(lh)}
  `;
}

export function buildAgreementWordDocument(params: {
  agreement: FeeAgreement;
  balance: AgreementBalanceSummary;
  payments: FeePayment[];
}): {
  title: string;
  content: string;
  summaryRows: Array<{ label: string; value: string }>;
  tableColumns: string[];
  tableRows: string[][];
} {
  const { agreement, balance, payments } = params;
  const relatedPayments = payments.filter((p) => p.agreementId === agreement.id);

  const summaryRows = [
    { label: 'رقم الاتفاقية', value: agreement.agreementNumber },
    { label: 'اسم الموكل', value: agreement.clientName },
    { label: 'نوع الأتعاب', value: FEE_AGREEMENT_TYPE_LABELS_AR[agreement.agreementType] },
    { label: 'العملة', value: FEE_CURRENCY_LABELS_AR[agreement.currency] },
    { label: 'إجمالي الأتعاب', value: formatCurrencyAmount(agreement.totalAmount, agreement.currency) },
    { label: 'المسدد حتى الآن', value: formatCurrencyAmount(balance.paidAmount, agreement.currency) },
    { label: 'الرصيد المتبقي', value: formatCurrencyAmount(balance.remainingAmount, agreement.currency) },
    { label: 'الحالة', value: FEE_AGREEMENT_STATUS_LABELS_AR[balance.suggestedStatus] },
    { label: 'تاريخ الاتفاق', value: agreement.signedDate },
  ];

  const content = [
    `اتفاقية أتعاب محاماة ومرافعة قانونية — ${agreement.title}`,
    ``,
    `الطرف الأول (المكتب): يلتزم المكتب ببذل العناية المهنية الواجبة في التمثيل القانوني والمتابعة القضائية وتقديم المذكرات والدفوع وفق الأصول الشرعية والقانونية اليمنية.`,
    `الطرف الثاني (الموكل): ${agreement.clientName}`,
    agreement.caseNumber ? `القضية / الملف المرتبط: رقم ${agreement.caseNumber}` : '',
    ``,
    `البيان المالي:`,
    `- إجمالي الأتعاب المتفق عليها: ${formatCurrencyAmount(agreement.totalAmount, agreement.currency)}`,
    `- نوع الاتفاق: ${FEE_AGREEMENT_TYPE_LABELS_AR[agreement.agreementType]}`,
    `- إجمالي المقبوض حتى تاريخه: ${formatCurrencyAmount(balance.paidAmount, agreement.currency)}`,
    `- الرصيد المتبقي للسداد: ${formatCurrencyAmount(balance.remainingAmount, agreement.currency)}`,
    agreement.dueDate ? `- تاريخ الاستحقاق المستهدف: ${agreement.dueDate}` : '',
    agreement.notes ? `\nالشروط والملاحظات الإضافية:\n${agreement.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const tableColumns = ['رقم السند', 'التاريخ', 'المبلغ', 'طريقة الدفع', 'المستلم', 'ملاحظات'];
  const tableRows = relatedPayments.map((p) => [
    p.receiptNumber,
    p.paymentDate,
    formatCurrencyAmount(p.amount, p.currency),
    PAYMENT_METHOD_LABELS_AR[p.paymentMethod],
    p.receivedByName,
    p.notes || '—',
  ]);

  return {
    title: `بيان اتفاقية أتعاب وكشف حساب — ${agreement.clientName}`,
    content,
    summaryRows,
    tableColumns,
    tableRows,
  };
}
