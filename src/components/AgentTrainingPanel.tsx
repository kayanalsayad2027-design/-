import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Edit3,
  FileAudio,
  FileImage,
  FileText,
  Mic,
  PauseCircle,
  Power,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { distillAgentTrainingLocally } from '../lib/clientLegalEngine.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import {
  deleteAgentTraining,
  saveAgentTraining,
  toggleAgentTrainingActive,
} from '../services/firmService.ts';
import {
  AGENT_TRAINING_SOURCE_LABELS_AR,
  ROLE_PERMISSIONS,
  type AgentDescriptor,
  type AgentId,
  type AgentTrainingEntry,
  type AgentTrainingSourceType,
  type FirmMember,
} from '../types/legal.ts';

const MAX_TRAINING_FILE_BYTES = 15 * 1024 * 1024; // 15 MB raw -> ~20 MB base64

interface DistillResponse {
  sourceType: AgentTrainingSourceType;
  summary: string;
  extractedKnowledge: string;
  suggestedPromptRule: string;
  rawPreview?: string;
  error?: string;
}

interface AgentTrainingPanelProps {
  firmId: string;
  currentMember: FirmMember;
  agents: AgentDescriptor[];
  trainings: AgentTrainingEntry[];
  onRefreshTrainings: () => Promise<void>;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AgentTrainingPanel: React.FC<AgentTrainingPanelProps> = ({
  firmId,
  currentMember,
  agents,
  trainings,
  onRefreshTrainings,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const canTrain = perms.canCreateDrafts || perms.canRunAiAgents;
  const isAdmin = perms.canManageFirm;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [targetAgentId, setTargetAgentId] = useState<AgentId | 'all'>('all');
  const [title, setTitle] = useState('');
  const [promptInstruction, setPromptInstruction] = useState('');
  const [extractedKnowledge, setExtractedKnowledge] = useState('');
  const [sourceType, setSourceType] = useState<AgentTrainingSourceType>('prompt');

  const [fileBase64, setFileBase64] = useState('');
  const [fileMimeType, setFileMimeType] = useState('');
  const [fileName, setFileName] = useState('');
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [filterAgent, setFilterAgent] = useState<AgentId | 'all' | 'filter_all'>('filter_all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  const clearAttachment = () => {
    setFileBase64('');
    setFileMimeType('');
    setFileName('');
    if (audioPreviewUrl) {
      URL.revokeObjectURL(audioPreviewUrl);
      setAudioPreviewUrl(null);
    }
    if (!editingId) {
      setSourceType('prompt');
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTargetAgentId('all');
    setTitle('');
    setPromptInstruction('');
    setExtractedKnowledge('');
    setSourceType('prompt');
    clearAttachment();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setFeedback('');

    if (file.size > MAX_TRAINING_FILE_BYTES) {
      setError('حجم الملف يتجاوز الحد المسموح (15 ميجابايت). يرجى تقليل حجم الملف أو ضغطه.');
      return;
    }

    const lower = file.name.toLowerCase();
    const mime =
      file.type ||
      (lower.endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : lower.endsWith('.pdf')
        ? 'application/pdf'
        : lower.endsWith('.mp3')
        ? 'audio/mp3'
        : lower.endsWith('.wav')
        ? 'audio/wav'
        : lower.endsWith('.m4a')
        ? 'audio/mp4'
        : '');

    const buf = await file.arrayBuffer();
    const b64 = arrayBufferToBase64(buf);
    setFileBase64(b64);
    setFileMimeType(mime);
    setFileName(file.name);

    if (audioPreviewUrl) {
      URL.revokeObjectURL(audioPreviewUrl);
      setAudioPreviewUrl(null);
    }
    if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm)$/i.test(lower)) {
      setAudioPreviewUrl(URL.createObjectURL(file));
      setSourceType('audio');
    } else if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) {
      setSourceType('docx');
    } else if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
      setSourceType('pdf');
    } else if (mime.startsWith('image/')) {
      setSourceType('image');
    }
  };

  const startRecording = async () => {
    setError('');
    setFeedback('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('المتصفح الحالي لا يدعم التسجيل الصوتي المباشر؛ يمكنك رفع ملف صوتي جاهز بدلاً من ذلك.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;

        const actualMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size > MAX_TRAINING_FILE_BYTES) {
          setError('التسجيل الصوتي طويل جداً وتجاوز 15 ميجابايت.');
          return;
        }
        const buf = await blob.arrayBuffer();
        setFileBase64(arrayBufferToBase64(buf));
        setFileMimeType(actualMime);
        setFileName(`تسجيل-صوتي-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`);
        setSourceType('audio');
        if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
        setAudioPreviewUrl(URL.createObjectURL(blob));
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('تعذر الوصول إلى الميكروفون. يرجى منح الإذن للمتصفح أو رفع ملف صوتي.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleExtractKnowledge = async () => {
    if (!canTrain) {
      setError('دورك الوظيفي لا يتيح تعديل تدريبات الوكلاء.');
      return;
    }
    if (!title.trim() || title.trim().length < 2) {
      setError('يرجى كتابة عنوان لمادة التدريب أولاً.');
      return;
    }
    if (!promptInstruction.trim() && !fileBase64) {
      setError('يرجى إدخال برومبت تعليمات أو إرفاق ملف (صورة، PDF، Word، أو تسجيل صوتي).');
      return;
    }

    setExtracting(true);
    setError('');
    setFeedback('');

    try {
      const token = await auth.currentUser?.getIdToken();
      let data: DistillResponse;
      try {
        data = await postApiJson<DistillResponse>(
          '/api/agents/train',
          {
            targetAgentId,
            title: title.trim(),
            promptInstruction: promptInstruction.trim(),
            fileBase64: fileBase64 || undefined,
            fileMimeType: fileMimeType || undefined,
            fileName: fileName || undefined,
          },
          token,
          'تعذر استخلاص مادة التدريب.'
        );
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          data = await distillAgentTrainingLocally({
            targetAgentId,
            title: title.trim(),
            promptInstruction: promptInstruction.trim(),
            fileBase64: fileBase64 || undefined,
            fileMimeType: fileMimeType || undefined,
            fileName: fileName || undefined,
          });
        } else {
          throw apiErr;
        }
      }
      setSourceType(data.sourceType);
      setExtractedKnowledge(data.extractedKnowledge);
      if (!promptInstruction.trim() && data.suggestedPromptRule) {
        setPromptInstruction(data.suggestedPromptRule);
      }
      setFeedback(
        `${data.summary} — يمكنك مراجعة وتعديل المعرفة المستخلصة أدناه ثم الضغط على "اعتماد وحفظ التدريب".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحليل واستخلاص مادة التدريب.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTrain) {
      setError('دورك الوظيفي لا يتيح حفظ تدريبات الوكلاء.');
      return;
    }
    if (!title.trim() || title.trim().length < 2) {
      setError('يرجى إدخال عنوان لا يقل عن حرفين.');
      return;
    }
    if (!promptInstruction.trim() && !extractedKnowledge.trim()) {
      setError(
        fileBase64
          ? 'اضغط أولاً على "استخلاص المعرفة بالذكاء الاصطناعي" لتحويل الملف المرفق إلى معرفة تدريبية قابلة للحفظ.'
          : 'يرجى إدخال تعليمات البرومبت أو المعرفة التدريبية.'
      );
      return;
    }

    setSaving(true);
    setError('');
    setFeedback('');

    try {
      await saveAgentTraining(
        firmId,
        {
          ...(editingId ? { id: editingId } : {}),
          targetAgentId,
          title: title.trim(),
          sourceType,
          ...(fileName ? { fileName } : {}),
          ...(fileMimeType ? { mimeType: fileMimeType } : {}),
          promptInstruction: promptInstruction.trim(),
          extractedKnowledge: extractedKnowledge.trim(),
          isActive: true,
          createdByUid: currentMember.uid,
          createdByName: currentMember.displayName,
        },
        currentMember.email
      );
      resetForm();
      await onRefreshTrainings();
      setFeedback('تم حفظ مادة التدريب وتفعيلها في ذاكرة الوكلاء بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ مادة التدريب في قاعدة البيانات.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditEntry = (entry: AgentTrainingEntry) => {
    setEditingId(entry.id);
    setTargetAgentId(entry.targetAgentId);
    setTitle(entry.title);
    setPromptInstruction(entry.promptInstruction);
    setExtractedKnowledge(entry.extractedKnowledge);
    setSourceType(entry.sourceType);
    setFileName(entry.fileName || '');
    setFileMimeType(entry.mimeType || '');
    setFileBase64('');
    setError('');
    setFeedback('');
  };

  const handleToggleActive = async (entry: AgentTrainingEntry) => {
    try {
      await toggleAgentTrainingActive(firmId, entry.id, !entry.isActive);
      await onRefreshTrainings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة التدريب.');
    }
  };

  const handleConfirmDelete = async (trainingId: string) => {
    try {
      await deleteAgentTraining(firmId, trainingId);
      setConfirmDeleteId(null);
      await onRefreshTrainings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف مادة التدريب.');
    }
  };

  const filteredTrainings = trainings.filter((t) => {
    if (filterAgent === 'filter_all') return true;
    return t.targetAgentId === filterAgent;
  });

  const getAgentLabel = (id: AgentId | 'all') => {
    if (id === 'all') return 'جميع الوكلاء (تدريب عام للمكتب)';
    return agents.find((a) => a.id === id)?.nameAr || id;
  };

  const renderSourceIcon = (st: AgentTrainingSourceType) => {
    if (st === 'image') return <FileImage className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />;
    if (st === 'audio') return <FileAudio className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />;
    if (st === 'pdf' || st === 'docx') return <FileText className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />;
    return <Sparkles className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Training Builder Form */}
      <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {editingId ? 'تعديل مادة تدريب الوكيل' : 'إضافة تدريب جديد للوكلاء'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              درّب الوكلاء عبر البرومبت أو بإرفاق صور أحكام، ملفات PDF، مستندات Word، أو تسجيل صوتي
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              إلغاء التعديل
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
            {error}
          </div>
        )}

        {feedback && (
          <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{feedback}</span>
          </div>
        )}

        <form onSubmit={handleSaveTraining} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                الوكيل المستهدف *
              </label>
              <select
                value={targetAgentId}
                onChange={(e) => setTargetAgentId(e.target.value as AgentId | 'all')}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">جميع الوكلاء (توجيه عام للمكتب)</option>
                {agents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                عنوان التدريب / القاعدة *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: نموذج لائحة استئناف محكمة الأمانة"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              البرومبت والتعليمات المخصصة (أسلوب الصياغة، الضوابط، المصطلحات)
            </label>
            <textarea
              rows={3}
              value={promptInstruction}
              onChange={(e) => setPromptInstruction(e.target.value)}
              placeholder="مثال: التزم عند صياغة المذكرات بافتتاح الديباجة بالبسملة وتفصيل الدفوع الشكلية قبل الموضوعية، واستخدم الصياغة القضائية اليمنية المعتمدة في المكتب..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          {/* Multimodal Attachment & Voice Recorder */}
          {!editingId && (
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                إرفاق مادة تدريبية متعددة الوسائط (اختياري): صور، PDF، Word (.docx)، أو صوت
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-2">
                  <Upload className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300" />
                  <span>رفع صورة / PDF / Word / ملف صوتي</span>
                  <input
                    type="file"
                    accept="image/*,.pdf,.docx,audio/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                {!recording ? (
                  <button
                    type="button"
                    onClick={startRecording}
                    className="px-3 py-2 text-xs border border-amber-700 dark:border-amber-600 text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-950/80 rounded-lg flex items-center gap-1.5"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>تسجيل صوتي مباشر</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="px-3 py-2 text-xs bg-red-700 text-white hover:bg-red-800 rounded-lg flex items-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>إيقاف التسجيل ({formatDuration(recordingSeconds)})</span>
                  </button>
                )}
              </div>

              {fileName && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {renderSourceIcon(sourceType)}
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{fileName}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      ({AGENT_TRAINING_SOURCE_LABELS_AR[sourceType]})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={clearAttachment}
                    className="text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 p-1"
                    title="إزالة المرفق"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {audioPreviewUrl && (
                <audio controls src={audioPreviewUrl} className="w-full h-9" />
              )}

              <button
                type="button"
                disabled={extracting || (!promptInstruction.trim() && !fileBase64)}
                onClick={handleExtractKnowledge}
                className="w-full py-2 px-3 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {extracting
                    ? 'جارٍ قراءة وتفريغ واستخلاص المعرفة التدريبية...'
                    : 'استخلاص وتنظيم المعرفة من المرفق / البرومبت بالذكاء الاصطناعي'}
                </span>
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              المعرفة والقواعد التدريبية المحقونة في الوكيل (قابلة للمراجعة والتعديل)
            </label>
            <textarea
              rows={5}
              value={extractedKnowledge}
              onChange={(e) => setExtractedKnowledge(e.target.value)}
              placeholder="ستظهر هنا القواعد والسوابق والنصوص المستخلصة من ملف Word أو PDF أو الصورة أو التسجيل الصوتي، أو يمكنك كتابة/تعديل المعرفة مباشرة..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg leading-relaxed"
            />
          </div>

          <button
            type="submit"
            disabled={saving || !canTrain}
            className="w-full py-2.5 px-4 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>
              {saving
                ? 'جارٍ الحفظ في قاعدة المكتب...'
                : editingId
                ? 'حفظ تعديلات التدريب'
                : 'اعتماد وحفظ مادة التدريب وتفعيلها'}
            </span>
          </button>
        </form>
      </div>

      {/* Saved Trainings Library */}
      <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <BookMarked className="w-4 h-4 text-amber-800 dark:text-amber-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ذاكرة وقواعد تدريب الوكلاء ({filteredTrainings.length})
            </h2>
          </div>

          <select
            value={filterAgent}
            onChange={(e) => setFilterAgent(e.target.value as AgentId | 'all' | 'filter_all')}
            className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="filter_all">كل التدريبات</option>
            <option value="all">التدريبات العامة لجميع الوكلاء</option>
            {agents.map((ag) => (
              <option key={ag.id} value={ag.id}>
                {ag.nameAr}
              </option>
            ))}
          </select>
        </div>

        {filteredTrainings.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              لا توجد مواد تدريب محفوظة لهذا الاختيار بعد.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أضف تعليمات برومبت أو ارفع نموذج عقد Word أو حكم PDF أو صورة مستند أو سجّل توجيهاً
              صوتياً لتخصيص أداء الوكلاء لنهج مكتبكم.
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
            {filteredTrainings.map((item) => {
              const canDelete = isAdmin || (canTrain && item.createdByUid === currentMember.uid);
              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-xl border space-y-2.5 transition-colors ${
                    item.isActive
                      ? 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-65'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {renderSourceIcon(item.sourceType)}
                        <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">{item.title}</h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300">
                          {getAgentLabel(item.targetAgentId)}
                        </span>
                        <span className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md">
                          {AGENT_TRAINING_SOURCE_LABELS_AR[item.sourceType]}
                        </span>
                        {item.fileName && <span className="truncate max-w-[180px]">{item.fileName}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className={`px-2 py-1 text-[11px] rounded-md border flex items-center gap-1 ${
                          item.isActive
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                        title={item.isActive ? 'تعطيل مؤقتاً' : 'تفعيل التدريب'}
                      >
                        {item.isActive ? (
                          <Power className="w-3 h-3" />
                        ) : (
                          <PauseCircle className="w-3 h-3" />
                        )}
                        <span>{item.isActive ? 'مفعّل' : 'معطّل'}</span>
                      </button>

                      {canTrain && (
                        <button
                          type="button"
                          onClick={() => handleEditEntry(item)}
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-md"
                          title="تعديل"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-md"
                          title="حذف"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {confirmDeleteId === item.id && (
                    <div className="p-2.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg flex items-center justify-between gap-2 text-xs">
                      <span className="text-red-800 dark:text-red-300">تأكيد حذف مادة التدريب نهائياً؟</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(item.id)}
                          className="px-2.5 py-1 bg-red-700 text-white rounded-md hover:bg-red-800"
                        >
                          حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-md"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}

                  {item.promptInstruction && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 leading-relaxed">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">التوجيه: </span>
                      {item.promptInstruction}
                    </p>
                  )}

                  {item.extractedKnowledge && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed line-clamp-4">
                      {item.extractedKnowledge}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    أضيف بواسطة: {item.createdByName}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
