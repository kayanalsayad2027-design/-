import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Calendar,
  CheckSquare,
  FileText,
  Clock,
  Sparkles,
  Upload,
} from 'lucide-react';
import { auth, getGoogleCalendarAccessToken } from '../lib/firebase.ts';
import { createGoogleCalendarEvent } from '../services/googleCalendarService.ts';
import {
  addCaseDocument,
  addCaseHearing,
  addCaseTask,
  loadCaseBundle,
  saveAppointment,
  saveCase,
  toggleCaseTaskStatus,
  updateCaseHearingStatus,
  updateCaseStatus,
} from '../services/firmService.ts';
import {
  YEMENI_DEADLINE_RULES,
  calculateYemeniDeadline,
} from '../lib/yemeniDeadlines.ts';
import {
  CASE_STATUS_LABELS_AR,
  ROLE_PERMISSIONS,
  type CaseDocument,
  type CaseHearing,
  type CaseStatus,
  type CaseTask,
  type ClientRecord,
  type FirmMember,
  type LegalCase,
  type TimelineEvent,
} from '../types/legal.ts';

interface CasesViewProps {
  firmId: string;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  members: FirmMember[];
  initialSelectedCaseId?: string | null;
  onRefresh: () => Promise<void>;
  onSendToDraftEditor: (c: LegalCase) => void;
}

