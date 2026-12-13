import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Calendar,
  CheckSquare,
  FileText,
  Clock,
  Sparkles,
  Printer,
  Download,
  Copy,
  Check,
  UserCheck,
  Scale,
  ClipboardList,
  Users,
  Edit3,
  X,
  Briefcase,
  RefreshCw,
  FolderKanban,
  FileBadge,
  Upload,
  Paperclip,
  Image as ImageIcon,
  Loader2,
  Eye,
} from 'lucide-react';
import { auth, getGoogleCalendarAccessToken } from '../lib/firebase.ts';
import { extractCaseDocumentInBrowser } from '../lib/clientDocumentTools.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import { createGoogleCalendarEvent } from '../services/googleCalendarService.ts';
import { CaseDocumentsPanel } from './CaseDocumentsPanel.tsx';
import { EvidenceBundleModal } from './EvidenceBundleModal.tsx';
import { checkClientPoaAuthorities, getPoaValidity } from '../lib/poaUtils.ts';
import {
  ATTACHMENT_TYPE_LABELS_AR,
  detectAttachmentType,
  formatFileSizeAr,
  readFileAsBase64,
} from '../lib/caseAttachments.ts';
import { CASE_DOCUMENT_CATEGORIES } from '../lib/caseDocuments.ts';
import {
  addCaseDocument,
  addCaseHearing,
  addCaseTask,
  loadCaseBundle,
  makeId,
  saveAppointment,
  saveCase,
  toggleCaseTaskStatus,
  updateCaseHearing,
  updateCaseHearingStatus,
  updateCaseStatus,
  updateCaseTask,
  updateCaseTracking,
} from '../services/firmService.ts';
import {
  YEMENI_DEADLINE_RULES,
  calculateYemeniDeadline,
} from '../lib/yemeniDeadlines.ts';
import {
  assessCaseHealth,
  type CaseHealthAssessment,
  type CaseHealthLevel,
} from '../lib/caseAnalytics.ts';
import {
  buildCaseTimelineEntries,
  summarizeCaseTimelineCounts,
  type CaseTimelineCategory,
  type UnifiedCaseTimelineEntry,
} from '../lib/caseTimeline.ts';
import {
  buildCaseDossierDocxContent,
  buildCaseDossierPrintHtml,
  buildHearingReminderMessage,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  CASE_FOLLOWUP_MODE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  ROLE_PERMISSIONS,
  type CaseDocument,
  type CaseDocumentAttachmentType,
  type CaseFollowUpMode,
  type CaseHearing,
  type CaseStatus,
  type CaseTask,
  type ClientRecord,
  type Firm,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
  type PowerOfAttorney,
  type TimelineEvent,
} from '../types/legal.ts';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';

interface CasesViewProps {
  firm?: Firm;
  firmId: string;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  members: FirmMember[];
  poas?: PowerOfAttorney[];
  caseSchedules?: FirmCaseScheduleBundle;
  appointments?: LegalAppointment[];
  initialSelectedCaseId?: string | null;
  initialHealthFilter?: 'all' | CaseHealthLevel;
  onRefresh: () => Promise<void>;
  onSendToDraftEditor: (
    c: LegalCase,
    bundle?: { hearings: CaseHearing[]; documents: CaseDocument[] }
  ) => void;
}

const HEALTH_STYLE: Record<
  CaseHealthLevel,
  {
    dot: string;
    badge: string;
    text: string;
  }
> = {
  green: {
    dot: 'bg-emerald-500 ring-emerald-500/20',
    badge:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
    text: 'text-emerald-700 dark:text-emerald-400',
  },
  yellow: {
    dot: 'bg-amber-400 ring-amber-400/25',
    badge:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
    text: 'text-amber-700 dark:text-amber-400',
  },
  red: {
    dot: 'bg-red-500 ring-red-500/25',
    badge:
      'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800/70',
    text: 'text-red-700 dark:text-red-400',
  },
};

