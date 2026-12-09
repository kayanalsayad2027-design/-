import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Upload,
  Send,
  AlertTriangle,
  CheckCircle2,
  FilePenLine,
  Workflow,
  BookOpen,
  ArrowLeft,
  GraduationCap,
  Mic,
  Square,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { listAgentLogs, loadCaseBundle, logAgentExecution } from '../services/firmService.ts';
import { AgentTrainingPanel } from './AgentTrainingPanel.tsx';
import {
  ROLE_PERMISSIONS,
  type AgentDescriptor,
  type AgentExecutionResponse,
  type AgentId,
  type AgentLog,
  type AgentTrainingEntry,
  type FirmMember,
  type LegalCase,
  type YemeniLegislation,
} from '../types/legal.ts';

const DEFAULT_AGENTS: AgentDescriptor[] = [
  {
    id: 'orchestrator',
    nameAr: 'المنسق القانوني (Legal Orchestrator)',
    nameEn: 'Legal Orchestrator',
    specialty: 'تحليل طلب المحامي وتوجيهه للوكلاء المختصين وتنسيق خطة العمل.',
    permissions: 'قراءة السياق وتنسيق المهام دون اعتماد نهائي',
  },
  {
    id: 'research',
    nameAr: 'وكيل البحث القانوني (Legal Research)',
    nameEn: 'Legal Research Agent',
    specialty: 'البحث الموثق في التشريعات اليمنية عبر RAG.',
    permissions: 'إرجاع نصوص موثقة بمصادرها فقط',
  },
  {
    id: 'drafting',
    nameAr: 'وكيل الصياغة القانونية (Legal Drafting)',
    nameEn: 'Legal Drafting Agent',
    specialty: 'صياغة مسودات الصحف والمذكرات والإنذارات والعقود.',
    permissions: 'إنتاج مسودات خاضعة لاعتماد المحامي',
  },
  {
    id: 'case_analysis',
    nameAr: 'وكيل تحليل القضايا (Case Analysis)',
    nameEn: 'Case Analysis Agent',
    specialty: 'تحليل وقائع القضية ونقاط القوة والضعف والتكييف القانوني.',
    permissions: 'تحليل استشاري لملف القضية',
  },
  {
    id: 'defense_strategy',
    nameAr: 'وكيل استراتيجيات الدفاع (Defense Strategy)',
    nameEn: 'Defense Strategy Agent',
    specialty: 'اقتراح الدفوع الشكلية والموضوعية وفق قانون المرافعات.',
    permissions: 'مقترحات دفوع للمراجعة',
  },
  {
    id: 'contract_review',
    nameAr: 'وكيل مراجعة العقود (Contract Review)',
    nameEn: 'Contract Review Agent',
    specialty: 'فحص العقود وكشف المخاطر القانونية واقتراح الصياغات البديلة.',
    permissions: 'تحليل تعاقدي خاضع للمراجعة',
  },
  {
    id: 'ocr',
    nameAr: 'وكيل استخراج النصوص (OCR Agent)',
    nameEn: 'OCR Agent',
    specialty: 'استخراج النصوص من صور المستندات وملفات PDF.',
    permissions: 'استخراج نصي دقيق دون تحريف',
  },
  {
    id: 'legal_review',
    nameAr: 'وكيل التدقيق والمراجعة (Legal Review)',
    nameEn: 'Legal Review Agent',
    specialty: 'مراجعة الصياغة القانونية والتحقق من الأسانيد والمراجع.',
    permissions: 'تدقيق جودة الصياغة',
  },
  {
    id: 'deadline',
    nameAr: 'وكيل المواعيد والإجراءات (Deadline Agent)',
    nameEn: 'Deadline Agent',
    specialty: 'متابعة المدد القانونية ومواعيد الاستئناف والنقض.',
    permissions: 'تنبيهات استرشادية للمواعيد',
  },
  {
    id: 'petition_evaluator',
    nameAr: 'وكيل مقيم العرائض (Petition Evaluator)',
    nameEn: 'Petition Evaluator Agent',
    specialty: 'تقييم العرائض والمذكرات القانونية، فحص استيفائها للمتطلبات الشكلية والموضوعية، واقتراح التعديلات والتطوير.',
    permissions: 'تقييم العرائض واقتراح تعديلات وتحسينات للمحامي',
  },
];

