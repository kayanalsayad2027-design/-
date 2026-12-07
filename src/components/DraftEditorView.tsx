import React, { useEffect, useMemo, useState } from 'react';
import {
  FilePenLine,
  Sparkles,
  CheckCircle2,
  Download,
  Printer,
  History,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  Upload,
  Eye,
  ImageIcon,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  loadEncryptedOfflineMutations,
  saveEncryptedOfflineMutations,
} from '../lib/offlineSync.ts';
import {
  approveLegalDraft,
  listDraftVersions,
  makeId,
  reopenApprovedDraft,
  saveLegalDraft,
} from '../services/firmService.ts';
import { computeLineDiff } from '../lib/lineDiff.ts';
import {
  ROLE_PERMISSIONS,
  type AgentExecutionResponse,
  type ClientRecord,
  type DraftVersion,
  type Firm,
  type FirmMember,
  type LegalCase,
  type LegalDocType,
  type LegalDraft,
  type OfflineDraftMutation,
  type YemeniLegislation,
} from '../types/legal.ts';

const DOC_TEMPLATES: Record<LegalDocType, string> = {
  'صحيفة دعوى': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس المحكمة الابتدائية الموقر
السلام عليكم ورحمة الله وبركاته

مقدمة من: [اسم المدعي] — بصفته: [مدعياً] — وكيله المحامي: [اسم المحامي]
ضد: [اسم المدعى عليه] — وموطنه: [العنوان]

الموضوع: صحيفة دعوى [نوع الدعوى]

أولاً: الوقائع:
[اكتب وقائع النزاع بتسلسل زمني واضح]

ثانياً: الأسانيد الشرعية والقانونية:
استناداً إلى أحكام القانون اليمني والمادة (104) من قانون المرافعات والتنفيذ المدني...

ثالثاً: الطلبات:
لما تقدم نلتمس من عدالتكم الحكم بالآتي:
1. قبول الدعوى شكلاً وموضوعاً.
2. إلزام المدعى عليه بـ...
3. إلزامه بمصاريف الدعوى وأتعاب المحاماة.

وتفضلوا بقبول فائق الاحترام،،،`,
  'مذكرة جوابية': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس المحكمة الموقر

مذكرة جوابية في القضية رقم ([رقم القضية])
مقدمة من المدعى عليه: [الاسم]
رداً على دعوى المدعي: [الاسم]

أولاً: الدفوع الشكلية (عملاً بالمادة 185 مرافعات):
[بيان الدفوع الشكلية قبل الخوض في الموضوع]

ثانياً: الرد الموضوعي على وقائع الدعوى:
[تفنيد ادعاءات المدعي مدعوماً بالمستندات]

ثالثاً: الطلبات:
نلتمس الحكم برفض الدعوى لعدم قيامها على سند شرعي أو قانوني صحيح.`,
  'مذكرة دفاع': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس الدائرة المحترم

مذكرة دفاع ختامية في القضية رقم ([رقم القضية])

أولاً: خلاصة وقائع الدفاع:
...

ثانياً: الأسانيد القانونية والشرعية:
...

ثالثاً: الطلبات الختامية:
...`,
  'مذكرة استئناف': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس محكمة الاستئناف الموقر

لائحة استئناف على الحكم الابتدائي رقم ([رقم الحكم]) الصادر بتاريخ [التاريخ]
مقدمة من المستأنف: [الاسم]
ضد المستأنف ضده: [الاسم]

أولاً: قبول الاستئناف شكلاً (عملاً بالمادة 279 مرافعات / 417 إجراءات جزائية):
تم تقديم الاستئناف خلال الميعاد القانوني المقرر.

ثانياً: أسباب الاستئناف:
1. الخطأ في تطبيق القانون وتأويله.
2. القصور في التسبيب والفساد في الاستدلال.

ثالثاً: الطلبات:
نلتمس قبول الاستئناف شكلاً وفي الموضوع إلغاء الحكم المستأنف والقضاء مجدداً بـ...`,
  'طلب قضائي': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس المحكمة الموقر

طلب قضائي عاجل في القضية رقم ([رقم القضية])
الموضوع: [طلب حجز تحفظي / منع سفر / ضم مستندات]

الوقائع والأسباب:
...

الطلبات:
...`,
  'مذكرة تعقيب': `بسم الله الرحمن الرحيم
فضيلة القاضي / رئيس الدائرة الموقر

مذكرة تعقيب على رد الخصم في القضية رقم ([رقم القضية])
...`,
  'إنذار قانوني': `إنذار قانوني رسمي
المنذِر: [الاسم]
المنذَر إليه: [الاسم]

ننذركم بضرورة الوفاء بالالتزام التعاقدي المتمثل في [...] خلال مهلة قدرها [...] من تاريخ تسلم هذا الإنذار، وإلا اضطررنا لاتخاذ كافة الإجراءات القضائية اللازمة.`,
  'عقد واتفاقية': `بسم الله الرحمن الرحيم
عقد اتفاق [نوع العقد]

إنه في يوم [اليوم] الموافق [التاريخ] تم الاتفاق بين كل من:
الطرف الأول: [...]
الطرف الثاني: [...]

البند الأول: التمهيد (يعتبر جزءاً لا يتجزأ من العقد)
البند الثاني: موضوع العقد والتزامات الطرفين
البند الثالث: المقابل المالي وطريقة السداد
البند الرابع: القانون الواجب التطبيق وتسوية المنازعات وفق القوانين اليمنية.`,
};

interface DraftEditorViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  customLaws: YemeniLegislation[];
  initialDraftSeed?: {
    title: string;
    content: string;
    caseId?: string;
    citation?: string;
    citations?: string[];
  } | null;
  onRefresh: () => Promise<void>;
}

export const DraftEditorView: React.FC<DraftEditorViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  drafts,
  customLaws,
  initialDraftSeed,
  onRefresh,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [docType, setDocType] = useState<LegalDocType>('صحيفة دعوى');
  const [title, setTitle] = useState('مسودة صحيفة دعوى جديدة');
  const [caseId, setCaseId] = useState('');
  const [clientId, setClientId] = useState('');
  const [content, setContent] = useState(DOC_TEMPLATES['صحيفة دعوى']);
  const [citations, setCitations] = useState<string[]>([]);
  const [status, setStatus] = useState<'draft' | 'approved'>('draft');
  const [version, setVersion] = useState(1);

  const [versions, setVersions] = useState<DraftVersion[]>([]);
  const [compareVerA, setCompareVerA] = useState<number | null>(null);
  const [compareVerB, setCompareVerB] = useState<number | null>(null);
  const [showCompare, setShowCompare] = useState(false);

  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [offlineQueue, setOfflineQueue] = useState<OfflineDraftMutation[]>([]);
  const [conflictItem, setConflictItem] = useState<{
    local: OfflineDraftMutation;
    remote: LegalDraft;
  } | null>(null);

  const [reviewReport, setReviewReport] = useState<AgentExecutionResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [showLetterheadModal, setShowLetterheadModal] = useState(false);
  const [lhFirmName, setLhFirmName] = useState(firm.name);
  const [lhSubtitle, setLhSubtitle] = useState(
    `ترخيص محاماة رقم: ${firm.licenseNumber || 'معتمد'} · مدينة ${firm.city}`
  );
  const [lhFooterNote, setLhFooterNote] = useState(
    'جميع الحقوق محفوظة · صادر عبر منصة المساعد القانوني اليمني'
  );
  const [lhStampText, setLhStampText] = useState('ختم المكتب / توقيع المحامي');
  const [lhLogoBase64, setLhLogoBase64] = useState<string>('');

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('يرجى اختيار ملف صورة صالح (PNG, JPG, SVG, WebP).');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('حجم صورة الشعار يجب ألا يتجاوز 2 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLhLogoBase64(reader.result);
        setError('');
      }
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  useEffect(() => {
    void loadEncryptedOfflineMutations(currentMember.uid, firm.id).then(setOfflineQueue);
  }, [currentMember.uid, firm.id]);

  useEffect(() => {
    if (initialDraftSeed) {
      setSelectedDraftId(null);
      if (initialDraftSeed.title) setTitle(initialDraftSeed.title);
      if (initialDraftSeed.content) setContent(initialDraftSeed.content);
      if (initialDraftSeed.caseId) {
        setCaseId(initialDraftSeed.caseId);
        const linked = cases.find((c) => c.id === initialDraftSeed.caseId);
        if (linked) setClientId(linked.clientId);
      }
      if (initialDraftSeed.citations && initialDraftSeed.citations.length > 0) {
        setCitations(initialDraftSeed.citations.slice(0, 20));
      } else if (initialDraftSeed.citation) {
        setCitations((prev) =>
          prev.includes(initialDraftSeed.citation!) ? prev : [...prev, initialDraftSeed.citation!]
        );
      }
      setStatus('draft');
      setVersion(1);
    }
  }, [initialDraftSeed, cases]);

  const selectExistingDraft = async (d: LegalDraft) => {
    setSelectedDraftId(d.id);
    setDocType((d.docType as LegalDocType) || 'صحيفة دعوى');
    setTitle(d.title);
    setCaseId(d.caseId || '');
    setClientId(d.clientId || '');
    setContent(d.content);
    setCitations(d.citations || []);
    setStatus(d.status);
    setVersion(d.version);
    setError('');
    setMsg('');
    try {
      const vers = await listDraftVersions(firm.id, d.id);
      setVersions(vers);
      if (vers.length >= 2) {
        setCompareVerA(vers[1].version);
        setCompareVerB(vers[0].version);
      }
    } catch {
      setVersions([]);
    }
  };

  const handleExportOfficialPdf = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const logoHtml = lhLogoBase64
      ? `<div style="margin-bottom: 12px; text-align: center;"><img src="${lhLogoBase64}" alt="شعار المكتب" style="max-height: 70px; max-width: 160px; object-fit: contain; margin: 0 auto; display: block;" /></div>`
      : '';
    printWindow.document.write(`
      <html dir="rtl" lang="ar">
        <head>
          <title>${title} - ${lhFirmName}</title>
          <style>
            body { font-family: 'Cairo', 'IBM Plex Sans Arabic', sans-serif; padding: 40px; color: #111; line-height: 1.8; }
            .header { text-align: center; border-bottom: 2px solid #b45309; padding-bottom: 20px; margin-bottom: 30px; }
            .firm-name { font-size: 22px; font-weight: bold; color: #b45309; }
            .meta { font-size: 13px; color: #555; margin-top: 6px; }
            .doc-title { font-size: 16px; font-weight: bold; margin-top: 15px; color: #0f172a; }
            .content { font-size: 14px; white-space: pre-wrap; margin-top: 25px; text-align: justify; }
            .footer { margin-top: 60px; display: flex; justify-content: space-between; font-size: 13px; }
            .signature-box { text-align: center; width: 220px; border-top: 1px solid #333; padding-top: 8px; }
            .footer-note { text-align: center; margin-top: 40px; font-size: 11px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
          </style>
        </head>
        <body>
          <div class="header">
            ${logoHtml}
            <div class="firm-name">${lhFirmName}</div>
            <div class="meta">${lhSubtitle}</div>
            <div class="doc-title">${docType} — ${title}</div>
          </div>
          <div class="content">${content}</div>
          <div class="footer">
            <div>التاريخ: ${new Date().toLocaleDateString('ar-YE')}</div>
            <div class="signature-box">${lhStampText}</div>
          </div>
          <div class="footer-note">${lhFooterNote}</div>
          <script>window.print();</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const insertTextAtCursor = (snippet: string) => {
    setContent((prev) => `${prev}\n${snippet}\n`);
  };

  const handleApplyTemplate = (t: LegalDocType) => {
    setDocType(t);
    if (!selectedDraftId) {
      setContent(DOC_TEMPLATES[t]);
      setTitle(`مسودة ${t}`);
    }
  };

  const handleSaveDraft = async () => {
    if (!title.trim() || !content.trim()) {
      setError('العنوان ومحتوى المحرر مطلوبان.');
      return;
    }
    setBusy(true);
    setError('');
    setMsg('');
    const changeId = makeId('chg');

    if (!isOnline) {
      const mutation: OfflineDraftMutation = {
        changeId,
        firmId: firm.id,
        draftId: selectedDraftId || makeId('drf'),
        baseVersion: selectedDraftId ? version : 0,
        title: title.trim(),
        docType,
        caseId: caseId || undefined,
        clientId: clientId || undefined,
        content,
        citations,
        savedAtIso: new Date().toISOString(),
      };
      const updated = [
        ...offlineQueue.filter((q) => q.draftId !== mutation.draftId),
        mutation,
      ];
      await saveEncryptedOfflineMutations(currentMember.uid, firm.id, updated);
      setOfflineQueue(updated);
      setMsg('تم حفظ المسودة محلياً بتشفير AES-GCM مع معرف تغيير فريد للمزامنة عند عودة الإنترنت.');
      setBusy(false);
      return;
    }

    try {
      const saved = await saveLegalDraft(
        firm.id,
        {
          id: selectedDraftId || undefined,
          caseId: caseId || undefined,
          clientId: clientId || undefined,
          docType,
          title: title.trim(),
          content,
          citations,
          version,
          changeId,
          createdByUid: currentMember.uid,
        },
        currentMember.displayName
      );
      setSelectedDraftId(saved.id);
      setVersion(saved.version);
      setStatus('draft');
      setMsg(`تم حفظ المسودة (الإصدار ${saved.version}). تظل مسودة إلى أن يعتمدها المحامي.`);
      await onRefresh();
      const vers = await listDraftVersions(firm.id, saved.id);
      setVersions(vers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المسودة.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncOfflineQueue = async () => {
    if (!isOnline || offlineQueue.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const remaining: OfflineDraftMutation[] = [];
      for (const item of offlineQueue) {
        const remote = drafts.find((d) => d.id === item.draftId);
        // Never use blind last-write-wins if remote version diverged!
        if (remote && remote.version > item.baseVersion) {
          setConflictItem({ local: item, remote });
          remaining.push(item);
          continue;
        }
        await saveLegalDraft(
          firm.id,
          {
            id: remote ? remote.id : undefined,
            caseId: item.caseId,
            clientId: item.clientId,
            docType: item.docType,
            title: item.title,
            content: item.content,
            citations: item.citations,
            version: remote ? remote.version : 1,
            changeId: item.changeId,
            createdByUid: currentMember.uid,
          },
          currentMember.displayName,
          `مزامنة محلية (${item.changeId})`
        );
      }
      await saveEncryptedOfflineMutations(currentMember.uid, firm.id, remaining);
      setOfflineQueue(remaining);
      await onRefresh();
      if (remaining.length === 0) {
        setMsg('تمت مزامنة كافة المسودات المشفرة مع السحابة بنجاح.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام المزامنة.');
    } finally {
      setBusy(false);
    }
  };

  const resolveConflictKeepLocalAsNewVersion = async () => {
    if (!conflictItem) return;
    const { local, remote } = conflictItem;
    await saveLegalDraft(
      firm.id,
      {
        id: remote.id,
        caseId: local.caseId,
        clientId: local.clientId,
        docType: local.docType,
        title: local.title,
        content: local.content,
        citations: local.citations,
        version: remote.version,
        changeId: local.changeId,
        createdByUid: currentMember.uid,
      },
      currentMember.displayName,
      'حل تعارض التعديلات: اعتماد النسخة المحلية كإصدار جديد'
    );
    const remaining = offlineQueue.filter((q) => q.changeId !== local.changeId);
    await saveEncryptedOfflineMutations(currentMember.uid, firm.id, remaining);
    setOfflineQueue(remaining);
    setConflictItem(null);
    await onRefresh();
    setMsg('تم حفظ النسخة المحلية كإصدار جديد مع الاحتفاظ بالإصدارات السابقة.');
  };

  const resolveConflictKeepRemote = async () => {
    if (!conflictItem) return;
    const { local, remote } = conflictItem;
    const remaining = offlineQueue.filter((q) => q.changeId !== local.changeId);
    await saveEncryptedOfflineMutations(currentMember.uid, firm.id, remaining);
    setOfflineQueue(remaining);
    setConflictItem(null);
    await selectExistingDraft(remote);
    setMsg('تم اعتماد نسخة الخادم السحابية وإلغاء التعديل المحلي المعلق.');
  };

  const handleAiAssist = async (agentId: 'drafting' | 'legal_review') => {
    setAiBusy(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const linkedCase = cases.find((c) => c.id === caseId);
      const resp = await fetch('/api/agents/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          agentId,
          docType,
          customLaws,
          prompt:
            agentId === 'drafting'
              ? `قم بصياغة ${docType} بعنوان (${title}) استناداً إلى المعطيات والوقائع.`
              : `راجع هذه المسودة (${docType}) وتحقق من سلامة الصياغة والأسانيد.`,
          contextText: `${linkedCase ? `القضية: ${linkedCase.title} - ${linkedCase.factsSummary}\n` : ''}${content}`,
        }),
      });
      const data = (await resp.json()) as AgentExecutionResponse & { error?: string };
      if (!resp.ok) throw new Error(data.error || 'تعذر تشغيل المساعد.');
      const detailed = String(data.structuredOutput?.detailedResult || data.summary || '');
      if (data.citations && data.citations.length > 0) {
        const mapped = data.citations.map(
          (c) =>
            `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م [${c.source}]`
        );
        setCitations((prev) => Array.from(new Set([...prev, ...mapped])).slice(0, 20));
      }
      if (agentId === 'drafting') {
        setContent(detailed);
        setStatus('draft');
        setReviewReport(null);
        setMsg('تم توليد مسودة بمساعدة وكيل الصياغة مع إرفاق الأسانيد المسترجعة. يرجى مراجعتها قبل الاعتماد.');
      } else {
        setReviewReport(data);
        setMsg('اكتمل فحص وتدقيق المسودة عبر وكيل المراجعة القانونية.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تشغيل المساعد الذكي.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!selectedDraftId || !perms.canApproveDrafts) return;
    try {
      await approveLegalDraft(firm.id, selectedDraftId, currentMember.uid, currentMember.email);
      setStatus('approved');
      setMsg('تم اعتماد المحرر القانوني رسمياً من المحامي.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد المحرر.');
    }
  };

  const handleReopenDraft = async () => {
    if (!selectedDraftId || !perms.canManageFirm) return;
    try {
      await reopenApprovedDraft(
        firm.id,
        selectedDraftId,
        version,
        currentMember.uid,
        currentMember.email
      );
      setStatus('draft');
      setVersion((v) => v + 1);
      setMsg('تم إعادة فتح المحرر كمسودة للتعديل (إصدار جديد).');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إعادة فتح المحرر.');
    }
  };

  const handleExportDocx = async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/export/docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title,
          docType,
          firmName: lhFirmName,
          firmSubtitle: lhSubtitle,
          footerNote: lhFooterNote,
          stampText: lhStampText,
          status,
          version,
          content,
          citations,
        }),
      });
      if (!resp.ok) {
        throw new Error('تعذر تصدير ملف Word.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/\s+/g, '_')}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تصدير DOCX.');
    }
  };

  const verAObj = useMemo(
    () => versions.find((v) => v.version === compareVerA) || null,
    [versions, compareVerA]
  );
  const verBObj = useMemo(
    () => versions.find((v) => v.version === compareVerB) || null,
    [versions, compareVerB]
  );
  const lineDiff = useMemo(() => {
    if (!verAObj || !verBObj) return [];
    return computeLineDiff(verAObj.content, verBObj.content);
  }, [verAObj, verBObj]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">محرر العرائض والمذكرات القانونية</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            يدعم القوالب، الصياغة الذكية، سجل الإصدارات، التصدير إلى Word وPDF، والمزامنة الهجينة
            المشفرة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg flex items-center gap-2">
            {isOnline ? (
              <span className="text-emerald-700 dark:text-emerald-400">متصل بالسحابة</span>
            ) : (
              <span className="text-amber-800 dark:text-amber-400 flex items-center gap-1">
                <WifiOff className="w-3.5 h-3.5" />
                <span>وضع عدم الاتصال (حفظ مشفر محلي)</span>
              </span>
            )}
            {offlineQueue.length > 0 && (
              <button
                type="button"
                onClick={handleSyncOfflineQueue}
                className="text-slate-900 dark:text-amber-400 underline flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>مزامنة ({offlineQueue.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Conflict Resolution Modal (Never auto-last-write-wins!) */}
      {conflictItem && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-6 space-y-4 no-print">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-sm">
            <AlertTriangle className="w-5 h-5" />
            <span>
              تعارض تعديلات في المستند القانوني ({conflictItem.local.title}) — لا يتم الاستبدال
              التلقائي
            </span>
          </div>
          <p className="text-xs text-amber-900 dark:text-amber-200">
            تم تعديل المستند على الخادم إلى الإصدار ({conflictItem.remote.version}) بينما لديك تعديل
            محلي مشفر مبني على الإصدار ({conflictItem.local.baseVersion}). اختر طريقة المعالجة:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">نسخة الخادم (الإصدار {conflictItem.remote.version}):</p>
              <pre className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-40 overflow-y-auto font-sans">
                {conflictItem.remote.content}
              </pre>
            </div>
            <div className="bg-white dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">النسخة المحلية المشفرة:</p>
              <pre className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-40 overflow-y-auto font-sans">
                {conflictItem.local.content}
              </pre>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resolveConflictKeepLocalAsNewVersion}
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              حفظ النسخة المحلية كإصدار جديد (مع إبقاء السجل)
            </button>
            <button
              type="button"
              onClick={resolveConflictKeepRemote}
              className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              اعتماد نسخة الخادم
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg no-print">
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg no-print">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Saved Drafts List */}
        <div className="lg:col-span-3 space-y-3 no-print">
          <button
            type="button"
            onClick={() => {
              setSelectedDraftId(null);
              setTitle(`مسودة ${docType} جديدة`);
              setContent(DOC_TEMPLATES[docType]);
              setCitations([]);
              setStatus('draft');
              setVersion(1);
              setVersions([]);
            }}
            className="w-full py-2.5 px-3 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-xl hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center justify-center gap-2"
          >
            <FilePenLine className="w-4 h-4" />
            <span>محرر جديد</span>
          </button>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-[580px] overflow-y-auto">
            {drafts.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400 text-center">لا توجد مسودات محفوظة بعد.</p>
            ) : (
              drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => selectExistingDraft(d)}
                  className={`w-full text-right p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 space-y-1 text-xs transition-colors ${
                    selectedDraftId === d.id ? 'bg-amber-50/50 dark:bg-amber-950/30' : ''
                  }`}
                >
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>{d.docType}</span>
                    <span className={d.status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-400'}>
                      {d.status === 'approved' ? 'معتمد' : 'مسودة'} · v{d.version}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{d.title}</p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Main Legal Editor */}
        <div className="lg:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 no-print">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">نوع المحرر</label>
              <select
                value={docType}
                onChange={(e) => handleApplyTemplate(e.target.value as LegalDocType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(DOC_TEMPLATES) as LegalDocType[]).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">عنوان المحرر</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">ربط بقضية</label>
              <select
                value={caseId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCaseId(cid);
                  const found = cases.find((c) => c.id === cid);
                  if (found) setClientId(found.clientId);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">بدون قضية</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caseNumber} — {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الموكل</label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">غير محدد</option>
                {clients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-y border-slate-200 dark:border-slate-800 no-print">
            <div className="flex flex-wrap items-center gap-2">
              {perms.canRunAiAgents && status === 'draft' && (
                <>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAiAssist('drafting')}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{aiBusy ? 'جارٍ التوليد...' : 'توليد بالذكاء الاصطناعي'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAiAssist('legal_review')}
                    className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    تدقيق الأسانيد
                  </button>
                </>
              )}
              {versions.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setShowCompare(!showCompare)}
                  className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>مقارنة النسخ ({versions.length})</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportDocx}
                className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير DOCX</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>تصدير PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLetterheadModal(true)}
                className="px-3 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/60 flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة وتخصيص الترويسة والشعار</span>
              </button>
              <button
                type="button"
                onClick={handleExportOfficialPdf}
                className="px-3 py-1.5 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF رسمي بترويسة المكتب</span>
              </button>
              {status === 'draft' && perms.canCreateDrafts && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveDraft}
                  className="px-4 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
                >
                  {busy ? 'جارٍ الحفظ...' : 'حفظ كمسودة'}
                </button>
              )}
              {selectedDraftId && status === 'draft' && perms.canApproveDrafts && (
                <button
                  type="button"
                  onClick={handleApprove}
                  className="px-3 py-1.5 text-xs font-medium bg-emerald-700 dark:bg-emerald-600 text-white rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>اعتماد المحامي</span>
                </button>
              )}
              {selectedDraftId && status === 'approved' && perms.canManageFirm && (
                <button
                  type="button"
                  onClick={handleReopenDraft}
                  className="px-3 py-1.5 text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/80"
                >
                  إعادة فتح للتعديل (نسخة جديدة)
                </button>
              )}
            </div>
          </div>

          {/* Print Header (Visible in Print/PDF) */}
          <div className="hidden print:block text-center border-b border-slate-300 pb-4 mb-4">
            <p className="text-sm font-bold">{firm.name}</p>
            <p className="text-base font-bold mt-1">
              {docType} — {title}
            </p>
            <p className="text-xs text-slate-600 mt-1">
              {status === 'approved' ? `مستند معتمد (v${version})` : `مسودة غير معتمدة (v${version})`}
            </p>
          </div>

          {/* Version Comparison Panel (Line-by-Line Diff) */}
          {showCompare && versions.length >= 2 && (
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3 no-print">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-900 dark:text-slate-100">
                <span className="font-bold">مقارنة الفروقات بين الإصدارات:</span>
                <select
                  value={compareVerA ?? ''}
                  onChange={(e) => setCompareVerA(Number(e.target.value))}
                  className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.version}>
                      الإصدار {v.version} ({v.changeNote})
                    </option>
                  ))}
                </select>
                <span>مقابل</span>
                <select
                  value={compareVerB ?? ''}
                  onChange={(e) => setCompareVerB(Number(e.target.value))}
                  className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.version}>
                      الإصدار {v.version} ({v.changeNote})
                    </option>
                  ))}
                </select>
              </div>
              <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 max-h-64 overflow-y-auto text-xs space-y-0.5 font-sans">
                {lineDiff.map((ln, idx) => (
                  <div
                    key={idx}
                    className={`px-2 py-0.5 rounded whitespace-pre-wrap ${
                      ln.type === 'added'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-300'
                        : ln.type === 'removed'
                        ? 'bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-300 line-through'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="inline-block w-4 font-mono-num select-none">
                      {ln.type === 'added' ? '+' : ln.type === 'removed' ? '-' : ' '}
                    </span>
                    {ln.text || ' '}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Legal Review Report Card */}
          {reviewReport && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-2 text-xs no-print">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-950 dark:text-amber-200">تقرير وكيل التدقيق والمراجعة القانونية</span>
                <button
                  type="button"
                  onClick={() => setReviewReport(null)}
                  className="text-amber-800 dark:text-amber-300 hover:underline"
                >
                  إخفاء
                </button>
              </div>
              <p className="text-amber-950 dark:text-amber-200 whitespace-pre-wrap leading-relaxed">
                {String(reviewReport.structuredOutput.detailedResult || reviewReport.summary)}
              </p>
              {reviewReport.warnings.length > 0 && (
                <ul className="list-disc pr-5 space-y-0.5 text-amber-900 dark:text-amber-300">
                  {reviewReport.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Status Notice */}
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 no-print">
            <span>
              الحالة:{' '}
              <strong className={status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-400'}>
                {status === 'approved'
                  ? 'معتمد نهائياً من المحامي (محمي من التعديل المباشر)'
                  : 'مسودة قيد التحرير (لا يُعتمد قانونياً قبل موافقة المحامي)'}
              </strong>
            </span>
            <span className="font-mono-num">الإصدار: {version}</span>
          </div>

          {/* Quick Legal Snippets Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs no-print">
            <span className="text-slate-500 font-medium ml-1">إدراج سريع:</span>
            <button
              type="button"
              onClick={() => insertTextAtCursor('بسم الله الرحمن الرحيم')}
              className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              + البسملة
            </button>
            <button
              type="button"
              onClick={() => insertTextAtCursor('فضيلة القاضي / رئيس المحكمة الموقر\nالسلام عليكم ورحمة الله وبركاته،,,')}
              className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              + الترويسة القضائية
            </button>
            <button
              type="button"
              onClick={() =>
                insertTextAtCursor(
                  'ثانياً: الأسانيد القانونية:\nاستناداً إلى أحكام قانون المرافعات والتنفيذ المدني اليمني رقم (40) لسنة 2002م وتعديلاته.'
                )
              }
              className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              + سند قانوني مرافعات
            </button>
            <button
              type="button"
              onClick={() =>
                insertTextAtCursor(
                  'ثالثاً: الطلبات الختامية:\n1. قبول الدعوى شكلاً وموضوعاً.\n2. إلزام المطعون ضده/المدعى عليه بـ...\n3. إلزامه بأتعاب المحاماة ومصاريف التقاضي.'
                )
              }
              className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              + صيغة الطلبات الختامية
            </button>
          </div>

          <textarea
            rows={18}
            readOnly={status === 'approved'}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full p-4 text-sm leading-loose bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-amber-500 read-only:bg-slate-50 dark:read-only:bg-slate-900/60"
          />

          {citations.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">الأسانيد والمراجع القانونية المدرجة:</p>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {citations.map((c, idx) => (
                  <li key={idx} className="p-2 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200 dark:border-slate-700">
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Letterhead & Footer Customization & Preview Modal */}
      {showLetterheadModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                معاينة وتخصيص ترويسة الرأس، التذييل، والشعار قبل التصدير
              </h2>
              <button
                type="button"
                onClick={() => setShowLetterheadModal(false)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 text-xs"
              >
                إغلاق
              </button>
            </div>

            {/* Live Visual Preview Card */}
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border-2 border-dashed border-amber-500/50 rounded-xl space-y-3">
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-400">
                معاينة حية لشكل المستند النهائي:
              </p>
              <div className="bg-white dark:bg-slate-900 p-5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-4 text-xs shadow-sm">
                <div className="text-center pb-3 border-b-2 border-amber-700 space-y-1">
                  {lhLogoBase64 && (
                    <div className="flex justify-center mb-2">
                      <img
                        src={lhLogoBase64}
                        alt="شعار المكتب"
                        className="h-12 max-w-[140px] object-contain rounded"
                      />
                    </div>
                  )}
                  <p className="font-bold text-base text-amber-800 dark:text-amber-400">{lhFirmName}</p>
                  <p className="text-slate-500 text-[11px]">{lhSubtitle}</p>
                  <p className="font-bold text-slate-900 dark:text-slate-100 pt-1">{docType} — {title}</p>
                </div>
                <div className="text-slate-700 dark:text-slate-300 py-2 leading-relaxed line-clamp-3">
                  {content.slice(0, 200)}...
                </div>
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                  <span>التاريخ: {new Date().toLocaleDateString('ar-YE')}</span>
                  <span className="font-bold">{lhStampText}</span>
                </div>
                <div className="text-center pt-2 text-[10px] text-slate-400 border-t border-dashed border-slate-200 dark:border-slate-800">
                  {lhFooterNote}
                </div>
              </div>
            </div>

            {/* Customization Form */}
            <div className="space-y-4 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  شعار المكتب / المؤسسة (Logo)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  {lhLogoBase64 ? (
                    <div className="flex items-center gap-3">
                      <img
                        src={lhLogoBase64}
                        alt="شعار المكتب"
                        className="h-12 w-auto max-w-[120px] object-contain border border-slate-200 dark:border-slate-700 bg-white p-1 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => setLhLogoBase64('')}
                        className="px-2.5 py-1 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded border border-red-200 dark:border-red-900/50"
                      >
                        إزالة الشعار
                      </button>
                    </div>
                  ) : null}
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lhLogoBase64 ? 'تغيير صورة الشعار' : 'اختيار صورة الشعار (PNG / JPG / WebP)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    يتم إدراج الشعار أعلى ترويسة الرأس في ملف الـ PDF الرسمي والطباعة المباشرة.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    اسم المكتب / المؤسسة في رأس الصفحة
                  </label>
                  <input
                    type="text"
                    value={lhFirmName}
                    onChange={(e) => setLhFirmName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الترويسة الفرعية (الترخيص والعنوان)
                  </label>
                  <input
                    type="text"
                    value={lhSubtitle}
                    onChange={(e) => setLhSubtitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    نص التوقيع / الختم في التذييل
                  </label>
                  <input
                    type="text"
                    value={lhStampText}
                    onChange={(e) => setLhStampText(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    ملاحظة أسفل الصفحة (Footer)
                  </label>
                  <input
                    type="text"
                    value={lhFooterNote}
                    onChange={(e) => setLhFooterNote(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowLetterheadModal(false)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLetterheadModal(false);
                  void handleExportDocx();
                }}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg hover:bg-slate-800"
              >
                تصدير Word بالترويسة المخصصة
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLetterheadModal(false);
                  handleExportOfficialPdf();
                }}
                className="px-4 py-2 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900"
              >
                تصدير PDF رسمي بالترويسة المخصصة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