export const CasesView: React.FC<CasesViewProps> = ({
  firmId,
  currentMember,
  clients,
  cases,
  members,
  initialSelectedCaseId,
  onRefresh,
  onSendToDraftEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CaseStatus | 'all'>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingCase, setEditingCase] = useState<LegalCase | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(
    initialSelectedCaseId || cases[0]?.id || null
  );
  const [activeTab, setActiveTab] = useState<
    'overview' | 'hearings' | 'tasks' | 'deadlines' | 'documents' | 'timeline'
  >('overview');

  // Case form state
  const [caseNumber, setCaseNumber] = useState('');
  const [title, setTitle] = useState('');
  const [caseType, setCaseType] = useState('مدني');
  const [court, setCourt] = useState('');
  const [circuit, setCircuit] = useState('');
  const [partiesText, setPartiesText] = useState('');
  const [clientId, setClientId] = useState('');
  const [leadLawyerUid, setLeadLawyerUid] = useState(currentMember.uid);
  const [registrationDate, setRegistrationDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [factsSummary, setFactsSummary] = useState('');

  // Sub-collections state
  const [hearings, setHearings] = useState<CaseHearing[]>([]);
  const [tasks, setTasks] = useState<CaseTask[]>([]);
  const [documents, setDocuments] = useState<CaseDocument[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);

  // Sub-item inputs
  const [hearingDate, setHearingDate] = useState('');
  const [hearingNotes, setHearingNotes] = useState('');
  const [hearingNextAction, setHearingNextAction] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskPriority, setTaskPriority] = useState<CaseTask['priority']>('medium');
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('عقد / مستند');
  const [docFileName, setDocFileName] = useState('');
  const [docExtractedText, setDocExtractedText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);

  // Deadlines calculator state
  const [deadlineRuleId, setDeadlineRuleId] = useState(YEMENI_DEADLINE_RULES[0].id);
  const [deadlineStartDate, setDeadlineStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const deadlineCalc = useMemo(() => {
    try {
      return calculateYemeniDeadline(deadlineRuleId, deadlineStartDate);
    } catch {
      return null;
    }
  }, [deadlineRuleId, deadlineStartDate]);

  useEffect(() => {
    if (initialSelectedCaseId) {
      setSelectedCaseId(initialSelectedCaseId);
    }
  }, [initialSelectedCaseId]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) || null,
    [cases, selectedCaseId]
  );

  const refreshBundle = async (cid: string) => {
    try {
      const bundle = await loadCaseBundle(firmId, cid);
      setHearings(bundle.hearings);
      setTasks(bundle.tasks);
      setDocuments(bundle.documents);
      setTimeline(bundle.timeline);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل القضية.');
    }
  };

  useEffect(() => {
    if (selectedCaseId) {
      void refreshBundle(selectedCaseId);
    }
  }, [selectedCaseId, firmId]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.caseNumber.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.clientName.toLowerCase().includes(q) ||
        c.court.toLowerCase().includes(q)
      );
    });
  }, [cases, searchQuery, statusFilter]);

  const openNewCaseForm = () => {
    setEditingCase(null);
    setCaseNumber(`${new Date().getFullYear()}/${cases.length + 1}`);
    setTitle('');
    setCaseType('مدني');
    setCourt('محكمة غرب الأمانة الابتدائية');
    setCircuit('الدائرة المدنية الأولى');
    setPartiesText('');
    setClientId(clients.find((c) => c.status === 'active')?.id || '');
    setLeadLawyerUid(currentMember.uid);
    setRegistrationDate(new Date().toISOString().slice(0, 10));
    setFactsSummary('');
    setError('');
    setShowCreateForm(true);
  };

  const openEditCaseForm = (c: LegalCase) => {
    setEditingCase(c);
    setCaseNumber(c.caseNumber);
    setTitle(c.title);
    setCaseType(c.caseType);
    setCourt(c.court);
    setCircuit(c.circuit || '');
    setPartiesText((c.parties || []).join('، '));
    setClientId(c.clientId);
    setLeadLawyerUid(c.leadLawyerUid);
    setRegistrationDate(c.registrationDate);
    setFactsSummary(c.factsSummary || '');
    setError('');
    setShowCreateForm(true);
  };

  const handleSaveCase = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientObj = clients.find((c) => c.id === clientId);
    if (!clientObj) {
      setError('يرجى اختيار الموكل المرتبط بالقضية (أضف موكلاً أولاً إذا كانت القائمة فارغة).');
      return;
    }
    const lawyerObj = members.find((m) => m.uid === leadLawyerUid) || currentMember;
    const parties = partiesText
      .split(/[،,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    setBusy(true);
    setError('');
    try {
      const saved = await saveCase(
        firmId,
        {
          id: editingCase?.id,
          caseNumber: caseNumber.trim(),
          title: title.trim(),
          caseType,
          court: court.trim(),
          circuit: circuit.trim(),
          parties,
          clientId: clientObj.id,
          clientName: clientObj.fullName,
          leadLawyerUid: lawyerObj.uid,
          leadLawyerName: lawyerObj.displayName,
          registrationDate,
          status: editingCase?.status || 'active',
          factsSummary: factsSummary.trim(),
          createdByUid: editingCase?.createdByUid || currentMember.uid,
        },
        currentMember.displayName,
        currentMember.email
      );
      setShowCreateForm(false);
      await onRefresh();
      setSelectedCaseId(saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ ملف القضية.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddHearing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !hearingDate) return;
    try {
      await addCaseHearing(
        firmId,
        selectedCase.id,
        {
          hearingDate,
          court: selectedCase.court,
          circuit: selectedCase.circuit || '',
          notes: hearingNotes.trim(),
          nextAction: hearingNextAction.trim(),
          status: 'scheduled',
          createdByUid: currentMember.uid,
        },
        currentMember.displayName
      );
      await saveAppointment(
        firmId,
        {
          title: `جلسة: ${selectedCase.title}`,
          appointmentType: 'hearing',
          date: hearingDate,
          startTime: '09:00',
          endTime: '10:30',
          location: `${selectedCase.court}${selectedCase.circuit ? ` (${selectedCase.circuit})` : ''}`,
          notes: [
            hearingNotes.trim(),
            hearingNextAction.trim() ? `الإجراء المطلوب: ${hearingNextAction.trim()}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          caseId: selectedCase.id,
          caseNumber: selectedCase.caseNumber,
          caseTitle: selectedCase.title,
          clientId: selectedCase.clientId,
          clientName: selectedCase.clientName,
          assignedToUid: selectedCase.leadLawyerUid,
          assignedToName: selectedCase.leadLawyerName,
          isPersonal: false,
          reminderMinutes: 1440,
          status: 'scheduled',
          createdByUid: currentMember.uid,
        },
        currentMember.email
      );
      setHearingDate('');
      setHearingNotes('');
      setHearingNextAction('');
      await refreshBundle(selectedCase.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الجلسة.');
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !taskTitle.trim()) return;
    try {
      await addCaseTask(
        firmId,
        selectedCase.id,
        {
          title: taskTitle.trim(),
          assigneeName: currentMember.displayName,
          dueDate: taskDueDate,
          priority: taskPriority,
          status: 'pending',
          createdByUid: currentMember.uid,
        },
        currentMember.displayName
      );
      setTaskTitle('');
      setTaskDueDate('');
      await refreshBundle(selectedCase.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة المهمة.');
    }
  };

  const handleFileUploadWithOcr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocFileName(file.name);
    if (!docTitle) setDocTitle(file.name.replace(/\.[^.]+$/, ''));

    if (file.type.startsWith('text/')) {
      const txt = await file.text();
      setDocExtractedText(txt.slice(0, 45000));
      return;
    }

    if (file.type.startsWith('image/') || file.type === 'application/pdf') {
      setOcrBusy(true);
      setError('');
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64 = btoa(binary);
        const token = await auth.currentUser?.getIdToken();
        const resp = await fetch('/api/agents/execute', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            agentId: 'ocr',
            prompt: `استخرج كامل النص القانوني العربي من هذا المستند (${file.name}) بدقة.`,
            fileBase64: base64,
            fileMimeType: file.type,
          }),
        });
        const data = (await resp.json()) as {
          structuredOutput?: { detailedResult?: string };
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(data.error || 'تعذر تشغيل وكيل استخراج النصوص OCR.');
        }
        setDocExtractedText(String(data.structuredOutput?.detailedResult || ''));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر استخراج النص.');
      } finally {
        setOcrBusy(false);
      }
    }
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !docTitle.trim()) return;
    try {
      await addCaseDocument(firmId, selectedCase.id, {
        title: docTitle.trim(),
        category: docCategory,
        fileName: docFileName || `${docTitle.trim()}.txt`,
        mimeType: 'text/plain',
        extractedText: docExtractedText.trim(),
        uploadedByUid: currentMember.uid,
        uploadedByName: currentMember.displayName,
      });
      setDocTitle('');
      setDocFileName('');
      setDocExtractedText('');
      await refreshBundle(selectedCase.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المستند.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">إدارة ملفات القضايا</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            متابعة الدعاوى، الجلسات، المهام الإجرائية، المستندات مع استخراج النصوص (OCR)، والسجل الزمني
          </p>
        </div>
        {perms.canManageCases && (
          <button
            type="button"
            onClick={openNewCaseForm}
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل قضية جديدة</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {error}
        </div>
      )}

      {showCreateForm && (
        <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {editingCase ? `تعديل قضية رقم ${editingCase.caseNumber}` : 'فتح ملف قضية جديد'}
            </h2>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              إلغاء
            </button>
          </div>
          <form onSubmit={handleSaveCase} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">رقم القضية *</label>
                <input
                  type="text"
                  required
                  value={caseNumber}
                  onChange={(e) => setCaseNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">عنوان القضية *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: دعوى مطالبة بمستحقات عقد مقاولة"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">نوع القضية *</label>
                <select
                  value={caseType}
                  onChange={(e) => setCaseType(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="مدني">مدني</option>
                  <option value="تجاري">تجاري</option>
                  <option value="جنائي">جنائي / جزائي</option>
                  <option value="أحوال شخصية">أحوال شخصية</option>
                  <option value="عمالي">عمالي</option>
                  <option value="عقاري">عقاري</option>
                  <option value="إداري">إداري</option>
                  <option value="تحكيم">تحكيم</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">المحكمة المختصة *</label>
                <input
                  type="text"
                  required
                  value={court}
                  onChange={(e) => setCourt(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الدائرة القضائية</label>
                <input
                  type="text"
                  value={circuit}
                  onChange={(e) => setCircuit(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">الموكل *</label>
                <select
                  required
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">اختر الموكل...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.clientNumber})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">المحامي المسؤول</label>
                <select
                  value={leadLawyerUid}
                  onChange={(e) => setLeadLawyerUid(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {members.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">تاريخ التسجيل *</label>
                <input
                  type="date"
                  required
                  value={registrationDate}
                  onChange={(e) => setRegistrationDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                أطراف القضية (افصل بين الأطراف بفاصلة)
              </label>
              <input
                type="text"
                value={partiesText}
                onChange={(e) => setPartiesText(e.target.value)}
                placeholder="المدعي: ...، المدعى عليه: ..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">ملخص الوقائع</label>
              <textarea
                rows={4}
                value={factsSummary}
                onChange={(e) => setFactsSummary(e.target.value)}
                placeholder="اكتب ملخص الوقائع والمستندات والطلبات الأساسية..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ ملف القضية'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Cases List */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم القضية أو العنوان..."
                className="w-full pr-9 pl-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="all">جميع الحالات</option>
              {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
            {filteredCases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد قضايا مسجلة مطابقة للبحث.
              </div>
            ) : (
              filteredCases.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCaseId(c.id)}
                  className={`w-full text-right p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors space-y-1 ${
                    selectedCase?.id === c.id ? 'bg-amber-50/50 dark:bg-amber-950/30' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono-num">{c.caseNumber}</span>
                    <span>{CASE_STATUS_LABELS_AR[c.status]}</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{c.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                    {c.clientName} · {c.court}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Case Details Workspace */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          {!selectedCase ? (
            <div className="py-20 text-center text-xs text-slate-500 dark:text-slate-400">
              اختر قضية من القائمة أو أنشئ قضية جديدة لإدارة الجلسات والمستندات.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    قضية رقم {selectedCase.caseNumber} · {selectedCase.caseType} · مسجلة في{' '}
                    {selectedCase.registrationDate}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedCase.title}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    الموكل: {selectedCase.clientName} · المحكمة: {selectedCase.court}{' '}
                    {selectedCase.circuit ? `(${selectedCase.circuit})` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {perms.canManageCases && (
                    <select
                      value={selectedCase.status}
                      onChange={async (e) => {
                        await updateCaseStatus(
                          firmId,
                          selectedCase.id,
                          e.target.value as CaseStatus,
                          currentMember.uid,
                          currentMember.displayName
                        );
                        await onRefresh();
                        await refreshBundle(selectedCase.id);
                      }}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  )}
                  {perms.canCreateDrafts && (
                    <button
                      type="button"
                      onClick={() => onSendToDraftEditor(selectedCase)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 whitespace-nowrap"
                    >
                      صياغة مذكرة للقضية
                    </button>
                  )}
                  {perms.canManageCases && (
                    <button
                      type="button"
                      onClick={() => openEditCaseForm(selectedCase)}
                      className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      تعديل
                    </button>
                  )}
                </div>
              </div>

              {/* Sub-navigation Tabs */}
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
                {[
                  { id: 'overview', label: 'الوقائع والأطراف' },
                  { id: 'hearings', label: `الجلسات (${hearings.length})` },
                  { id: 'tasks', label: `المهام (${tasks.length})` },
                  { id: 'deadlines', label: 'حاسبة المدد' },
                  { id: 'documents', label: `المستندات (${documents.length})` },
                  { id: 'timeline', label: 'السجل الزمني' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id as typeof activeTab)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Overview Tab */}
              {activeTab === 'overview' && (
                <div className="space-y-4 text-xs">
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">المحامي المسؤول</h3>
                    <p className="text-slate-700 dark:text-slate-300">{selectedCase.leadLawyerName}</p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">أطراف القضية</h3>
                    <p className="text-slate-700 dark:text-slate-300">
                      {selectedCase.parties && selectedCase.parties.length > 0
                        ? selectedCase.parties.join(' · ')
                        : 'لم تُدرج أطراف إضافية.'}
                    </p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">ملخص الوقائع</h3>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap bg-slate-50 dark:bg-slate-950 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                      {selectedCase.factsSummary || 'لم يُكتب ملخص للوقائع بعد.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Hearings Tab */}
              {activeTab === 'hearings' && (
                <div className="space-y-4">
                  {perms.canManageHearingsAndTasks && (
                    <form
                      onSubmit={handleAddHearing}
                      className="grid grid-cols-1 md:grid-cols-4 gap-2 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <input
                        type="date"
                        required
                        value={hearingDate}
                        onChange={(e) => setHearingDate(e.target.value)}
                        className="px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={hearingNotes}
                        onChange={(e) => setHearingNotes(e.target.value)}
                        placeholder="ملخص ما سيجري في الجلسة"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                      />
                      <input
                        type="text"
                        value={hearingNextAction}
                        onChange={(e) => setHearingNextAction(e.target.value)}
                        placeholder="الإجراء المطلوب"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center justify-center gap-1"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>إضافة جلسة</span>
                      </button>
                    </form>
                  )}
                  <div className="space-y-2">
                    {hearings.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد جلسات مجدولة.</p>
                    ) : (
                      hearings.map((h) => (
                        <div
                          key={h.id}
                          className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-slate-900 dark:text-slate-100">
                            <span className="font-mono-num">تاريخ الجلسة: {h.hearingDate}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-slate-500 dark:text-slate-400">{h.court}</span>
                              {perms.canManageHearingsAndTasks && (
                                <select
                                  value={h.status}
                                  onChange={async (e) => {
                                    await updateCaseHearingStatus(
                                      firmId,
                                      selectedCase.id,
                                      h.id,
                                      e.target.value as CaseHearing['status']
                                    );
                                    await refreshBundle(selectedCase.id);
                                  }}
                                  className="px-2 py-0.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                >
                                  <option value="scheduled">مجدولة</option>
                                  <option value="completed">منعقدة</option>
                                  <option value="postponed">مؤجلة</option>
                                </select>
                              )}
                            </div>
                          </div>
                          {h.notes && <p className="text-slate-600 dark:text-slate-300">{h.notes}</p>}
                          {h.nextAction && (
                            <p className="text-amber-800 dark:text-amber-400">الإجراء القادم: {h.nextAction}</p>
                          )}
                          {getGoogleCalendarAccessToken() && (
                            <button
                              type="button"
                              onClick={async () => {
                                const token = getGoogleCalendarAccessToken();
                                if (!token) return;
                                try {
                                  await createGoogleCalendarEvent(token, {
                                    summary: `جلسة محكمة: ${selectedCase.title} (${selectedCase.caseNumber})`,
                                    description: [h.notes || '', h.nextAction ? `الإجراء: ${h.nextAction}` : '']
                                      .filter(Boolean)
                                      .join('\n'),
                                    location: `${h.court || selectedCase.court}`,
                                    date: h.hearingDate,
                                    startTime: '09:00',
                                    endTime: '10:30',
                                    reminderMinutes: 1440,
                                  });
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'تعذر الترحيل إلى Google Calendar.');
                                }
                              }}
                              className="text-emerald-800 dark:text-emerald-400 font-medium hover:underline"
                            >
                              ترحيل الجلسة إلى Google Calendar
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Tasks Tab */}
              {activeTab === 'tasks' && (
                <div className="space-y-4">
                  {perms.canManageHearingsAndTasks && (
                    <form
                      onSubmit={handleAddTask}
                      className="grid grid-cols-1 md:grid-cols-4 gap-2 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <input
                        type="text"
                        required
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="عنوان المهمة أو الإجراء..."
                        className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 md:col-span-2"
                      />
                      <div className="flex gap-2">
                        <input
                          type="date"
                          value={taskDueDate}
                          onChange={(e) => setTaskDueDate(e.target.value)}
                          className="flex-1 px-2 py-1.5 text-xs font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                        <select
                          value={taskPriority}
                          onChange={(e) => setTaskPriority(e.target.value as CaseTask['priority'])}
                          className="px-2 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        >
                          <option value="low">منخفضة</option>
                          <option value="medium">متوسطة</option>
                          <option value="high">عالية</option>
                          <option value="urgent">عاجلة</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center justify-center gap-1"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        <span>إضافة مهمة</span>
                      </button>
                    </form>
                  )}
                  <div className="space-y-2">
                    {tasks.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد مهام مسجلة.</p>
                    ) : (
                      tasks.map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-800 rounded-lg text-xs"
                        >
                          <div className="space-y-0.5">
                            <p
                              className={`font-medium ${
                                t.status === 'completed'
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {t.title}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400">
                              {t.dueDate ? `الاستحقاق: ${t.dueDate} · ` : ''}
                              الأولوية: {t.priority}
                            </p>
                          </div>
                          {perms.canManageHearingsAndTasks && (
                            <button
                              type="button"
                              onClick={async () => {
                                await toggleCaseTaskStatus(
                                  firmId,
                                  selectedCase.id,
                                  t.id,
                                  t.status === 'completed' ? 'pending' : 'completed'
                                );
                                await refreshBundle(selectedCase.id);
                              }}
                              className="px-3 py-1 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              {t.status === 'completed' ? 'إعادة فتح' : 'إنجاز'}
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Yemeni Procedural Deadlines Calculator Tab */}
              {activeTab === 'deadlines' && (
                <div className="space-y-4 text-xs">
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-3">
                    <h3 className="font-bold text-slate-900 dark:text-slate-100">
                      حاسبة المواعيد والمدد الإجرائية في القانون اليمني
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">الإجراء / المدة القانونية</label>
                        <select
                          value={deadlineRuleId}
                          onChange={(e) => setDeadlineRuleId(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        >
                          {YEMENI_DEADLINE_RULES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title} ({r.days} يوماً — {r.legalBasis})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                          تاريخ بدء الميعاد (النطق / التبليغ)
                        </label>
                        <input
                          type="date"
                          value={deadlineStartDate}
                          onChange={(e) => setDeadlineStartDate(e.target.value)}
                          className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    {deadlineCalc && (
                      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            آخر موعد نظامي:{' '}
                            <span className="font-mono-num text-amber-800 dark:text-amber-400">{deadlineCalc.dueDate}</span>
                          </span>
                          <span
                            className={`font-mono-num font-semibold ${
                              deadlineCalc.urgency === 'expired'
                                ? 'text-red-700 dark:text-red-400'
                                : deadlineCalc.urgency === 'urgent'
                                ? 'text-amber-800 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {deadlineCalc.remainingDays < 0
                              ? `منتهي منذ ${Math.abs(deadlineCalc.remainingDays)} يوماً`
                              : `متبقي ${deadlineCalc.remainingDays} يوماً`}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">
                          الأساس القانوني: {deadlineCalc.rule.legalBasis} — {deadlineCalc.rule.lawTitle}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">{deadlineCalc.rule.notes}</p>
                        {perms.canManageHearingsAndTasks && (
                          <button
                            type="button"
                            onClick={async () => {
                              await addCaseTask(
                                firmId,
                                selectedCase.id,
                                {
                                  title: `ميعاد: ${deadlineCalc.rule.title} (${deadlineCalc.rule.legalBasis})`,
                                  assigneeName: selectedCase.leadLawyerName,
                                  dueDate: deadlineCalc.dueDate,
                                  priority:
                                    deadlineCalc.urgency === 'urgent' ||
                                    deadlineCalc.urgency === 'expired'
                                      ? 'urgent'
                                      : 'high',
                                  status: 'pending',
                                  createdByUid: currentMember.uid,
                                },
                                currentMember.displayName
                              );
                              await saveAppointment(
                                firmId,
                                {
                                  title: `ميعاد: ${deadlineCalc.rule.title}`,
                                  appointmentType: 'deadline',
                                  date: deadlineCalc.dueDate,
                                  startTime: '08:30',
                                  endTime: '09:30',
                                  legalBasis: `${deadlineCalc.rule.legalBasis} — ${deadlineCalc.rule.lawTitle}`,
                                  notes: deadlineCalc.rule.notes,
                                  caseId: selectedCase.id,
                                  caseNumber: selectedCase.caseNumber,
                                  caseTitle: selectedCase.title,
                                  clientId: selectedCase.clientId,
                                  clientName: selectedCase.clientName,
                                  assignedToUid: selectedCase.leadLawyerUid,
                                  assignedToName: selectedCase.leadLawyerName,
                                  isPersonal: false,
                                  reminderMinutes: 1440,
                                  status: 'scheduled',
                                  createdByUid: currentMember.uid,
                                },
                                currentMember.email
                              );
                              await refreshBundle(selectedCase.id);
                              await onRefresh();
                              setActiveTab('tasks');
                            }}
                            className="mt-2 px-4 py-2 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600"
                          >
                            إضافة هذا الموعد كمهمة متابعة وفي المفكرة القانونية
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Documents & OCR Tab */}
              {activeTab === 'documents' && (
                <div className="space-y-4">
                  {perms.canManageHearingsAndTasks && (
                    <form
                      onSubmit={handleSaveDocument}
                      className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-3"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <input
                          type="text"
                          required
                          value={docTitle}
                          onChange={(e) => setDocTitle(e.target.value)}
                          placeholder="عنوان المستند *"
                          className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                        />
                        <input
                          type="text"
                          value={docCategory}
                          onChange={(e) => setDocCategory(e.target.value)}
                          placeholder="التصنيف (عقد، حكم، وكالة...)"
                          className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                        />
                        <label className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-center gap-2">
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {ocrBusy
                              ? 'جارٍ استخراج النص (OCR)...'
                              : docFileName || 'رفع صورة / PDF / نص (OCR)'}
                          </span>
                          <input
                            type="file"
                            accept="image/*,.pdf,.txt"
                            onChange={handleFileUploadWithOcr}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <textarea
                        rows={3}
                        value={docExtractedText}
                        onChange={(e) => setDocExtractedText(e.target.value)}
                        placeholder="النص المستخرج عبر OCR Agent أو نص المستند المرفق..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                      />
                      <button
                        type="submit"
                        disabled={ocrBusy}
                        className="px-4 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>حفظ المستند في ملف القضية</span>
                      </button>
                    </form>
                  )}
                  <div className="space-y-2">
                    {documents.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد مستندات مرفقة بعد.</p>
                    ) : (
                      documents.map((d) => (
                        <div
                          key={d.id}
                          className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{d.title}</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {d.category} · {d.fileName}
                            </span>
                          </div>
                          {d.extractedText && (
                            <p className="text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2 rounded border border-slate-100 dark:border-slate-800 whitespace-pre-wrap max-h-32 overflow-y-auto">
                              {d.extractedText}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Timeline Tab */}
              {activeTab === 'timeline' && (
                <div className="space-y-3">
                  {timeline.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد أحداث زمنية مسجلة.</p>
                  ) : (
                    timeline.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 text-xs"
                      >
                        <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500 mt-0.5 shrink-0" />
                        <div className="space-y-0.5">
                          <p className="text-slate-900 dark:text-slate-100 font-medium">{ev.summary}</p>
                          <p className="text-slate-500 dark:text-slate-400">بواسطة: {ev.actorName}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
