import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Edit3,
  FileDown,
  FileText,
  Gavel,
  LayoutGrid,
  Megaphone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Square,
  Table2,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  escapeHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import {
  createTraineeWorkItem,
  deleteFirmWorkScheduleItem,
  listFirmWorkSchedules,
  markFirmWorkSchedulesSentToTrainees,
  saveFirmWorkScheduleItem,
  sendTraineeMessage,
  updateFirmWorkScheduleStatus,
} from '../services/firmService.ts';
import {
  ROLE_LABELS_AR,
  ROLE_PERMISSIONS,
  WORK_SCHEDULE_STATUS_LABELS_AR,
  WORK_SCHEDULE_TYPE_LABELS_AR,
  type Firm,
  type FirmMember,
  type FirmWorkScheduleItem,
  type LegalCase,
  type WorkScheduleItemType,
  type WorkScheduleStatus,
} from '../types/legal.ts';

interface FirmSchedulePlannerPanelProps {
  firm: Firm;
  currentMember: FirmMember;
  members: FirmMember[];
  cases: LegalCase[];
}

const QUICK_COURTS_AR = [
  'المحكمة التجارية بأمانة العاصمة',
  'محكمة غرب الأمانة الابتدائية',
  'محكمة شرق الأمانة الابتدائية',
  'محكمة استئناف أمانة العاصمة',
  'المحكمة العليا للجمهورية',
];

