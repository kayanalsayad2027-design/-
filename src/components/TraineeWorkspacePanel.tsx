import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  FilePenLine,
  GraduationCap,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  createFirmInvite,
  createTraineeWorkItem,
  deleteTraineeWorkItem,
  listTraineeMessages,
  listTraineeWorkItems,
  markTraineeMessagesRead,
  reviewTraineeWorkItem,
  sendTraineeMessage,
  updateTraineeWorkProgress,
} from '../services/firmService.ts';
import {
  CASE_STATUS_LABELS_AR,
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  TRAINEE_WORK_STATUS_LABELS_AR,
  type Firm,
  type FirmMember,
  type LegalAppointment,
  type LegalCase,
  type LegalDraft,
  type TraineeMessage,
  type TraineeWorkItem,
  type TraineeWorkStatus,
} from '../types/legal.ts';

interface TraineeWorkspacePanelProps {
  firm: Firm;
  currentMember: FirmMember;
  members: FirmMember[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  onRefreshFirmMembers?: () => Promise<void>;
  onOpenDraftInEditor?: (draftId: string) => void;
}

type WorkspaceSubTab = 'messages' | 'tasks' | 'worklog';

const PRIORITY_LABELS_AR: Record<TraineeWorkItem['priority'], string> = {
  low: 'منخفضة',
  medium: 'متوسطة',
  high: 'عالية',
  urgent: 'عاجلة',
};

function formatMessageTime(ts: unknown): string {
  if (!ts) return 'الآن';
  try {
    if (
      typeof ts === 'object' &&
      ts !== null &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('ar-YE', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (typeof ts === 'string' || typeof ts === 'number') {
      const d = new Date(ts);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString('ar-YE', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    }
  } catch {
    // ignore formatting errors
  }
  return 'الآن';
}

export const TraineeWorkspacePanel: React.FC<TraineeWorkspacePanelProps> = ({
  firm,
  currentMember,
  members,
  cases,
  drafts,
  appointments,
  onRefreshFirmMembers,
  onOpenDraftInEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const isOwnerOrAdmin = perms.canManageFirm;

  const [workItems, setWorkItems] = useState<TraineeWorkItem[]>([]);
  const [messages, setMessages] = useState<TraineeMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  // Roster & View Selection
  const [showAllMembersInRoster, setShowAllMembersInRoster] = useState(false);
  const [selectedTraineeUid, setSelectedTraineeUid] = useState<string>(
    isOwnerOrAdmin ? 'all' : currentMember.uid
  );
  const [activeSubTab, setActiveSubTab] = useState<WorkspaceSubTab>('messages');

  // Quick Invite Trainee Form (for owner)
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [quickInviteEmail, setQuickInviteEmail] = useState('');

  // Message Composer
  const [msgBody, setMsgBody] = useState('');
  const [msgPriority, setMsgPriority] = useState<'normal' | 'urgent'>('normal');
  const [msgCaseId, setMsgCaseId] = useState('');

  // New Task Form (for owner)
  const [showNewTaskForm, setShowNewTaskForm] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskInstructions, setTaskInstructions] = useState('');
  const [taskCaseId, setTaskCaseId] = useState('');
  const [taskPriority, setTaskPriority] = useState<TraineeWorkItem['priority']>('medium');
  const [taskDueDate, setTaskDueDate] = useState('');

  // Inline feedback / report drafts keyed by workItemId
  const [ownerFeedbackDrafts, setOwnerFeedbackDrafts] = useState<Record<string, string>>({});
  const [traineeReportDrafts, setTraineeReportDrafts] = useState<Record<string, string>>({});

  const traineeRoster = useMemo(() => {
    const activeNonOwners = members.filter((m) => m.status === 'active' && m.role !== 'owner');
    if (showAllMembersInRoster) return activeNonOwners;
    return activeNonOwners.filter((m) => m.role === 'trainee' || m.role === 'paralegal');
  }, [members, showAllMembersInRoster]);

  useEffect(() => {
    if (!isOwnerOrAdmin) {
      setSelectedTraineeUid(currentMember.uid);
      return;
    }
    if (selectedTraineeUid === 'all') return;
    const stillExists = traineeRoster.some((t) => t.uid === selectedTraineeUid);
    if (!stillExists) {
      setSelectedTraineeUid(traineeRoster[0]?.uid || 'all');
    }
  }, [isOwnerOrAdmin, currentMember.uid, traineeRoster, selectedTraineeUid]);

  const selectedTrainee = useMemo(() => {
    if (selectedTraineeUid === 'all') return null;
    return (
      members.find((m) => m.uid === selectedTraineeUid) ||
      (currentMember.uid === selectedTraineeUid ? currentMember : null)
    );
  }, [members, selectedTraineeUid, currentMember]);

  const loadWorkspaceData = async () => {
    setLoading(true);
    setError('');
    try {
      const [tasksRes, msgsRes] = await Promise.all([
        listTraineeWorkItems(firm.id, currentMember),
        listTraineeMessages(firm.id, currentMember),
      ]);
      setWorkItems(tasksRes);
      setMessages(msgsRes);

      const initialOwnerFb: Record<string, string> = {};
      const initialTraineeRep: Record<string, string> = {};
      for (const item of tasksRes) {
        initialOwnerFb[item.id] = item.ownerFeedback || '';
        initialTraineeRep[item.id] = item.traineeReport || '';
      }
      setOwnerFeedbackDrafts(initialOwnerFb);
      setTraineeReportDrafts(initialTraineeRep);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات مساحة المتدربين.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspaceData();
  }, [firm.id, currentMember.uid]);

  // Mark incoming unread messages as read when thread opens
  const threadMessages = useMemo(() => {
    if (!isOwnerOrAdmin) {
      return messages.filter(
        (m) => m.traineeUid === currentMember.uid || m.traineeUid === 'all'
      );
    }
    if (selectedTraineeUid === 'all') {
      return messages.filter((m) => m.traineeUid === 'all');
    }
    return messages.filter(
      (m) => m.traineeUid === selectedTraineeUid || m.traineeUid === 'all'
    );
  }, [messages, isOwnerOrAdmin, currentMember.uid, selectedTraineeUid]);

  useEffect(() => {
    const unreadInThread = threadMessages.filter((m) =>
      isOwnerOrAdmin ? !m.readByOwner : !m.readByTrainee
    );
    if (unreadInThread.length === 0) return;

    const mark = async () => {
      try {
        await markTraineeMessagesRead(firm.id, unreadInThread, isOwnerOrAdmin);
        setMessages((prev) =>
          prev.map((m) => {
            if (!unreadInThread.some((u) => u.id === m.id)) return m;
            return isOwnerOrAdmin
              ? { ...m, readByOwner: true }
              : { ...m, readByTrainee: true };
          })
        );
      } catch {
        // Non-blocking read-receipt error
      }
    };
    void mark();
  }, [threadMessages, firm.id, isOwnerOrAdmin]);

  // Aggregate per-trainee metrics
  const metricsByTrainee = useMemo(() => {
    const map: Record<
      string,
      {
        pendingTasks: number;
        submittedTasks: number;
        unreadMessages: number;
        assignedCases: number;
        draftsCount: number;
      }
    > = {};

    for (const m of members) {
      const assignedCases = cases.filter(
        (c) =>
          c.status !== 'archived' &&
          (c.followUpByUid === m.uid ||
            (c.followUpMode === 'trainee' && c.followUpByName === m.displayName))
      ).length;

      const draftsCount = drafts.filter((d) => d.createdByUid === m.uid).length;
      const tasks = workItems.filter((t) => t.traineeUid === m.uid);
      const pendingTasks = tasks.filter(
        (t) => t.status === 'assigned' || t.status === 'in_progress' || t.status === 'revision_requested'
      ).length;
      const submittedTasks = tasks.filter((t) => t.status === 'submitted').length;
      const unreadMessages = messages.filter(
        (msg) =>
          msg.traineeUid === m.uid && (isOwnerOrAdmin ? !msg.readByOwner : !msg.readByTrainee)
      ).length;

      map[m.uid] = {
        pendingTasks,
        submittedTasks,
        unreadMessages,
        assignedCases,
        draftsCount,
      };
    }
    return map;
  }, [members, cases, drafts, workItems, messages, isOwnerOrAdmin]);

  // KPI summary
  const summaryStats = useMemo(() => {
    const traineeUids = new Set(traineeRoster.map((t) => t.uid));
    const activeCasesCount = cases.filter(
      (c) =>
        c.status !== 'archived' &&
        (c.followUpMode === 'trainee' || (c.followUpByUid && traineeUids.has(c.followUpByUid)))
    ).length;
    const submittedCount = workItems.filter((t) => t.status === 'submitted').length;
    const openTasksCount = workItems.filter(
      (t) => t.status !== 'approved'
    ).length;
    const unreadCount = messages.filter((m) =>
      isOwnerOrAdmin ? !m.readByOwner : !m.readByTrainee
    ).length;

    return {
      traineesCount: traineeRoster.length,
      activeCasesCount,
      submittedCount,
      openTasksCount,
      unreadCount,
    };
  }, [traineeRoster, cases, workItems, messages, isOwnerOrAdmin]);

  // Filtered work items & case/draft data for selected trainee
  const activeTraineeUidForData = isOwnerOrAdmin ? selectedTraineeUid : currentMember.uid;

  const selectedTraineeTasks = useMemo(() => {
    if (activeTraineeUidForData === 'all') return workItems;
    return workItems.filter((t) => t.traineeUid === activeTraineeUidForData);
  }, [workItems, activeTraineeUidForData]);

  const selectedTraineeCases = useMemo(() => {
    if (activeTraineeUidForData === 'all') {
      return cases.filter((c) => c.followUpMode === 'trainee');
    }
    const targetName = selectedTrainee?.displayName || currentMember.displayName;
    return cases.filter(
      (c) =>
        c.followUpByUid === activeTraineeUidForData ||
        (c.followUpMode === 'trainee' && c.followUpByName === targetName)
    );
  }, [cases, activeTraineeUidForData, selectedTrainee, currentMember.displayName]);

  const selectedTraineeDrafts = useMemo(() => {
    if (activeTraineeUidForData === 'all') {
      const uids = new Set(traineeRoster.map((t) => t.uid));
      return drafts.filter((d) => uids.has(d.createdByUid));
    }
    return drafts.filter((d) => d.createdByUid === activeTraineeUidForData);
  }, [drafts, activeTraineeUidForData, traineeRoster]);

  const selectedTraineeAppointments = useMemo(() => {
    if (activeTraineeUidForData === 'all') {
      const uids = new Set(traineeRoster.map((t) => t.uid));
      return appointments.filter((a) => uids.has(a.assignedToUid) && a.status === 'scheduled');
    }
    return appointments.filter(
      (a) => a.assignedToUid === activeTraineeUidForData && a.status === 'scheduled'
    );
  }, [appointments, activeTraineeUidForData, traineeRoster]);

  const handleQuickInviteTrainee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInviteEmail.trim()) return;
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const inv = await createFirmInvite({
        firmId: firm.id,
        firmName: firm.name,
        email: quickInviteEmail.trim(),
        role: 'trainee',
        invitedByUid: currentMember.uid,
        invitedByEmail: currentMember.email,
      });
      setQuickInviteEmail('');
      setShowInviteForm(false);
      setStatusMsg(`تم إرسال دعوة متدرب قانوني بنجاح. رمز الدعوة: ${inv.inviteCode}`);
      if (onRefreshFirmMembers) await onRefreshFirmMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إصدار دعوة المتدرب.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgBody.trim()) return;
    const targetUid = isOwnerOrAdmin ? selectedTraineeUid : currentMember.uid;
    const targetName =
      targetUid === 'all'
        ? 'جميع المتدربين'
        : selectedTrainee?.displayName || currentMember.displayName;
    const linkedCase = cases.find((c) => c.id === msgCaseId);

    setBusy(true);
    setError('');
    try {
      await sendTraineeMessage(firm.id, {
        traineeUid: targetUid,
        traineeName: targetName,
        senderUid: currentMember.uid,
        senderName: currentMember.displayName,
        senderRole: currentMember.role,
        body: msgBody.trim(),
        priority: msgPriority,
        ...(linkedCase ? { caseId: linkedCase.id, caseNumber: linkedCase.caseNumber } : {}),
      });
      setMsgBody('');
      setMsgCaseId('');
      setMsgPriority('normal');
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrainee || !taskTitle.trim()) return;
    const linkedCase = cases.find((c) => c.id === taskCaseId);

    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      await createTraineeWorkItem(
        firm.id,
        {
          traineeUid: selectedTrainee.uid,
          traineeName: selectedTrainee.displayName,
          title: taskTitle.trim(),
          instructions: taskInstructions.trim() || 'يرجى التنفيذ وموافاتنا بتقرير الإنجاز.',
          ...(linkedCase
            ? {
                caseId: linkedCase.id,
                caseNumber: linkedCase.caseNumber,
                caseTitle: linkedCase.title,
              }
            : {}),
          priority: taskPriority,
          dueDate: taskDueDate,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
        },
        currentMember.email
      );
      setTaskTitle('');
      setTaskInstructions('');
      setTaskCaseId('');
      setTaskDueDate('');
      setTaskPriority('medium');
      setShowNewTaskForm(false);
      setStatusMsg(`تم إسناد المهمة إلى ${selectedTrainee.displayName} بنجاح.`);
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إسناد المهمة للمتدرب.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerReviewTask = async (task: TraineeWorkItem, nextStatus: TraineeWorkStatus) => {
    setBusy(true);
    setError('');
    try {
      await reviewTraineeWorkItem(firm.id, task.id, {
        status: nextStatus,
        ownerFeedback: ownerFeedbackDrafts[task.id] ?? task.ownerFeedback ?? '',
      });
      setStatusMsg(
        nextStatus === 'approved'
          ? `تم اعتماد إنجاز المهمة: ${task.title}`
          : `تم إعادة المهمة للمتدرب للتعديل: ${task.title}`
      );
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث مراجعة المهمة.');
    } finally {
      setBusy(false);
    }
  };

  const handleTraineeSubmitProgress = async (
    task: TraineeWorkItem,
    nextStatus: 'in_progress' | 'submitted'
  ) => {
    setBusy(true);
    setError('');
    try {
      await updateTraineeWorkProgress(firm.id, task.id, {
        status: nextStatus,
        traineeReport: traineeReportDrafts[task.id] ?? task.traineeReport ?? '',
      });
      setStatusMsg(
        nextStatus === 'submitted'
          ? 'تم تسليم تقرير الإنجاز لمالك المكتب للمراجعة.'
          : 'تم تحديث حالة المهمة إلى قيد التنفيذ.'
      );
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث تقدم المهمة.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTask = async (task: TraineeWorkItem) => {
    setBusy(true);
    setError('');
    try {
      await deleteTraineeWorkItem(firm.id, task.id);
      setStatusMsg(`تم حذف التكليف: ${task.title}`);
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف التكليف.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-400 shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {isOwnerOrAdmin
                ? 'مساحة إشراف مالك المكتب والتواصل مع المتدربين'
                : 'مساحة المتدرب للتواصل مع مالك المكتب ومتابعة التكليفات'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isOwnerOrAdmin
                ? 'إسناد المهام القانونية، التواصل المباشر الفوري، متابعة القضايا والمسودات، واعتماد تقارير الإنجاز للمتدربين.'
                : 'استقبال توجيهات مالك المكتب، رفع تقارير الإنجاز، ومتابعة القضايا والمسودات الموكلة إليك.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadWorkspaceData()}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          {isOwnerOrAdmin && perms.canManageMembers && (
            <button
              type="button"
              onClick={() => setShowInviteForm(!showInviteForm)}
              className="px-3.5 py-1.5 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>دعوة متدرب جديد</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Invite Trainee Box */}
      {showInviteForm && isOwnerOrAdmin && (
        <form
          onSubmit={handleQuickInviteTrainee}
          className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 rounded-xl p-4 flex flex-wrap items-center gap-3 text-xs"
        >
          <span className="font-semibold text-amber-900 dark:text-amber-300">
            إصدار دعوة انضمام بدور «متدرب قانوني»:
          </span>
          <input
            type="email"
            required
            value={quickInviteEmail}
            onChange={(e) => setQuickInviteEmail(e.target.value)}
            placeholder="البريد الإلكتروني (Google) للمتدرب..."
            className="flex-1 min-w-[220px] px-3 py-2 border border-amber-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 bg-slate-900 dark:bg-amber-700 text-white font-medium rounded-lg hover:bg-slate-800"
          >
            إصدار الدعوة
          </button>
        </form>
      )}

      {statusMsg && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">المتدربون النشطون</div>
          <div className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
            {summaryStats.traineesCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">مهام قيد المتابعة</div>
          <div className="text-xl font-bold font-mono-num text-amber-800 dark:text-amber-400 mt-1">
            {summaryStats.openTasksCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">بانتظار مراجعة المالك</div>
          <div className="text-xl font-bold font-mono-num text-indigo-700 dark:text-indigo-400 mt-1">
            {summaryStats.submittedCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">قضايا متابعة المتدربين</div>
          <div className="text-xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
            {summaryStats.activeCasesCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 col-span-2 lg:col-span-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">رسائل غير مقروءة</div>
          <div className="text-xl font-bold font-mono-num text-rose-700 dark:text-rose-400 mt-1">
            {summaryStats.unreadCount}
          </div>
        </div>
      </div>

      {/* Main Supervision Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Roster Sidebar (Visible to Owner/Partner; Trainees see their own channel info) */}
        {isOwnerOrAdmin && (
          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 h-fit">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  فريق المتدربين بالمكتب
                </h3>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAllMembersInRoster}
                  onChange={(e) => setShowAllMembersInRoster(e.target.checked)}
                  className="rounded text-amber-700 focus:ring-amber-600"
                />
                <span>كل الأعضاء</span>
              </label>
            </div>

            {/* Broadcast Channel */}
            <button
              type="button"
              onClick={() => {
                setSelectedTraineeUid('all');
                if (activeSubTab === 'tasks') setActiveSubTab('messages');
              }}
              className={`w-full text-right p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                selectedTraineeUid === 'all'
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700'
                  : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-amber-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-800 text-white shrink-0">
                  <Megaphone className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    تعميمات وتوجيهات للجميع
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    نشر توجيهات لكل متدربي المكتب
                  </div>
                </div>
              </div>
            </button>

            {/* Individual Trainees */}
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {traineeRoster.length === 0 ? (
                <div className="p-4 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl space-y-2">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    لا يوجد متدربون مسجلون حالياً بدور «متدرب قانوني» أو «مساعد قانوني».
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowInviteForm(true)}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-800 text-white rounded-lg hover:bg-amber-900 inline-flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>دعوة متدرب الآن</span>
                  </button>
                </div>
              ) : (
                traineeRoster.map((tr) => {
                  const st = metricsByTrainee[tr.uid] || {
                    pendingTasks: 0,
                    submittedTasks: 0,
                    unreadMessages: 0,
                    assignedCases: 0,
                    draftsCount: 0,
                  };
                  const isSelected = selectedTraineeUid === tr.uid;
                  return (
                    <button
                      key={tr.uid}
                      type="button"
                      onClick={() => setSelectedTraineeUid(tr.uid)}
                      className={`w-full text-right p-3 rounded-xl border transition-colors space-y-2 ${
                        isSelected
                          ? 'bg-slate-900 dark:bg-amber-950/50 border-slate-900 dark:border-amber-600 text-white'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-amber-400'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div
                            className={`text-xs font-bold ${
                              isSelected ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {tr.displayName}
                          </div>
                          <div
                            className={`text-[11px] ${
                              isSelected ? 'text-amber-300' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {ROLE_LABELS_AR[tr.role]}
                          </div>
                        </div>
                        {st.unreadMessages > 0 && (
                          <span className="px-2 py-0.5 text-[10px] font-bold font-mono-num bg-rose-600 text-white rounded-full">
                            {st.unreadMessages} رسالة
                          </span>
                        )}
                      </div>

                      <div
                        className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono-num ${
                          isSelected ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <span>قضايا: {st.assignedCases}</span>
                        <span>مهام: {st.pendingTasks}</span>
                        <span>مسودات: {st.draftsCount}</span>
                        {st.submittedTasks > 0 && (
                          <span className="text-amber-400 font-bold">
                            للمراجعة: {st.submittedTasks}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Workspace Active Pane */}
        <div
          className={`${
            isOwnerOrAdmin ? 'lg:col-span-8' : 'lg:col-span-12'
          } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4`}
        >
          {/* Active Target Header + Sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {!isOwnerOrAdmin
                  ? `ملف متابعتك مع مالك المكتب (${firm.name})`
                  : selectedTraineeUid === 'all'
                  ? 'قناة التعميمات العامة وملخص أعمال جميع المتدربين'
                  : `متابعة المتدرب: ${selectedTrainee?.displayName || ''}`}
              </h3>
              {selectedTrainee && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedTrainee.email} · {ROLE_LABELS_AR[selectedTrainee.role]}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveSubTab('messages')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                  activeSubTab === 'messages'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>التواصل المباشر ({threadMessages.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('tasks')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                  activeSubTab === 'tasks'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>المهام والتكليفات ({selectedTraineeTasks.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('worklog')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                  activeSubTab === 'worklog'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5" />
                <span>
                  القضايا والمسودات ({selectedTraineeCases.length + selectedTraineeDrafts.length})
                </span>
              </button>
            </div>
          </div>

          {/* SUB-TAB 1: Direct Communication Thread */}
          {activeSubTab === 'messages' && (
            <div className="space-y-4">
              <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 h-[360px] overflow-y-auto space-y-3">
                {threadMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 text-xs space-y-1">
                    <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700" />
                    <p>لا توجد رسائل مسجلة في هذه القناة حتى الآن.</p>
                    <p className="text-[11px]">
                      ابدأ بإرسال توجيه قانوني أو رسالة متابعة فورية.
                    </p>
                  </div>
                ) : (
                  threadMessages.map((msg) => {
                    const isMine = msg.senderUid === currentMember.uid;
                    const isBroadcast = msg.traineeUid === 'all';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl p-3 text-xs space-y-1.5 border ${
                            isBroadcast
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                              : isMine
                              ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-700'
                              : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 text-[10px] opacity-85">
                            <span className="font-bold">
                              {msg.senderName} ({ROLE_LABELS_AR[msg.senderRole]})
                              {isBroadcast ? ' · تعميم عام' : ''}
                            </span>
                            <span className="font-mono-num">{formatMessageTime(msg.createdAt)}</span>
                          </div>

                          {msg.priority === 'urgent' && (
                            <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-rose-600 text-white rounded">
                              توجيه عاجل
                            </span>
                          )}

                          <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>

                          {msg.caseNumber && (
                            <div className="text-[10px] pt-1 border-t border-white/20 dark:border-slate-700/60 opacity-90">
                              مرتبط بالقضية رقم: {msg.caseNumber}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSendMessage} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={msgCaseId}
                    onChange={(e) => setMsgCaseId(e.target.value)}
                    className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">بدون ربط بقضية محددة</option>
                    {cases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.caseNumber} — {c.title}
                      </option>
                    ))}
                  </select>
                  <select
                    value={msgPriority}
                    onChange={(e) => setMsgPriority(e.target.value as 'normal' | 'urgent')}
                    className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="normal">أهمية الرسالة: عادية</option>
                    <option value="urgent">أهمية الرسالة: عاجلة / أولوية قصوى</option>
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    required
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    placeholder={
                      isOwnerOrAdmin
                        ? selectedTraineeUid === 'all'
                          ? 'اكتب تعميماً أو توجيهاً عاماً لكل المتدربين...'
                          : `اكتب رسالة أو توجيهاً مباشراً إلى ${selectedTrainee?.displayName || 'المتدرب'}...`
                        : 'اكتب استفساراً أو إفادة لمالك المكتب...'
                    }
                    className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={busy || !msgBody.trim()}
                    className="px-4 py-2 bg-amber-800 dark:bg-amber-600 text-white font-medium rounded-lg hover:bg-amber-900 disabled:opacity-50 flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إرسال</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* SUB-TAB 2: Supervised Tasks & Progress Review */}
          {activeSubTab === 'tasks' && (
            <div className="space-y-4">
              {isOwnerOrAdmin && selectedTrainee && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    تكليفات العمل الموجهة إلى: <strong>{selectedTrainee.displayName}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNewTaskForm(!showNewTaskForm)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إسناد مهمة جديدة للمتدرب</span>
                  </button>
                </div>
              )}

              {isOwnerOrAdmin && selectedTraineeUid === 'all' && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                  يتم عرض جميع المهام المسندة لكافة المتدربين. لإسناد مهمة جديدة، اختر متدرباً محدداً من القائمة الجانبية.
                </div>
              )}

              {showNewTaskForm && isOwnerOrAdmin && selectedTrainee && (
                <form
                  onSubmit={handleCreateTask}
                  className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        عنوان المهمة / التكليف
                      </label>
                      <input
                        type="text"
                        required
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="مثال: تجهيز مسودة رد على الدعوى وإرفاق السوابق..."
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        ربط بقضية (اختياري)
                      </label>
                      <select
                        value={taskCaseId}
                        onChange={(e) => setTaskCaseId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">مهمة مكتبية / تدريبية عامة</option>
                        {cases.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.caseNumber} — {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        الأولوية
                      </label>
                      <select
                        value={taskPriority}
                        onChange={(e) =>
                          setTaskPriority(e.target.value as TraineeWorkItem['priority'])
                        }
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        <option value="low">منخفضة</option>
                        <option value="medium">متوسطة</option>
                        <option value="high">عالية</option>
                        <option value="urgent">عاجلة</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        تاريخ الاستحقاق
                      </label>
                      <input
                        type="date"
                        value={taskDueDate}
                        onChange={(e) => setTaskDueDate(e.target.value)}
                        className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      التعليمات والإرشادات للمتدرب
                    </label>
                    <textarea
                      rows={2}
                      value={taskInstructions}
                      onChange={(e) => setTaskInstructions(e.target.value)}
                      placeholder="تفاصيل المطلوب من المتدرب والمواد القانونية الموصى بمراجعتها..."
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewTaskForm(false)}
                      className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-1.5 bg-amber-800 text-white font-medium rounded-lg hover:bg-amber-900"
                    >
                      اعتماد وإسناد المهمة
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3 max-h-[520px] overflow-y-auto">
                {selectedTraineeTasks.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                    لا توجد مهام مسجلة حالياً في هذا القسم.
                  </p>
                ) : (
                  selectedTraineeTasks.map((task) => {
                    const statusColor =
                      task.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                        : task.status === 'submitted'
                        ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800'
                        : task.status === 'revision_requested'
                        ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                        : 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800';

                    return (
                      <div
                        key={task.id}
                        className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                                {task.title}
                              </span>
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${statusColor}`}>
                                {TRAINEE_WORK_STATUS_LABELS_AR[task.status]}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                الأولوية: {PRIORITY_LABELS_AR[task.priority]}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>المتدرب: {task.traineeName}</span>
                              {task.caseNumber && (
                                <span>
                                  القضية: {task.caseNumber} ({task.caseTitle})
                                </span>
                              )}
                              {task.dueDate && (
                                <span className="font-mono-num">الاستحقاق: {task.dueDate}</span>
                              )}
                            </div>
                          </div>

                          {isOwnerOrAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteTask(task)}
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              title="حذف المهمة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {task.instructions && (
                          <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 leading-relaxed">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              تعليمات المالك:{' '}
                            </span>
                            {task.instructions}
                          </div>
                        )}

                        {task.traineeReport && (
                          <div className="p-2.5 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 rounded-lg text-indigo-950 dark:text-indigo-200 leading-relaxed">
                            <span className="font-semibold">تقرير إنجاز المتدرب: </span>
                            {task.traineeReport}
                          </div>
                        )}

                        {task.ownerFeedback && (
                          <div className="p-2.5 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-lg text-amber-950 dark:text-amber-200 leading-relaxed">
                            <span className="font-semibold">ملاحظات مالك المكتب: </span>
                            {task.ownerFeedback}
                          </div>
                        )}

                        {/* Owner Supervision Controls */}
                        {isOwnerOrAdmin && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                value={ownerFeedbackDrafts[task.id] ?? ''}
                                onChange={(e) =>
                                  setOwnerFeedbackDrafts((prev) => ({
                                    ...prev,
                                    [task.id]: e.target.value,
                                  }))
                                }
                                placeholder="أضف ملاحظة أو توجيهاً للمتدرب حول هذا الإنجاز..."
                                className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleOwnerReviewTask(task, 'approved')}
                                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-medium rounded-lg flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>اعتماد الإنجاز</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleOwnerReviewTask(task, 'revision_requested')
                                  }
                                  className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-medium rounded-lg flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>طلب تعديل</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Trainee Submission Controls */}
                        {!isOwnerOrAdmin &&
                          task.traineeUid === currentMember.uid &&
                          task.status !== 'approved' && (
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                              <textarea
                                rows={2}
                                value={traineeReportDrafts[task.id] ?? ''}
                                onChange={(e) =>
                                  setTraineeReportDrafts((prev) => ({
                                    ...prev,
                                    [task.id]: e.target.value,
                                  }))
                                }
                                placeholder="اكتب تقرير ما تم إنجازه أو الملاحظات الميدانية لرفعه لمالك المكتب..."
                                className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleTraineeSubmitProgress(task, 'in_progress')
                                  }
                                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>حفظ التقدم (قيد التنفيذ)</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleTraineeSubmitProgress(task, 'submitted')
                                  }
                                  className="px-3 py-1.5 bg-amber-800 hover:bg-amber-900 text-white font-medium rounded-lg flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>رفع الإنجاز لمراجعة المالك</span>
                                </button>
                              </div>
                            </div>
                          )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 3: Live Trainee Casework, Drafts & Appointments */}
          {activeSubTab === 'worklog' && (
            <div className="space-y-5 text-xs">
              {/* Assigned Cases */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>القضايا المسندة لمتابعة المتدرب ({selectedTraineeCases.length})</span>
                </h4>
                {selectedTraineeCases.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400 p-3 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    لا توجد قضايا مسندة لمتابعة هذا المتدرب حالياً.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {selectedTraineeCases.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {c.caseNumber} — {c.title}
                          </span>
                          <span className="text-[11px] font-medium text-amber-800 dark:text-amber-400">
                            {CASE_STATUS_LABELS_AR[c.status]}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {c.court} · الموكل: {c.clientName}
                        </div>
                        {c.followUpByName && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            المتابع: {c.followUpByName}
                          </div>
                        )}
                        {c.requiredLawyerAction && (
                          <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
                            الإجراء المطلوب: {c.requiredLawyerAction}
                          </div>
                        )}
                        {c.nextHearingDate && (
                          <div className="text-[11px] font-mono-num text-emerald-700 dark:text-emerald-400">
                            الجلسة القادمة: {c.nextHearingDate}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Trainee Authored Drafts */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <FilePenLine className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>العرائض والمذكرات المحررة ({selectedTraineeDrafts.length})</span>
                </h4>
                {selectedTraineeDrafts.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400 p-3 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    لم يتم تحرير مسودات من هذا المتدرب بعد.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedTraineeDrafts.map((d) => (
                      <div
                        key={d.id}
                        className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {d.docType} — {d.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                            الإصدار {d.version} ·{' '}
                            {d.status === 'approved' ? 'معتمد من المحامي' : 'مسودة بانتظار المراجعة'}
                          </div>
                        </div>
                        {onOpenDraftInEditor && (
                          <button
                            type="button"
                            onClick={() => onOpenDraftInEditor(d.id)}
                            className="px-3 py-1.5 text-[11px] font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800"
                          >
                            مراجعة في المحرر
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Scheduled Appointments */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                  <span>المواعيد والجلسات المجدولة ({selectedTraineeAppointments.length})</span>
                </h4>
                {selectedTraineeAppointments.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400 p-3 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    لا توجد مواعيد قادمة مجدولة لهذا المتدرب.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedTraineeAppointments.map((apt) => (
                      <div
                        key={apt.id}
                        className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {apt.title}
                          </span>
                          {apt.location && (
                            <span className="text-slate-500 dark:text-slate-400 mr-2">
                              · {apt.location}
                            </span>
                          )}
                        </div>
                        <span className="font-mono-num text-[11px] text-amber-800 dark:text-amber-400">
                          {apt.date}
                          {apt.startTime ? ` · ${apt.startTime}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
