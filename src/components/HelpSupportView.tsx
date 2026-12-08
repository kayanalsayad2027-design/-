import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Activity,
  LifeBuoy,
  Search,
  ChevronDown,
  ChevronUp,
  Copy,
  CheckCircle2,
  AlertTriangle,
  CalendarPlus,
  RefreshCw,
  Send,
  FileText,
  Sparkles,
  Trash2,
  Mail,
  Code2,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { saveAppointment } from '../services/firmService.ts';
import type { NavTab } from './DashboardView.tsx';
import {
  type AgentTrainingEntry,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalCase,
  type LegalDraft,
  type UserProfile,
} from '../types/legal.ts';

type SupportTab = 'guides' | 'tools' | 'diagnostics' | 'tickets' | 'developer';

interface HelpGuide {
  id: string;
  category: string;
  title: string;
  summary: string;
  steps: string[];
  targetTab?: NavTab;
  targetLabel?: string;
}

const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'guide_cases',
    category: 'إدارة القضايا',
    title: 'دورة القضية الكاملة من القيد حتى الحكم',
    summary: 'خطوات تسجيل الموكل، فتح ملف القضية، إرفاق المستندات، ومتابعة الجلسات في المفكرة.',
    steps: [
      'ابدأ بإضافة بيانات الموكل (فرد أو مؤسسة) من قسم الموكلون.',
      'افتح قضية جديدة واربطها بالموكل والمحكمة والدائرة والقاضي ناظر القضية.',
      'أرفق المستندات والملفات ليتم استخراج نصوصها آلياً وتغذية المحرر والوكلاء.',
      'أضف مواعيد الجلسات لتظهر تلقائياً في تنبيهات الـ 48 ساعة والتقويم القانوني.',
    ],
    targetTab: 'cases',
    targetLabel: 'فتح قسم القضايا',
  },
  {
    id: 'guide_agents',
    category: 'الوكلاء الذكيون',
    title: 'استخدام وتدريب وكلاء الذكاء الاصطناعي القانوني',
    summary: 'كيفية توجيه الوكلاء الأربعة وتخصيص معارفهم بما يناسب أسلوب المكتب والتشريعات اليمنية.',
    steps: [
      'انتقل إلى قسم الوكلاء الذكيين واختر الوكيل المناسب (صياغة، بحث، تحليل، عقود، أو استراتيجية دفاع).',
      'من لوحة تدريب الوكلاء، أضف قواعد وتوجيهات نصية أو ملفات PDF/Word مرجعية.',
      'فعّل التوجيه ليُحقن تلقائياً عند تشغيل الوكيل في استوديو الوكلاء أو محرر العرائض ومولد العقود.',
    ],
    targetTab: 'agents',
    targetLabel: 'فتح الوكلاء الذكيين',
  },
  {
    id: 'guide_contracts',
    category: 'العقود والمحررات',
    title: 'إنشاء العقود وتصديرها بصيغتي PDF الرسمي و Word',
    summary: 'تجميع العقود التجارية والعمالية وعقود الإيجار والشراكة وتصديرها بترويسة المكتب.',
    steps: [
      'افتح مولد العقود الذكي واختر نوع العقد الأساسي والطرفين أو اربطه بموكل وقضية.',
      'فعّل البنود الديناميكية المطلوبة (السرية، الشرط الجزائي، القوة القاهرة، تسوية المنازعات).',
      'صدّر العقد بصيغة Word (.docx) للتعديل المكتبي أو اطبعه مباشرة بترويسة المكتب الرسمية.',
    ],
    targetTab: 'contracts',
    targetLabel: 'فتح مولد العقود',
  },
  {
    id: 'guide_consultations',
    category: 'الاستشارات والبحث',
    title: 'توظيف مكتبة الاستشارات والموسوعة التشريعية (RAG)',
    summary: 'البحث الهجين في القوانين اليمنية وتحويل الاستشارات المعتمدة إلى مذكرات جاهزة.',
    steps: [
      'استخدم قسم المكتبة والبحث للبحث برقم المادة أو المفهوم أو تشغيل التحليل المرجعي عبر RAG.',
      'في قسم الاستشارات القانونية، استعرض الفتاوى القانونية المصنفة أو أضف استشارة جديدة لفريقك.',
      'اضغط "فتح في المحرر" لتحويل أي استشارة أو نص مادة إلى مسودة مرافعة متكاملة.',
    ],
    targetTab: 'consultations',
    targetLabel: 'فتح الاستشارات القانونية',
  },
  {
    id: 'guide_offline',
    category: 'الأمان والاتصال',
    title: 'العمل دون اتصال والمزامنة المشفرة AES-GCM',
    summary: 'ضمان استمرارية تحرير العرائض في قاعات المحاكم حتى عند انقطاع الإنترنت.',
    steps: [
      'عند انقطاع الشبكة يظهر تنبيه أعلى الشاشة وتُحفظ تعديلاتك في المحرر محلياً بتشفير AES-GCM.',
      'بمجرد عودة الاتصال تتم المزامنة التلقائية مع قاعدة البيانات السحابية.',
      'يمكنك أيضاً أخذ نسخة احتياطية كاملة للمكتب بصيغة JSON من قسم الإعدادات.',
    ],
    targetTab: 'settings',
    targetLabel: 'فتح الإعدادات والنسخ الاحتياطي',
  },
];

interface AppealPreset {
  id: string;
  label: string;
  days: number;
  legalBasis: string;
}

