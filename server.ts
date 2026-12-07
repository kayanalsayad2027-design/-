import 'dotenv/config';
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
import { generateLegalDocxBuffer } from './server/exportDocx.ts';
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
        status?: 'draft' | 'approved';
        version?: number;
        content?: string;
        citations?: string[];
      };

      if (!body.title || !body.content) {
        res.status(400).json({ error: 'العنوان والمحتوى مطلوبان للتصدير.' });
        return;
      }

      const buffer = await generateLegalDocxBuffer({
        title: String(body.title).slice(0, 200),
        docType: String(body.docType || 'محرر قانوني').slice(0, 80),
        firmName: String(body.firmName || 'مكتب محاماة').slice(0, 150),
        ...(body.firmSubtitle ? { firmSubtitle: String(body.firmSubtitle).slice(0, 200) } : {}),
        ...(body.footerNote ? { footerNote: String(body.footerNote).slice(0, 300) } : {}),
        ...(body.stampText ? { stampText: String(body.stampText).slice(0, 150) } : {}),
        status: body.status === 'approved' ? 'approved' : 'draft',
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

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Yemeni Legal Assistant server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
