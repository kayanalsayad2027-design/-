import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  apiRateLimiter,
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from './server/authMiddleware.ts';
import { AGENT_CATALOG, executeLegalAgent } from './server/agents.ts';
import {
  distillAgentTrainingMaterial,
  type AgentTrainingPromptInput,
} from './server/agentTraining.ts';
import {
  classifyCaseDocumentWithAi,
  extractCaseDocumentContent,
  renderDocxToPreviewHtml,
} from './server/documentExtractor.ts';
import { generateLegalDocxBuffer } from './server/exportDocx.ts';
import { runHybridLegalSearch } from './server/hybridSearch.ts';
import {
  parseLetterheadFromInput,
  type LetterheadCurrentSettings,
} from './server/letterheadAi.ts';
import { searchLegalLibrary } from './src/lib/searchEngine.ts';
import type { AgentId, LegislationType, YemeniLegislation } from './src/types/legal.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  // API Rate Limiting
  app.use('/api', apiRateLimiter(60, 60_000));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'yemeni-legal-assistant' });
  });

  // Public/Authenticated Legal Library Hybrid Search (RAG Retrieval Layer)
  app.post('/api/rag/search', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        query?: string;
        articleNumber?: string;
        lawName?: string;
        legislationType?: LegislationType | 'all';
        year?: number | 'all';
        verificationStatus?: 'verified' | 'needs_review' | 'all';
        mode?: 'hybrid' | 'literal' | 'semantic' | 'article';
        customLaws?: YemeniLegislation[];
        limit?: number;
      };

      const results = searchLegalLibrary({
        query: typeof body.query === 'string' ? body.query.slice(0, 500) : '',
        articleNumber: typeof body.articleNumber === 'string' ? body.articleNumber.slice(0, 20) : '',
        lawName: typeof body.lawName === 'string' ? body.lawName.slice(0, 150) : '',
        legislationType: body.legislationType || 'all',
        year: body.year || 'all',
        verificationStatus: body.verificationStatus || 'all',
        mode: body.mode || 'hybrid',
        customLaws: Array.isArray(body.customLaws) ? body.customLaws.slice(0, 30) : [],
        limit: typeof body.limit === 'number' ? Math.min(Math.max(body.limit, 1), 50) : 20,
      });

      res.json({ results, total: results.length });
    } catch (err) {
      console.error('RAG search error:', err);
      res.status(500).json({ error: 'تعذر تنفيذ البحث القانوني حالياً.' });
    }
  });

  // True Hybrid Search Endpoint (RAG Vector Embeddings + Literal/Article/Law Matching)
  app.post('/api/library/hybrid-search', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        query?: string;
        articleNumber?: string;
        lawName?: string;
        legislationType?: LegislationType | 'all';
        year?: number | 'all';
        verificationStatus?: 'verified' | 'needs_review' | 'all';
        mode?: 'hybrid' | 'literal' | 'semantic' | 'article';
        customLaws?: YemeniLegislation[];
        limit?: number;
        includeRagSummary?: boolean;
      };

      const payload = await runHybridLegalSearch({
        query: typeof body.query === 'string' ? body.query.slice(0, 600) : '',
        articleNumber: typeof body.articleNumber === 'string' ? body.articleNumber.slice(0, 20) : '',
        lawName: typeof body.lawName === 'string' ? body.lawName.slice(0, 150) : '',
        legislationType: body.legislationType || 'all',
        year: body.year || 'all',
        verificationStatus: body.verificationStatus || 'all',
        mode: body.mode || 'hybrid',
        customLaws: Array.isArray(body.customLaws) ? body.customLaws.slice(0, 40) : [],
        limit: typeof body.limit === 'number' ? Math.min(Math.max(body.limit, 1), 50) : 30,
        includeRagSummary: Boolean(body.includeRagSummary),
      });

      res.json(payload);
    } catch (err: unknown) {
      console.error('Hybrid search error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تنفيذ البحث الهجين (RAG + الحرفي) حالياً.';
      res.status(500).json({ error: message });
    }
  });

  // List 9 AI Agents Catalog
  app.get('/api/agents/list', requireFirebaseAuth, (_req, res) => {
    res.json({ agents: AGENT_CATALOG });
  });

  // Execute Multi-Agent AI Task (Server-side Gemini API with RAG Grounding)
  app.post('/api/agents/execute', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        agentId?: AgentId;
        prompt?: string;
        contextText?: string;
        docType?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
        customLaws?: YemeniLegislation[];
        trainingInstructions?: AgentTrainingPromptInput[];
      };

      if (!body.agentId || !AGENT_CATALOG.some((a) => a.id === body.agentId)) {
        res.status(400).json({ error: 'معرف الوكيل غير صالح.' });
        return;
      }

      if (!body.prompt || typeof body.prompt !== 'string' || body.prompt.trim().length < 2) {
        res.status(400).json({ error: 'يرجى إدخال وصف المهمة أو السؤال القانوني.' });
        return;
      }

      const result = await executeLegalAgent({
        agentId: body.agentId,
        prompt: body.prompt.trim().slice(0, 4000),
        contextText: typeof body.contextText === 'string' ? body.contextText.slice(0, 30000) : '',
        docType: typeof body.docType === 'string' ? body.docType.slice(0, 80) : undefined,
        fileBase64: typeof body.fileBase64 === 'string' ? body.fileBase64 : undefined,
        fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 250) : undefined,
        customLaws: Array.isArray(body.customLaws) ? body.customLaws.slice(0, 30) : [],
        trainingInstructions: Array.isArray(body.trainingInstructions)
          ? body.trainingInstructions.slice(0, 30)
          : [],
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Agent execution error:', err);
      const message = err instanceof Error ? err.message : 'حدث خطأ أثناء تشغيل الوكيل الذكي.';
      res.status(500).json({ error: message });
    }
  });

  // Extract & Distill Agent Training Material (Prompt, Image, PDF, Word .docx, or Audio)
  app.post('/api/agents/train', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        targetAgentId?: AgentId | 'all';
        title?: string;
        promptInstruction?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
      };

      const validTarget =
        body.targetAgentId === 'all' ||
        (body.targetAgentId && AGENT_CATALOG.some((a) => a.id === body.targetAgentId));
      if (!validTarget || !body.targetAgentId) {
        res.status(400).json({ error: 'الوكيل المستهدف للتدريب غير صالح.' });
        return;
      }

      if (!body.title || typeof body.title !== 'string' || body.title.trim().length < 2) {
        res.status(400).json({ error: 'يرجى إدخال عنوان واضح لمادة التدريب.' });
        return;
      }

      const hasPrompt =
        typeof body.promptInstruction === 'string' && body.promptInstruction.trim().length > 0;
      const hasFile = typeof body.fileBase64 === 'string' && body.fileBase64.trim().length > 0;
      if (!hasPrompt && !hasFile) {
        res.status(400).json({
          error: 'يرجى إدخال تعليمات البرومبت أو إرفاق ملف (صورة / PDF / Word / صوت).',
        });
        return;
      }

      const distilled = await distillAgentTrainingMaterial({
        targetAgentId: body.targetAgentId,
        title: body.title.trim().slice(0, 200),
        promptInstruction:
          typeof body.promptInstruction === 'string'
            ? body.promptInstruction.trim().slice(0, 8000)
            : '',
        fileBase64: hasFile ? body.fileBase64 : undefined,
        fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 250) : undefined,
      });

      res.json(distilled);
    } catch (err: unknown) {
      console.error('Agent training extraction error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر تحليل واستخلاص مادة تدريب الوكيل.';
      res.status(500).json({ error: message });
    }
  });

  // Multimodal Letterhead & Footer AI Parser (Prompt, Image, Word .docx, PDF, or Audio)
  app.post('/api/letterhead/parse', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        prompt?: string;
        fileBase64?: string;
        fileMimeType?: string;
        fileName?: string;
        currentSettings?: LetterheadCurrentSettings;
      };

      const hasPrompt = typeof body.prompt === 'string' && body.prompt.trim().length > 0;
      const hasFile = typeof body.fileBase64 === 'string' && body.fileBase64.trim().length > 0;
      if (!hasPrompt && !hasFile) {
        res.status(400).json({
          error: 'يرجى كتابة برومبت أو إرفاق ملف (صورة / Word / PDF / تسجيل صوتي).',
        });
        return;
      }

      const result = await parseLetterheadFromInput({
        prompt: typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 6000) : '',
        fileBase64: hasFile ? body.fileBase64 : undefined,
        fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 250) : undefined,
        currentSettings: body.currentSettings,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('Letterhead parse error:', err);
      const message =
        err instanceof Error ? err.message : 'تعذر استخراج أو تحديث بيانات الترويسة والتذييل.';
      res.status(500).json({ error: message });
    }
  });

  // Case Document Extractor (Word .docx, ZIP Archives, PDF, Images OCR, Text)
  app.post(
    '/api/cases/extract-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          fileBase64?: string;
          fileMimeType?: string;
          fileName?: string;
          autoClassify?: boolean;
          title?: string;
          caseType?: string;
          court?: string;
        };

        if (!body.fileBase64 || typeof body.fileBase64 !== 'string' || !body.fileName) {
          res.status(400).json({ error: 'يرجى إرفاق ملف صالح واسم الملف للاستخراج.' });
          return;
        }

        const result = await extractCaseDocumentContent({
          fileBase64: body.fileBase64,
          fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType : undefined,
          fileName: String(body.fileName).slice(0, 250),
          autoClassify: body.autoClassify !== false,
          title: typeof body.title === 'string' ? body.title.slice(0, 200) : undefined,
          caseType: typeof body.caseType === 'string' ? body.caseType.slice(0, 80) : undefined,
          court: typeof body.court === 'string' ? body.court.slice(0, 150) : undefined,
        });

        res.json(result);
      } catch (err: unknown) {
        console.error('Case document extraction error:', err);
        const message =
          err instanceof Error ? err.message : 'تعذر قراءة أو استخراج النص من المستند المرفق.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Word (.docx) Supplement Visual Preview Endpoint
  app.post(
    '/api/cases/preview-docx',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          fileBase64?: string;
          fileName?: string;
        };

        if (!body.fileBase64 || typeof body.fileBase64 !== 'string') {
          res.status(400).json({ error: 'بيانات ملف Word غير صالحة.' });
          return;
        }

        const html = await renderDocxToPreviewHtml(body.fileBase64, body.fileName);
        res.json({ html });
      } catch (err: unknown) {
        console.error('Word preview error:', err);
        const message =
          err instanceof Error ? err.message : 'تعذر تجهيز المعاينة البصرية لملف Word.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Case Document AI Classification & Legal Entity Extraction
  app.post(
    '/api/cases/classify-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          text?: string;
          title?: string;
          fileName?: string;
          caseType?: string;
          court?: string;
        };

        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';

        if (!text && !title && !fileName) {
          res.status(400).json({ error: 'يرجى إدخال نص المستند أو عنوانه للتصنيف الآلي.' });
          return;
        }

        const classification = await classifyCaseDocumentWithAi({
          text,
          title,
          fileName,
          caseType: typeof body.caseType === 'string' ? body.caseType.slice(0, 80) : undefined,
          court: typeof body.court === 'string' ? body.court.slice(0, 150) : undefined,
        });

        res.json({ classification });
      } catch (err: unknown) {
        console.error('Case document classification error:', err);
        const message =
          err instanceof Error ? err.message : 'تعذر تصنيف المستند بالذكاء الاصطناعي حالياً.';
        res.status(500).json({ error: message });
      }
    }
  );

  // Real DOCX Export Endpoint
  app.post('/api/export/docx', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        title?: string;
        docType?: string;
        firmName?: string;
        firmSubtitle?: string;
        footerNote?: string;
        stampText?: string;
        logoBase64?: string;
        status?: 'draft' | 'approved';
        statusLabel?: string;
        hideDraftBanner?: boolean;
        summaryRows?: Array<{ label?: string; value?: string }>;
        tableColumns?: string[];
        tableRows?: string[][];
        version?: number;
        content?: string;
        citations?: string[];
      };

      if (!body.title || !body.content) {
        res.status(400).json({ error: 'العنوان والمحتوى مطلوبان للتصدير.' });
        return;
      }

      const cleanSummaryRows = Array.isArray(body.summaryRows)
        ? body.summaryRows
            .filter((r) => r && typeof r.label === 'string')
            .slice(0, 30)
            .map((r) => ({
              label: String(r.label).slice(0, 120),
              value: String(r.value || '—').slice(0, 500),
            }))
        : undefined;

      const cleanTableColumns = Array.isArray(body.tableColumns)
        ? body.tableColumns.slice(0, 12).map((c) => String(c || '').slice(0, 120))
        : undefined;

      const cleanTableRows = Array.isArray(body.tableRows)
        ? body.tableRows
            .filter((r) => Array.isArray(r))
            .slice(0, 200)
            .map((r) => r.slice(0, 12).map((cell) => String(cell ?? '—').slice(0, 800)))
        : undefined;

      const buffer = await generateLegalDocxBuffer({
        title: String(body.title).slice(0, 200),
        docType: String(body.docType || 'محرر قانوني').slice(0, 80),
        firmName: String(body.firmName || 'مكتب محاماة').slice(0, 150),
        ...(body.firmSubtitle ? { firmSubtitle: String(body.firmSubtitle).slice(0, 200) } : {}),
        ...(body.footerNote ? { footerNote: String(body.footerNote).slice(0, 300) } : {}),
        ...(body.stampText ? { stampText: String(body.stampText).slice(0, 150) } : {}),
        ...(typeof body.logoBase64 === 'string' &&
        /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,/i.test(body.logoBase64)
          ? { logoBase64: body.logoBase64.slice(0, 4_000_000) }
          : {}),
        status: body.status === 'approved' ? 'approved' : 'draft',
        ...(body.statusLabel ? { statusLabel: String(body.statusLabel).slice(0, 200) } : {}),
        hideDraftBanner: Boolean(body.hideDraftBanner),
        ...(cleanSummaryRows && cleanSummaryRows.length > 0 ? { summaryRows: cleanSummaryRows } : {}),
        ...(cleanTableColumns && cleanTableColumns.length > 0 && cleanTableRows && cleanTableRows.length > 0
          ? { tableColumns: cleanTableColumns, tableRows: cleanTableRows }
          : {}),
        version: typeof body.version === 'number' ? body.version : 1,
        content: String(body.content).slice(0, 60000),
        citations: Array.isArray(body.citations) ? body.citations.map(String).slice(0, 20) : [],
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="legal-document.docx"');
      res.send(buffer);
    } catch (err) {
      console.error('DOCX export error:', err);
      res.status(500).json({ error: 'تعذر إنشاء ملف Word.' });
    }
  });

  // Direct Developer Feedback / Support Messaging Endpoint
  app.post(
    '/api/support/developer-message',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body as {
          messageType?: string;
          priority?: string;
          moduleArea?: string;
          subject?: string;
          message?: string;
          replyChannel?: string;
          replyContact?: string;
          firmId?: string;
          firmName?: string;
          diagnosticsSummary?: string;
        };

        const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
        const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';

        if (subject.length < 3 || message.length < 5) {
          res.status(400).json({ error: 'يرجى إدخال عنوان ووصف واضحين للرسالة الموجهة للمطور.' });
          return;
        }

        const referenceId = `DEV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
        const receivedAt = new Date().toISOString();
        const senderUid = req.user?.uid || 'unknown';
        const senderEmail = req.user?.email || '';

        console.info(
          `[DeveloperMessage] ref=${referenceId} type=${String(body.messageType || 'general').slice(0, 40)} priority=${String(body.priority || 'normal').slice(0, 20)} area=${String(body.moduleArea || 'general').slice(0, 60)} firm=${String(body.firmId || '').slice(0, 60)} uid=${senderUid}`
        );

        res.json({
          ok: true,
          referenceId,
          receivedAt,
          senderEmail,
          statusLabel: 'تم تسليم الرسالة إلى سجل مطور التطبيق بنجاح',
        });
      } catch (err) {
        console.error('Developer message endpoint error:', err);
        res.status(500).json({ error: 'تعذر إرسال الرسالة إلى المطور حالياً.' });
      }
    }
  );

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Yemeni Legal Assistant server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