const PIPELINE_STEPS: Array<{ agentId: AgentId; label: string }> = [
  { agentId: 'research', label: '1. البحث المرجعي (RAG)' },
  { agentId: 'defense_strategy', label: '2. استراتيجية الدفاع والدفوع' },
  { agentId: 'drafting', label: '3. الصياغة القانونية' },
  { agentId: 'petition_evaluator', label: '4. مقيم العرائض وإبداء التعديلات' },
  { agentId: 'legal_review', label: '5. التدقيق والمراجعة' },
];

interface MultiAgentStudioProps {
  firmId: string;
  currentMember: FirmMember;
  cases: LegalCase[];
  customLaws: YemeniLegislation[];
  agentTrainings: AgentTrainingEntry[];
  onRefreshTrainings: () => Promise<void>;
  onSendOutputToEditor: (params: {
    title: string;
    content: string;
    caseId?: string;
    citations?: string[];
  }) => void;
}

function arrayBufferToBase64Chunked(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const MultiAgentStudio: React.FC<MultiAgentStudioProps> = ({
  firmId,
  currentMember,
  cases,
  customLaws,
  agentTrainings,
  onRefreshTrainings,
  onSendOutputToEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [studioMode, setStudioMode] = useState<'run' | 'training'>('run');
  const [selectedAgent, setSelectedAgent] = useState<AgentId>('orchestrator');
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [contextText, setContextText] = useState('');
  const [fileBase64, setFileBase64] = useState('');
  const [fileMimeType, setFileMimeType] = useState('');
  const [fileName, setFileName] = useState('');
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingSecs, setRecordingSecs] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  const [busy, setBusy] = useState(false);
  const [loadingCaseContext, setLoadingCaseContext] = useState(false);
  const [pipelineStage, setPipelineStage] = useState('');
  const [pipelineResults, setPipelineResults] = useState<AgentExecutionResponse[]>([]);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AgentExecutionResponse | null>(null);
  const [logs, setLogs] = useState<AgentLog[]>([]);

  const refreshLogs = async () => {
    try {
      const l = await listAgentLogs(firmId);
      setLogs(l);
    } catch {
      // ignore initial empty log state
    }
  };

  useEffect(() => {
    void refreshLogs();
  }, [firmId]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleSelectCase = async (cid: string) => {
    setSelectedCaseId(cid);
    const c = cases.find((item) => item.id === cid);
    if (!c) return;

    const baseParts = [
      `القضية رقم ${c.caseNumber} (${c.caseType}) أمام ${c.court}${c.circuit ? ` (${c.circuit})` : ''}`,
      `العنوان: ${c.title}`,
      `الموكل: ${c.clientName}`,
      c.judgeName ? `القاضي الذي لديه القضية: ${c.judgeName}` : '',
      c.followUpByName
        ? `تتم المتابعة من قبل (${c.followUpMode === 'trainee' ? 'متدرب' : 'المحامي'}): ${c.followUpByName}`
        : '',
      c.nextHearingDate ? `موعد الجلسة القادمة: ${c.nextHearingDate}` : '',
      c.requiredLawyerAction ? `الإجراء المطلوب من المحامي: ${c.requiredLawyerAction}` : '',
      c.parties && c.parties.length > 0 ? `الأطراف: ${c.parties.join(' · ')}` : '',
      `الوقائع:\n${c.factsSummary || ''}`,
    ].filter(Boolean);
    const baseText = baseParts.join('\n');
    setContextText(baseText);

    setLoadingCaseContext(true);
    try {
      const bundle = await loadCaseBundle(firmId, cid);
      const extraSections: string[] = [];

      const upcomingHearings = bundle.hearings.filter((h) => h.status === 'scheduled');
      if (upcomingHearings.length > 0) {
        extraSections.push(
          'الجلسات المجدولة:\n' +
            upcomingHearings
              .slice(0, 4)
              .map(
                (h) =>
                  `- ${h.hearingDate}${h.nextAction ? `: ${h.nextAction}` : ''}${
                    h.notes ? ` (${h.notes})` : ''
                  }`
              )
              .join('\n')
        );
      }

      const docsWithText = bundle.documents.filter((d) => d.extractedText && d.extractedText.trim());
      if (docsWithText.length > 0) {
        let remainingBudget = 6000;
        const docSnippets: string[] = [];
        for (const d of docsWithText) {
          if (remainingBudget <= 120) break;
          const clean = (d.extractedText || '').trim().slice(0, Math.min(2000, remainingBudget));
          docSnippets.push(`--- مستند: ${d.title} (${d.fileName}) ---\n${clean}`);
          remainingBudget -= clean.length;
        }
        if (docSnippets.length > 0) {
          extraSections.push(`مقتطفات من مستندات القضية المرفقة:\n${docSnippets.join('\n\n')}`);
        }
      }

      if (extraSections.length > 0) {
        setContextText(`${baseText}\n\n${extraSections.join('\n\n')}`);
      }
    } catch {
      // Keep base case facts if bundle load fails
    } finally {
      setLoadingCaseContext(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setError('حجم الملف المرفق يتجاوز 15 ميجابايت.');
      return;
    }
    setError('');
    setFileName(file.name);
    const lower = file.name.toLowerCase();
    const detectedMime =
      file.type ||
      (lower.endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : lower.endsWith('.pdf')
        ? 'application/pdf'
        : '');
    setFileMimeType(detectedMime);
    const buf = await file.arrayBuffer();
    setFileBase64(arrayBufferToBase64Chunked(buf));
  };

  const startVoiceAttachment = async () => {
    setError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('المتصفح لا يدعم التسجيل الصوتي المباشر؛ يمكنك إرفاق ملف صوتي جاهز.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        const buf = await blob.arrayBuffer();
        setFileBase64(arrayBufferToBase64Chunked(buf));
        setFileMimeType(mime);
        setFileName(`ملاحظة-صوتية-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingAudio(true);
      setRecordingSecs(0);
      recTimerRef.current = window.setInterval(() => setRecordingSecs((s) => s + 1), 1000);
    } catch {
      setError('تعذر الوصول للميكروفون. تأكد من منح الإذن أو ارفع ملفاً صوتياً.');
    }
  };

  const stopVoiceAttachment = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecordingAudio(false);
  };

  const activeTrainingPayload = agentTrainings
    .filter((t) => t.isActive)
    .map((t) => ({
      title: t.title,
      targetAgentId: t.targetAgentId,
      sourceType: t.sourceType,
      promptInstruction: t.promptInstruction,
      extractedKnowledge: t.extractedKnowledge,
      isActive: t.isActive,
    }));

  const callSingleAgent = async (params: {
    agentId: AgentId;
    agentPrompt: string;
    agentContext: string;
    includeFile?: boolean;
  }): Promise<AgentExecutionResponse> => {
    const token = await auth.currentUser?.getIdToken();
    const resp = await fetch('/api/agents/execute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        agentId: params.agentId,
        prompt: params.agentPrompt,
        contextText: params.agentContext,
        customLaws,
        trainingInstructions: activeTrainingPayload,
        fileBase64: params.includeFile && fileBase64 ? fileBase64 : undefined,
        fileMimeType: params.includeFile && fileMimeType ? fileMimeType : undefined,
        fileName: params.includeFile && fileName ? fileName : undefined,
      }),
    });
    const data = (await resp.json()) as AgentExecutionResponse & { error?: string };
    if (!resp.ok) {
      throw new Error(data.error || 'تعذر تنفيذ الوكيل الذكي.');
    }
    await logAgentExecution(firmId, {
      agentName: params.agentId,
      promptSummary: params.agentPrompt.slice(0, 300),
      outputSummary: data.summary.slice(0, 500),
      status: 'completed',
      actorUid: currentMember.uid,
    });
    return data;
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canRunAiAgents) {
      setError('دورك الوظيفي الحالي لا يتيح تشغيل الوكلاء الذكيين.');
      return;
    }
    if (!prompt.trim()) {
      setError('يرجى كتابة التعليمات أو السؤال للوكيل.');
      return;
    }
    setBusy(true);
    setPipelineStage('');
    setPipelineResults([]);
    setError('');
    try {
      const data = await callSingleAgent({
        agentId: selectedAgent,
        agentPrompt: prompt.trim(),
        agentContext: contextText,
        includeFile: true,
      });
      setResult(data);
      await refreshLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تشغيل الوكيل.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunFullPipeline = async () => {
    if (!perms.canRunAiAgents) {
      setError('دورك الوظيفي الحالي لا يتيح تشغيل الوكلاء الذكيين.');
      return;
    }
    if (!prompt.trim()) {
      setError('يرجى كتابة موضوع القضية أو التعليمات قبل تشغيل المسار المتكامل.');
      return;
    }
    setBusy(true);
    setError('');
    setPipelineResults([]);
    setResult(null);

    let accumulatedContext = contextText.trim();
    const collected: AgentExecutionResponse[] = [];

    try {
      for (const step of PIPELINE_STEPS) {
        setPipelineStage(step.label);
        const stepPrompt =
          step.agentId === 'research'
            ? `استخرج المواد والنصوص القانونية اليمنية ذات الصلة لطلب المحامي التالي: ${prompt.trim()}`
            : step.agentId === 'defense_strategy'
            ? `اقترح الدفوع الشكلية والموضوعية وخطة الدفاع استناداً إلى الوقائع والأسانيد المستخلصة: ${prompt.trim()}`
            : step.agentId === 'drafting'
            ? `قم بصياغة مسودة قانونية متكاملة استناداً إلى البحث والدفوع السابقة لطلب المحامي: ${prompt.trim()}`
            : step.agentId === 'petition_evaluator'
            ? `قم بتقييم العريضة والمسودة المصوغة أعلاه، وافحص أركانها الشكلية والموضوعية، ورصد الثغرات واقترح التعديلات التطويرية: ${prompt.trim()}`
            : `دقق المسودة السابقة وتحقق من اتساق الأسانيد وعدم وجود ادعاءات غير مسندة أو ثغرات إجرائية.`;

        const res = await callSingleAgent({
          agentId: step.agentId,
          agentPrompt: stepPrompt,
          agentContext: accumulatedContext.slice(0, 28000),
          includeFile: step.agentId === 'research',
        });
        collected.push(res);
        setPipelineResults([...collected]);
        setResult(res);
        accumulatedContext = `${accumulatedContext}\n\n--- مخرجات ${res.agentNameAr} ---\n${String(
          res.structuredOutput.detailedResult || res.summary
        )}`;
      }
      await refreshLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'توقف المسار المتكامل بسبب خطأ.');
    } finally {
      setPipelineStage('');
      setBusy(false);
    }
  };

  const handleHandoffToAgent = async (nextAgent: AgentId) => {
    if (!result || busy) return;
    setSelectedAgent(nextAgent);
    const prevText = String(result.structuredOutput.detailedResult || result.summary);
    const nextContext = `${contextText ? `${contextText}\n\n` : ''}--- استناداً إلى مخرجات ${
      result.agentNameAr
    } ---\n${prevText}`.slice(0, 28000);
    setContextText(nextContext);
    setBusy(true);
    setError('');
    try {
      const nextRes = await callSingleAgent({
        agentId: nextAgent,
        agentPrompt: prompt.trim() || `تابع المعالجة بصفتك ${nextAgent} استناداً إلى التحليل السابق.`,
        agentContext: nextContext,
      });
      setResult(nextRes);
      await refreshLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تمرير المهمة للوكيل التالي.');
    } finally {
      setBusy(false);
    }
  };

  const activeDescriptor = DEFAULT_AGENTS.find((a) => a.id === selectedAgent)!;
  const activeTrainingsCount = agentTrainings.filter((t) => t.isActive).length;
  const applicableTrainingsForSelected = agentTrainings.filter(
    (t) => t.isActive && (t.targetAgentId === 'all' || t.targetAgentId === selectedAgent)
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">منظومة الوكلاء القانونيين المتخصصين</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            9 وكلاء ذكاء اصطناعي مرتبطين بمحرك RAG للتشريعات اليمنية ومكتبة المكتب · تخضع كل النتائج
            لمراجعة واعتماد المحامي
          </p>
        </div>

        <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setStudioMode('run')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              studioMode === 'run'
                ? 'bg-slate-900 dark:bg-amber-700 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Bot className="w-4 h-4" />
            <span>تشغيل الوكلاء والمسار المتكامل</span>
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('training')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              studioMode === 'training'
                ? 'bg-amber-800 dark:bg-amber-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            <span>تدريب وتخصيص الوكلاء ({activeTrainingsCount})</span>
          </button>
        </div>
      </div>

      {studioMode === 'training' ? (
        <AgentTrainingPanel
          firmId={firmId}
          currentMember={currentMember}
          agents={DEFAULT_AGENTS}
          trainings={agentTrainings}
          onRefreshTrainings={onRefreshTrainings}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 10 Specialized Agents Directory */}
        <div className="lg:col-span-4 space-y-2">
          {DEFAULT_AGENTS.map((ag) => {
            const trCount = agentTrainings.filter(
              (t) => t.isActive && (t.targetAgentId === 'all' || t.targetAgentId === ag.id)
            ).length;
            return (
              <button
                key={ag.id}
                type="button"
                onClick={() => setSelectedAgent(ag.id)}
                className={`w-full text-right p-3.5 rounded-xl border transition-colors space-y-1 ${
                  selectedAgent === ag.id
                    ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-600'
                    : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{ag.nameAr}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {trCount > 0 && (
                      <span
                        className={`px-1.5 py-0.5 text-[10px] rounded font-medium flex items-center gap-0.5 ${
                          selectedAgent === ag.id
                            ? 'bg-white/20 text-white'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        }`}
                        title={`${trCount} قواعد وتوجيهات تدريبية نشطة من مسؤول المنصة`}
                      >
                        <GraduationCap className="w-3 h-3" />
                        <span className="font-mono-num">{trCount}</span>
                      </span>
                    )}
                    <Bot className="w-4 h-4 opacity-75" />
                  </div>
                </div>
                <p
                  className={`text-xs leading-relaxed ${
                    selectedAgent === ag.id ? 'text-slate-300 dark:text-amber-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {ag.specialty}
                </p>
              </button>
            );
          })}
        </div>

        {/* Agent Execution Workspace */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{activeDescriptor.nameAr}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  الصلاحية: {activeDescriptor.permissions}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudioMode('training')}
                className="px-2.5 py-1 text-[11px] font-medium bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/80 flex items-center gap-1.5"
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>
                  {applicableTrainingsForSelected > 0
                    ? `يُطبّق ${applicableTrainingsForSelected} تدريب مخصص`
                    : 'إضافة تدريب مخصص للوكيل'}
                </span>
              </button>
            </div>

            {error && (
              <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
                {error}
              </div>
            )}

            <form onSubmit={handleExecute} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    ربط بسياق قضية من المكتب (اختياري)
                  </label>
                  <select
                    value={selectedCaseId}
                    onChange={(e) => handleSelectCase(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">بدون قضية محددة</option>
                    {cases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.caseNumber} — {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    إرفاق ملف (صورة / PDF / Word .docx / صوت) أو تسجيل صوتي
                  </label>
                  <div className="flex items-center gap-1.5">
                    <label className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-2">
                      <Upload className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                      <span className="truncate">
                        {fileName || 'صورة، PDF، Word، أو صوت...'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,.pdf,.docx,audio/*"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                    {!recordingAudio ? (
                      <button
                        type="button"
                        onClick={startVoiceAttachment}
                        title="تسجيل ملاحظة صوتية"
                        className="p-2 text-xs border border-amber-700 dark:border-amber-600 text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-950/80 rounded-lg shrink-0"
                      >
                        <Mic className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopVoiceAttachment}
                        className="px-2.5 py-2 text-xs bg-red-700 text-white rounded-lg flex items-center gap-1 shrink-0"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>{recordingSecs}ث</span>
                      </button>
                    )}
                    {fileName && (
                      <button
                        type="button"
                        onClick={() => {
                          setFileBase64('');
                          setFileMimeType('');
                          setFileName('');
                        }}
                        title="إزالة المرفق"
                        className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 border border-slate-300 dark:border-slate-700 rounded-lg shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    المهمة / الاستفسار القانوني *
                  </label>
                  {selectedAgent === 'petition_evaluator' && (
                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <span className="text-slate-400">نماذج تجربة سريعة:</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPrompt('تقييم صحيفة دعوى تجارية مطالبة بمستحقات مقاولة، وفحص الاختصاص والصفة والطلبات.');
                          setContextText('مقدمة من: مقاول ضد شركة تجارية للمطالبة بمبلغ 12,000,000 ريال يمني عن أعمال تشطيب مع عدم تسليم الموقع في الموعد...');
                        }}
                        className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100"
                      >
                        صحيفة تجارية
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrompt('تقييم لائحة استئناف حكم مدني وفحص ميعاد الاستئناف (30 يوماً مادة 279 مرافعات) وأسباب القصور في التسبيب.');
                          setContextText('استئناف على حكم ابتدائي صادر بتاريخ 2026/01/10 وتم التبليغ بتاريخ 2026/01/20، ينعى المستأنف على الحكم الخطأ في تطبيق القانون...');
                        }}
                        className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100"
                      >
                        لائحة استئناف
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrompt('تقييم مذكرة دفوع شكلية قبل الخوض في الموضوع (المادة 185 مرافعات: الدفع بعدم الاختصاص وبطلان التكليف).');
                          setContextText('مذكرة مقدمة من المدعى عليه يدفع فيها بعدم اختصاص المحكمة مكانياً نظراً لموطن المدعى عليه وخلو الصحيفة من التكليف بالحضور...');
                        }}
                        className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100"
                      >
                        دفوع شكلية
                      </button>
                    </div>
                  )}
                </div>
                <textarea
                  rows={3}
                  required
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="مثال: حلل وقائع القضية واقترح الدفوع الشكلية والموضوعية وفق قانون المرافعات اليمني..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    الوقائع أو نص العقد / المسودة للمراجعة
                  </label>
                  {loadingCaseContext && (
                    <span className="text-[11px] text-amber-800 dark:text-amber-400">
                      جارٍ تحميل مستندات وجلسات القضية...
                    </span>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={contextText}
                  onChange={(e) => setContextText(e.target.value)}
                  placeholder="الصق هنا الوقائع أو بنود العقد أو نص المذكرة المراد فحصها..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={busy || !perms.canRunAiAgents}
                  className="px-5 py-2.5 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60 flex items-center gap-2 whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {busy && !pipelineStage
                      ? 'جارٍ التنفيذ والتحقق المرجعي...'
                      : 'تشغيل الوكيل المحدد'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busy || !perms.canRunAiAgents}
                  onClick={handleRunFullPipeline}
                  className="px-4 py-2.5 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 disabled:opacity-60 flex items-center gap-2 whitespace-nowrap"
                >
                  <Workflow className="w-4 h-4" />
                  <span>
                    {pipelineStage
                      ? `جارٍ تنفيذ: ${pipelineStage}`
                      : 'المسار المتكامل (بحث ← دفاع ← صياغة ← تدقيق)'}
                  </span>
                </button>
              </div>
            </form>
          </div>

          {/* Multi-Agent Pipeline Trail */}
          {pipelineResults.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                مراحل المسار متعدد الوكلاء ({pipelineResults.length} / {PIPELINE_STEPS.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {pipelineResults.map((pr, idx) => (
                  <button
                    key={`${pr.agentId}-${idx}`}
                    type="button"
                    onClick={() => setResult(pr)}
                    className={`px-3 py-1.5 text-xs rounded-lg border transition-colors whitespace-nowrap ${
                      result?.agentId === pr.agentId && result?.executedAt === pr.executedAt
                        ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {idx + 1}. {pr.agentNameAr}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Agent Output Panel */}
          {result && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    مخرجات {result.agentNameAr}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onSendOutputToEditor({
                      title: `مسودة ${result.agentNameAr}`,
                      content: String(result.structuredOutput.detailedResult || result.summary),
                      caseId: selectedCaseId || undefined,
                      citations: result.citations.map(
                        (c) =>
                          `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م [${c.source}]`
                      ),
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-amber-800 dark:bg-amber-700 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-600 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FilePenLine className="w-3.5 h-3.5" />
                  <span>فتح كمسودة في المحرر</span>
                </button>
              </div>

              {result.warnings.length > 0 && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg space-y-1">
                  {result.warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">الملخص التنفيذي:</p>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result.summary}</p>
                </div>

                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">التفاصيل / الصياغة المقترحة:</p>
                  <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {String(result.structuredOutput.detailedResult || '')}
                  </div>
                </div>

                {Array.isArray(result.structuredOutput.keyPoints) &&
                  result.structuredOutput.keyPoints.length > 0 && (
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">النقاط والإجراءات:</p>
                      <ul className="list-disc pr-5 space-y-1 text-slate-700 dark:text-slate-300">
                        {(result.structuredOutput.keyPoints as string[]).map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {result.citations.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                      <span>المواد والنصوص القانونية المسترجعة ({result.citations.length}):</span>
                    </p>
                    <div className="space-y-2">
                      {result.citations.map((cit) => (
                        <div
                          key={`${cit.lawId}-${cit.articleNumber}`}
                          className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {cit.lawTitle} — المادة (<span className="font-mono-num">{cit.articleNumber}</span>)
                            </span>
                            <span>
                              {cit.verificationStatus === 'verified'
                                ? 'نص موثق'
                                : 'يتطلب مطابقة الجريدة الرسمية'}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{cit.text}</p>
                          <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                            المصدر: {cit.source} · آخر تحديث:{' '}
                            <span className="font-mono-num text-slate-700 dark:text-slate-300">
                              {cit.lastUpdatedDate}
                            </span>
                            {cit.matchSource && (
                              <span>
                                {' '}
                                ·{' '}
                                {cit.matchSource === 'hybrid'
                                  ? 'تطابق هجين (RAG + حرفي)'
                                  : cit.matchSource === 'semantic'
                                  ? 'تطابق دلالي (RAG)'
                                  : cit.matchSource === 'article'
                                  ? 'برقم المادة'
                                  : 'تطابق حرفي'}
                              </span>
                            )}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Handoff Bar to Next Agent */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400">تمرير التحليل إلى وكيل تالٍ:</span>
                  {(['defense_strategy', 'drafting', 'petition_evaluator', 'legal_review', 'deadline'] as AgentId[])
                    .filter((id) => id !== result.agentId)
                    .map((id) => {
                      const desc = DEFAULT_AGENTS.find((a) => a.id === id)!;
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={busy}
                          onClick={() => handleHandoffToAgent(id)}
                          className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <span>{desc.nameAr.split('(')[0].trim()}</span>
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                      );
                    })}
                </div>

                <p className="text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                  ملاحظة حوكمة: هذا المخرج استرشادي ولا يترتب عليه أي إجراء خارجي أو اعتماد قانوني
                  دون موافقة المحامي الصريحة.
                </p>
              </div>
            </div>
          )}

          {/* Execution History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">سجل تنفيذ الوكلاء في المكتب</h3>
            {logs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">لم تُسجل عمليات تنفيذ بعد.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {logs.map((lg) => (
                  <div key={lg.id} className="py-2 text-xs space-y-0.5">
                    <div className="flex justify-between font-medium text-slate-800 dark:text-slate-200">
                      <span>{lg.agentName}</span>
                      <span>{lg.status === 'completed' ? 'مكتمل' : 'خطأ'}</span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 truncate">{lg.promptSummary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </div>
      )}
    </div>
  );
};