const QUICK_ACTIONS_AR = [
  'حضور الجلسة وتقديم الرد والمرافعة',
  'إيداع حافظة المستندات الأصلية',
  'قيد الدعوى وسداد الرسوم القضائية',
  'استلام صورة الحكم ودراسة الاستئناف',
  'متابعة إعلان الخصم واستلام محضر التبليغ',
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildSchedulePdfHtml(params: {
  firm: Firm;
  items: FirmWorkScheduleItem[];
}): string {
  const lh = resolveFirmLetterhead(params.firm);
  const logoHtml = lh.logoBase64
    ? `<img src="${escapeHtml(lh.logoBase64)}" class="logo" alt="شعار المكتب" />`
    : '<div style="width:72px"></div>';

  const rowsHtml = params.items
    .map((item, idx) => {
      const dateStr = `${item.scheduledDate}${item.scheduledTime ? ` · ${item.scheduledTime}` : ''}`;
      const courtStr = `${item.court}${item.circuit ? ` (${item.circuit})` : ''}`;
      const caseStr = item.caseNumber ? ` — قضية ${item.caseNumber}` : '';
      return `<tr>
        <td style="text-align:center;font-weight:700">${idx + 1}</td>
        <td>${escapeHtml(WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType])}</td>
        <td><strong>${escapeHtml(item.title)}</strong>${escapeHtml(caseStr)}</td>
        <td>${escapeHtml(dateStr)}</td>
        <td>${escapeHtml(courtStr)}</td>
        <td>${escapeHtml(item.assignedLawyerName)}</td>
        <td>${escapeHtml(item.requiredAction)}</td>
        <td>${escapeHtml(WORK_SCHEDULE_STATUS_LABELS_AR[item.status])}</td>
      </tr>`;
    })
    .join('');

  return `
    <div class="header">
      ${logoHtml}
      <div class="header-main">
        <div class="firm-name">${escapeHtml(lh.firmName)}</div>
        <div class="firm-sub">${escapeHtml(lh.subtitle)}</div>
      </div>
      <div style="width:72px"></div>
    </div>
    <div class="badge-line badge-ok">
      كشف رسمي بالأعمال والجلسات والمهام القضائية · عدد البنود: ${params.items.length}
    </div>
    <h1>جدول متابعة الأعمال والجلسات والمحاكم</h1>
    <table>
      <thead>
        <tr>
          <th style="width:4%">م</th>
          <th style="width:11%">النوع</th>
          <th style="width:18%">العمل / الجلسة</th>
          <th style="width:12%">التاريخ والوقت</th>
          <th style="width:16%">المحكمة / الجهة</th>
          <th style="width:13%">المحامي المتابع</th>
          <th style="width:18%">الإجراء الذي سيتم فيها</th>
          <th style="width:8%">الحالة</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="8" style="text-align:center">لا توجد بنود مضافة</td></tr>'}
      </tbody>
    </table>
    <div class="footer-sign">
      <div>تاريخ الإصدار: ${escapeHtml(new Date().toLocaleDateString('ar-YE'))}</div>
      <div class="stamp-box">${escapeHtml(lh.stampText)}</div>
    </div>
    <div class="footer-note">${escapeHtml(lh.footerNote)}</div>
  `;
}

export const FirmSchedulePlannerPanel: React.FC<FirmSchedulePlannerPanelProps> = ({
  firm,
  currentMember,
  members,
  cases,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const canManage = perms.canManageFirm;

  const [items, setItems] = useState<FirmWorkScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  // Form Boxes State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [itemType, setItemType] = useState<WorkScheduleItemType>('hearing');
  const [title, setTitle] = useState('');
  const [caseId, setCaseId] = useState('');
  const [scheduledDate, setScheduledDate] = useState(getTodayIso());
  const [scheduledTime, setScheduledTime] = useState('09:00');
  const [court, setCourt] = useState('');
  const [circuit, setCircuit] = useState('');
  const [assignedLawyerUid, setAssignedLawyerUid] = useState(currentMember.uid);
  const [assignedLawyerName, setAssignedLawyerName] = useState(
    currentMember.displayName || 'مالك المكتب'
  );
  const [requiredAction, setRequiredAction] = useState('');
  const [status, setStatus] = useState<WorkScheduleStatus>('scheduled');

  // View, Selection & Filters
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<WorkScheduleItemType | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<WorkScheduleStatus | 'all'>('all');
  const [filterLawyer, setFilterLawyer] = useState('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Trainees Dispatch Box
  const [showTraineeDispatch, setShowTraineeDispatch] = useState(false);
  const [dispatchTargetUid, setDispatchTargetUid] = useState('all');
  const [dispatchAlsoCreateTasks, setDispatchAlsoCreateTasks] = useState(true);
  const [dispatchPriority, setDispatchPriority] = useState<'normal' | 'urgent'>('urgent');
  const [dispatchNote, setDispatchNote] = useState('');
  const [sendingToTrainees, setSendingToTrainees] = useState(false);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const traineeMembers = useMemo(
    () =>
      activeMembers.filter((m) => m.role === 'trainee' || m.role === 'paralegal'),
    [activeMembers]
  );

  const loadSchedules = async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listFirmWorkSchedules(firm.id);
      setItems(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل جدول الأعمال والجلسات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSchedules();
  }, [firm.id]);

  const resetFormBoxes = () => {
    setEditingId(null);
    setItemType('hearing');
    setTitle('');
    setCaseId('');
    setScheduledDate(getTodayIso());
    setScheduledTime('09:00');
    setCourt('');
    setCircuit('');
    setAssignedLawyerUid(currentMember.uid);
    setAssignedLawyerName(currentMember.displayName || 'مالك المكتب');
    setRequiredAction('');
    setStatus('scheduled');
  };

  const handleSelectCase = (selectedCaseId: string) => {
    setCaseId(selectedCaseId);
    const found = cases.find((c) => c.id === selectedCaseId);
    if (!found) return;
    if (!title.trim()) {
      setTitle(`${itemType === 'hearing' ? 'جلسة' : 'متابعة'}: ${found.title}`);
    }
    if (!court.trim() && found.court) setCourt(found.court);
    if (!circuit.trim() && found.circuit) setCircuit(found.circuit);
    if (found.nextHearingDate) setScheduledDate(found.nextHearingDate);
    if (found.leadLawyerUid) {
      setAssignedLawyerUid(found.leadLawyerUid);
      setAssignedLawyerName(found.leadLawyerName);
    }
    if (!requiredAction.trim() && found.requiredLawyerAction) {
      setRequiredAction(found.requiredLawyerAction);
    }
  };

  const handleSelectLawyerMember = (uid: string) => {
    setAssignedLawyerUid(uid);
    if (uid === 'custom') {
      setAssignedLawyerName('');
      return;
    }
    const found = activeMembers.find((m) => m.uid === uid);
    if (found) {
      setAssignedLawyerName(found.displayName);
    }
  };

  const handleEditItem = (item: FirmWorkScheduleItem) => {
    setEditingId(item.id);
    setItemType(item.itemType);
    setTitle(item.title);
    setCaseId(item.caseId || '');
    setScheduledDate(item.scheduledDate);
    setScheduledTime(item.scheduledTime || '');
    setCourt(item.court);
    setCircuit(item.circuit || '');
    setAssignedLawyerUid(item.assignedLawyerUid || 'custom');
    setAssignedLawyerName(item.assignedLawyerName);
    setRequiredAction(item.requiredAction);
    setStatus(item.status);
    setStatusMsg('');
    setError('');
  };

  const handleSaveBoxItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (title.trim().length < 2) {
      setError('يرجى إدخال عنوان العمل أو الجلسة.');
      return;
    }
    if (!scheduledDate.trim()) {
      setError('يرجى تحديد التاريخ.');
      return;
    }
    if (court.trim().length < 2) {
      setError('يرجى تحديد المحكمة أو الجهة التي يُعقد فيها العمل/الجلسة.');
      return;
    }
    if (!assignedLawyerName.trim()) {
      setError('يرجى تحديد المحامي الذي يتولى المتابعة.');
      return;
    }
    if (requiredAction.trim().length < 2) {
      setError('يرجى تعبئة خانة الإجراء الذي سيتم فيها.');
      return;
    }

    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const linkedCase = cases.find((c) => c.id === caseId);
      const existingItem = editingId ? items.find((i) => i.id === editingId) : undefined;
      await saveFirmWorkScheduleItem(
        firm.id,
        {
          ...(editingId ? { id: editingId } : {}),
          itemType,
          title: title.trim(),
          scheduledDate: scheduledDate.trim(),
          scheduledTime: scheduledTime.trim() || undefined,
          court: court.trim(),
          circuit: circuit.trim() || undefined,
          assignedLawyerUid:
            assignedLawyerUid && assignedLawyerUid !== 'custom' ? assignedLawyerUid : undefined,
          assignedLawyerName: assignedLawyerName.trim(),
          requiredAction: requiredAction.trim(),
          caseId: linkedCase?.id,
          caseNumber: linkedCase?.caseNumber,
          caseTitle: linkedCase?.title,
          status,
          sentToTraineesNote: existingItem?.sentToTraineesNote,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName || 'مالك المكتب',
        },
        currentMember.email
      );
      setStatusMsg(
        editingId
          ? 'تم تحديث بيانات العمل/الجلسة في الجدول بنجاح.'
          : 'تمت إضافة العمل/الجلسة وتفاصيل الإجراء إلى جدول المكتب.'
      );
      resetFormBoxes();
      await loadSchedules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ البند.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: WorkScheduleStatus) => {
    if (!canManage) return;
    setError('');
    try {
      await updateFirmWorkScheduleStatus(firm.id, id, nextStatus);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: nextStatus } : it)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!canManage) return;
    setBusy(true);
    setError('');
    try {
      await deleteFirmWorkScheduleItem(firm.id, id);
      setItems((prev) => prev.filter((it) => it.id !== id));
      setSelectedIds((prev) => prev.filter((sid) => sid !== id));
      setConfirmDeleteId(null);
      setStatusMsg('تم حذف البند من جدول الأعمال والجلسات.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف البند.');
    } finally {
      setBusy(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterType !== 'all' && item.itemType !== filterType) return false;
      if (filterStatus !== 'all' && item.status !== filterStatus) return false;
      if (filterLawyer !== 'all' && item.assignedLawyerName !== filterLawyer) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !item.court.toLowerCase().includes(q) &&
        !item.assignedLawyerName.toLowerCase().includes(q) &&
        !item.requiredAction.toLowerCase().includes(q) &&
        !(item.caseNumber || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, searchQuery, filterType, filterStatus, filterLawyer]);

  const targetItemsForActions = useMemo(() => {
    if (selectedIds.length === 0) return filteredItems;
    const selectedSet = new Set(selectedIds);
    const chosen = filteredItems.filter((it) => selectedSet.has(it.id));
    return chosen.length > 0 ? chosen : filteredItems;
  }, [filteredItems, selectedIds]);

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (filteredItems.length === 0) return;
    const allSelected = filteredItems.every((it) => selectedIds.includes(it.id));
    setSelectedIds(allSelected ? [] : filteredItems.map((it) => it.id));
  };

  const handleExportPdf = () => {
    if (targetItemsForActions.length === 0) {
      setError('لا توجد بنود في الجدول لتصديرها إلى PDF.');
      return;
    }
    setError('');
    const html = buildSchedulePdfHtml({
      firm,
      items: targetItemsForActions,
    });
    printOfficialHtmlDocument(html, `جدول الأعمال والجلسات - ${firm.name}`);
  };

  const handleExportWord = async () => {
    if (targetItemsForActions.length === 0) {
      setError('لا توجد بنود في الجدول لتصديرها إلى Word.');
      return;
    }
    setExportingWord(true);
    setError('');
    setStatusMsg('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('يرجى تسجيل الدخول لتصدير ملف Word.');
      }
      const lh = resolveFirmLetterhead(firm);
      const tableColumns = [
        'م',
        'النوع',
        'العمل / الجلسة',
        'التاريخ والوقت',
        'المحكمة / الجهة',
        'المحامي المتابع',
        'الإجراء المطلوب',
        'الحالة',
      ];
      const tableRows = targetItemsForActions.map((item, idx) => [
        String(idx + 1),
        WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType],
        `${item.title}${item.caseNumber ? ` (قضية ${item.caseNumber})` : ''}`,
        `${item.scheduledDate}${item.scheduledTime ? ` - ${item.scheduledTime}` : ''}`,
        `${item.court}${item.circuit ? ` (${item.circuit})` : ''}`,
        item.assignedLawyerName,
        item.requiredAction,
        WORK_SCHEDULE_STATUS_LABELS_AR[item.status],
      ]);

      const contentLines = targetItemsForActions
        .map(
          (item, idx) =>
            `${idx + 1}. ${item.title} (${WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType]}) — التاريخ: ${item.scheduledDate}${item.scheduledTime ? ` ${item.scheduledTime}` : ''} — المحكمة: ${item.court} — المحامي المتابع: ${item.assignedLawyerName} — الإجراء: ${item.requiredAction}`
        )
        .join('\n');

      const resp = await fetch('/api/export/docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: `جدول الأعمال والجلسات والمحاكم (${targetItemsForActions.length} بنود)`,
          docType: 'جدول عمل وجلسات رسمي',
          firmName: lh.firmName,
          firmSubtitle: lh.subtitle,
          footerNote: lh.footerNote,
          stampText: lh.stampText,
          logoBase64: lh.logoBase64,
          status: 'approved',
          statusLabel: `صادر من إدارة ${firm.name} · تاريخ الإصدار: ${getTodayIso()}`,
          hideDraftBanner: true,
          summaryRows: [
            { label: 'اسم المكتب', value: firm.name },
            { label: 'إجمالي البنود المصدرة', value: `${targetItemsForActions.length} بنود` },
            { label: 'أعدّ الجدول', value: currentMember.displayName || 'مالك المكتب' },
          ],
          tableColumns,
          tableRows,
          version: 1,
          content: `ملخص تفصيلي للجدول:\n${contentLines}`,
          citations: [],
        }),
      });

      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'تعذر إنشاء ملف Word.');
      }

      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `جدول-الاعمال-والجلسات-${getTodayIso()}.docx`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('تم تصدير جدول الأعمال والجلسات إلى ملف Word (.docx) بترويسة المكتب.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير ملف Word.');
    } finally {
      setExportingWord(false);
    }
  };

  const dispatchItemsToTrainees = async (itemsToSend: FirmWorkScheduleItem[]) => {
    if (!canManage || itemsToSend.length === 0) return;
    setSendingToTrainees(true);
    setError('');
    setStatusMsg('');
    try {
      const targetMember =
        dispatchTargetUid === 'all'
          ? null
          : traineeMembers.find((m) => m.uid === dispatchTargetUid) ||
            activeMembers.find((m) => m.uid === dispatchTargetUid) ||
            null;

      const targetName = targetMember
        ? targetMember.displayName
        : 'تعميم عام لجميع المتدربين';

      const formattedBody = [
        `📋 جدول الأعمال والجلسات المعتمد من مالك المكتب (${itemsToSend.length} بنود):`,
        dispatchNote.trim() ? `ملاحظة الإدارة: ${dispatchNote.trim()}` : '',
        '',
        ...itemsToSend.map(
          (item, idx) =>
            `${idx + 1}) 【${WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType]}】 ${item.title}\n` +
            `   • التاريخ: ${item.scheduledDate}${item.scheduledTime ? ` (${item.scheduledTime})` : ''}\n` +
            `   • المحكمة: ${item.court}${item.circuit ? ` — ${item.circuit}` : ''}\n` +
            `   • المحامي المتابع: ${item.assignedLawyerName}\n` +
            `   • الإجراء المطلوب: ${item.requiredAction}`
        ),
      ]
        .filter((line) => line !== '')
        .join('\n');

      await sendTraineeMessage(firm.id, {
        traineeUid: targetMember ? targetMember.uid : 'all',
        traineeName: targetName,
        senderUid: currentMember.uid,
        senderName: currentMember.displayName || 'مالك المكتب',
        senderRole: currentMember.role,
        body: formattedBody.slice(0, 3950),
        priority: dispatchPriority,
        ...(itemsToSend.length === 1 && itemsToSend[0].caseId
          ? {
              caseId: itemsToSend[0].caseId,
              caseNumber: itemsToSend[0].caseNumber,
            }
          : {}),
      });

      let tasksCreated = 0;
      if (targetMember && dispatchAlsoCreateTasks) {
        for (const item of itemsToSend.slice(0, 15)) {
          await createTraineeWorkItem(
            firm.id,
            {
              traineeUid: targetMember.uid,
              traineeName: targetMember.displayName,
              title: `${WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType]}: ${item.title}`.slice(0, 240),
              instructions:
                `المحكمة: ${item.court}${item.circuit ? ` (${item.circuit})` : ''}\n` +
                `التاريخ: ${item.scheduledDate}${item.scheduledTime ? ` ${item.scheduledTime}` : ''}\n` +
                `المحامي المتابع: ${item.assignedLawyerName}\n` +
                `الإجراء المطلوب تنفيذه: ${item.requiredAction}`,
              caseId: item.caseId,
              caseNumber: item.caseNumber,
              caseTitle: item.caseTitle,
              priority: dispatchPriority === 'urgent' ? 'urgent' : 'high',
              dueDate: item.scheduledDate,
              createdByUid: currentMember.uid,
              createdByName: currentMember.displayName || 'مالك المكتب',
            },
            currentMember.email
          );
          tasksCreated += 1;
        }
      }

      const sentNote = `أُرسل إلى ${targetMember ? targetMember.displayName : 'جميع المتدربين'} (${getTodayIso()})`;
      await markFirmWorkSchedulesSentToTrainees(
        firm.id,
        itemsToSend.map((it) => it.id),
        sentNote
      );

      setItems((prev) =>
        prev.map((it) =>
          itemsToSend.some((s) => s.id === it.id) ? { ...it, sentToTraineesNote: sentNote } : it
        )
      );

      setStatusMsg(
        tasksCreated > 0
          ? `تم إرسال ${itemsToSend.length} بند إلى (${targetName}) وإنشاء ${tasksCreated} مهمة متابعة في مساحة المتدربين.`
          : `تم إرسال ${itemsToSend.length} بند بنجاح إلى (${targetName}) في مساحة المتدربين.`
      );
      setShowTraineeDispatch(false);
      setDispatchNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الجدول إلى المتدربين.');
    } finally {
      setSendingToTrainees(false);
    }
  };

  const lawyerFilterOptions = useMemo(() => {
    const names = new Set<string>();
    for (const it of items) {
      if (it.assignedLawyerName) names.add(it.assignedLawyerName);
    }
    return Array.from(names);
  }, [items]);

  const stats = useMemo(() => {
    return {
      total: items.length,
      hearings: items.filter((i) => i.itemType === 'hearing').length,
      works: items.filter((i) => i.itemType !== 'hearing').length,
      completed: items.filter((i) => i.status === 'completed').length,
    };
  }, [items]);

  return (
    <div className="space-y-5">
      {/* Header & Main Export/Send Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                نموذج توزيع الأعمال والجلسات والمحاكم
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                عبّئ المربعات التالية لتحديد الأعمال والجلسات وتواريخها والمحاكم والمحامي المتابع والإجراء المطلوب، ثم صدّرها Word أو PDF أو أرسلها للمتدربين.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportWord()}
              disabled={exportingWord || targetItemsForActions.length === 0}
              className="px-3.5 py-2 text-xs font-semibold bg-blue-700 dark:bg-blue-600 text-white rounded-lg hover:bg-blue-800 dark:hover:bg-blue-500 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{exportingWord ? 'جارٍ التصدير...' : 'تصدير Word'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={targetItemsForActions.length === 0}
              className="px-3.5 py-2 text-xs font-semibold bg-slate-800 dark:bg-slate-700 text-white rounded-lg hover:bg-slate-900 dark:hover:bg-slate-600 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>تصدير PDF</span>
            </button>

            {canManage && (
              <button
                type="button"
                onClick={() => setShowTraineeDispatch((v) => !v)}
                disabled={targetItemsForActions.length === 0}
                className="px-3.5 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>
                  إرسال للمتدربين ({selectedIds.length > 0 ? selectedIds.length : targetItemsForActions.length})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* KPI Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي البنود المجدولة</div>
            <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-0.5">
              {stats.total}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50">
            <div className="text-[11px] text-amber-800 dark:text-amber-300">جلسات المحاكم</div>
            <div className="text-lg font-bold font-mono-num text-amber-950 dark:text-amber-200 mt-0.5">
              {stats.hearings}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/50">
            <div className="text-[11px] text-blue-700 dark:text-blue-300">الأعمال والمتابعات</div>
            <div className="text-lg font-bold font-mono-num text-blue-900 dark:text-blue-200 mt-0.5">
              {stats.works}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300">بنود منجزة</div>
            <div className="text-lg font-bold font-mono-num text-emerald-900 dark:text-emerald-200 mt-0.5">
              {stats.completed}
            </div>
          </div>
        </div>
      </div>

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

      {/* Trainees Dispatch Box */}
      {showTraineeDispatch && canManage && (
        <div className="bg-amber-50/60 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-800/70 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-amber-800 dark:text-amber-300" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                إرسال بنود الجدول إلى المتدربين ({targetItemsForActions.length} بنود محددة للإرسال)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowTraineeDispatch(false)}
              className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                المستلم في مساحة المتدربين
              </label>
              <select
                value={dispatchTargetUid}
                onChange={(e) => setDispatchTargetUid(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">جميع المتدربين (تعميم جماعي)</option>
                {traineeMembers.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName} ({ROLE_LABELS_AR[m.role]})
                  </option>
                ))}
                {activeMembers
                  .filter((m) => m.role !== 'trainee' && m.role !== 'paralegal' && m.role !== 'owner')
                  .map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName} ({ROLE_LABELS_AR[m.role]})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                أهمية الإشعار
              </label>
              <select
                value={dispatchPriority}
                onChange={(e) => setDispatchPriority(e.target.value as 'normal' | 'urgent')}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="urgent">عاجل ومهم</option>
                <option value="normal">اعتيادي</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                توجيه إضافي من مالك المكتب (اختياري)
              </label>
              <input
                type="text"
                value={dispatchNote}
                onChange={(e) => setDispatchNote(e.target.value)}
                placeholder="مثال: يرجى تجهيز الملفات قبل الثامنة صباحاً"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {dispatchTargetUid !== 'all' && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dispatchAlsoCreateTasks}
                onChange={(e) => setDispatchAlsoCreateTasks(e.target.checked)}
                className="rounded border-slate-300 text-amber-700"
              />
              <span>
                تحويل كل بند إلى مهمة متابعة رسمية في قائمة أعمال المتدرب المحدد أيضاً
              </span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowTraineeDispatch(false)}
              className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={sendingToTrainees}
              onClick={() => void dispatchItemsToTrainees(targetItemsForActions)}
              className="px-4 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingToTrainees ? 'جارٍ الإرسال...' : 'تأكيد الإرسال للمتدربين'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Owner Fillable Structured Visual Boxes */}
      {canManage && (
        <form
          onSubmit={handleSaveBoxItem}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-amber-800 dark:text-amber-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingId
                  ? 'تعديل مربعات العمل / الجلسة المحددة'
                  : 'مربعات تعبئة الأعمال والجلسات والإجراءات'}
              </h3>
            </div>
            <button
              type="button"
              onClick={resetFormBoxes}
              className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>تفريغ المربعات</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            {/* Box 1: Work / Hearing & Case Link */}
            <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <Briefcase className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <span>1. مربع العمل أو الجلسة وربط القضية</span>
              </div>

              <div>
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  نوع التكليف
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(Object.keys(WORK_SCHEDULE_TYPE_LABELS_AR) as WorkScheduleItemType[]).map(
                    (typeKey) => (
                      <button
                        key={typeKey}
                        type="button"
                        onClick={() => setItemType(typeKey)}
                        className={`px-2 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                          itemType === typeKey
                            ? 'bg-amber-800 dark:bg-amber-600 text-white border-amber-800 dark:border-amber-600'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {WORK_SCHEDULE_TYPE_LABELS_AR[typeKey]}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  مسمى العمل أو الجلسة
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={250}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: جلسة مرافعة ختامية — قضية إخلاء / قيد عريضة استئناف"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  تعبئة سريعة من قضية مسجلة (اختياري)
                </label>
                <select
                  value={caseId}
                  onChange={(e) => handleSelectCase(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="">— بدون ربط بقضية أو تعبئة يدوية —</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.caseNumber} — {c.title} ({c.court})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Box 2: Date, Time & Court */}
            <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <Gavel className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <span>2. مربع التاريخ والمحكمة التي تُعقد فيها</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    تاريخ الجلسة / العمل
                  </label>
                  <input
                    type="date"
                    required
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    الوقت (اختياري)
                  </label>
                  <input
                    type="time"
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  المحكمة / الجهة التي تعقد فيها
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={200}
                  value={court}
                  onChange={(e) => setCourt(e.target.value)}
                  placeholder="مثال: المحكمة التجارية بأمانة العاصمة"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {QUICK_COURTS_AR.map((qc) => (
                    <button
                      key={qc}
                      type="button"
                      onClick={() => setCourt(qc)}
                      className="px-2 py-0.5 text-[10px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 hover:border-amber-500"
                    >
                      {qc}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  الدائرة / الشعبة / القاعة (اختياري)
                </label>
                <input
                  type="text"
                  maxLength={150}
                  value={circuit}
                  onChange={(e) => setCircuit(e.target.value)}
                  placeholder="مثال: الدائرة التجارية الثانية / قلم الكتاب"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Box 3: Assigned Lawyer & Status */}
            <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <UserCheck className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <span>3. مربع المحامي الذي يتولى متابعتها</span>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اختيار من فريق المكتب
                </label>
                <select
                  value={assignedLawyerUid}
                  onChange={(e) => handleSelectLawyerMember(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {activeMembers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName} ({ROLE_LABELS_AR[m.role]})
                    </option>
                  ))}
                  <option value="custom">إدخال اسم محامٍ آخر يدوياً...</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اسم المحامي المتابع المعتمد في الكشف
                </label>
                <input
                  type="text"
                  required
                  minLength={1}
                  maxLength={150}
                  value={assignedLawyerName}
                  onChange={(e) => setAssignedLawyerName(e.target.value)}
                  placeholder="اسم المحامي المسؤول عن المتابعة"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  حالة التنفيذ
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as WorkScheduleStatus)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {(Object.keys(WORK_SCHEDULE_STATUS_LABELS_AR) as WorkScheduleStatus[]).map(
                    (stKey) => (
                      <option key={stKey} value={stKey}>
                        {WORK_SCHEDULE_STATUS_LABELS_AR[stKey]}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>

            {/* Box 4: Required Action */}
            <div className="p-4 rounded-xl bg-amber-50/40 dark:bg-amber-950/15 border border-amber-200/80 dark:border-amber-900/50 space-y-3">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <FileText className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                <span>4. خانة الإجراء الذي سيتم فيها</span>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  وصف الإجراء المطلوب تنفيذه في الموعد
                </label>
                <textarea
                  required
                  minLength={2}
                  maxLength={2000}
                  rows={4}
                  value={requiredAction}
                  onChange={(e) => setRequiredAction(e.target.value)}
                  placeholder="مثال: حضور الجلسة أمام الدائرة الثانية، إيداع مذكرة الرد مع صورة العقد المترجم، وطلب أجل للاطلاع..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_ACTIONS_AR.map((qa) => (
                  <button
                    key={qa}
                    type="button"
                    onClick={() =>
                      setRequiredAction((prev) =>
                        prev.trim() ? `${prev.trim()} — ${qa}` : qa
                      )
                    }
                    className="px-2 py-0.5 text-[10px] bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded text-amber-900 dark:text-amber-200 hover:bg-amber-50"
                  >
                    + {qa}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {editingId && (
              <button
                type="button"
                onClick={resetFormBoxes}
                className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
              >
                إلغاء التعديل
              </button>
            )}
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 text-xs font-semibold bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'جارٍ الحفظ...'
                  : editingId
                  ? 'حفظ تعديلات المربعات'
                  : 'إضافة إلى جدول الأعمال والجلسات'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Filter, Selection & View Mode Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[190px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في العمل أو المحكمة أو المحامي أو الإجراء..."
              className="w-full pr-8 pl-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as WorkScheduleItemType | 'all')}
            className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">كل الأنواع</option>
            {(Object.keys(WORK_SCHEDULE_TYPE_LABELS_AR) as WorkScheduleItemType[]).map((k) => (
              <option key={k} value={k}>
                {WORK_SCHEDULE_TYPE_LABELS_AR[k]}
              </option>
            ))}
          </select>

          <select
            value={filterLawyer}
            onChange={(e) => setFilterLawyer(e.target.value)}
            className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">كل المحامين</option>
            {lawyerFilterOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as WorkScheduleStatus | 'all')}
            className="px-2.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">كل الحالات</option>
            {(Object.keys(WORK_SCHEDULE_STATUS_LABELS_AR) as WorkScheduleStatus[]).map((k) => (
              <option key={k} value={k}>
                {WORK_SCHEDULE_STATUS_LABELS_AR[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSelectAllVisible}
            className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
          >
            {filteredItems.length > 0 &&
            filteredItems.every((it) => selectedIds.includes(it.id)) ? (
              <CheckSquare className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>
              {selectedIds.length > 0 ? `محدد (${selectedIds.length})` : 'تحديد الكل'}
            </span>
          </button>

          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`px-2.5 py-1.5 rounded-md flex items-center gap-1 transition-colors ${
                viewMode === 'cards'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>مربعات</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-2.5 py-1.5 rounded-md flex items-center gap-1 transition-colors ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>جدول</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadSchedules()}
            disabled={loading}
            title="تحديث"
            className="p-2 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Populated / Loading / Empty State */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          جارٍ تحميل جدول الأعمال والجلسات...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          {items.length === 0
            ? 'لا توجد أعمال أو جلسات مضافة بعد. قم بتعبئة المربعات أعلاه لإدراج أول عمل أو جلسة.'
            : 'لا توجد بنود مطابقة لعوامل البحث والتصفية.'}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <div
                key={item.id}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-4 space-y-3 transition-colors ${
                  isSelected
                    ? 'border-amber-600 dark:border-amber-500 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSelectId(item.id)}
                      className="mt-0.5 text-slate-500 hover:text-amber-700 dark:text-slate-400"
                      title="تحديد للتصدير أو الإرسال"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h4>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType]}</span>
                        <span>·</span>
                        <span>{WORK_SCHEDULE_STATUS_LABELS_AR[item.status]}</span>
                        {item.caseNumber && (
                          <>
                            <span>·</span>
                            <span className="font-mono-num">قضية {item.caseNumber}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManage && (
                    <select
                      value={item.status}
                      onChange={(e) =>
                        void handleStatusChange(item.id, e.target.value as WorkScheduleStatus)
                      }
                      className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    >
                      {(Object.keys(WORK_SCHEDULE_STATUS_LABELS_AR) as WorkScheduleStatus[]).map(
                        (k) => (
                          <option key={k} value={k}>
                            {WORK_SCHEDULE_STATUS_LABELS_AR[k]}
                          </option>
                        )
                      )}
                    </select>
                  )}
                </div>

                {/* Structured inner grid of the 4 key fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>التاريخ والوقت</span>
                    </div>
                    <div className="font-semibold font-mono-num text-slate-900 dark:text-slate-100 mt-0.5">
                      {item.scheduledDate}
                      {item.scheduledTime ? ` · ${item.scheduledTime}` : ''}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Gavel className="w-3 h-3" />
                      <span>المحكمة التي تعقد فيها</span>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {item.court}
                      {item.circuit ? ` (${item.circuit})` : ''}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <UserCheck className="w-3 h-3" />
                      <span>المحامي المتابع</span>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {item.assignedLawyerName}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50">
                    <div className="text-[10px] text-amber-800 dark:text-amber-300">
                      الإجراء الذي سيتم فيها
                    </div>
                    <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 whitespace-pre-wrap">
                      {item.requiredAction}
                    </div>
                  </div>
                </div>

                {item.sentToTraineesNote && (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    ✓ {item.sentToTraineesNote}
                  </div>
                )}

                {canManage && (
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <button
                      type="button"
                      disabled={sendingToTrainees}
                      onClick={() => void dispatchItemsToTrainees([item])}
                      className="px-2.5 py-1.5 border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg text-amber-900 dark:text-amber-200 hover:bg-amber-100 flex items-center gap-1"
                    >
                      <Send className="w-3 h-3" />
                      <span>إرسال للمتدربين</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditItem(item)}
                      className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          disabled={busy}
                          className="px-2 py-1 text-[11px] bg-red-600 text-white rounded hover:bg-red-700"
                        >
                          تأكيد الحذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="p-1.5 border border-red-200 dark:border-red-900/60 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                        title="حذف البند"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-3 w-8">تحديد</th>
                  <th className="py-3 px-3">النوع</th>
                  <th className="py-3 px-3">العمل / الجلسة</th>
                  <th className="py-3 px-3">التاريخ والوقت</th>
                  <th className="py-3 px-3">المحكمة / الدائرة</th>
                  <th className="py-3 px-3">المحامي المتابع</th>
                  <th className="py-3 px-3">الإجراء الذي سيتم فيها</th>
                  <th className="py-3 px-3">الحالة</th>
                  {canManage && <th className="py-3 px-3">إجراءات</th>}
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const isSelected = selectedIds.includes(item.id);
                  return (
                    <tr
                      key={item.id}
                      className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300 align-top"
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => toggleSelectId(item.id)}
                          className="text-slate-500 hover:text-amber-700"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {WORK_SCHEDULE_TYPE_LABELS_AR[item.itemType]}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        <div>{item.title}</div>
                        {item.caseNumber && (
                          <div className="text-[11px] font-normal font-mono-num text-slate-500 dark:text-slate-400">
                            قضية: {item.caseNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num whitespace-nowrap">
                        {item.scheduledDate}
                        {item.scheduledTime ? ` · ${item.scheduledTime}` : ''}
                      </td>
                      <td className="py-2.5 px-3">
                        {item.court}
                        {item.circuit ? ` (${item.circuit})` : ''}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{item.assignedLawyerName}</td>
                      <td className="py-2.5 px-3 min-w-[200px] whitespace-pre-wrap">
                        {item.requiredAction}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {WORK_SCHEDULE_STATUS_LABELS_AR[item.status]}
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void dispatchItemsToTrainees([item])}
                              title="إرسال للمتدربين"
                              className="p-1.5 border border-amber-200 dark:border-amber-800/60 rounded text-amber-800 dark:text-amber-300 hover:bg-amber-50"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditItem(item)}
                              title="تعديل"
                              className="p-1.5 border border-slate-200 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item.id)}
                              title="حذف"
                              className="p-1.5 border border-red-200 dark:border-red-900/60 rounded text-red-600 dark:text-red-400 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
