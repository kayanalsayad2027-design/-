import {
  POA_AUTHORITY_LABELS_AR,
  POA_TYPE_LABELS_AR,
  type PowerOfAttorney,
  type PowerOfAttorneyAuthority,
} from '../types/legal.ts';

export type PoaValidityState = 'active' | 'expiring_soon' | 'expired' | 'revoked';

export interface PoaValidityResult {
  state: PoaValidityState;
  label: string;
  daysRemaining: number | null;
}

export function getPoaValidity(
  poa: Pick<PowerOfAttorney, 'status' | 'expiryDate'>,
  referenceDateIso = new Date().toISOString().slice(0, 10)
): PoaValidityResult {
  if (poa.status === 'revoked') {
    return { state: 'revoked', label: 'ملغاة / مفسوخة', daysRemaining: null };
  }

  if (!poa.expiryDate || !poa.expiryDate.trim()) {
    return { state: 'active', label: 'سارية (غير محددة المدة)', daysRemaining: null };
  }

  const refTime = new Date(`${referenceDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  const expTime = new Date(`${poa.expiryDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(expTime) || Number.isNaN(refTime)) {
    return { state: 'active', label: 'سارية', daysRemaining: null };
  }

  const daysRemaining = Math.round((expTime - refTime) / (1000 * 60 * 60 * 24));
  if (daysRemaining < 0) {
    return { state: 'expired', label: 'منتهية الصلاحية', daysRemaining };
  }
  if (daysRemaining <= 30) {
    return {
      state: 'expiring_soon',
      label: daysRemaining === 0 ? 'تنتهي اليوم' : `تنتهي خلال ${daysRemaining} يوم`,
      daysRemaining,
    };
  }
  return { state: 'active', label: 'سارية المفعول', daysRemaining };
}

export interface ClientPoaCheckResult {
  hasAnyPoa: boolean;
  hasValidPoa: boolean;
  validPoas: PowerOfAttorney[];
  expiringSoonPoas: PowerOfAttorney[];
  expiredOrRevokedPoas: PowerOfAttorney[];
  coveredAuthorities: PowerOfAttorneyAuthority[];
  missingAuthorities: PowerOfAttorneyAuthority[];
  bestPoa: PowerOfAttorney | null;
}

export function checkClientPoaAuthorities(params: {
  poas: PowerOfAttorney[];
  clientId: string;
  caseId?: string;
  requiredAuthorities?: PowerOfAttorneyAuthority[];
  referenceDateIso?: string;
}): ClientPoaCheckResult {
  const clientPoas = params.poas.filter((p) => p.clientId === params.clientId);
  const validPoas: PowerOfAttorney[] = [];
  const expiringSoonPoas: PowerOfAttorney[] = [];
  const expiredOrRevokedPoas: PowerOfAttorney[] = [];

  for (const poa of clientPoas) {
    // Special POA linked to a different specific case is ignored when checking a specific caseId
    if (poa.poaType === 'special' && poa.caseId && params.caseId && poa.caseId !== params.caseId) {
      continue;
    }
    const validity = getPoaValidity(poa, params.referenceDateIso);
    if (validity.state === 'active') {
      validPoas.push(poa);
    } else if (validity.state === 'expiring_soon') {
      validPoas.push(poa);
      expiringSoonPoas.push(poa);
    } else {
      expiredOrRevokedPoas.push(poa);
    }
  }

  const authoritySet = new Set<PowerOfAttorneyAuthority>();
  for (const p of validPoas) {
    for (const auth of p.authorities) {
      authoritySet.add(auth);
    }
  }

  const required = params.requiredAuthorities ?? ['litigation'];
  const missingAuthorities = required.filter((req) => !authoritySet.has(req));

  // Prefer case-linked POA or general/corporate POA with most authorities
  const bestPoa =
    validPoas.find((p) => params.caseId && p.caseId === params.caseId) ??
    validPoas[0] ??
    null;

  return {
    hasAnyPoa: clientPoas.length > 0,
    hasValidPoa: validPoas.length > 0,
    validPoas,
    expiringSoonPoas,
    expiredOrRevokedPoas,
    coveredAuthorities: Array.from(authoritySet),
    missingAuthorities,
    bestPoa,
  };
}

export function buildPoaRegistryWordExport(poas: PowerOfAttorney[], referenceDateIso?: string): {
  title: string;
  content: string;
  summaryRows: Array<{ label: string; value: string }>;
  tableColumns: string[];
  tableRows: string[][];
} {
  const activeCount = poas.filter((p) => {
    const v = getPoaValidity(p, referenceDateIso).state;
    return v === 'active' || v === 'expiring_soon';
  }).length;
  const expiringSoonCount = poas.filter(
    (p) => getPoaValidity(p, referenceDateIso).state === 'expiring_soon'
  ).length;
  const expiredOrRevokedCount = poas.length - activeCount;

  const summaryRows = [
    { label: 'إجمالي الوكالات المسجلة', value: String(poas.length) },
    { label: 'الوكالات السارية', value: String(activeCount) },
    { label: 'قريبة الانتهاء (<= 30 يوم)', value: String(expiringSoonCount) },
    { label: 'المنتهية أو المفسوخة', value: String(expiredOrRevokedCount) },
  ];

  const tableColumns = [
    'رقم الوكالة',
    'النوع',
    'الموكل',
    'الوكلاء',
    'جهة التوثيق',
    'تاريخ الإصدار',
    'تاريخ الانتهاء',
    'الحالة',
    'الصلاحيات المخولة',
  ];

  const tableRows = poas.map((p) => [
    p.poaNumber,
    POA_TYPE_LABELS_AR[p.poaType],
    p.clientName,
    p.attorneyNames,
    p.issuingAuthority,
    p.issueDate,
    p.expiryDate || 'غير محدد',
    getPoaValidity(p, referenceDateIso).label,
    p.authorities.map((a) => POA_AUTHORITY_LABELS_AR[a] || a).join('، ') || '—',
  ]);

  const content = [
    'سجل الوكالات الشرعية والقانونية للمكتب',
    'يتضمن هذا الكشف كافة الوكالات الموثقة لدى المكتب وحالة سريانها ونطاق الصلاحيات المخولة لكل وكالة وفقاً لقانون المحاماة وقانون الإثبات والتوثيق اليمني.',
  ].join('\n\n');

  return {
    title: 'كشف وسجل الوكالات الشرعية والقانونية',
    content,
    summaryRows,
    tableColumns,
    tableRows,
  };
}
