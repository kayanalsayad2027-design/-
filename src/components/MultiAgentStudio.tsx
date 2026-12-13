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
  Scale,
  ShieldAlert,
  Copy,
  Check,
  FileCode,
  Printer,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { executeLegalAgentLocally } from '../lib/clientLegalEngine.ts';
import {
  buildDocumentA4BodyHtml,
  printOfficialHtmlDocument,
  resolveFirmLetterhead,
} from '../lib/letterhead.ts';
import { listAgentLogs, loadCaseBundle, logAgentExecution } from '../services/firmService.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import { AgentTrainingPanel } from './AgentTrainingPanel.tsx';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';
import {
  ROLE_PERMISSIONS,
  type AgentDescriptor,
  type AgentExecutionResponse,
  type AgentId,
  type AgentLog,
  type AgentTrainingEntry,
  type Firm,
  type FirmMember,
  type LegalCase,
  type YemeniLegislation,
} from '../types/legal.ts';

const DEFAULT_AGENTS: AgentDescriptor[] = [
  {
    id: 'orchestrator',
    nameAr: 'المنسق القانوني العام (Legal Orchestrator)',
    nameEn: 'Legal Orchestrator',
    specialty: 'تحليل استراتيجي فائق للنزاع، تفكيكه لمسائل إجرائية وموضوعية، وتنسيق خطة عمل الوكلاء المتقدمة.',
    permissions: 'تحليل شامل وهندسة مسارات المعالجة القانونية بدون اعتماد نهائي',
  },
  {
    id: 'research',
    nameAr: 'وكيل البحث والتحري التشريعي (Legal Research)',
    nameEn: 'Legal Research Agent',
    specialty: 'استقصاء النصوص في التشريعات اليمنية، ومطابقة سوابق ومبادئ المحكمة العليا، واستخراج المواد الموثقة عبر RAG.',
    permissions: 'الوصول للمكتبة القانونية الموثقة واستخراج النصوص المعتمدة بمصادرها',
  },
  {
    id: 'drafting',
    nameAr: 'وكيل الصياغة القضائية الرفيعة (Legal Drafting)',
    nameEn: 'Legal Drafting Agent',
    specialty: 'صياغة لوائح الدعاوى، المذكرات الجوابية، ومذكرات الاستئناف والنقض بأسلوب قضائي يمني محكم ورصين.',
    permissions: 'إنتاج مسودات قضائية خاضعة لمراجعة واعتماد المحامي',
  },
  {
    id: 'case_analysis',
    nameAr: 'وكيل التكييف وتحليل القضايا (Case Analysis)',
    nameEn: 'Case Analysis Agent',
    specialty: 'تفكيك وقائع النزاع، بيان التكييف القانوني السليم، تقدير مخاطر التقاضي، وتوزيع عبء الإثبات وفق القانون اليمني.',
    permissions: 'تحليل وقائع النزاع والتقييم الاستشاري لملف القضية',
  },
  {
    id: 'defense_strategy',
    nameAr: 'وكيل استراتيجيات الدفاع والدفوع (Defense Strategy)',
    nameEn: 'Defense Strategy Agent',
    specialty: 'بناء خطة الدفوع الشكلية (المواد 185-186 مرافعات) والدفوع الموضوعية وطلبات الإثبات واليمين الحاسمة.',
    permissions: 'صياغة استراتيجيات التقاضي والدفوع للمراجعة والاعتماد',
  },
  {
    id: 'contract_review',
    nameAr: 'وكيل تدقيق وهندسة العقود (Contract Review)',
    nameEn: 'Contract Review Agent',
    specialty: 'فحص مصفوفة المخاطر التعاقدية، كشف البنود المجحفة والمخالفة للنظام العام، واقتراح بدائل تحصينية متوازنة.',
    permissions: 'فحص بنود الاتفاقيات وتوليد الصياغات الحمائية المقترحة',
  },
  {
    id: 'ocr',
    nameAr: 'وكيل استخراج الوثائق الذكي (OCR Agent)',
    nameEn: 'OCR Agent',
    specialty: 'استخراج وتدقيق النصوص العربية من صور المستندات والمخطوطات والمستندات الممسوحة ضوئياً بدقة فائقة.',
    permissions: 'تحويل الصور والوثائق إلى نص عربي قانوني منقح',
  },
  {
    id: 'legal_review',
    nameAr: 'وكيل التدقيق اللغوي والشرعي (Legal Review)',
    nameEn: 'Legal Review Agent',
    specialty: 'التدقيق النهائي لاتساق الأسانيد مع الوقائع، والتحقق من سلامة المصطلحات الفقهية والقضائية اليمنية.',
    permissions: 'تدقيق الجودة وإبراز الملاحظات الإلزامية للمحامي',
  },
  {
    id: 'deadline',
    nameAr: 'وكيل المواعيد والإجراءات النظامية (Deadline Agent)',
    nameEn: 'Deadline Agent',
    specialty: 'حساب وضبط مواعيد الطعون والإجراءات القضائية وفق قانون المرافعات اليمني واحتساب مسافات الطريق.',
    permissions: 'تنبيهات استرشادية للمدد والمواعيد الإجرائية',
  },
  {
    id: 'petition_evaluator',
    nameAr: 'وكيل مقيم العرائض والمذكرات (Petition Evaluator)',
    nameEn: 'Petition Evaluator Agent',
    specialty: 'تقييم معياري شامل (درجة من 100) للعرائض، فحص الأركان الشكلية والموضوعية، ورصد الثغرات وتقديم تعديلات دقيقة.',
    permissions: 'تقييم احترافي وتقديم مسودات تصويبية فورية للمحامي',
  },
];

