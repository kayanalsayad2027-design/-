export interface YemeniDeadlineRule {
  id: string;
  title: string;
  days: number;
  legalBasis: string;
  lawTitle: string;
  notes: string;
}

export const YEMENI_DEADLINE_RULES: YemeniDeadlineRule[] = [
  {
    id: 'civil_appeal',
    title: 'استئناف الأحكام الابتدائية المدنية والتجارية',
    days: 60,
    legalBasis: 'المادة (279) مرافعات',
    lawTitle: 'قانون المرافعات والتنفيذ المدني رقم (40) لسنة 2002م',
    notes: 'تبدأ من تاريخ استلام صورة الحكم أو إعلان المحكوم عليه وفقاً للقانون، مع مراعاة المدد الأقصر في القضايا المستعجلة.',
  },
  {
    id: 'criminal_appeal',
    title: 'استئناف الأحكام الجزائية',
    days: 15,
    legalBasis: 'المادة (417) إجراءات جزائية',
    lawTitle: 'قانون الإجراءات الجزائية رقم (13) لسنة 1994م',
    notes: 'تبدأ من تاريخ النطق بالحكم الحضوري أو من تاريخ إعلان الحكم الغيابي أو المعتبر حضورياً.',
  },
  {
    id: 'supreme_cassation',
    title: 'الطعن بالنقض أمام المحكمة العليا',
    days: 60,
    legalBasis: 'المادة (295) مرافعات',
    lawTitle: 'قانون المرافعات والتنفيذ المدني رقم (40) لسنة 2002م',
    notes: 'تبدأ من تاريخ إعلان الحكم الاستئنافي أو استلام نسخته.',
  },
  {
    id: 'arbitration_annulment',
    title: 'دعوى بطلان حكم التحكيم',
    days: 60,
    legalBasis: 'المادة (53) تحكيم',
    lawTitle: 'قانون التحكيم رقم (22) لسنة 1992م',
    notes: 'تُرفع أمام محكمة الاستئناف المختصة خلال ستين يوماً من تاريخ إعلان حكم التحكيم.',
  },
  {
    id: 'preventive_detention',
    title: 'عرض الحبس الاحتياطي على القاضي',
    days: 7,
    legalBasis: 'المادة (105) إجراءات جزائية',
    lawTitle: 'قانون الإجراءات الجزائية رقم (13) لسنة 1994م',
    notes: 'لا يجوز أن تزيد مدة الحبس الاحتياطي بأمر النيابة العامة على سبعة أيام دون عرض على القاضي المختص.',
  },
];

export interface DeadlineCalculationResult {
  rule: YemeniDeadlineRule;
  startDate: string;
  dueDate: string;
  remainingDays: number;
  urgency: 'expired' | 'urgent' | 'upcoming' | 'safe';
}

export function calculateYemeniDeadline(
  ruleId: string,
  startDateIso: string,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): DeadlineCalculationResult {
  const rule = YEMENI_DEADLINE_RULES.find((r) => r.id === ruleId) || YEMENI_DEADLINE_RULES[0];
  const start = new Date(`${startDateIso}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) {
    throw new Error('تاريخ البداية غير صالح.');
  }
  const due = new Date(start.getTime() + rule.days * 86_400_000);
  const ref = new Date(`${referenceDateIso}T00:00:00Z`);
  const remainingDays = Math.ceil((due.getTime() - ref.getTime()) / 86_400_000);

  let urgency: DeadlineCalculationResult['urgency'] = 'safe';
  if (remainingDays < 0) urgency = 'expired';
  else if (remainingDays <= 5) urgency = 'urgent';
  else if (remainingDays <= 15) urgency = 'upcoming';

  return {
    rule,
    startDate: startDateIso,
    dueDate: due.toISOString().slice(0, 10),
    remainingDays,
    urgency,
  };
}