const APPEAL_PRESETS: AppealPreset[] = [
  {
    id: 'civil_appeal',
    label: 'استئناف حكم مدني أو تجاري (60 يوماً)',
    days: 60,
    legalBasis: 'المادة (279) من قانون المرافعات والتنفيذ المدني اليمني',
  },
  {
    id: 'cassation_civil',
    label: 'طعن بالنقض أمام المحكمة العليا (60 يوماً)',
    days: 60,
    legalBasis: 'المادة (292) من قانون المرافعات والتنفيذ المدني اليمني',
  },
  {
    id: 'criminal_appeal',
    label: 'استئناف حكم جزائي (15 يوماً)',
    days: 15,
    legalBasis: 'المادة (417) من قانون الإجراءات الجزائية اليمني',
  },
  {
    id: 'absentia_opposition',
    label: 'معارضة في حكم غيابي جزائي (15 يوماً)',
    days: 15,
    legalBasis: 'قانون الإجراءات الجزائية اليمني',
  },
  {
    id: 'summary_execution',
    label: 'استئناف قرارات قاضي الأمور المستعجلة / التنفيذ (10 أيام)',
    days: 10,
    legalBasis: 'قانون المرافعات والتنفيذ المدني (الاستعجال والتنفيذ)',
  },
  {
    id: 'custom',
    label: 'مدة مخصصة بالأيام',
    days: 30,
    legalBasis: 'ميعاد نظامي مخصص',
  },
];