const PIPELINE_STEPS: Array<{ agentId: AgentId; label: string }> = [
  { agentId: 'research', label: '1. البحث والتحري التشريعي وسوابق المحكمة العليا (RAG)' },
  { agentId: 'case_analysis', label: '2. التكييف وتحليل الوقائع وتقدير الموقف' },
  { agentId: 'defense_strategy', label: '3. هندسة الدفوع واستراتيجية الدفاع' },
  { agentId: 'drafting', label: '4. الصياغة القضائية الرفيعة' },
  { agentId: 'petition_evaluator', label: '5. مقيم العرائض والتدقيق المعياري' },
  { agentId: 'legal_review', label: '6. التدقيق النهائي والتأصيل' },
];

interface MultiAgentStudioProps {
  firmId: string;
  firm?: Firm;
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
  firm,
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
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [wordPreviewDoc, setWordPreviewDoc] = useState<{
    title: string;
    docType: string;
    content: string;
    citations: string[];
    summaryRows: Array<{ label: string; value: string }>;
  } | null>(null);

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
    let data: AgentExecutionResponse;
    try {
      data = await postApiJson<AgentExecutionResponse>(
        '/api/agents/execute',
        {
          agentId: params.agentId,
          prompt: params.agentPrompt,
          contextText: params.agentContext,
          customLaws,
          trainingInstructions: activeTrainingPayload,
          fileBase64: params.includeFile && fileBase64 ? fileBase64 : undefined,
          fileMimeType: params.includeFile && fileMimeType ? fileMimeType : undefined,
          fileName: params.includeFile && fileName ? fileName : undefined,
        },
        token,
        'تعذر تنفيذ الوكيل الذكي.'
      );
    } catch (apiErr) {
      if (apiErr instanceof SparkStaticBackendUnavailableError) {
        data = await executeLegalAgentLocally({
          agentId: params.agentId,
          prompt: params.agentPrompt,
          contextText: params.agentContext,
          customLaws,
          trainingInstructions: activeTrainingPayload,
          fileBase64: params.includeFile && fileBase64 ? fileBase64 : undefined,
          fileMimeType: params.includeFile && fileMimeType ? fileMimeType : undefined,
          fileName: params.includeFile && fileName ? fileName : undefined,
        });
      } else {
        throw apiErr;
      }
    }
    await logAgentExecution(firmId, {
      agentName: params.agentId,
      promptSummary: params.agentPrompt.slice(0, 300),
      outputSummary: data.summary.slice(0, 500),
      status: 'completed',
      actorUid: currentMember.uid,
    }).catch(() => {
      // Non-blocking audit log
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

  const letterhead = resolveFirmLetterhead(firm);
  const selectedCaseObj = cases.find((c) => c.id === selectedCaseId);

  const buildSingleAgentExportData = (res: AgentExecutionResponse) => {
    const detailed = String(res.structuredOutput.detailedResult || '').trim();
    const keyPoints = Array.isArray(res.structuredOutput.keyPoints)
      ? (res.structuredOutput.keyPoints as string[])
      : [];
    const precedents = Array.isArray(res.structuredOutput.citedPrecedents)
      ? (res.structuredOutput.citedPrecedents as string[])
      : [];
    const score =
      typeof res.structuredOutput.riskAssessmentScore === 'number'
        ? res.structuredOutput.riskAssessmentScore
        : null;

    const parts = [
      `أولاً: الملخص التنفيذي\n${res.summary}`,
      detailed ? `ثانياً: التحليل والصياغة القانونية التفصيلية\n${detailed}` : '',
      keyPoints.length > 0
        ? `ثالثاً: النقاط والدفوع والإجراءات الجوهرية\n${keyPoints.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
        : '',
      precedents.length > 0
        ? `رابعاً: سوابق المحكمة العليا المستشهد بها\n${precedents.map((p) => `• ${p}`).join('\n')}`
        : '',
    ].filter(Boolean);

    const citations = res.citations.map(
      (c) =>
        `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م [${c.source}]`
    );

    const summaryRows: Array<{ label: string; value: string }> = [
      { label: 'الوكيل المنفذ', value: res.agentNameAr },
      ...(selectedCaseObj
        ? [{ label: 'القضية المرتبطة', value: `${selectedCaseObj.caseNumber} — ${selectedCaseObj.title}` }]
        : []),
      ...(score !== null ? [{ label: 'مؤشر التقييم القانوني', value: `${score} / 100` }] : []),
    ];

    return {
      title: `مخرجات ${res.agentNameAr}${selectedCaseObj ? ` — ${selectedCaseObj.caseNumber}` : ''}`,
      docType: 'دراسة ومذكرة قانونية ذكية',
      content: parts.join('\n\n────────────────────────\n\n'),
      citations,
      summaryRows,
    };
  };

  const buildFullPipelineExportData = () => {
    const content = pipelineResults
      .map((pr, idx) => {
        const detail = String(pr.structuredOutput.detailedResult || pr.summary).trim();
        return `المرحلة (${idx + 1}): ${pr.agentNameAr}\nالملخص: ${pr.summary}\n\n${detail}`;
      })
      .join('\n\n════════════════════════\n\n');

    const allCitations = Array.from(
      new Set(
        pipelineResults.flatMap((pr) =>
          pr.citations.map(
            (c) =>
              `المادة (${c.articleNumber}) من ${c.lawTitle} رقم (${c.lawNumber}) لسنة ${c.year}م [${c.source}]`
          )
        )
      )
    );

    return {
      title: `التقرير الشامل للمسار القانوني المتكامل${selectedCaseObj ? ` — قضية ${selectedCaseObj.caseNumber}` : ''}`,
      docType: 'ملف دراسة قضائية متكامل',
      content,
      citations: allCitations,
      summaryRows: [
        { label: 'عدد المراحل المنفذة', value: `${pipelineResults.length} مراحل` },
        ...(selectedCaseObj
          ? [{ label: 'القضية', value: `${selectedCaseObj.caseNumber} — ${selectedCaseObj.title}` }]
          : []),
        { label: 'المحامي المسؤول', value: currentMember.displayName },
      ],
    };
  };

  const handleCopyResult = async (res: AgentExecutionResponse) => {
    try {
      const exportData = buildSingleAgentExportData(res);
      await navigator.clipboard.writeText(`${exportData.title}\n\n${exportData.content}`);
      setCopiedOutput(true);
      setTimeout(() => setCopiedOutput(false), 2500);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handlePrintResult = (res: AgentExecutionResponse) => {
    const exportData = buildSingleAgentExportData(res);
    const bodyHtml = buildDocumentA4BodyHtml({
      letterhead,
      docType: exportData.docType,
      title: exportData.title,
      status: 'draft',
      statusLabel: 'مسودة استرشادية صادرة عن منظومة الوكلاء — خاضعة لاعتماد المحامي',
      summaryRows: exportData.summaryRows,
      content: exportData.content,
      citations: exportData.citations,
    });
    printOfficialHtmlDocument(bodyHtml, exportData.title);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">منظومة الوكلاء القانونيين المتخصصين</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {DEFAULT_AGENTS.length} وكلاء ذكاء اصطناعي مرتبطين بمحرك RAG للتشريعات اليمنية ومكتبة المكتب · تخضع كل النتائج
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  مراحل المسار متعدد الوكلاء ({pipelineResults.length} / {PIPELINE_STEPS.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setWordPreviewDoc(buildFullPipelineExportData())}
                  className="px-3 py-1.5 text-[11px] font-semibold bg-sky-600 hover:bg-sky-700 text-white rounded-lg flex items-center gap-1.5"
                >
                  <FileCode className="w-3.5 h-3.5" />
                  <span>تصدير التقرير الشامل (Word / PDF)</span>
                </button>
              </div>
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
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyResult(result)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedOutput ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedOutput ? 'تم النسخ' : 'نسخ المخرج'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWordPreviewDoc(buildSingleAgentExportData(result))}
                    className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>معاينة A4 (Word / PDF)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintResult(result)}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة PDF</span>
                  </button>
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
                {typeof result.structuredOutput.riskAssessmentScore === 'number' && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-lg flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        مؤشر القوة والاكتمال القانوني:
                      </span>
                      <span className="text-xs text-emerald-700 dark:text-emerald-300">
                        تقييم استراتيجي للأسانيد والوقائع والدفوع
                      </span>
                    </div>
                    <span className="px-2.5 py-1 bg-emerald-600 text-white font-extrabold rounded-md text-xs font-mono-num">
                      {result.structuredOutput.riskAssessmentScore} / 100
                    </span>
                  </div>
                )}

                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">الملخص التنفيذي:</p>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result.summary}</p>
                </div>

                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">التفاصيل / الصياغة القضائية المقترحة:</p>
                  <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed font-sans text-xs">
                    {String(result.structuredOutput.detailedResult || '')}
                  </div>
                </div>

                {Array.isArray(result.structuredOutput.keyPoints) &&
                  result.structuredOutput.keyPoints.length > 0 && (
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">النقاط والدفوع والإجراءات الجوهرية:</p>
                      <ul className="list-disc pr-5 space-y-1 text-slate-700 dark:text-slate-300">
                        {(result.structuredOutput.keyPoints as string[]).map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {Array.isArray(result.structuredOutput.citedPrecedents) &&
                  result.structuredOutput.citedPrecedents.length > 0 && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 text-xs">
                        <Scale className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>مبادئ وسوابق المحكمة العليا للجمهورية اليمنية المستشهد بها:</span>
                      </p>
                      <div className="space-y-1.5">
                        {(result.structuredOutput.citedPrecedents as string[]).map((pr, i) => (
                          <div
                            key={i}
                            className="p-2.5 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/60 rounded-lg text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2"
                          >
                            <span className="font-bold text-indigo-600 dark:text-indigo-400">§</span>
                            <span>{pr}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {result.citations.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-amber-800 dark:text-amber-400" />
                      <span>المواد والنصوص القانونية المسترجعة عبر RAG ({result.citations.length}):</span>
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
                  {(
                    [
                      'research',
                      'case_analysis',
                      'defense_strategy',
                      'drafting',
                      'petition_evaluator',
                      'contract_review',
                      'legal_review',
                      'deadline',
                    ] satisfies AgentId[]
                  )
                    .filter((id) => id !== result.agentId)
                    .map((id) => {
                      const desc = DEFAULT_AGENTS.find((a) => a.id === id);
                      if (!desc) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={busy}
                          onClick={() => handleHandoffToAgent(id)}
                          className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap transition-colors"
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

      {wordPreviewDoc && (
        <WordDocumentPreviewEditorModal
          isOpen={Boolean(wordPreviewDoc)}
          onClose={() => setWordPreviewDoc(null)}
          initialTitle={wordPreviewDoc.title}
          initialDocType={wordPreviewDoc.docType}
          initialContent={wordPreviewDoc.content}
          initialCitations={wordPreviewDoc.citations}
          initialStatus="draft"
          statusLabel="مخرج استرشادي من الوكلاء الذكيين — يخضع لاعتماد المحامي"
          summaryRows={wordPreviewDoc.summaryRows}
          letterhead={letterhead}
          fileNamePrefix="مخرجات-الوكلاء"
        />
      )}
    </div>
  );
};