export const CasesView: React.FC<CasesViewProps> = ({
  firm,
  firmId,
  currentMember,
  clients,
  cases,
  members,
  poas = [],
  caseSchedules = { hearings: [], tasks: [] },
  appointments = [],
  initialSelectedCaseId,
  initialHealthFilter,
  onRefresh,
  onSendToDraftEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CaseStatus | 'all'>('all');
  const [healthFilter, setHealthFilter] = useState<CaseHealthLevel | 'all'>(
    initialHealthFilter || 'all'
  );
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
  const [judgeName, setJudgeName] = useState('');
  const [partiesText, setPartiesText] = useState('');
  const [clientId, setClientId] = useState('');
  const [leadLawyerUid, setLeadLawyerUid] = useState(currentMember.uid);
  const [followUpMode, setFollowUpMode] = useState<CaseFollowUpMode>('lawyer');
  const [followUpByUid, setFollowUpByUid] = useState(currentMember.uid);
  const [followUpByName, setFollowUpByName] = useState(currentMember.displayName);
  const [requiredLawyerAction, setRequiredLawyerAction] = useState('');
  const [nextHearingDate, setNextHearingDate] = useState('');
  const [formStatus, setFormStatus] = useState<CaseStatus>('active');
  const [registrationDate, setRegistrationDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [factsSummary, setFactsSummary] = useState('');
  const [followUpFilter, setFollowUpFilter] = useState<'all' | CaseFollowUpMode>('all');
  const [tagsText, setTagsText] = useState('');
  const [tagFilter, setTagFilter] = useState<string | 'all'>('all');
  const [stagedCaseAttachments, setStagedCaseAttachments] = useState<
    Array<{
      id: string;
      file: File;
      title: string;
      category: string;
      attachmentType: CaseDocumentAttachmentType;
      sizeBytes: number;
    }>
  >([]);
  const [overviewAttachBusy, setOverviewAttachBusy] = useState(false);
  const [overviewAttachNotice, setOverviewAttachNotice] = useState('');

  // Inline quick-edit tracking state inside Case Overview
  const [editingTracking, setEditingTracking] = useState(false);
  const [quickFollowUpMode, setQuickFollowUpMode] = useState<CaseFollowUpMode>('lawyer');
  const [quickFollowUpByUid, setQuickFollowUpByUid] = useState('');
  const [quickFollowUpByName, setQuickFollowUpByName] = useState('');
  const [quickJudgeName, setQuickJudgeName] = useState('');
  const [quickRequiredAction, setQuickRequiredAction] = useState('');
  const [quickNextHearingDate, setQuickNextHearingDate] = useState('');
  const [quickPartiesText, setQuickPartiesText] = useState('');
  const [quickStatus, setQuickStatus] = useState<CaseStatus>('active');
  const [savingTracking, setSavingTracking] = useState(false);

  // Sub-collections state
  const [hearings, setHearings] = useState<CaseHearing[]>([]);
  const [tasks, setTasks] = useState<CaseTask[]>([]);
  const [documents, setDocuments] = useState<CaseDocument[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [timelineCategoryFilter, setTimelineCategoryFilter] = useState<'all' | CaseTimelineCategory>('all');
  const [timelineSearch, setTimelineSearch] = useState('');

  // Sub-item inputs
  const [hearingDate, setHearingDate] = useState('');
  const [hearingNotes, setHearingNotes] = useState('');
  const [hearingNextAction, setHearingNextAction] = useState('');
  const [syncCaseOnHearingAdd, setSyncCaseOnHearingAdd] = useState(true);
  const [hearingSyncCaseStatus, setHearingSyncCaseStatus] = useState<CaseStatus>('pleading');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssigneeName, setTaskAssigneeName] = useState(currentMember.displayName);
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskPriority, setTaskPriority] = useState<CaseTask['priority']>('medium');

  // Inline edit state for case movements (hearings, tasks)
  const [editingHearingId, setEditingHearingId] = useState<string | null>(null);
  const [editHearingDate, setEditHearingDate] = useState('');
  const [editHearingCourt, setEditHearingCourt] = useState('');
  const [editHearingCircuit, setEditHearingCircuit] = useState('');
  const [editHearingNotes, setEditHearingNotes] = useState('');
  const [editHearingNextAction, setEditHearingNextAction] = useState('');
  const [editHearingStatus, setEditHearingStatus] = useState<CaseHearing['status']>('scheduled');
  const [syncCaseOnHearingEdit, setSyncCaseOnHearingEdit] = useState(false);
  const [editHearingCaseStatus, setEditHearingCaseStatus] = useState<CaseStatus>('active');
  const [savingHearing, setSavingHearing] = useState(false);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskAssigneeName, setEditTaskAssigneeName] = useState('');
  const [editTaskDueDate, setEditTaskDueDate] = useState('');
  const [editTaskPriority, setEditTaskPriority] = useState<CaseTask['priority']>('medium');
  const [editTaskStatus, setEditTaskStatus] = useState<CaseTask['status']>('pending');
  const [savingTask, setSavingTask] = useState(false);

  // Deadlines calculator state
  const [deadlineRuleId, setDeadlineRuleId] = useState(YEMENI_DEADLINE_RULES[0].id);
  const [deadlineStartDate, setDeadlineStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );

  const [busy, setBusy] = useState(false);
  const [copiedHearingId, setCopiedHearingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [evidenceBundleOpen, setEvidenceBundleOpen] = useState(false);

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

  useEffect(() => {
    if (initialHealthFilter) {
      setHealthFilter(initialHealthFilter);
    }
  }, [initialHealthFilter]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) || null,
    [cases, selectedCaseId]
  );

  const selectedCasePoaCheck = useMemo(() => {
    if (!selectedCase) return null;
    return checkClientPoaAuthorities({
      poas,
      clientId: selectedCase.clientId,
      caseId: selectedCase.id,
      requiredAuthorities: ['litigation'],
    });
  }, [poas, selectedCase]);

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

  const caseHealthMap = useMemo(() => {
    const map = new Map<string, CaseHealthAssessment>();
    const combinedHearings = selectedCaseId
      ? [
          ...caseSchedules.hearings.filter((h) => h.caseId !== selectedCaseId),
          ...hearings,
        ]
      : caseSchedules.hearings;
    const combinedTasks = selectedCaseId
      ? [
          ...caseSchedules.tasks.filter((t) => t.caseId !== selectedCaseId),
          ...tasks,
        ]
      : caseSchedules.tasks;

    for (const c of cases) {
      map.set(
        c.id,
        assessCaseHealth({
          legalCase: c,
          hearings: combinedHearings,
          tasks: combinedTasks,
          appointments,
        })
      );
    }
    return map;
  }, [cases, caseSchedules.hearings, caseSchedules.tasks, hearings, tasks, appointments, selectedCaseId]);

  const healthCounts = useMemo(() => {
    let green = 0;
    let yellow = 0;
    let red = 0;
    for (const assessment of caseHealthMap.values()) {
      if (assessment.level === 'red') red += 1;
      else if (assessment.level === 'yellow') yellow += 1;
      else green += 1;
    }
    return { green, yellow, red };
  }, [caseHealthMap]);

  const allFirmTags = useMemo(() => {
    const set = new Set<string>();
    for (const c of cases) {
      if (c.tags) {
        for (const t of c.tags) {
          if (t.trim()) set.add(t.trim());
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (followUpFilter !== 'all') {
        const mode = c.followUpMode || 'lawyer';
        if (mode !== followUpFilter) return false;
      }
      if (tagFilter !== 'all') {
        if (!c.tags || !c.tags.includes(tagFilter)) return false;
      }
      if (healthFilter !== 'all') {
        const health = caseHealthMap.get(c.id);
        if (!health || health.level !== healthFilter) return false;
      }
      if (!q) return true;
      return (
        c.caseNumber.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.clientName.toLowerCase().includes(q) ||
        c.court.toLowerCase().includes(q) ||
        (c.judgeName || '').toLowerCase().includes(q) ||
        (c.followUpByName || '').toLowerCase().includes(q) ||
        (c.requiredLawyerAction || '').toLowerCase().includes(q) ||
        (c.parties || []).some((p) => p.toLowerCase().includes(q)) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [cases, searchQuery, statusFilter, followUpFilter, tagFilter, healthFilter, caseHealthMap]);

  const selectedCaseHealth = selectedCase ? caseHealthMap.get(selectedCase.id) || null : null;

  const unifiedTimeline = useMemo<UnifiedCaseTimelineEntry[]>(() => {
    if (!selectedCase) return [];
    return buildCaseTimelineEntries({
      legalCase: selectedCase,
      timeline,
      hearings,
      tasks,
      documents,
      appointments,
    });
  }, [selectedCase, timeline, hearings, tasks, documents, appointments]);

  const timelineCounts = useMemo(
    () => summarizeCaseTimelineCounts(unifiedTimeline),
    [unifiedTimeline]
  );

  const filteredTimelineEntries = useMemo(() => {
    const q = timelineSearch.trim().toLowerCase();
    return unifiedTimeline.filter((entry) => {
      if (timelineCategoryFilter !== 'all' && entry.category !== timelineCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        (entry.detail || '').toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q) ||
        entry.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [unifiedTimeline, timelineCategoryFilter, timelineSearch]);

  const overviewTimelinePreview = useMemo(() => {
    return unifiedTimeline
      .filter((entry) =>
        timelineCategoryFilter === 'all' ? true : entry.category === timelineCategoryFilter
      )
      .slice(0, 6);
  }, [unifiedTimeline, timelineCategoryFilter]);

  useEffect(() => {
    setEditingTracking(false);
    setEditingHearingId(null);
    setEditingTaskId(null);
    setTimelineCategoryFilter('all');
    setTimelineSearch('');
    setOverviewAttachNotice('');
    if (selectedCase) {
      setHearingSyncCaseStatus(selectedCase.status);
      setTaskAssigneeName(selectedCase.followUpByName || selectedCase.leadLawyerName);
    }
  }, [selectedCaseId, selectedCase?.status]);

  const parsedFormParties = useMemo(
    () =>
      partiesText
        .split(/[،,\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10),
    [partiesText]
  );

  const openQuickTrackingEditor = (c: LegalCase) => {
    setQuickFollowUpMode(c.followUpMode || 'lawyer');
    setQuickFollowUpByUid(c.followUpByUid || c.leadLawyerUid);
    setQuickFollowUpByName(c.followUpByName || c.leadLawyerName);
    setQuickJudgeName(c.judgeName || '');
    setQuickRequiredAction(c.requiredLawyerAction || '');
    setQuickNextHearingDate(c.nextHearingDate || '');
    setQuickPartiesText((c.parties || []).join('، '));
    setQuickStatus(c.status);
    setEditingTracking(true);
  };

  const handleSaveQuickTracking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSavingTracking(true);
    setError('');
    try {
      const parsedParties = quickPartiesText
        .split(/[،,\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);
      await updateCaseTracking(
        firmId,
        selectedCase.id,
        {
          followUpMode: quickFollowUpMode,
          followUpByUid: quickFollowUpByUid,
          followUpByName: quickFollowUpByName.trim() || selectedCase.leadLawyerName,
          judgeName: quickJudgeName.trim(),
          requiredLawyerAction: quickRequiredAction.trim(),
          nextHearingDate: quickNextHearingDate.trim(),
          parties: parsedParties,
          status: quickStatus,
        },
        currentMember.uid,
        currentMember.displayName,
        selectedCase.status
      );
      setEditingTracking(false);
      await onRefresh();
      await refreshBundle(selectedCase.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تحديثات متابعة القضية.');
    } finally {
      setSavingTracking(false);
    }
  };

  const openNewCaseForm = () => {
    setEditingCase(null);
    setCaseNumber(`${new Date().getFullYear()}/${cases.length + 1}`);
    setTitle('');
    setCaseType('مدني');
    setCourt('محكمة غرب الأمانة الابتدائية');
    setCircuit('الدائرة المدنية الأولى');
    setJudgeName('');
    setPartiesText('');
    setClientId(clients.find((c) => c.status === 'active')?.id || '');
    setLeadLawyerUid(currentMember.uid);
    setFollowUpMode('lawyer');
    setFollowUpByUid(currentMember.uid);
    setFollowUpByName(currentMember.displayName);
    setRequiredLawyerAction('');
    setNextHearingDate('');
    setFormStatus('active');
    setRegistrationDate(new Date().toISOString().slice(0, 10));
    setFactsSummary('');
    setTagsText('');
    setStagedCaseAttachments([]);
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
    setJudgeName(c.judgeName || '');
    setPartiesText((c.parties || []).join('، '));
    setTagsText((c.tags || []).join('، '));
    setClientId(c.clientId);
    setLeadLawyerUid(c.leadLawyerUid);
    setFollowUpMode(c.followUpMode || 'lawyer');
    setFollowUpByUid(c.followUpByUid || c.leadLawyerUid);
    setFollowUpByName(c.followUpByName || c.leadLawyerName);
    setRequiredLawyerAction(c.requiredLawyerAction || '');
    setNextHearingDate(c.nextHearingDate || '');
    setFormStatus(c.status);
    setRegistrationDate(c.registrationDate);
    setFactsSummary(c.factsSummary || '');
    setStagedCaseAttachments([]);
    setError('');
    setShowCreateForm(true);
  };

  const uploadCaseAttachmentsBatch = async (
    targetCaseId: string,
    targetCaseType: string,
    targetCourt: string,
    items: Array<{
      file: File;
      title: string;
      category: string;
      attachmentType: CaseDocumentAttachmentType;
    }>
  ): Promise<number> => {
    let savedCount = 0;
    const token = await auth.currentUser?.getIdToken().catch(() => undefined);

    for (const item of items.slice(0, 10)) {
      const prepared = await readFileAsBase64(item.file);
      let extractedText = '';
      let finalCategory = item.category || CASE_DOCUMENT_CATEGORIES[9];
      let finalTitle = item.title.trim() || item.file.name;

      try {
        const data = token
          ? await postApiJson<{
              extractedText?: string;
              classification?: { category?: string; suggestedTitle?: string };
            }>(
              '/api/cases/extract-document',
              {
                fileBase64: prepared.base64,
                fileMimeType: prepared.mimeType,
                fileName: item.file.name,
                autoClassify: true,
                caseType: targetCaseType,
                court: targetCourt,
              },
              token
            )
          : await extractCaseDocumentInBrowser({
              fileBase64: prepared.base64,
              fileMimeType: prepared.mimeType,
              fileName: item.file.name,
              autoClassify: true,
            });

        extractedText = String(data.extractedText || '').trim();
        if (
          data.classification?.category &&
          finalCategory === CASE_DOCUMENT_CATEGORIES[9]
        ) {
          finalCategory = data.classification.category;
        }
        if (
          data.classification?.suggestedTitle &&
          finalTitle === item.file.name.replace(/\.[^.]+$/, '')
        ) {
          finalTitle = data.classification.suggestedTitle;
        }
      } catch (err) {
        if (err instanceof SparkStaticBackendUnavailableError) {
          const localRes = await extractCaseDocumentInBrowser({
            fileBase64: prepared.base64,
            fileMimeType: prepared.mimeType,
            fileName: item.file.name,
            autoClassify: true,
          }).catch(() => null);
          if (localRes) {
            extractedText = localRes.extractedText.trim();
            if (
              localRes.classification?.category &&
              finalCategory === CASE_DOCUMENT_CATEGORIES[9]
            ) {
              finalCategory = localRes.classification.category;
            }
          }
        }
      }

      await addCaseDocument(firmId, targetCaseId, {
        title: finalTitle,
        category: finalCategory,
        fileName: item.file.name,
        mimeType: prepared.mimeType,
        extractedText,
        attachmentType: item.attachmentType,
        fileSizeBytes: prepared.sizeBytes,
        fileBase64: prepared.base64,
        uploadedByUid: currentMember.uid,
        uploadedByName: currentMember.displayName,
      });
      savedCount += 1;
    }

    return savedCount;
  };

  const handleStageCaseFormAttachments = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added = Array.from(fileList)
      .slice(0, 10 - stagedCaseAttachments.length)
      .map((file) => ({
        id: makeId('att'),
        file,
        title: file.name.replace(/\.[^.]+$/, '') || file.name,
        category: CASE_DOCUMENT_CATEGORIES[9],
        attachmentType: detectAttachmentType(file.name, file.type),
        sizeBytes: file.size,
      }));
    setStagedCaseAttachments((prev) => [...prev, ...added].slice(0, 10));
  };

  const handleQuickOverviewAttachmentsUpload = async (fileList: FileList | null) => {
    if (!selectedCase || !fileList || fileList.length === 0) return;
    setError('');
    setOverviewAttachNotice('');
    setOverviewAttachBusy(true);
    try {
      const items = Array.from(fileList)
        .slice(0, 10)
        .map((file) => ({
          file,
          title: file.name.replace(/\.[^.]+$/, '') || file.name,
          category: CASE_DOCUMENT_CATEGORIES[9],
          attachmentType: detectAttachmentType(file.name, file.type),
        }));
      const count = await uploadCaseAttachmentsBatch(
        selectedCase.id,
        selectedCase.caseType,
        selectedCase.court,
        items
      );
      setOverviewAttachNotice(`تم إرفاق وحفظ ${count} ملفات مرفقة في القضية بنجاح.`);
      await refreshBundle(selectedCase.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرفاق الملفات إلى القضية.');
    } finally {
      setOverviewAttachBusy(false);
    }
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
    const tags = tagsText
      .split(/[،,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const resolvedFollowUpName =
      followUpMode === 'lawyer'
        ? (followUpByName.trim() || lawyerObj.displayName)
        : (followUpByName.trim() || 'متدرب بالمكتب');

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
          judgeName: judgeName.trim(),
          parties,
          tags,
          clientId: clientObj.id,
          clientName: clientObj.fullName,
          leadLawyerUid: lawyerObj.uid,
          leadLawyerName: lawyerObj.displayName,
          followUpMode,
          followUpByUid: followUpByUid.trim(),
          followUpByName: resolvedFollowUpName,
          requiredLawyerAction: requiredLawyerAction.trim(),
          nextHearingDate: nextHearingDate.trim(),
          registrationDate,
          status: formStatus,
          factsSummary: factsSummary.trim(),
          createdByUid: editingCase?.createdByUid || currentMember.uid,
        },
        currentMember.displayName,
        currentMember.email,
        editingCase?.status
      );

      if (stagedCaseAttachments.length > 0) {
        await uploadCaseAttachmentsBatch(
          saved.id,
          saved.caseType,
          saved.court,
          stagedCaseAttachments
        );
      }

      setStagedCaseAttachments([]);
      setShowCreateForm(false);
      await onRefresh();
      setSelectedCaseId(saved.id);
      await refreshBundle(saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ ملف القضية.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddHearing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !hearingDate) return;
    setError('');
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
        currentMember.email,
        {
          actorUid: currentMember.uid,
          actorName: currentMember.displayName,
          skipCaseTimeline: true,
        }
      );
      if (syncCaseOnHearingAdd && perms.canManageCases && selectedCase.status !== 'archived') {
        await updateCaseTracking(
          firmId,
          selectedCase.id,
          {
            followUpMode: selectedCase.followUpMode || 'lawyer',
            followUpByUid: selectedCase.followUpByUid || selectedCase.leadLawyerUid,
            followUpByName: selectedCase.followUpByName || selectedCase.leadLawyerName,
            judgeName: selectedCase.judgeName || '',
            requiredLawyerAction:
              hearingNextAction.trim() || selectedCase.requiredLawyerAction || '',
            nextHearingDate: hearingDate,
            status: hearingSyncCaseStatus,
          },
          currentMember.uid,
          currentMember.displayName,
          selectedCase.status
        );
      }
      setHearingDate('');
      setHearingNotes('');
      setHearingNextAction('');
      await refreshBundle(selectedCase.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الجلسة.');
    }
  };

  const openEditHearing = (h: CaseHearing) => {
    setEditingHearingId(h.id);
    setEditHearingDate(h.hearingDate);
    setEditHearingCourt(h.court || selectedCase?.court || '');
    setEditHearingCircuit(h.circuit || selectedCase?.circuit || '');
    setEditHearingNotes(h.notes || '');
    setEditHearingNextAction(h.nextAction || '');
    setEditHearingStatus(h.status);
    setSyncCaseOnHearingEdit(false);
    setEditHearingCaseStatus(selectedCase?.status || 'active');
  };

  const handleSaveEditHearing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !editingHearingId || !editHearingDate) return;
    setSavingHearing(true);
    setError('');
    try {
      await updateCaseHearing(
        firmId,
        selectedCase.id,
        editingHearingId,
        {
          hearingDate: editHearingDate,
          court: editHearingCourt,
          circuit: editHearingCircuit,
          notes: editHearingNotes,
          nextAction: editHearingNextAction,
          status: editHearingStatus,
        },
        currentMember.uid,
        currentMember.displayName
      );
      if (syncCaseOnHearingEdit && perms.canManageCases && selectedCase.status !== 'archived') {
        await updateCaseTracking(
          firmId,
          selectedCase.id,
          {
            followUpMode: selectedCase.followUpMode || 'lawyer',
            followUpByUid: selectedCase.followUpByUid || selectedCase.leadLawyerUid,
            followUpByName: selectedCase.followUpByName || selectedCase.leadLawyerName,
            judgeName: selectedCase.judgeName || '',
            requiredLawyerAction:
              editHearingNextAction.trim() || selectedCase.requiredLawyerAction || '',
            nextHearingDate:
              editHearingStatus === 'scheduled'
                ? editHearingDate
                : selectedCase.nextHearingDate || '',
            status: editHearingCaseStatus,
          },
          currentMember.uid,
          currentMember.displayName,
          selectedCase.status
        );
      }
      setEditingHearingId(null);
      await refreshBundle(selectedCase.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل بيانات الجلسة.');
    } finally {
      setSavingHearing(false);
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
          assigneeName: taskAssigneeName.trim() || currentMember.displayName,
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
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة المهمة.');
    }
  };

  const openEditTask = (t: CaseTask) => {
    setEditingTaskId(t.id);
    setEditTaskTitle(t.title);
    setEditTaskAssigneeName(t.assigneeName || currentMember.displayName);
    setEditTaskDueDate(t.dueDate || '');
    setEditTaskPriority(t.priority);
    setEditTaskStatus(t.status);
  };

  const handleSaveEditTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !editingTaskId || !editTaskTitle.trim()) return;
    setSavingTask(true);
    setError('');
    try {
      await updateCaseTask(
        firmId,
        selectedCase.id,
        editingTaskId,
        {
          title: editTaskTitle,
          assigneeName: editTaskAssigneeName,
          dueDate: editTaskDueDate,
          priority: editTaskPriority,
          status: editTaskStatus,
        },
        currentMember.uid,
        currentMember.displayName
      );
      setEditingTaskId(null);
      await refreshBundle(selectedCase.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل المهمة.');
    } finally {
      setSavingTask(false);
    }
  };

  const exportableTimeline = useMemo<TimelineEvent[]>(
    () =>
      selectedCase
        ? unifiedTimeline.map((ev) => ({
            id: ev.id,
            caseId: selectedCase.id,
            eventType: ev.eventType,
            summary: `${ev.dateLabel !== '—' ? `[${ev.dateLabel}] ` : ''}${ev.summary}`,
            actorUid: '',
            actorName: ev.actorName,
          }))
        : timeline,
    [selectedCase, unifiedTimeline, timeline]
  );

  const handleExportCaseDossierPdf = () => {
    if (!selectedCase || !selectedCaseHealth) return;
    const letterhead = resolveFirmLetterhead(firm);
    const bodyHtml = buildCaseDossierPrintHtml({
      letterhead,
      legalCase: selectedCase,
      health: selectedCaseHealth,
      hearings,
      tasks,
      documents,
      timeline: exportableTimeline,
    });
    printOfficialHtmlDocument(bodyHtml, `ملف-القضية-${selectedCase.caseNumber}`);
  };

  const [wordPreviewModalOpen, setWordPreviewModalOpen] = useState(false);
  const [customDossierContent, setCustomDossierContent] = useState<{ caseId: string; content: string } | null>(null);

  const handleExportCaseDossierDocx = () => {
    if (!selectedCase || !selectedCaseHealth) return;
    setWordPreviewModalOpen(true);
  };

  const handleCopyHearingReminder = async (h: CaseHearing) => {
    if (!selectedCase || !navigator.clipboard) return;
    const msgText = buildHearingReminderMessage({
      firmName: firm?.name || resolveFirmLetterhead(firm).firmName,
      legalCase: selectedCase,
      nextHearing: h,
    });
    await navigator.clipboard.writeText(msgText);
    setCopiedHearingId(h.id);
    window.setTimeout(() => {
      setCopiedHearingId((prev) => (prev === h.id ? null : prev));
    }, 2500);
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
                  onChange={(e) => {
                    const uid = e.target.value;
                    setLeadLawyerUid(uid);
                    if (followUpMode === 'lawyer') {
                      const picked = members.find((m) => m.uid === uid);
                      if (picked) {
                        setFollowUpByUid(picked.uid);
                        setFollowUpByName(picked.displayName);
                      }
                    }
                  }}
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
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">حالة القضية *</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as CaseStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">القاضي الذي لديه القضية</label>
                <input
                  type="text"
                  value={judgeName}
                  onChange={(e) => setJudgeName(e.target.value)}
                  placeholder="مثال: القاضي / عبد الله ..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">موعد الجلسة</label>
                <input
                  type="date"
                  value={nextHearingDate}
                  onChange={(e) => setNextHearingDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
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
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  وسوم القضية (فواصل بينها مثل: مستعجل، استئناف، نقض)
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="مستعجل، استئناف، نقض، تجاري..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg mb-1.5"
                />
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">وسوم سريعة:</span>
                  {['مستعجل', 'استئناف', 'نقض', 'تجاري', 'تنفيذ', 'عقاري', 'عمالي'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        const current = tagsText
                          .split(/[،,\n]/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        if (!current.includes(preset)) {
                          setTagsText([...current, preset].join('، '));
                        }
                      }}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      +# {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Follow-up Assignee (Lawyer vs Trainee) & Required Lawyer Action */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                    تتم متابعة القضية من قبل
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFollowUpMode('lawyer');
                        const l = members.find((m) => m.uid === leadLawyerUid) || currentMember;
                        setFollowUpByUid(l.uid);
                        setFollowUpByName(l.displayName);
                      }}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                        followUpMode === 'lawyer'
                          ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-700'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      المحامي نفسه
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFollowUpMode('trainee');
                        const traineeMember = members.find((m) => m.role === 'paralegal');
                        if (traineeMember) {
                          setFollowUpByUid(traineeMember.uid);
                          setFollowUpByName(traineeMember.displayName);
                        } else {
                          setFollowUpByUid('');
                          if (followUpByName === currentMember.displayName) {
                            setFollowUpByName('');
                          }
                        }
                      }}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                        followUpMode === 'trainee'
                          ? 'bg-amber-700 text-white border-amber-700'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      أحد المتدربين لديه
                    </button>
                  </div>
                  {followUpMode === 'lawyer' ? (
                    <select
                      value={followUpByUid || leadLawyerUid}
                      onChange={(e) => {
                        const picked = members.find((m) => m.uid === e.target.value);
                        setFollowUpByUid(e.target.value);
                        if (picked) setFollowUpByName(picked.displayName);
                      }}
                      className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      {members.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.displayName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-1.5">
                      <select
                        value={followUpByUid}
                        onChange={(e) => {
                          const uid = e.target.value;
                          setFollowUpByUid(uid);
                          const picked = members.find((m) => m.uid === uid);
                          if (picked) setFollowUpByName(picked.displayName);
                        }}
                        className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">إدخال اسم المتدرب يدوياً...</option>
                        {members.map((m) => (
                          <option key={m.uid} value={m.uid}>
                            {m.displayName} ({m.role === 'paralegal' ? 'متدرب / مساعد' : m.role})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={followUpByName}
                        onChange={(e) => setFollowUpByName(e.target.value)}
                        placeholder="اسم المتدرب المكلف بالمتابعة..."
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    الإجراء المطلوب من المحامي
                  </label>
                  <textarea
                    rows={3}
                    value={requiredLawyerAction}
                    onChange={(e) => setRequiredLawyerAction(e.target.value)}
                    placeholder="مثال: إعداد مذكرة الرد على الدعوى، حضور جلسة المرافعة القادمة، تقديم أصل السند..."
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                أطراف القضية (افصل بين الأطراف بفاصلة أو سطر جديد)
              </label>
              <input
                type="text"
                value={partiesText}
                onChange={(e) => setPartiesText(e.target.value)}
                placeholder="المدعي: ...، المدعى عليه: ..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              {parsedFormParties.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {parsedFormParties.map((party, idx) => (
                    <span
                      key={`${party}-${idx}`}
                      className="px-2 py-0.5 text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded"
                    >
                      {party}
                    </span>
                  ))}
                </div>
              )}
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

            {/* Direct Case Attachments Upload inside Create/Edit Case Form */}
            <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                    <span>مرفقات القضية (Word / PDF / صور)</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    يمكنك إرفاق ملفات Word أو PDF أو صور المستندات مباشرة عند فتح ملف القضية ليتم حفظ نسخها الأصلية واستخراج نصوصها آلياً.
                  </p>
                </div>
                <label className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                  <span>اختيار مرفقات (Word · PDF · صور)</span>
                  <input
                    type="file"
                    multiple
                    accept=".docx,.doc,.zip,.pdf,image/*,.txt,.md"
                    onChange={(e) => {
                      handleStageCaseFormAttachments(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {stagedCaseAttachments.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 text-xs">
                  {stagedCaseAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="p-2.5 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                    >
                      <div className="md:col-span-5 flex items-center gap-2 min-w-0">
                        {att.attachmentType === 'image' ? (
                          <ImageIcon className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                        )}
                        <input
                          type="text"
                          value={att.title}
                          onChange={(e) =>
                            setStagedCaseAttachments((prev) =>
                              prev.map((x) =>
                                x.id === att.id ? { ...x, title: e.target.value } : x
                              )
                            )
                          }
                          className="w-full px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <select
                          value={att.category}
                          onChange={(e) =>
                            setStagedCaseAttachments((prev) =>
                              prev.map((x) =>
                                x.id === att.id ? { ...x, category: e.target.value } : x
                              )
                            )
                          }
                          className="w-full px-2 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        >
                          {CASE_DOCUMENT_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate font-mono-num">
                          {ATTACHMENT_TYPE_LABELS_AR[att.attachmentType]} · {formatFileSizeAr(att.sizeBytes)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setStagedCaseAttachments((prev) =>
                              prev.filter((x) => x.id !== att.id)
                            )
                          }
                          className="p-1 text-slate-400 hover:text-red-600"
                          title="إزالة المرفق"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setStagedCaseAttachments([]);
                  setShowCreateForm(false);
                }}
                className="px-4 py-2 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
              >
                {busy
                  ? stagedCaseAttachments.length > 0
                    ? 'جارٍ حفظ القضية والمرفقات...'
                    : 'جارٍ الحفظ...'
                  : stagedCaseAttachments.length > 0
                  ? `حفظ ملف القضية و(${stagedCaseAttachments.length}) مرفقات`
                  : 'حفظ ملف القضية'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Cases List */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">جميع الحالات</option>
                {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={followUpFilter}
                onChange={(e) => setFollowUpFilter(e.target.value as typeof followUpFilter)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">كل جهات المتابعة</option>
                <option value="lawyer">المحامي نفسه</option>
                <option value="trainee">متدرب</option>
              </select>
              <select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">جميع الوسوم (#)</option>
                {allFirmTags.map((tag) => (
                  <option key={tag} value={tag}>
                    #{tag}
                  </option>
                ))}
              </select>
            </div>

            {/* Case Health Filter Strip */}
            <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-medium">مؤشر صحة القضية:</span>
                <span>{cases.length} ملف</span>
              </div>
              <div className="grid grid-cols-4 gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setHealthFilter('all')}
                  className={`py-1 px-1.5 rounded border text-center transition-colors ${
                    healthFilter === 'all'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-700 dark:border-amber-700'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setHealthFilter('red')}
                  className={`py-1 px-1.5 rounded border flex items-center justify-center gap-1 transition-colors ${
                    healthFilter === 'red'
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300 border-red-200 dark:border-red-900/60 hover:bg-red-100/70'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                  <span className="font-mono-num">{healthCounts.red}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHealthFilter('yellow')}
                  className={`py-1 px-1.5 rounded border flex items-center justify-center gap-1 transition-colors ${
                    healthFilter === 'yellow'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/60 hover:bg-amber-100/70'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                  <span className="font-mono-num">{healthCounts.yellow}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHealthFilter('green')}
                  className={`py-1 px-1.5 rounded border flex items-center justify-center gap-1 transition-colors ${
                    healthFilter === 'green'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100/70'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="font-mono-num">{healthCounts.green}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
            {filteredCases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد قضايا مسجلة مطابقة للبحث.
              </div>
            ) : (
              filteredCases.map((c) => {
                const health = caseHealthMap.get(c.id);
                const hStyle = health ? HEALTH_STYLE[health.level] : HEALTH_STYLE.green;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCaseId(c.id)}
                    title={health ? health.reasons.join(' · ') : undefined}
                    className={`w-full text-right p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors space-y-1.5 ${
                      selectedCase?.id === c.id ? 'bg-amber-50/50 dark:bg-amber-950/30' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          aria-label={`مؤشر صحة القضية: ${health?.labelAr || 'سليم'}`}
                          className={`w-2.5 h-2.5 rounded-full ring-4 shrink-0 ${hStyle.dot}`}
                        />
                        <span className="font-mono-num truncate">{c.caseNumber}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {health && (
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${hStyle.badge}`}
                          >
                            {health.labelAr}
                          </span>
                        )}
                        <span>{CASE_STATUS_LABELS_AR[c.status]}</span>
                      </div>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {c.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                      {c.clientName} · {c.court}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 truncate max-w-full">
                        {c.followUpMode === 'trainee' ? 'متدرب: ' : 'المحامي: '}
                        {c.followUpByName || c.leadLawyerName}
                      </span>
                      {(c.nextHearingDate || health?.nextHearingDate) && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-mono-num">
                          جلسة: {c.nextHearingDate || health?.nextHearingDate}
                        </span>
                      )}
                    </div>
                    {c.requiredLawyerAction && (
                      <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                        المطلوب: {c.requiredLawyerAction}
                      </p>
                    )}
                    {health && (
                      <p className={`text-[11px] truncate ${hStyle.text}`}>
                        {health.summaryAr}
                      </p>
                    )}
                  </button>
                );
              })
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
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    <span>
                      قضية رقم {selectedCase.caseNumber} · {selectedCase.caseType} · مسجلة في{' '}
                      {selectedCase.registrationDate}
                    </span>
                    {selectedCaseHealth && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-sans font-semibold rounded border ${
                          HEALTH_STYLE[selectedCaseHealth.level].badge
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            HEALTH_STYLE[selectedCaseHealth.level].dot
                          }`}
                        />
                        <span>صحة القضية: {selectedCaseHealth.labelAr}</span>
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedCase.title}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    الموكل: {selectedCase.clientName} · المحكمة: {selectedCase.court}{' '}
                    {selectedCase.circuit ? `(${selectedCase.circuit})` : ''}
                  </p>
                  {selectedCaseHealth && (
                    <p className={`text-[11px] ${HEALTH_STYLE[selectedCaseHealth.level].text}`}>
                      {selectedCaseHealth.reasons.join(' · ')}
                    </p>
                  )}
                  {selectedCasePoaCheck && (
                    <div className="pt-1">
                      {selectedCasePoaCheck.bestPoa ? (
                        (() => {
                          const validity = getPoaValidity(selectedCasePoaCheck.bestPoa);
                          const isWarn = validity.state === 'expiring_soon';
                          return (
                            <div
                              className={`inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                                isWarn
                                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                              }`}
                            >
                              <FileBadge className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                وكالة #{selectedCasePoaCheck.bestPoa.poaNumber} ({validity.label})
                                {selectedCasePoaCheck.missingAuthorities.length > 0
                                  ? ' · تنبيه: تحقق من صلاحية المرافعة'
                                  : ' · تخول المرافعة'}
                              </span>
                            </div>
                          );
                        })()
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
                          <FileBadge className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {selectedCasePoaCheck.hasAnyPoa
                              ? 'تنبيه: الوكالات المسجلة لهذا الموكل منتهية أو ملغاة'
                              : 'لم تُسجّل وكالة شرعية للموكل في سجل الوكالات بعد'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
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
                          currentMember.displayName,
                          selectedCase.status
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
                      onClick={() => onSendToDraftEditor(selectedCase, { hearings, documents })}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 whitespace-nowrap"
                    >
                      صياغة مذكرة للقضية
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExportCaseDossierPdf}
                    className="px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
                    title="تصدير ملف القضية الشامل بصيغة PDF على ترويسة المكتب"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>ملف القضية PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCaseDossierDocx}
                    className="px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
                    title="معاينة وتحرير ملف القضية الشامل قبل التصدير بصيغة Word (.docx)"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>معاينة وتصدير Word</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('documents')}
                    className="px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg hover:bg-amber-100/70 dark:hover:bg-amber-900/40 flex items-center gap-1 whitespace-nowrap"
                    title="إضافة ومعاينة مرفقات القضية (Word / PDF / صور)"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>مرفقات القضية ({documents.length})</span>
                  </button>
                  {perms.canManageCases && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          editingTracking
                            ? setEditingTracking(false)
                            : openQuickTrackingEditor(selectedCase)
                        }
                        className="px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg hover:bg-amber-100/70 dark:hover:bg-amber-900/40 flex items-center gap-1 whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{editingTracking ? 'إغلاق التعديل السريع' : 'تعديل سريع للمتابعة'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCaseForm(selectedCase)}
                        className="px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        تعديل كامل البيانات
                      </button>
                    </>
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
                  { id: 'documents', label: `المستندات ومكملات الملف (${documents.length})` },
                  { id: 'timeline', label: `سجل الأحداث (${unifiedTimeline.length})` },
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

              {/* Persistent Quick-Edit Panel while inside any Case Movement Tab */}
              {editingTracking && activeTab !== 'overview' && perms.canManageCases && (
                <form
                  onSubmit={handleSaveQuickTracking}
                  className="p-4 rounded-xl bg-amber-50/50 dark:bg-slate-950 border border-amber-300 dark:border-amber-800/70 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between border-b border-amber-200/80 dark:border-slate-800 pb-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      تعديل بيانات القضية والمتابعة أثناء الحركة الحالية
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingTracking(false)}
                      className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        تتم متابعة القضية من قبل
                      </label>
                      <div className="grid grid-cols-2 gap-1 mb-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickFollowUpMode('lawyer');
                            const l =
                              members.find((m) => m.uid === selectedCase.leadLawyerUid) ||
                              currentMember;
                            setQuickFollowUpByUid(l.uid);
                            setQuickFollowUpByName(l.displayName);
                          }}
                          className={`py-1 px-2 rounded border text-[11px] font-medium ${
                            quickFollowUpMode === 'lawyer'
                              ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-700'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          المحامي نفسه
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQuickFollowUpMode('trainee');
                            const t = members.find((m) => m.role === 'paralegal');
                            if (t) {
                              setQuickFollowUpByUid(t.uid);
                              setQuickFollowUpByName(t.displayName);
                            } else {
                              setQuickFollowUpByUid('');
                            }
                          }}
                          className={`py-1 px-2 rounded border text-[11px] font-medium ${
                            quickFollowUpMode === 'trainee'
                              ? 'bg-amber-700 text-white border-amber-700'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          متدرب لديه
                        </button>
                      </div>
                      <input
                        type="text"
                        value={quickFollowUpByName}
                        onChange={(e) => setQuickFollowUpByName(e.target.value)}
                        placeholder="اسم المحامي أو المتدرب..."
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        القاضي الذي لديه القضية
                      </label>
                      <input
                        type="text"
                        value={quickJudgeName}
                        onChange={(e) => setQuickJudgeName(e.target.value)}
                        placeholder="اسم القاضي..."
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 mb-1.5"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="date"
                          value={quickNextHearingDate}
                          onChange={(e) => setQuickNextHearingDate(e.target.value)}
                          className="w-full px-2 py-1 font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        />
                        <select
                          value={quickStatus}
                          onChange={(e) => setQuickStatus(e.target.value as CaseStatus)}
                          className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        >
                          {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        الإجراء المطلوب من المحامي
                      </label>
                      <textarea
                        rows={2}
                        value={quickRequiredAction}
                        onChange={(e) => setQuickRequiredAction(e.target.value)}
                        placeholder="المطلوب من المحامي..."
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 mb-1.5"
                      />
                      <input
                        type="text"
                        value={quickPartiesText}
                        onChange={(e) => setQuickPartiesText(e.target.value)}
                        placeholder="الأطراف (افصل بفاصلة)..."
                        className="w-full px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => openEditCaseForm(selectedCase)}
                      className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                    >
                      فتح النموذج الكامل (الوقائع والمحكمة)
                    </button>
                    <button
                      type="submit"
                      disabled={savingTracking}
                      className="px-4 py-1.5 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60"
                    >
                      {savingTracking ? 'جارٍ الحفظ...' : 'حفظ بيانات القضية'}
                    </button>
                  </div>
                </form>
              )}

              {/* Overview Tab */}
              {activeTab === 'overview' && (
                <div className="space-y-4 text-xs">
                  {/* Case Field Tracking Card (6 core tracking tools) */}
                  <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <ClipboardList className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                        <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                          بطاقة متابعة القضية الميدانية
                        </h3>
                      </div>
                      {perms.canManageCases && (
                        <button
                          type="button"
                          onClick={() =>
                            editingTracking
                              ? setEditingTracking(false)
                              : openQuickTrackingEditor(selectedCase)
                          }
                          className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{editingTracking ? 'إلغاء التعديل' : 'تحديث سريع'}</span>
                        </button>
                      )}
                    </div>

                    {editingTracking ? (
                      <form onSubmit={handleSaveQuickTracking} className="space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <label className="block font-medium text-slate-700 dark:text-slate-300">
                              تتم متابعة القضية من قبل
                            </label>
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickFollowUpMode('lawyer');
                                  const l =
                                    members.find((m) => m.uid === selectedCase.leadLawyerUid) ||
                                    currentMember;
                                  setQuickFollowUpByUid(l.uid);
                                  setQuickFollowUpByName(l.displayName);
                                }}
                                className={`py-1.5 px-2 rounded border text-[11px] font-medium ${
                                  quickFollowUpMode === 'lawyer'
                                    ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-700'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                المحامي نفسه
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickFollowUpMode('trainee');
                                  const t = members.find((m) => m.role === 'paralegal');
                                  if (t) {
                                    setQuickFollowUpByUid(t.uid);
                                    setQuickFollowUpByName(t.displayName);
                                  } else {
                                    setQuickFollowUpByUid('');
                                  }
                                }}
                                className={`py-1.5 px-2 rounded border text-[11px] font-medium ${
                                  quickFollowUpMode === 'trainee'
                                    ? 'bg-amber-700 text-white border-amber-700'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                أحد المتدربين لديه
                              </button>
                            </div>
                            <div className="flex gap-1.5">
                              <select
                                value={quickFollowUpByUid}
                                onChange={(e) => {
                                  setQuickFollowUpByUid(e.target.value);
                                  const m = members.find((item) => item.uid === e.target.value);
                                  if (m) setQuickFollowUpByName(m.displayName);
                                }}
                                className="w-1/2 px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                <option value="">تخصيص بالاسم...</option>
                                {members.map((m) => (
                                  <option key={m.uid} value={m.uid}>
                                    {m.displayName}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={quickFollowUpByName}
                                onChange={(e) => setQuickFollowUpByName(e.target.value)}
                                placeholder="اسم المتابع..."
                                className="w-1/2 px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="block font-medium text-slate-700 dark:text-slate-300">
                              القاضي الذي لديه القضية
                            </label>
                            <input
                              type="text"
                              value={quickJudgeName}
                              onChange={(e) => setQuickJudgeName(e.target.value)}
                              placeholder="اسم القاضي..."
                              className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                            />
                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <div>
                                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                                  موعد الجلسة
                                </label>
                                <input
                                  type="date"
                                  value={quickNextHearingDate}
                                  onChange={(e) => setQuickNextHearingDate(e.target.value)}
                                  className="w-full px-2 py-1 font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                                  حالة القضية
                                </label>
                                <select
                                  value={quickStatus}
                                  onChange={(e) => setQuickStatus(e.target.value as CaseStatus)}
                                  className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                >
                                  {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                                    <option key={k} value={k}>
                                      {v}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                            أطراف القضية (افصل بينها بفاصلة)
                          </label>
                          <input
                            type="text"
                            value={quickPartiesText}
                            onChange={(e) => setQuickPartiesText(e.target.value)}
                            placeholder="المدعي: ...، المدعى عليه: ..."
                            className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                            الإجراء المطلوب من المحامي
                          </label>
                          <textarea
                            rows={2}
                            value={quickRequiredAction}
                            onChange={(e) => setQuickRequiredAction(e.target.value)}
                            placeholder="ما المطلوب من المحامي قبل الجلسة القادمة..."
                            className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingTracking(false)}
                            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200"
                          >
                            إلغاء
                          </button>
                          <button
                            type="submit"
                            disabled={savingTracking}
                            className="px-4 py-1.5 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60"
                          >
                            {savingTracking ? 'جارٍ الحفظ...' : 'حفظ التحديثات السريعة'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <UserCheck className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                            <span>تتم متابعة القضية من قبل</span>
                          </div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {CASE_FOLLOWUP_MODE_LABELS_AR[selectedCase.followUpMode || 'lawyer']}
                          </p>
                          <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                            {selectedCase.followUpByName || selectedCase.leadLawyerName}
                          </p>
                        </div>

                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <Scale className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                            <span>القاضي الذي لديه القضية</span>
                          </div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {selectedCase.judgeName || 'لم يُحدد بعد'}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {selectedCase.court}
                            {selectedCase.circuit ? ` · ${selectedCase.circuit}` : ''}
                          </p>
                        </div>

                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <Calendar className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                            <span>موعد الجلسة وحالة القضية</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                              {selectedCase.nextHearingDate ||
                                selectedCaseHealth?.nextHearingDate ||
                                'غير مجدول'}
                            </span>
                            <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                              {CASE_STATUS_LABELS_AR[selectedCase.status]}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTab('hearings')}
                            className="text-[11px] text-amber-800 dark:text-amber-400 hover:underline"
                          >
                            عرض سجل الجلسات ({hearings.length})
                          </button>
                        </div>

                        <div className="md:col-span-2 p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span>الإجراء المطلوب من المحامي</span>
                          </div>
                          <p className="text-slate-900 dark:text-slate-100 font-medium leading-relaxed whitespace-pre-wrap">
                            {selectedCase.requiredLawyerAction ||
                              'لا يوجد إجراء مسجل حالياً — اضغط تحديث سريع لتسجيل المطلوب.'}
                          </p>
                        </div>

                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <Users className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                            <span>أطراف القضية ({selectedCase.parties?.length || 0})</span>
                          </div>
                          {selectedCase.parties && selectedCase.parties.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {selectedCase.parties.map((p, idx) => (
                                <span
                                  key={`${p}-${idx}`}
                                  className="px-2 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                                >
                                  {p}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-slate-500 dark:text-slate-400">لم تُدرج أطراف بعد.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Direct Case Attachments (Word / PDF / Images) Card inside Case Overview */}
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Paperclip className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                            مرفقات ومكملات القضية (Word / PDF / صور)
                          </h3>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                          إجمالي المرفقات: {documents.length} · محفوظة كملفات أصلية:{' '}
                          {documents.filter((d) => d.hasStoredFile).length}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {perms.canManageHearingsAndTasks && (
                          <label className="px-3 py-1.5 text-[11px] font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-md hover:bg-slate-800 dark:hover:bg-amber-600 cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
                            {overviewAttachBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {overviewAttachBusy
                                ? 'جارٍ الرفع والحفظ...'
                                : 'إضافة مرفقات (Word / PDF / صور)'}
                            </span>
                            <input
                              type="file"
                              multiple
                              disabled={overviewAttachBusy}
                              accept=".docx,.doc,.zip,.pdf,image/*,.txt,.md"
                              onChange={(e) => {
                                handleQuickOverviewAttachmentsUpload(e.target.files);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab('documents')}
                          className="px-2.5 py-1.5 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>فتح قسم المرفقات والمعاينة</span>
                        </button>
                      </div>
                    </div>

                    {overviewAttachNotice && (
                      <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        {overviewAttachNotice}
                      </p>
                    )}

                    {documents.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        لم تُضف مرفقات لهذه القضية بعد. استخدم زر «إضافة مرفقات» أعلاه لإرفاق ملفات Word أو PDF أو صور.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {documents.slice(0, 6).map((docItem) => {
                          const attType =
                            docItem.attachmentType ??
                            detectAttachmentType(docItem.fileName, docItem.mimeType);
                          return (
                            <button
                              key={docItem.id}
                              type="button"
                              onClick={() => setActiveTab('documents')}
                              className="text-right p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-amber-400 dark:hover:border-amber-700 transition-colors flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {attType === 'image' ? (
                                  <ImageIcon className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                                ) : (
                                  <FileText
                                    className={`w-4 h-4 shrink-0 ${
                                      attType === 'word'
                                        ? 'text-blue-700 dark:text-blue-400'
                                        : attType === 'pdf'
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : 'text-slate-600 dark:text-slate-400'
                                    }`}
                                  />
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {docItem.title}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono-num">
                                    {ATTACHMENT_TYPE_LABELS_AR[attType]}
                                    {docItem.fileSizeBytes
                                      ? ` · ${formatFileSizeAr(docItem.fileSizeBytes)}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                              <span className="text-[11px] font-medium text-amber-800 dark:text-amber-400 shrink-0">
                                معاينة
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Live Automatic Case Events Timeline Preview inside Case Details */}
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                            سجل أحداث القضية التلقائي
                          </h3>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                          الإجمالي: {timelineCounts.total} · تغيرات الحالة: {timelineCounts.status} · المواعيد والجلسات: {timelineCounts.schedule} · المستندات: {timelineCounts.document}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                          {(
                            [
                              { id: 'all', label: 'الكل' },
                              { id: 'status', label: 'الحالة' },
                              { id: 'schedule', label: 'المواعيد' },
                              { id: 'document', label: 'المستندات' },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setTimelineCategoryFilter(f.id)}
                              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                                timelineCategoryFilter === f.id
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('timeline')}
                          className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          عرض السجل الكامل
                        </button>
                      </div>
                    </div>

                    {overviewTimelinePreview.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        لا توجد أحداث ضمن هذا التصنيف بعد.
                      </p>
                    ) : (
                      <div className="relative pr-4 border-r border-slate-200 dark:border-slate-800 space-y-3">
                        {overviewTimelinePreview.map((ev) => (
                          <div key={ev.id} className="relative flex items-start justify-between gap-3">
                            <span
                              aria-hidden="true"
                              className="absolute -right-[21px] top-1 w-2.5 h-2.5 rounded-full bg-white dark:bg-slate-900 border-2 border-amber-600 dark:border-amber-400"
                            />
                            <div className="space-y-0.5 min-w-0">
                              <p className="text-slate-900 dark:text-slate-100 font-medium leading-snug">
                                {ev.summary}
                              </p>
                              {ev.detail && (
                                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                  {ev.detail}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ev.categoryLabel} · بواسطة: {ev.actorName}
                              </p>
                            </div>
                            <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                              {ev.dateLabel}
                              {ev.timeLabel ? ` · ${ev.timeLabel}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">المحامي المسؤول عن الملف</h3>
                    <p className="text-slate-700 dark:text-slate-300">{selectedCase.leadLawyerName}</p>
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
                      className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2.5"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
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
                          placeholder="الإجراء المطلوب من المحامي"
                          className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center justify-center gap-1"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>إضافة جلسة</span>
                        </button>
                      </div>
                      {perms.canManageCases && selectedCase.status !== 'archived' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 dark:border-slate-700/70 text-[11px]">
                          <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={syncCaseOnHearingAdd}
                              onChange={(e) => setSyncCaseOnHearingAdd(e.target.checked)}
                              className="rounded border-slate-300 dark:border-slate-600"
                            />
                            <span>تحديث موعد الجلسة والإجراء المطلوب وحالة القضية تلقائياً مع هذه الحركة</span>
                          </label>
                          {syncCaseOnHearingAdd && (
                            <select
                              value={hearingSyncCaseStatus}
                              onChange={(e) => setHearingSyncCaseStatus(e.target.value as CaseStatus)}
                              className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            >
                              {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                                <option key={k} value={k}>
                                  حالة القضية: {v}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                    </form>
                  )}
                  <div className="space-y-2">
                    {hearings.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد جلسات مجدولة.</p>
                    ) : (
                      hearings.map((h) => (
                        <div
                          key={h.id}
                          className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg text-xs space-y-2"
                        >
                          {editingHearingId === h.id ? (
                            <form onSubmit={handleSaveEditHearing} className="space-y-2.5 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-900 dark:text-slate-100">تعديل حركة الجلسة</span>
                                <button
                                  type="button"
                                  onClick={() => setEditingHearingId(null)}
                                  className="text-slate-500 hover:text-slate-800 dark:text-slate-400"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                <div>
                                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">تاريخ الجلسة</label>
                                  <input
                                    type="date"
                                    required
                                    value={editHearingDate}
                                    onChange={(e) => setEditHearingDate(e.target.value)}
                                    className="w-full px-2 py-1 font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">المحكمة</label>
                                  <input
                                    type="text"
                                    value={editHearingCourt}
                                    onChange={(e) => setEditHearingCourt(e.target.value)}
                                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">حالة الجلسة</label>
                                  <select
                                    value={editHearingStatus}
                                    onChange={(e) => setEditHearingStatus(e.target.value as CaseHearing['status'])}
                                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="scheduled">مجدولة</option>
                                    <option value="completed">منعقدة</option>
                                    <option value="postponed">مؤجلة</option>
                                  </select>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">ملخص / ما تم في الجلسة</label>
                                  <input
                                    type="text"
                                    value={editHearingNotes}
                                    onChange={(e) => setEditHearingNotes(e.target.value)}
                                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">الإجراء المطلوب</label>
                                  <input
                                    type="text"
                                    value={editHearingNextAction}
                                    onChange={(e) => setEditHearingNextAction(e.target.value)}
                                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  />
                                </div>
                              </div>
                              {perms.canManageCases && selectedCase.status !== 'archived' && (
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                                  <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={syncCaseOnHearingEdit}
                                      onChange={(e) => setSyncCaseOnHearingEdit(e.target.checked)}
                                      className="rounded border-slate-300 dark:border-slate-600"
                                    />
                                    <span>مزامنة هذا الموعد والإجراء وحالة القضية مع بطاقة القضية</span>
                                  </label>
                                  {syncCaseOnHearingEdit && (
                                    <select
                                      value={editHearingCaseStatus}
                                      onChange={(e) => setEditHearingCaseStatus(e.target.value as CaseStatus)}
                                      className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                    >
                                      {Object.entries(CASE_STATUS_LABELS_AR).map(([k, v]) => (
                                        <option key={k} value={k}>
                                          حالة القضية: {v}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>
                              )}
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingHearingId(null)}
                                  className="px-3 py-1 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="submit"
                                  disabled={savingHearing}
                                  className="px-3 py-1 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60"
                                >
                                  {savingHearing ? 'جارٍ الحفظ...' : 'حفظ تعديل الجلسة'}
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-slate-900 dark:text-slate-100">
                                <span className="font-mono-num">تاريخ الجلسة: {h.hearingDate}</span>
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-500 dark:text-slate-400">{h.court}</span>
                                  {perms.canManageHearingsAndTasks && (
                                    <>
                                      <select
                                        value={h.status}
                                        onChange={async (e) => {
                                          await updateCaseHearingStatus(
                                            firmId,
                                            selectedCase.id,
                                            h.id,
                                            e.target.value as CaseHearing['status'],
                                            h.hearingDate,
                                            currentMember.uid,
                                            currentMember.displayName
                                          );
                                          await refreshBundle(selectedCase.id);
                                          await onRefresh();
                                        }}
                                        className="px-2 py-0.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                      >
                                        <option value="scheduled">مجدولة</option>
                                        <option value="completed">منعقدة</option>
                                        <option value="postponed">مؤجلة</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => openEditHearing(h)}
                                        className="px-2 py-0.5 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                                      >
                                        <Edit3 className="w-3 h-3" />
                                        <span>تعديل</span>
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                              {h.notes && <p className="text-slate-600 dark:text-slate-300">{h.notes}</p>}
                              {h.nextAction && (
                                <p className="text-amber-800 dark:text-amber-400">الإجراء القادم: {h.nextAction}</p>
                              )}
                              <div className="flex flex-wrap items-center gap-3 pt-1">
                                {h.status === 'scheduled' && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyHearingReminder(h)}
                                    className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 font-medium hover:underline"
                                  >
                                    {copiedHearingId === h.id ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>تم نسخ رسالة تذكير الموكل</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>نسخ تذكير جلسة للموكل</span>
                                      </>
                                    )}
                                  </button>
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
                            </>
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
                      className="grid grid-cols-1 md:grid-cols-5 gap-2 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <input
                        type="text"
                        required
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="عنوان المهمة أو الإجراء..."
                        className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 md:col-span-2"
                      />
                      <input
                        type="text"
                        value={taskAssigneeName}
                        onChange={(e) => setTaskAssigneeName(e.target.value)}
                        placeholder="المكلف (محامي / متدرب)"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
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
                          className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg text-xs"
                        >
                          {editingTaskId === t.id ? (
                            <form onSubmit={handleSaveEditTask} className="space-y-2.5 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-900 dark:text-slate-100">تعديل المهمة الإجرائية</span>
                                <button
                                  type="button"
                                  onClick={() => setEditingTaskId(null)}
                                  className="text-slate-500 hover:text-slate-800 dark:text-slate-400"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  required
                                  value={editTaskTitle}
                                  onChange={(e) => setEditTaskTitle(e.target.value)}
                                  placeholder="عنوان المهمة..."
                                  className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                                <input
                                  type="text"
                                  value={editTaskAssigneeName}
                                  onChange={(e) => setEditTaskAssigneeName(e.target.value)}
                                  placeholder="المكلف بالمهمة..."
                                  className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                                <input
                                  type="date"
                                  value={editTaskDueDate}
                                  onChange={(e) => setEditTaskDueDate(e.target.value)}
                                  className="px-2.5 py-1.5 font-mono-num border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <select
                                    value={editTaskPriority}
                                    onChange={(e) => setEditTaskPriority(e.target.value as CaseTask['priority'])}
                                    className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="low">منخفضة</option>
                                    <option value="medium">متوسطة</option>
                                    <option value="high">عالية</option>
                                    <option value="urgent">عاجلة</option>
                                  </select>
                                  <select
                                    value={editTaskStatus}
                                    onChange={(e) => setEditTaskStatus(e.target.value as CaseTask['status'])}
                                    className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="pending">معلقة</option>
                                    <option value="in_progress">قيد التنفيذ</option>
                                    <option value="completed">منجزة</option>
                                  </select>
                                </div>
                              </div>
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingTaskId(null)}
                                  className="px-3 py-1 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="submit"
                                  disabled={savingTask}
                                  className="px-3 py-1 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60"
                                >
                                  {savingTask ? 'جارٍ الحفظ...' : 'حفظ تعديل المهمة'}
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2">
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
                                  {t.assigneeName ? `المكلف: ${t.assigneeName} · ` : ''}
                                  {t.dueDate ? `الاستحقاق: ${t.dueDate} · ` : ''}
                                  الأولوية: {t.priority}
                                </p>
                              </div>
                              {perms.canManageHearingsAndTasks && (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openEditTask(t)}
                                    className="px-2.5 py-1 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>تعديل</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await toggleCaseTaskStatus(
                                        firmId,
                                        selectedCase.id,
                                        t.id,
                                        t.status === 'completed' ? 'pending' : 'completed',
                                        t.title,
                                        currentMember.uid,
                                        currentMember.displayName
                                      );
                                      await refreshBundle(selectedCase.id);
                                      await onRefresh();
                                    }}
                                    className="px-3 py-1 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                                  >
                                    {t.status === 'completed' ? 'إعادة فتح' : 'إنجاز'}
                                  </button>
                                </div>
                              )}
                            </div>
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
                                currentMember.email,
                                {
                                  actorUid: currentMember.uid,
                                  actorName: currentMember.displayName,
                                }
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

              {/* Documents & AI Extraction/Classification Tab */}
              {activeTab === 'documents' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/70 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        حافظة المستندات المفهرسة لتقديمها للمحكمة
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        رتّب مستندات القضية وحدد صفتها (أصل / صورة طبق الأصل) ووجه الاستدلال لتصديرها كحافظة رسمية.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEvidenceBundleOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-amber-600 text-white text-xs font-bold hover:bg-slate-800 dark:hover:bg-amber-500 whitespace-nowrap"
                    >
                      <FolderKanban className="w-4 h-4" />
                      إنشاء حافظة مستندات مفهرسة
                    </button>
                  </div>

                  <CaseDocumentsPanel
                    key={selectedCase.id}
                    firmId={firmId}
                    selectedCase={selectedCase}
                    documents={documents}
                    currentMember={currentMember}
                    canManageDocuments={perms.canManageHearingsAndTasks}
                    canDeleteDocuments={perms.canManageFirm}
                    onRefresh={() => refreshBundle(selectedCase.id)}
                    onSendDocumentToDraftEditor={(docItem) =>
                      onSendToDraftEditor(selectedCase, { hearings, documents: [docItem] })
                    }
                    onError={setError}
                  />
                </div>
              )}

              {/* Timeline Tab */}
              {activeTab === 'timeline' && (
                <div className="space-y-4">
                  {perms.canManageCases && (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                      <span className="text-slate-700 dark:text-slate-300 font-medium">
                        يمكنك تعديل بيانات القضية أو ملفاتها مباشرة بالتزامن مع مراجعة حركات الملف:
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openQuickTrackingEditor(selectedCase)}
                          className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 dark:bg-amber-700 text-white rounded hover:bg-slate-800 dark:hover:bg-amber-600"
                        >
                          تعديل بيانات القضية والمتابعة
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('documents')}
                          className="px-2.5 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                        >
                          إدارة وتعديل الملفات
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Timeline Metrics Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي الأحداث</p>
                      <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100">
                        {timelineCounts.total}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">تغيرات الحالة</p>
                      <p className="text-lg font-bold font-mono-num text-amber-700 dark:text-amber-400">
                        {timelineCounts.status}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">المواعيد والجلسات</p>
                      <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100">
                        {timelineCounts.schedule}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">المستندات المرفقة</p>
                      <p className="text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
                        {timelineCounts.document}
                      </p>
                    </div>
                  </div>

                  {/* Filter Tabs & Search */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(
                        [
                          { id: 'all', label: `الكل (${timelineCounts.total})` },
                          { id: 'status', label: `تغيرات الحالة (${timelineCounts.status})` },
                          { id: 'schedule', label: `المواعيد والجلسات (${timelineCounts.schedule})` },
                          { id: 'document', label: `المستندات (${timelineCounts.document})` },
                          { id: 'task', label: `المهام (${timelineCounts.task})` },
                        ] as const
                      ).map((tabFilter) => (
                        <button
                          key={tabFilter.id}
                          type="button"
                          onClick={() => setTimelineCategoryFilter(tabFilter.id)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                            timelineCategoryFilter === tabFilter.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {tabFilter.label}
                        </button>
                      ))}
                    </div>
                    <div className="relative min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={timelineSearch}
                        onChange={(e) => setTimelineSearch(e.target.value)}
                        placeholder="بحث في سجل الأحداث..."
                        className="w-full pr-8 pl-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500"
                      />
                    </div>
                  </div>

                  {filteredTimelineEntries.length === 0 ? (
                    <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                      لا توجد أحداث مطابقة للتصفية الحالية. يتم تسجيل أي تغيير في الحالة أو موعد أو مستند تلقائياً هنا.
                    </div>
                  ) : (
                    <div className="relative pr-6 border-r border-slate-200 dark:border-slate-800 space-y-4">
                      {filteredTimelineEntries.map((ev) => {
                        const IconComponent =
                          ev.category === 'status'
                            ? RefreshCw
                            : ev.category === 'schedule'
                            ? Calendar
                            : ev.category === 'document'
                            ? FileText
                            : ev.category === 'task'
                            ? CheckSquare
                            : Briefcase;
                        const nodeColorClass =
                          ev.category === 'status'
                            ? 'text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700'
                            : ev.category === 'schedule'
                            ? 'text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                            : ev.category === 'document'
                            ? 'text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-700'
                            : 'text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700';
                        return (
                          <div key={ev.id} className="relative">
                            <span
                              className={`absolute -right-[35px] top-2 w-6 h-6 rounded-full bg-white dark:bg-slate-900 border flex items-center justify-center ${nodeColorClass}`}
                            >
                              <IconComponent className="w-3 h-3" />
                            </span>
                            <div className="p-3.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <p className="text-slate-900 dark:text-slate-100 font-semibold leading-relaxed">
                                  {ev.summary}
                                </p>
                                <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                                  {ev.dateLabel}
                                  {ev.timeLabel ? ` · ${ev.timeLabel}` : ''}
                                </span>
                              </div>
                              {ev.detail && (
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                  {ev.detail}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ev.categoryLabel} · بواسطة: {ev.actorName}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {wordPreviewModalOpen && selectedCase && selectedCaseHealth && (
        <WordDocumentPreviewEditorModal
          key={`${selectedCase.id}-${wordPreviewModalOpen}`}
          isOpen={wordPreviewModalOpen}
          onClose={() => setWordPreviewModalOpen(false)}
          initialTitle={`ملف القضية الشامل: ${selectedCase.title}`}
          initialDocType="ملف قضية رسمي"
          initialContent={
            customDossierContent?.caseId === selectedCase.id
              ? customDossierContent.content
              : buildCaseDossierDocxContent({
                  legalCase: selectedCase,
                  health: selectedCaseHealth,
                  hearings,
                  tasks,
                  documents,
                  timeline: exportableTimeline,
                })
          }
          initialCitations={[]}
          initialStatus="approved"
          statusLabel={`ملف قضية رسمي · ${CASE_STATUS_LABELS_AR[selectedCase.status]}`}
          initialHideDraftBanner={true}
          summaryRows={[
            { label: 'رقم القضية', value: selectedCase.caseNumber },
            { label: 'حالة القضية', value: CASE_STATUS_LABELS_AR[selectedCase.status] },
            { label: 'الموكل', value: selectedCase.clientName },
            { label: 'المحامي المسؤول', value: selectedCase.leadLawyerName },
            {
              label: 'تتم متابعة القضية من قبل',
              value:
                selectedCase.followUpMode === 'trainee'
                  ? `أحد المتدربين: ${selectedCase.followUpByName || 'غير محدد'}`
                  : `المحامي نفسه: ${selectedCase.followUpByName || selectedCase.leadLawyerName}`,
            },
            { label: 'القاضي الذي لديه القضية', value: selectedCase.judgeName || '—' },
            {
              label: 'المحكمة المختصة',
              value: `${selectedCase.court}${selectedCase.circuit ? ` (${selectedCase.circuit})` : ''}`,
            },
            { label: 'نوع القضية', value: selectedCase.caseType },
            {
              label: 'موعد الجلسة',
              value: selectedCase.nextHearingDate || selectedCaseHealth.nextHearingDate || 'غير محدد',
            },
            { label: 'تاريخ القيد', value: selectedCase.registrationDate },
            { label: 'أطراف القضية', value: (selectedCase.parties || []).join(' · ') || '—' },
            {
              label: 'الإجراء المطلوب من المحامي',
              value: selectedCase.requiredLawyerAction || '—',
            },
          ]}
          letterhead={resolveFirmLetterhead(firm)}
          fileNamePrefix={`ملف-القضية-${selectedCase.caseNumber}`}
          onApplyChanges={({ content: updatedContent }) => {
            setCustomDossierContent({ caseId: selectedCase.id, content: updatedContent });
          }}
        />
      )}
      {selectedCase && evidenceBundleOpen && (
        <EvidenceBundleModal
          isOpen={evidenceBundleOpen}
          onClose={() => setEvidenceBundleOpen(false)}
          firm={firm}
          legalCase={selectedCase}
          documents={documents}
        />
      )}
    </div>
  );
};