interface SupportTicket {
  id: string;
  category: string;
  priority: 'normal' | 'high' | 'urgent';
  subject: string;
  description: string;
  diagnosticsSummary?: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

interface DeveloperMessageRecord {
  referenceId: string;
  messageType: 'feature' | 'bug' | 'customization' | 'technical';
  priority: 'normal' | 'high' | 'urgent';
  moduleArea: string;
  subject: string;
  message: string;
  replyChannel: 'email' | 'phone';
  replyContact: string;
  deliveredToServer: boolean;
  createdAt: string;
  diagnosticsSummary?: string;
}

interface DiagnosticCheckItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface HelpSupportViewProps {
  firm: Firm;
  currentMember: FirmMember;
  userProfile: UserProfile;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  agentTrainings: AgentTrainingEntry[];
  onNavigate: (tab: NavTab) => void;
  onRefresh: () => Promise<void>;
  onSendToEditor: (seed: { title: string; content: string }) => void;
}

export const HelpSupportView: React.FC<HelpSupportViewProps> = ({
  firm,
  currentMember,
  userProfile,
  clients,
  cases,
  drafts,
  agentTrainings,
  onNavigate,
  onRefresh,
  onSendToEditor,
}) => {
  const [activeTab, setActiveTab] = useState<SupportTab>('tools');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Guides search & accordion state
  const [guideSearch, setGuideSearch] = useState('');
  const [expandedGuideId, setExpandedGuideId] = useState<string>('guide_cases');

  // Tool 1: Yemeni Procedural Deadline Calculator
  const [presetId, setPresetId] = useState<string>('civil_appeal');
  const [customDays, setCustomDays] = useState<number>(30);
  const [judgmentDate, setJudgmentDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [shiftFriday, setShiftFriday] = useState<boolean>(true);
  const [linkedCaseId, setLinkedCaseId] = useState<string>('');
  const [savingDeadlineApt, setSavingDeadlineApt] = useState(false);

  // Tool 2: Legal Fee & Tax Calculator
  const [feeMode, setFeeMode] = useState<'percentage' | 'fixed'>('percentage');
  const [claimAmount, setClaimAmount] = useState<number>(5000000);
  const [feeRatePercent, setFeeRatePercent] = useState<number>(10);
  const [fixedFeeAmount, setFixedFeeAmount] = useState<number>(500000);
  const [taxRatePercent, setTaxRatePercent] = useState<number>(5);
  const [advancePercent, setAdvancePercent] = useState<number>(50);
  const [feeCurrency, setFeeCurrency] = useState<'YER' | 'SAR' | 'USD'>('YER');

  // Tool 3: Legal Text Analyzer & Number Normalizer
  const [analyzerText, setAnalyzerText] = useState('');

  // Diagnostics state
  const [runningDiag, setRunningDiag] = useState(false);
  const [diagResults, setDiagResults] = useState<DiagnosticCheckItem[] | null>(null);

  // Tickets state (persisted per user & firm)
  const ticketsStorageKey = `yla_support_tickets_${firm.id}_${userProfile.uid}`;
  const [tickets, setTickets] = useState<SupportTicket[]>(() => {
    try {
      const raw = localStorage.getItem(ticketsStorageKey);
      return raw ? (JSON.parse(raw) as SupportTicket[]) : [];
    } catch {
      return [];
    }
  });
  const [ticketCategory, setTicketCategory] = useState('استفسار تقني واستخدام المنصة');
  const [ticketPriority, setTicketPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [attachDiagToTicket, setAttachDiagToTicket] = useState(true);

  const persistTickets = (next: SupportTicket[]) => {
    setTickets(next);
    try {
      localStorage.setItem(ticketsStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage error
    }
  };

  // Direct Developer Messaging state
  const devMessagesStorageKey = `yla_dev_messages_${firm.id}_${userProfile.uid}`;
  const [devMessages, setDevMessages] = useState<DeveloperMessageRecord[]>(() => {
    try {
      const raw = localStorage.getItem(devMessagesStorageKey);
      return raw ? (JSON.parse(raw) as DeveloperMessageRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [devMsgType, setDevMsgType] = useState<DeveloperMessageRecord['messageType']>('feature');
  const [devMsgPriority, setDevMsgPriority] = useState<DeveloperMessageRecord['priority']>('normal');
  const [devModuleArea, setDevModuleArea] = useState('عام في المنصة');
  const [devSubject, setDevSubject] = useState('');
  const [devBody, setDevBody] = useState('');
  const [devReplyChannel, setDevReplyChannel] = useState<'email' | 'phone'>('email');
  const [devReplyContact, setDevReplyContact] = useState(userProfile.email || '');
  const [devAttachDiag, setDevAttachDiag] = useState(true);
  const [sendingDevMsg, setSendingDevMsg] = useState(false);

  const persistDevMessages = (next: DeveloperMessageRecord[]) => {
    setDevMessages(next);
    try {
      localStorage.setItem(devMessagesStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage error
    }
  };

  const filteredGuides = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    if (!q) return HELP_GUIDES;
    return HELP_GUIDES.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.summary.toLowerCase().includes(q) ||
        g.steps.some((s) => s.toLowerCase().includes(q))
    );
  }, [guideSearch]);

  // Procedural Deadline Computation
  const deadlineResult = useMemo(() => {
    const preset = APPEAL_PRESETS.find((p) => p.id === presetId) || APPEAL_PRESETS[0];
    const daysToAdd = preset.id === 'custom' ? Math.max(1, customDays || 1) : preset.days;
    const base = new Date(`${judgmentDate}T12:00:00`);
    if (Number.isNaN(base.getTime())) return null;

    const target = new Date(base);
    target.setDate(target.getDate() + daysToAdd);

    let shiftedForFriday = false;
    if (shiftFriday && target.getDay() === 5) {
      target.setDate(target.getDate() + 1);
      shiftedForFriday = true;
    }

    const deadlineIso = target.toISOString().slice(0, 10);
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00`);
    const remainingDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    const dayNameAr = target.toLocaleDateString('ar-YE', { weekday: 'long' });

    return {
      preset,
      daysToAdd,
      deadlineIso,
      dayNameAr,
      shiftedForFriday,
      remainingDays,
    };
  }, [presetId, customDays, judgmentDate, shiftFriday]);

  // Fee Calculation
  const feeCalculation = useMemo(() => {
    const baseFee =
      feeMode === 'percentage'
        ? Math.round((Math.max(0, claimAmount) * Math.max(0, feeRatePercent)) / 100)
        : Math.round(Math.max(0, fixedFeeAmount));
    const taxAmount = Math.round((baseFee * Math.max(0, taxRatePercent)) / 100);
    const totalWithTax = baseFee + taxAmount;
    const advanceAmount = Math.round((totalWithTax * Math.min(100, Math.max(0, advancePercent))) / 100);
    const finalPaymentAmount = totalWithTax - advanceAmount;
    return { baseFee, taxAmount, totalWithTax, advanceAmount, finalPaymentAmount };
  }, [feeMode, claimAmount, feeRatePercent, fixedFeeAmount, taxRatePercent, advancePercent]);

  // Text Analyzer
  const textAnalysis = useMemo(() => {
    const trimmed = analyzerText.trim();
    const chars = analyzerText.length;
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const estimatedPages = Math.max(1, Math.ceil(words / 280));
    const articleMatches = Array.from(
      new Set(
        (analyzerText.match(/(?:المادة|مادة|م\.)\s*\(?\s*[\d٠-٩]+\s*\)?/g) || []).map((s) => s.trim())
      )
    );
    const dateMatches = Array.from(
      new Set(analyzerText.match(/[\d٠-٩]{4}[/-][\d٠-٩]{1,2}[/-][\d٠-٩]{1,2}|[\d٠-٩]{1,2}[/-][\d٠-٩]{1,2}[/-][\d٠-٩]{4}/g) || [])
    );
    return { chars, words, estimatedPages: trimmed ? estimatedPages : 0, articleMatches, dateMatches };
  }, [analyzerText]);

  const convertDigits = (toArabicIndic: boolean) => {
    const latin = '0123456789';
    const indic = '٠١٢٣٤٥٦٧٨٩';
    const next = analyzerText.replace(/[0-9٠-٩]/g, (ch) => {
      if (toArabicIndic) {
        const idx = latin.indexOf(ch);
        return idx >= 0 ? indic[idx] : ch;
      }
      const idx = indic.indexOf(ch);
      return idx >= 0 ? latin[idx] : ch;
    });
    setAnalyzerText(next);
    setStatusMsg(toArabicIndic ? 'تم تحويل الأرقام إلى أرقام عربية/هندية.' : 'تم توحيد الأرقام إلى الصيغة القياسية.');
  };

  const cleanExtraWhitespace = () => {
    const cleaned = analyzerText
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    setAnalyzerText(cleaned);
    setStatusMsg('تم تنظيف المسافات والأسطر الزائدة من النص.');
  };

  const copyText = async (text: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatusMsg(successLabel);
    } catch {
      setErrorMsg('تعذر النسخ التلقائي للحافظة.');
    }
  };

  const handleSaveDeadlineToCalendar = async () => {
    if (!deadlineResult) return;
    setErrorMsg('');
    setStatusMsg('');
    setSavingDeadlineApt(true);
    try {
      const linkedCase = cases.find((c) => c.id === linkedCaseId);
      await saveAppointment(
        firm.id,
        {
          title: `نهاية ميعاد: ${deadlineResult.preset.label}`,
          appointmentType: 'deadline',
          date: deadlineResult.deadlineIso,
          startTime: '09:00',
          legalBasis: deadlineResult.preset.legalBasis,
          notes: `تاريخ الإعلان/الحكم: ${judgmentDate} · المدة: ${deadlineResult.daysToAdd} يوماً.`,
          caseId: linkedCase?.id,
          caseNumber: linkedCase?.caseNumber,
          caseTitle: linkedCase?.title,
          assignedToUid: currentMember.uid,
          assignedToName: currentMember.displayName,
          isPersonal: false,
          reminderMinutes: 1440,
          status: 'scheduled',
          createdByUid: currentMember.uid,
        },
        currentMember.email,
        { actorUid: currentMember.uid, actorName: currentMember.displayName }
      );
      await onRefresh();
      setStatusMsg(`تم تثبيت الميعاد بتاريخ ${deadlineResult.deadlineIso} في التقويم والمفكرة القانونية.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الميعاد في التقويم.');
    } finally {
      setSavingDeadlineApt(false);
    }
  };

  const runSystemDiagnostics = async () => {
    setRunningDiag(true);
    setErrorMsg('');
    setStatusMsg('');
    const items: DiagnosticCheckItem[] = [];

    items.push({
      id: 'net',
      label: 'اتصال الشبكة بالإنترنت',
      ok: navigator.onLine,
      detail: navigator.onLine ? 'متصل بالشبكة' : 'غير متصل (وضع العمل المحلي نشط)',
    });

    const t0 = performance.now();
    try {
      const res = await fetch('/api/health');
      const ms = Math.round(performance.now() - t0);
      items.push({
        id: 'api',
        label: 'الخادم الخلفي وخدمات الوكلاء (/api/health)',
        ok: res.ok,
        detail: res.ok ? `متاح (${ms} ms)` : `رمز الحالة ${res.status}`,
      });
    } catch {
      items.push({
        id: 'api',
        label: 'الخادم الخلفي وخدمات الوكلاء (/api/health)',
        ok: false,
        detail: 'تعذر الوصول إلى الخادم الخلفي',
      });
    }

    const fbUser = auth.currentUser;
    items.push({
      id: 'auth',
      label: 'جلسة المصادقة السحابية',
      ok: Boolean(fbUser),
      detail: fbUser
        ? `${fbUser.email || fbUser.uid} · ${fbUser.emailVerified ? 'بريد موثق' : 'يتطلب توثيق'}`
        : 'لا توجد جلسة نشطة',
    });

    items.push({
      id: 'workspace',
      label: 'تكامل بيانات المكتب',
      ok: Boolean(firm.id),
      detail: `${firm.name} · ${cases.length} قضية · ${clients.length} موكل · ${drafts.length} مسودة · ${agentTrainings.length} توجيه وكلاء`,
    });

    const hasCrypto = typeof crypto !== 'undefined' && Boolean(crypto.subtle);
    let hasStorage = false;
    try {
      localStorage.setItem('yla_diag_test', '1');
      localStorage.removeItem('yla_diag_test');
      hasStorage = true;
    } catch {
      hasStorage = false;
    }
    items.push({
      id: 'browser',
      label: 'قدرات المتصفح والتشفير وتصدير الملفات',
      ok: hasCrypto && hasStorage,
      detail: `التشفير AES-GCM: ${hasCrypto ? 'مدعوم' : 'غير مدعوم'} · التخزين المحلي: ${
        hasStorage ? 'متاح' : 'معطل'
      }`,
    });

    setDiagResults(items);
    setRunningDiag(false);
    setStatusMsg('اكتمل فحص جاهزية المنصة والأدوات بنجاح.');
  };

  const buildDiagnosticReportText = () => {
    const lines = [
      `تقرير تشخيص منصة المساعد القانوني اليمني`,
      `التاريخ: ${new Date().toISOString()}`,
      `المكتب: ${firm.name} (${firm.city})`,
      `المستخدم: ${userProfile.displayName} (${userProfile.email})`,
      `البيانات المحملة: ${cases.length} قضية · ${clients.length} موكل · ${drafts.length} مسودة`,
      ...(diagResults
        ? diagResults.map((d) => `- ${d.label}: [${d.ok ? 'سليم' : 'تنبيه'}] ${d.detail}`)
        : ['- لم يُشغّل الفحص التفاعلي بعد']),
    ];
    return lines.join('\n');
  };

  const handleCreateTicket = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!ticketSubject.trim() || !ticketDesc.trim()) {
      setErrorMsg('يرجى كتابة عنوان ووصف طلب الدعم.');
      return;
    }
    const newTicket: SupportTicket = {
      id: `TKT-${Date.now().toString().slice(-6)}`,
      category: ticketCategory,
      priority: ticketPriority,
      subject: ticketSubject.trim(),
      description: ticketDesc.trim(),
      diagnosticsSummary: attachDiagToTicket ? buildDiagnosticReportText() : undefined,
      status: 'open',
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    persistTickets([newTicket, ...tickets]);
    setTicketSubject('');
    setTicketDesc('');
    setStatusMsg(`تم تسجيل تذكرة الدعم الفني رقم ${newTicket.id} بنجاح.`);
  };

  const DEV_MSG_TYPE_LABELS: Record<DeveloperMessageRecord['messageType'], string> = {
    feature: 'اقتراح ميزة جديدة',
    bug: 'الإبلاغ عن خلل برمجي',
    customization: 'طلب تخصيص لمكتب المحاماة',
    technical: 'استفسار تقني متقدم',
  };

  const buildDeveloperMessagePlainText = () => {
    return [
      `رسالة موجهة إلى مطور منصة المساعد القانوني اليمني`,
      `النوع: ${DEV_MSG_TYPE_LABELS[devMsgType]}`,
      `الأولوية: ${devMsgPriority === 'urgent' ? 'عاجلة' : devMsgPriority === 'high' ? 'عالية' : 'عادية'}`,
      `القسم المرتبط: ${devModuleArea}`,
      `المكتب: ${firm.name} (${firm.city})`,
      `المرسل: ${userProfile.displayName} (${userProfile.email})`,
      `قناة الرد المفضلة: ${devReplyChannel === 'email' ? 'البريد الإلكتروني' : 'الهاتف / واتساب'} — ${
        devReplyContact || userProfile.email
      }`,
      `العنوان: ${devSubject || '—'}`,
      ``,
      `تفاصيل الرسالة:`,
      devBody || '—',
      ...(devAttachDiag ? ['', '--- ملخص البيئة والتشخيص ---', buildDiagnosticReportText()] : []),
    ].join('\n');
  };

  const handleSendDeveloperMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (devSubject.trim().length < 3 || devBody.trim().length < 5) {
      setErrorMsg('يرجى كتابة عنوان ووصف واضحين للرسالة الموجهة للمطور.');
      return;
    }

    setSendingDevMsg(true);
    let referenceId = `DEV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    let deliveredToServer = false;

    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/support/developer-message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messageType: devMsgType,
          priority: devMsgPriority,
          moduleArea: devModuleArea,
          subject: devSubject.trim(),
          message: devBody.trim(),
          replyChannel: devReplyChannel,
          replyContact: devReplyContact.trim() || userProfile.email,
          firmId: firm.id,
          firmName: firm.name,
          diagnosticsSummary: devAttachDiag ? buildDiagnosticReportText() : undefined,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { referenceId?: string };
        if (data.referenceId) referenceId = data.referenceId;
        deliveredToServer = true;
      }
    } catch {
      // Fallback to local log if offline
      deliveredToServer = false;
    } finally {
      setSendingDevMsg(false);
    }

    const record: DeveloperMessageRecord = {
      referenceId,
      messageType: devMsgType,
      priority: devMsgPriority,
      moduleArea: devModuleArea,
      subject: devSubject.trim(),
      message: devBody.trim(),
      replyChannel: devReplyChannel,
      replyContact: devReplyContact.trim() || userProfile.email,
      deliveredToServer,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      diagnosticsSummary: devAttachDiag ? buildDiagnosticReportText() : undefined,
    };

    persistDevMessages([record, ...devMessages]);
    setDevSubject('');
    setDevBody('');
    setStatusMsg(
      deliveredToServer
        ? `تم إرسال رسالتك إلى مطور التطبيق بنجاح برقم مرجعي (${referenceId}).`
        : `تم حفظ رسالتك برقم (${referenceId}) محلياً لعدم توفر الاتصال بالخادم حالياً.`
    );
  };

  const tabs: Array<{ id: SupportTab; label: string; icon: React.ReactNode }> = [
    { id: 'tools', label: 'أدوات وحاسبات قانونية', icon: <Calculator className="w-4 h-4 shrink-0" /> },
    { id: 'guides', label: 'دليل الاستخدام والأسئلة', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
    { id: 'diagnostics', label: 'فحص وتشخيص النظام', icon: <Activity className="w-4 h-4 shrink-0" /> },
    { id: 'tickets', label: 'تذاكر الدعم الفني', icon: <LifeBuoy className="w-4 h-4 shrink-0" /> },
    { id: 'developer', label: 'مراسلة مطور التطبيق', icon: <Code2 className="w-4 h-4 shrink-0" /> },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            مركز المساعدة والدعم والأدوات القانونية
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>حاسبات المواعيد والأتعاب</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>مدقق النصوص القانونية</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>أدلة التشغيل</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>فحص النظام والدعم الفني</span>
          </p>
        </div>
      </div>

      {/* Segmented Tab Controls */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusMsg('');
                setErrorMsg('');
                setActiveTab(tab.id);
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-amber-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="p-3.5 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: Legal Helper Tools & Calculators */}
      {activeTab === 'tools' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Tool 1: Appeal & Procedural Deadline Calculator */}
            <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  حاسبة المواعيد الإجرائية والطعون القانونية
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  حساب مواعيد الاستئناف والنقض والمعارضة وفق قانون المرافعات والإجراءات اليمني
                </p>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    نوع الميعاد الإجرائي
                  </label>
                  <select
                    value={presetId}
                    onChange={(e) => setPresetId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {APPEAL_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      تاريخ النطق بالحكم أو الإعلان
                    </label>
                    <input
                      type="date"
                      value={judgmentDate}
                      onChange={(e) => setJudgmentDate(e.target.value)}
                      className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  {presetId === 'custom' ? (
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        عدد الأيام
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={customDays}
                        onChange={(e) => setCustomDays(Number(e.target.value))}
                        className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        ربط بقضية (للحفظ في المفكرة)
                      </label>
                      <select
                        value={linkedCaseId}
                        onChange={(e) => setLinkedCaseId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">موعد عام بدون قضية</option>
                        {cases.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.caseNumber} — {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={shiftFriday}
                    onChange={(e) => setShiftFriday(e.target.checked)}
                    className="rounded text-amber-700 focus:ring-amber-600"
                  />
                  <span className="text-slate-700 dark:text-slate-300">
                    ترحيل نهاية الميعاد تلقائياً إلى أول يوم عمل إذا صادف يوم جمعة
                  </span>
                </label>

                {deadlineResult && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">آخر يوم نظامي للتقديم:</span>
                      <span className="text-base font-bold font-mono-num text-amber-800 dark:text-amber-400">
                        {deadlineResult.deadlineIso} ({deadlineResult.dayNameAr})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                      <span>السند: {deadlineResult.preset.legalBasis}</span>
                      <span
                        className={`font-mono-num font-bold ${
                          deadlineResult.remainingDays < 0
                            ? 'text-red-600 dark:text-red-400'
                            : deadlineResult.remainingDays <= 7
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {deadlineResult.remainingDays < 0
                          ? `انتهى منذ ${Math.abs(deadlineResult.remainingDays)} يوماً`
                          : `متبقي ${deadlineResult.remainingDays} يوماً`}
                      </span>
                    </div>
                    {deadlineResult.shiftedForFriday && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400">
                        ملاحظة: صادف الميعاد يوم جمعة وتم ترحيله إلى يوم السبت التالي.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={handleSaveDeadlineToCalendar}
                        disabled={savingDeadlineApt}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                        <span>{savingDeadlineApt ? 'جارٍ الحفظ...' : 'إضافة للتقويم والمفكرة'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            `${deadlineResult.preset.label}\nتاريخ البدء: ${judgmentDate}\nآخر ميعاد للتقديم: ${deadlineResult.deadlineIso} (${deadlineResult.dayNameAr})\nالسند: ${deadlineResult.preset.legalBasis}`,
                            'تم نسخ تفاصيل الميعاد الإجرائي.'
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span>نسخ النتيجة</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Tool 2: Legal Fee & Tax Calculator */}
            <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    حاسبة أتعاب المحاماة والدفعات
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    تقدير الأتعاب النسبية أو المقطوعة، الاستقطاعات، والدفعة المقدمة
                  </p>
                </div>
                <select
                  value={feeCurrency}
                  onChange={(e) => setFeeCurrency(e.target.value as 'YER' | 'SAR' | 'USD')}
                  className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                >
                  <option value="YER">ريال يمني (YER)</option>
                  <option value="SAR">ريال سعودي (SAR)</option>
                  <option value="USD">دولار أمريكي (USD)</option>
                </select>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setFeeMode('percentage')}
                    className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                      feeMode === 'percentage'
                        ? 'bg-white dark:bg-amber-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    نسبة من قيمة المطالبة
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeeMode('fixed')}
                    className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                      feeMode === 'fixed'
                        ? 'bg-white dark:bg-amber-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    أتعاب مقطوعة
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {feeMode === 'percentage' ? (
                    <>
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                          قيمة المطالبة / النزاع
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={claimAmount}
                          onChange={(e) => setClaimAmount(Number(e.target.value))}
                          className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                          نسبة الأتعاب (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          value={feeRatePercent}
                          onChange={(e) => setFeeRatePercent(Number(e.target.value))}
                          className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        مبلغ الأتعاب المقطوع
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={fixedFeeAmount}
                        onChange={(e) => setFixedFeeAmount(Number(e.target.value))}
                        className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      ضريبة / رسوم إدارية (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={taxRatePercent}
                      onChange={(e) => setTaxRatePercent(Number(e.target.value))}
                      className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      نسبة الدفعة المقدمة (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={advancePercent}
                      onChange={(e) => setAdvancePercent(Number(e.target.value))}
                      className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-400">الأتعاب الأساسية:</span>
                    <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {feeCalculation.baseFee.toLocaleString('en-US')} {feeCurrency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-400">الضريبة / الرسوم ({taxRatePercent}%):</span>
                    <span className="font-mono-num text-slate-700 dark:text-slate-300">
                      {feeCalculation.taxAmount.toLocaleString('en-US')} {feeCurrency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold">
                    <span className="text-slate-900 dark:text-slate-100">الإجمالي المستحق:</span>
                    <span className="font-mono-num text-amber-800 dark:text-amber-400 text-sm">
                      {feeCalculation.totalWithTax.toLocaleString('en-US')} {feeCurrency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                    <span>
                      مقدم العقد ({advancePercent}%):{' '}
                      <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                        {feeCalculation.advanceAmount.toLocaleString('en-US')}
                      </strong>
                    </span>
                    <span>
                      المتبقي عند الإنجاز:{' '}
                      <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                        {feeCalculation.finalPaymentAmount.toLocaleString('en-US')}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        `تقدير أتعاب المحاماة (${firm.name}):\nالأتعاب الأساسية: ${feeCalculation.baseFee.toLocaleString('en-US')} ${feeCurrency}\nالضريبة والرسوم: ${feeCalculation.taxAmount.toLocaleString('en-US')} ${feeCurrency}\nالإجمالي: ${feeCalculation.totalWithTax.toLocaleString('en-US')} ${feeCurrency}\nالدفعة المقدمة: ${feeCalculation.advanceAmount.toLocaleString('en-US')} ${feeCurrency}\nالمتبقي: ${feeCalculation.finalPaymentAmount.toLocaleString('en-US')} ${feeCurrency}`,
                        'تم نسخ بيان تقدير الأتعاب.'
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>نسخ عرض الأتعاب</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Tool 3: Legal Text Analyzer & Formatter */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  مدقق النصوص القانونية واستخراج المواد والتواريخ
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ألصق نص العريضة أو العقد لتحويل صيغة الأرقام وتنظيف التنسيق واستخراج المواد القانونية المشار إليها
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => convertDigits(false)}
                  disabled={!analyzerText}
                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  توحيد الأرقام (123)
                </button>
                <button
                  type="button"
                  onClick={() => convertDigits(true)}
                  disabled={!analyzerText}
                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  تحويل لأرقام عربية (١٢٣)
                </button>
                <button
                  type="button"
                  onClick={cleanExtraWhitespace}
                  disabled={!analyzerText}
                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                  <span>تنظيف التنسيق</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSendToEditor({
                      title: 'مسودة نص من مدقق النصوص',
                      content: analyzerText,
                    });
                  }}
                  disabled={!analyzerText.trim()}
                  className="px-3 py-1.5 bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>فتح في المحرر</span>
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              value={analyzerText}
              onChange={(e) => setAnalyzerText(e.target.value)}
              placeholder="ألصق هنا أي نص قانوني، مرافعة، أو بنود عقدية لتحليلها وتنسيقها فوراً..."
              className="w-full px-3.5 py-2.5 text-xs border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-4 font-mono-num">
                <span>الكلمات: {textAnalysis.words}</span>
                <span>الأحرف: {textAnalysis.chars}</span>
                <span>صفحات A4 تقريبية: {textAnalysis.estimatedPages}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  المواد المستخرجة:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {textAnalysis.articleMatches.length > 0
                      ? textAnalysis.articleMatches.join(' · ')
                      : 'لا يوجد'}
                  </strong>
                </span>
                {textAnalysis.dateMatches.length > 0 && (
                  <span>
                    التواريخ:{' '}
                    <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                      {textAnalysis.dateMatches.join(' · ')}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Guides & FAQ */}
      {activeTab === 'guides' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="relative">
              <Search className="absolute right-3.5 top-2.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={guideSearch}
                onChange={(e) => setGuideSearch(e.target.value)}
                placeholder="ابحث في أدلة استخدام المنصة والأسئلة الشائعة..."
                className="w-full pr-10 pl-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {filteredGuides.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              لم يتم العثور على دليل مطابق لبحثك. يمكنك كتابة سؤالك في تبويب تذاكر الدعم الفني.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredGuides.map((g) => {
                const isOpen = expandedGuideId === g.id;
                return (
                  <div
                    key={g.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedGuideId(isOpen ? '' : g.id)}
                      className="w-full text-right p-5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-amber-800 dark:text-amber-400">
                          {g.category}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {g.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{g.summary}</p>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-4">
                        <ol className="list-decimal list-inside space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                          {g.steps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ol>
                        {g.targetTab && g.targetLabel && (
                          <div>
                            <button
                              type="button"
                              onClick={() => onNavigate(g.targetTab!)}
                              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 whitespace-nowrap"
                            >
                              {g.targetLabel} ←
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Live System Diagnostics */}
      {activeTab === 'diagnostics' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                فحص جاهزية المنصة وتشخيص الاتصال
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                اختبار فعلي لاتصال الخادم، جلسة التوثيق، قواعد البيانات، وأدوات التشفير والتصدير في متصفحك
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={runSystemDiagnostics}
                disabled={runningDiag}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${runningDiag ? 'animate-spin' : ''}`} />
                <span>{runningDiag ? 'جارٍ الفحص...' : 'تشغيل الفحص الشامل'}</span>
              </button>
              <button
                type="button"
                onClick={() => void copyText(buildDiagnosticReportText(), 'تم نسخ تقرير التشخيص الفني.')}
                className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>نسخ التقرير الفني</span>
              </button>
            </div>
          </div>

          {!diagResults ? (
            <div className="p-8 text-center rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                اضغط على "تشغيل الفحص الشامل" للتحقق من سلامة اتصال الخادم الخلفي وتكامل بيانات المكتب.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {diagResults.map((item) => (
                <div key={item.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</p>
                    <p className="text-slate-500 dark:text-slate-400 font-mono-num">{item.detail}</p>
                  </div>
                  <span
                    className={`font-semibold flex items-center gap-1.5 shrink-0 ${
                      item.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {item.ok ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>سليم</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>يتطلب مراجعة</span>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Support Tickets & Direct Contact */}
      {activeTab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateTicket}
            className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                رفع تذكرة دعم فني أو اقتراح تطوير
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                وثّق استفسارك أو المشكلة التقنية مع إمكانية إرفاق ملخص التشخيص التلقائي
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    تصنيف الطلب
                  </label>
                  <select
                    value={ticketCategory}
                    onChange={(e) => setTicketCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="استفسار تقني واستخدام المنصة">استفسار تقني واستخدام المنصة</option>
                    <option value="مشكلة في الوكلاء أو المحرر">مشكلة في الوكلاء أو المحرر</option>
                    <option value="إدارة الصلاحيات والمكتب">إدارة الصلاحيات والمكتب</option>
                    <option value="طلب ميزة قانونية جديدة">طلب ميزة قانونية جديدة</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الأولوية
                  </label>
                  <select
                    value={ticketPriority}
                    onChange={(e) => setTicketPriority(e.target.value as 'normal' | 'high' | 'urgent')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="normal">عادية</option>
                    <option value="high">عالية</option>
                    <option value="urgent">عاجلة (أثناء جلسة / ميعاد)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  عنوان التذكرة
                </label>
                <input
                  type="text"
                  required
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="مثال: استفسار حول مزامنة الجلسات مع تقويم Google"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  التفاصيل والخطوات
                </label>
                <textarea
                  rows={4}
                  required
                  value={ticketDesc}
                  onChange={(e) => setTicketDesc(e.target.value)}
                  placeholder="اشرح تفاصيل الطلب أو المشكلة بوضوح..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachDiagToTicket}
                  onChange={(e) => setAttachDiagToTicket(e.target.checked)}
                  className="rounded text-amber-700 focus:ring-amber-600"
                />
                <span className="text-slate-700 dark:text-slate-300">
                  إرفاق ملخص التشخيص التقني للمكتب لتسريع المعالجة
                </span>
              </label>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>تسجيل تذكرة الدعم</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                سجل تذاكر الدعم ({tickets.length})
              </h2>
            </div>

            {tickets.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد تذاكر دعم مسجلة حالياً.
              </div>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto">
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                        {t.id} · {t.category}
                      </span>
                      <span
                        className={`font-semibold ${
                          t.status === 'resolved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-800 dark:text-amber-400'
                        }`}
                      >
                        {t.status === 'resolved' ? 'تمت المعالجة' : 'مفتوحة للمتابعة'}
                      </span>
                    </div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{t.subject}</p>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-wrap">
                      {t.description}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono-num">{t.createdAt}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              `تذكرة رقم: ${t.id}\nالتصنيف: ${t.category}\nالعنوان: ${t.subject}\nالتفاصيل: ${t.description}\n${
                                t.diagnosticsSummary || ''
                              }`,
                              'تم نسخ بيانات التذكرة.'
                            )
                          }
                          className="text-slate-700 dark:text-slate-300 hover:underline flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          <span>نسخ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistTickets(
                              tickets.map((x) =>
                                x.id === t.id
                                  ? { ...x, status: x.status === 'open' ? 'resolved' : 'open' }
                                  : x
                              )
                            )
                          }
                          className="text-amber-800 dark:text-amber-400 hover:underline"
                        >
                          {t.status === 'open' ? 'إغلاق التذكرة' : 'إعادة فتح'}
                        </button>
                        <button
                          type="button"
                          onClick={() => persistTickets(tickets.filter((x) => x.id !== t.id))}
                          aria-label="حذف التذكرة"
                          className="text-red-600 dark:text-red-400 hover:underline flex items-center gap-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: Direct Developer Messaging Tool */}
      {activeTab === 'developer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSendDeveloperMessage}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                أداة مراسلة مطور التطبيق المباشرة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تواصل مباشرة مع مطور المنصة لإرسال مقترحات التحسين، طلبات التخصيص لمكتبك، أو تقارير الأعطال البرمجية
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    نوع الرسالة
                  </label>
                  <select
                    value={devMsgType}
                    onChange={(e) =>
                      setDevMsgType(e.target.value as DeveloperMessageRecord['messageType'])
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="feature">اقتراح ميزة جديدة</option>
                    <option value="bug">الإبلاغ عن خلل برمجي</option>
                    <option value="customization">طلب تخصيص للمكتب</option>
                    <option value="technical">استفسار تقني متقدم</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    القسم المرتبط
                  </label>
                  <select
                    value={devModuleArea}
                    onChange={(e) => setDevModuleArea(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="عام في المنصة">عام في المنصة</option>
                    <option value="القضايا والموكلون">القضايا والموكلون</option>
                    <option value="الوكلاء الذكيون وتدريبهم">الوكلاء الذكيون وتدريبهم</option>
                    <option value="محرر العرائض والتصدير">محرر العرائض والتصدير</option>
                    <option value="مولد العقود الذكي">مولد العقود الذكي</option>
                    <option value="المكتبة والاستشارات">المكتبة والاستشارات</option>
                    <option value="التقويم والمفكرة">التقويم والمفكرة</option>
                    <option value="الفوترة والإعدادات">الفوترة والإعدادات</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الأولوية
                  </label>
                  <select
                    value={devMsgPriority}
                    onChange={(e) =>
                      setDevMsgPriority(e.target.value as DeveloperMessageRecord['priority'])
                    }
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="normal">عادية</option>
                    <option value="high">مهمة</option>
                    <option value="urgent">عاجلة</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    طريقة الرد المفضلة
                  </label>
                  <select
                    value={devReplyChannel}
                    onChange={(e) => {
                      const nextCh = e.target.value as 'email' | 'phone';
                      setDevReplyChannel(nextCh);
                      if (nextCh === 'email' && !devReplyContact.includes('@')) {
                        setDevReplyContact(userProfile.email || '');
                      } else if (nextCh === 'phone' && devReplyContact.includes('@')) {
                        setDevReplyContact(userProfile.phone || '');
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="email">عبر البريد الإلكتروني</option>
                    <option value="phone">عبر الهاتف / واتساب</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    بيانات التواصل للرد
                  </label>
                  <input
                    type="text"
                    value={devReplyContact}
                    onChange={(e) => setDevReplyContact(e.target.value)}
                    placeholder={
                      devReplyChannel === 'email' ? 'name@example.com' : 'مثال: 770000000'
                    }
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  موضوع الرسالة
                </label>
                <input
                  type="text"
                  required
                  value={devSubject}
                  onChange={(e) => setDevSubject(e.target.value)}
                  placeholder="مثال: إضافة قالب عقد مقاولات أو تعديل تنسيق الطباعة..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  نص الرسالة والتفاصيل للمطور
                </label>
                <textarea
                  rows={5}
                  required
                  value={devBody}
                  onChange={(e) => setDevBody(e.target.value)}
                  placeholder="اكتب ملاحظاتك، الفكرة المطلوب تطويرها، أو خطوات إعادة إنتاج المشكلة..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={devAttachDiag}
                  onChange={(e) => setDevAttachDiag(e.target.checked)}
                  className="rounded text-amber-700 focus:ring-amber-600"
                />
                <span className="text-slate-700 dark:text-slate-300">
                  إرفاق ملخص التشخيص التقني ومعلومات الجلسة مع الرسالة
                </span>
              </label>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      buildDeveloperMessagePlainText(),
                      'تم نسخ نص الرسالة المنسقة لمطور التطبيق.'
                    )
                  }
                  className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>نسخ الرسالة</span>
                </button>
                <a
                  href={`mailto:?subject=${encodeURIComponent(
                    `[المساعد القانوني اليمني] ${devSubject || DEV_MSG_TYPE_LABELS[devMsgType]}`
                  )}&body=${encodeURIComponent(buildDeveloperMessagePlainText())}`}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>فتح عبر البريد</span>
                </a>
              </div>

              <button
                type="submit"
                disabled={sendingDevMsg}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>{sendingDevMsg ? 'جارٍ الإرسال...' : 'إرسال للمطور'}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                سجل الرسائل المرسلة للمطور ({devMessages.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                أرشيف مراسلاتك المباشرة مع الأرقام المرجعية وحالة التسليم
              </p>
            </div>

            {devMessages.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                لم ترسل أي رسالة لمطور التطبيق بعد.
              </div>
            ) : (
              <div className="space-y-3 max-h-[480px] overflow-y-auto">
                {devMessages.map((m) => (
                  <div
                    key={m.referenceId}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                        {m.referenceId} · {DEV_MSG_TYPE_LABELS[m.messageType]}
                      </span>
                      <span
                        className={`font-semibold ${
                          m.deliveredToServer
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-800 dark:text-amber-400'
                        }`}
                      >
                        {m.deliveredToServer ? 'تم التسليم للخادم' : 'محفوظة محلياً'}
                      </span>
                    </div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{m.subject}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      القسم: {m.moduleArea} · الرد على: {m.replyContact}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-wrap">
                      {m.message}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono-num">{m.createdAt}</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              `المرجع: ${m.referenceId}\nالنوع: ${DEV_MSG_TYPE_LABELS[m.messageType]}\nالقسم: ${m.moduleArea}\nالعنوان: ${m.subject}\nالرسالة:\n${m.message}`,
                              'تم نسخ تفاصيل الرسالة.'
                            )
                          }
                          className="text-slate-700 dark:text-slate-300 hover:underline flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          <span>نسخ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistDevMessages(
                              devMessages.filter((x) => x.referenceId !== m.referenceId)
                            )
                          }
                          className="text-red-600 dark:text-red-400 hover:underline flex items-center gap-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
