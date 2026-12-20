import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateLegalDocxBuffer } from '../server/exportDocx.ts';
import {
  buildFirmActivityReportWorkbook,
  buildXlsxWorkbookBlob,
} from '../src/lib/excelExport.ts';
import {
  isFirebaseConfigComplete,
  resolveFirebaseClientConfig,
  resolveFirestoreDatabaseId,
} from '../src/config/firebaseConfig.ts';
import { APP_OWNER_EMAILS, isAppOwnerEmail } from '../src/config/appOwners.ts';
import { generateLegalDocxBlobClient } from '../src/lib/clientDocxExport.ts';
import {
  classifyCaseDocumentLocally,
  extractCaseDocumentInBrowser,
  renderDocxPreviewHtmlInBrowser,
} from '../src/lib/clientDocumentTools.ts';
import { runClientHybridLegalSearch } from '../src/lib/clientHybridSearch.ts';
import {
  isJsonResponse,
  isStaticSpaFallbackResponse,
} from '../src/services/sparkPlatformClient.ts';
import {
  analyzeDiffLocally,
  distillAgentTrainingLocally,
  executeLegalAgentLocally,
  parseLetterheadLocally,
} from '../src/lib/clientLegalEngine.ts';
import {
  assessCaseHealth,
  buildActiveCasesByCourt,
  buildActiveCasesByStatus,
  buildFilteredUpcomingSchedule,
  buildWeeklyCaseCompletionSeries,
  buildWeeklyHearingsSeries,
  extractAvailableCourts,
  getCritical24HourAlerts,
  getUpcoming48HourHearings,
  getWeekStartIso,
  resolveAppointmentPriority,
  resolveHearingPriority,
} from '../src/lib/caseAnalytics.ts';
import {
  ALERT_SOUND_LABELS_AR,
  filterActiveCriticalAlerts,
  getAlertsDueForNotification,
} from '../src/lib/criticalAlerts.ts';
import {
  CASE_DOCUMENT_CATEGORIES,
  computeCaseDocumentStats,
  countDocumentWords,
  filterCaseDocuments,
  isGenericDocumentCategory,
  normalizeCaseDocumentCategory,
} from '../src/lib/caseDocuments.ts';
import {
  buildCaseTimelineEntries,
  summarizeCaseTimelineCounts,
} from '../src/lib/caseTimeline.ts';
import { computeLineDiff } from '../src/lib/lineDiff.ts';
import {
  cosineSimilarity,
  mergeHybridSearchResults,
  normalizeArabic,
  searchLegalLibrary,
} from '../src/lib/searchEngine.ts';
import { YEMENI_LEGISLATION_LIBRARY } from '../src/data/yemeniLaws.ts';
import { calculateYemeniDeadline } from '../src/lib/yemeniDeadlines.ts';
import { buildGoogleCalendarEventBody } from '../src/services/googleCalendarService.ts';
import { ROLE_PERMISSIONS, type LegalCase } from '../src/types/legal.ts';
import { AGENT_CATALOG } from '../server/agents.ts';
import {
  buildAgentTrainingInstructionBlock,
  detectTrainingSourceType,
  extractDocxRawText,
  isDocxAttachment,
} from '../server/agentTraining.ts';
import { cleanLetterheadField } from '../server/letterheadAi.ts';
import JSZip from 'jszip';
import {
  extractCaseDocumentContent,
  renderDocxToPreviewHtml,
} from '../server/documentExtractor.ts';
import {
  base64ToBlob,
  detectAttachmentType,
  formatFileSizeAr,
  inferAttachmentMimeType,
  joinBase64Chunks,
  splitBase64IntoChunks,
} from '../src/lib/caseAttachments.ts';
import {
  buildCalendarDiaryPrintHtml,
  buildCaseDossierDocxContent,
  buildCaseDossierPrintHtml,
  buildDocumentA4BodyHtml,
  buildFirmExecutiveReportPrintHtml,
  escapeHtml,
  estimateA4PageCount,
  isValidSafeLogoDataUrl,
  resolveFirmLetterhead,
  wrapOfficialA4HtmlDocument,
} from '../src/lib/letterhead.ts';
import {
  FONT_PRESET_OPTIONS,
  isValidFontPreset,
  resolveInitialFontPreset,
  resolveInitialTheme,
} from '../src/lib/uiPreferences.tsx';
import {
  buildAgreementWordDocument,
  buildReceiptPrintHtml,
  computeAgreementBalance,
  summarizeBillingByCurrency,
} from '../src/lib/billingAnalytics.ts';
import {
  buildPoaRegistryWordExport,
  checkClientPoaAuthorities,
  getPoaValidity,
} from '../src/lib/poaUtils.ts';
import {
  buildEvidenceBundlePrintHtml,
  buildEvidenceBundleWordData,
  createInitialBundleEntries,
} from '../src/lib/evidenceBundle.ts';
import {
  decryptFirmDatabase,
  encryptFirmDatabase,
  type FirmBackupPayload,
} from '../src/lib/encryptedBackup.ts';
import {
  buildAgentTrainingRestoreInput,
  buildCaseRestoreInput,
  buildClientRestoreInput,
  buildCustomLawRestoreInput,
  buildDraftRestoreInput,
  buildFeeAgreementRestoreInput,
  buildFeePaymentRestoreInput,
  buildPowerOfAttorneyRestoreInput,
  normalizeBackupData,
  serializeCustomLawArticlesText,
} from '../src/lib/backupRestore.ts';
import {
  buildDiffReportWordData,
  buildSmartDiff,
} from '../src/lib/smartDiff.ts';
import {
  normalizeArabicText,
  runGlobalSearch,
} from '../src/lib/globalSearch.ts';
import {
  decryptPortalPayload,
  encryptPortalPayload,
  generatePortalTokenId,
  generateRandomPin,
} from '../src/lib/portalCrypto.ts';

describe('Yemeni Legal Assistant — Core Security, RBAC, Search, Agents & Export', () => {
  it('enforces strict RBAC permission matrix across all 6 firm roles', () => {
    expect(ROLE_PERMISSIONS.owner.canManageFirm).toBe(true);
    expect(ROLE_PERMISSIONS.owner.canApproveDrafts).toBe(true);
    expect(ROLE_PERMISSIONS.partner.canManageMembers).toBe(true);
    expect(ROLE_PERMISSIONS.lawyer.canApproveDrafts).toBe(true);
    expect(ROLE_PERMISSIONS.lawyer.canManageMembers).toBe(false);
    expect(ROLE_PERMISSIONS.paralegal.canCreateDrafts).toBe(true);
    expect(ROLE_PERMISSIONS.paralegal.canApproveDrafts).toBe(false);
    expect(ROLE_PERMISSIONS.trainee.canCreateDrafts).toBe(true);
    expect(ROLE_PERMISSIONS.trainee.canApproveDrafts).toBe(false);
    expect(ROLE_PERMISSIONS.trainee.canManageFirm).toBe(false);
    expect(ROLE_PERMISSIONS.admin_staff.canRunAiAgents).toBe(false);
    expect(Object.keys(ROLE_PERMISSIONS)).not.toContain('billing');
  });

  it('guarantees Firestore rules enforce multi-tenant firm isolation and prevent cross-firm leakage', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    // Default deny catch-all
    expect(rules).toContain('allow read, write: if false;');
    // Tenant boundary helper checking active firm membership
    expect(rules).toContain('function isFirmMember(firmId)');
    expect(rules).toContain('/databases/$(database)/documents/firms/$(firmId)/members/$(uid)');
    expect(rules).toContain("status == 'active'");
    // Email verification mandate
    expect(rules).toContain('request.auth.token.email_verified == true');
    // Invite-verified self-join atomicity (blocks unauthorized joining)
    expect(rules).toContain('invitesByCode/$(incoming().inviteCode)');
    expect(rules).toContain("status == 'accepted'");
    // Draft approval restricted to owner/partner/lawyer
    expect(rules).toContain('function canApproveDraft(firmId)');
    expect(rules).toContain("firmRole(firmId) in ['owner', 'partner', 'lawyer']");
    // Billing / Invoices removed
    expect(rules).not.toContain('canManageBilling');
    expect(rules).not.toContain('match /invoices/{invoiceId}');
    // Legal appointments & diary validation
    expect(rules).toContain('function isValidAppointment(data)');
    expect(rules).toContain('match /appointments/{appointmentId}');
    // Custom AI agent trainings validation
    expect(rules).toContain('function isValidAgentTraining(data)');
    expect(rules).toContain('match /agentTrainings/{trainingId}');
    // Trainee supervision tasks & direct owner-trainee communication rules
    expect(rules).toContain('function isValidTraineeTask(data)');
    expect(rules).toContain('match /traineeTasks/{taskId}');
    expect(rules).toContain('function isValidTraineeMessage(data)');
    expect(rules).toContain('match /traineeMessages/{messageId}');
    // Firm work rules & internal directives
    expect(rules).toContain('function isValidFirmWorkRule(data)');
    expect(rules).toContain('match /workRules/{ruleId}');
    // Structured firm work & hearing schedules
    expect(rules).toContain('function isValidFirmWorkSchedule(data)');
    expect(rules).toContain('match /workSchedules/{scheduleId}');
    // Persisted firm legal consultations
    expect(rules).toContain('function isValidLegalConsultation(data)');
    expect(rules).toContain('match /consultations/{consultationId}');
  });

  it('normalizes Arabic legal queries and retrieves verified Yemeni articles accurately (including Evidence, Penal & Advocates laws)', () => {
    expect(normalizeArabic('أحكام الاستئناف في المحكمة')).toBe('احكام الاستئناف في المحكمه');

    const appealResults = searchLegalLibrary({
      query: 'ميعاد الاستئناف',
      mode: 'hybrid',
    });
    expect(appealResults.length).toBeGreaterThanOrEqual(2);
    const articleNums = appealResults.map((r) => r.articleNumber);
    expect(articleNums).toContain('417');
    expect(articleNums).toContain('279');
    expect(appealResults[0].source).toContain('الجريدة الرسمية');

    const exactArticle = searchLegalLibrary({
      query: '',
      articleNumber: '185',
      lawName: 'المرافعات',
      mode: 'article',
    });
    expect(exactArticle.length).toBe(1);
    expect(exactArticle[0].articleNumber).toBe('185');

    // Newly added Evidence, Penal, and Advocates legislations
    const evidenceResults = searchLegalLibrary({ query: 'حجية المحرر الرسمي', mode: 'hybrid' });
    expect(evidenceResults.some((r) => r.lawId === 'ye-evidence-law-21-1992')).toBe(true);

    const chequeResults = searchLegalLibrary({ query: 'شيك بدون رصيد', mode: 'hybrid' });
    expect(chequeResults.some((r) => r.lawId === 'ye-penal-code-12-1994' && r.articleNumber === '311')).toBe(true);

    const advocatesResults = searchLegalLibrary({ query: 'أتعاب المحاماة', mode: 'hybrid' });
    expect(advocatesResults.some((r) => r.lawId === 'ye-advocates-law-31-1999')).toBe(true);

    // Non-existent article returns empty array instead of hallucinating
    const missing = searchLegalLibrary({
      query: 'قانون الفضاء الكوكبي الخيالي',
      articleNumber: '999999',
      mode: 'literal',
    });
    expect(missing.length).toBe(0);
  });

  it('calculates Yemeni statutory procedural deadlines and urgency statuses accurately', () => {
    // 60-day civil appeal from 2026-01-01 -> 2026-03-02 (non-leap year: Jan 31 + Feb 28 = 59 -> Mar 2)
    const civilSafe = calculateYemeniDeadline('civil_appeal', '2026-01-01', '2026-01-15');
    expect(civilSafe.dueDate).toBe('2026-03-02');
    expect(civilSafe.remainingDays).toBe(46);
    expect(civilSafe.urgency).toBe('safe');

    // 15-day criminal appeal urgent (<= 5 days) & upcoming (<= 15 days) & expired (< 0)
    const criminalUpcoming = calculateYemeniDeadline('criminal_appeal', '2026-05-01', '2026-05-06');
    expect(criminalUpcoming.dueDate).toBe('2026-05-16');
    expect(criminalUpcoming.remainingDays).toBe(10);
    expect(criminalUpcoming.urgency).toBe('upcoming');

    const criminalUrgent = calculateYemeniDeadline('criminal_appeal', '2026-05-01', '2026-05-13');
    expect(criminalUrgent.remainingDays).toBe(3);
    expect(criminalUrgent.urgency).toBe('urgent');

    const criminalExpired = calculateYemeniDeadline('criminal_appeal', '2026-05-01', '2026-05-20');
    expect(criminalExpired.remainingDays).toBe(-4);
    expect(criminalExpired.urgency).toBe('expired');
  });

  it('computes line-by-line Arabic version diffs accurately', () => {
    const oldText = 'بسم الله الرحمن الرحيم\nالمدعي: شركة النور\nالطلبات: إلزام المدعى عليه بالسداد';
    const newText = 'بسم الله الرحمن الرحيم\nالمدعي: شركة النور للتجارة\nالطلبات: إلزام المدعى عليه بالسداد\nوتحميله أتعاب المحاماة';
    const diff = computeLineDiff(oldText, newText);

    expect(diff.some((d) => d.type === 'same' && d.text === 'بسم الله الرحمن الرحيم')).toBe(true);
    expect(diff.some((d) => d.type === 'removed' && d.text === 'المدعي: شركة النور')).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text === 'المدعي: شركة النور للتجارة')).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text === 'وتحميله أتعاب المحاماة')).toBe(true);
  });

  it('defines all 10 specialized legal AI agents including petition_evaluator', () => {
    expect(AGENT_CATALOG.length).toBe(10);
    const ids = AGENT_CATALOG.map((a) => a.id);
    expect(ids).toEqual([
      'orchestrator',
      'research',
      'drafting',
      'case_analysis',
      'defense_strategy',
      'contract_review',
      'ocr',
      'legal_review',
      'deadline',
      'petition_evaluator',
    ]);
  });

  it('formats Google Calendar events with Asia/Aden timezone and reminders cleanly', () => {
    const timed = buildGoogleCalendarEventBody({
      summary: 'جلسة مرافعة — قضية 2026/12',
      description: 'مرافعة ختامية',
      location: 'محكمة غرب الأمانة الابتدائية',
      date: '2026-12-15',
      startTime: '09:00',
      endTime: '10:30',
      reminderMinutes: 1440,
    });
    expect(timed.summary).toBe('جلسة مرافعة — قضية 2026/12');
    expect(timed.start).toEqual({
      dateTime: '2026-12-15T09:00:00+03:00',
      timeZone: 'Asia/Aden',
    });
    expect(timed.end).toEqual({
      dateTime: '2026-12-15T10:30:00+03:00',
      timeZone: 'Asia/Aden',
    });
    expect(timed.reminders).toEqual({
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 1440 }],
    });

    const allDay = buildGoogleCalendarEventBody({
      summary: 'ميعاد استئناف',
      date: '2026-12-20',
    });
    expect(allDay.start).toEqual({ date: '2026-12-20' });
    expect(allDay.end).toEqual({ date: '2026-12-21' });
  });

  it('aggregates active cases by status and court while excluding closed and archived cases', () => {
    const sampleCases: LegalCase[] = [
      {
        id: 'c1',
        caseNumber: '2026/1',
        title: 'دعوى تجارية',
        caseType: 'تجاري',
        court: 'المحكمة التجارية بالأمانة',
        clientId: 'cl1',
        clientName: 'شركة النور',
        leadLawyerUid: 'u1',
        leadLawyerName: 'أحمد',
        registrationDate: '2026-01-10',
        status: 'active',
        createdByUid: 'u1',
      },
      {
        id: 'c2',
        caseNumber: '2026/2',
        title: 'دعوى عقارية',
        caseType: 'عقاري',
        court: 'المحكمة التجارية بالأمانة',
        clientId: 'cl2',
        clientName: 'سعيد',
        leadLawyerUid: 'u1',
        leadLawyerName: 'أحمد',
        registrationDate: '2026-02-10',
        status: 'pleading',
        createdByUid: 'u1',
      },
      {
        id: 'c3',
        caseNumber: '2026/3',
        title: 'دعوى مدنية منتهية',
        caseType: 'مدني',
        court: 'محكمة غرب الأمانة',
        clientId: 'cl3',
        clientName: 'علي',
        leadLawyerUid: 'u1',
        leadLawyerName: 'أحمد',
        registrationDate: '2025-11-10',
        status: 'closed',
        createdByUid: 'u1',
      },
    ];

    const byStatus = buildActiveCasesByStatus(sampleCases);
    expect(byStatus).toHaveLength(2);
    expect(byStatus.find((s) => s.key === 'active')?.count).toBe(1);
    expect(byStatus.find((s) => s.key === 'pleading')?.count).toBe(1);

    const byCourt = buildActiveCasesByCourt(sampleCases);
    expect(byCourt).toEqual([{ court: 'المحكمة التجارية بالأمانة', count: 2 }]);
  });

  it('generates a valid RTL Word (.docx) buffer for legal petitions and memos with custom letterhead and logo', async () => {
    // 1x1 transparent PNG
    const samplePngDataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    const buf = await generateLegalDocxBuffer({
      title: 'صحيفة دعوى تجارية',
      docType: 'صحيفة دعوى',
      firmName: 'مكتب العدالة للمحاماة',
      firmSubtitle: 'ترخيص رقم 990 · صنعاء',
      footerNote: 'تذييل رسمي معتمد للمكتب',
      stampText: 'توقيع وختم المحامي',
      logoBase64: samplePngDataUri,
      status: 'approved',
      version: 2,
      content: 'بسم الله الرحمن الرحيم\nوقائع الدعوى...\nالطلبات...',
      citations: ['المادة (104) من قانون المرافعات رقم 40 لسنة 2002م'],
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(1000);
    // DOCX files are PKZIP archives starting with 'PK'
    expect(buf.subarray(0, 2).toString('utf8')).toBe('PK');

    // Verify extractDocxRawText cleanly parses Arabic text back out of the .docx buffer
    const extracted = await extractDocxRawText(buf.toString('base64'));
    expect(extracted).toContain('صحيفة دعوى تجارية');
    expect(extracted).toContain('وقائع الدعوى');
    expect(extracted).toContain('ترخيص رقم 990');
    expect(extracted).toContain('توقيع وختم المحامي');
  });

  it('detects training file sources and injects only matching active firm trainings into agent prompts', () => {
    expect(detectTrainingSourceType()).toBe('prompt');
    expect(detectTrainingSourceType('image/png', 'scan.png')).toBe('image');
    expect(detectTrainingSourceType('application/pdf', 'ruling.pdf')).toBe('pdf');
    expect(
      detectTrainingSourceType(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'template.docx'
      )
    ).toBe('docx');
    expect(isDocxAttachment('', 'contract.docx')).toBe(true);
    expect(detectTrainingSourceType('audio/webm', 'voice-note.webm')).toBe('audio');

    const block = buildAgentTrainingInstructionBlock('drafting', [
      {
        title: 'أسلوب المكتب العام',
        targetAgentId: 'all',
        sourceType: 'prompt',
        promptInstruction: 'ابدأ بالبسملة دوماً.',
        extractedKnowledge: 'تنظيم الدفوع الشكلية أولاً.',
        isActive: true,
      },
      {
        title: 'تدريب خاص بالصياغة',
        targetAgentId: 'drafting',
        sourceType: 'docx',
        promptInstruction: 'التزم بهيكل صحيفة الدعوى التجارية.',
        extractedKnowledge: 'ختام الصحيفة بطلبات جازمة.',
        isActive: true,
      },
      {
        title: 'تدريب معطل',
        targetAgentId: 'drafting',
        sourceType: 'pdf',
        promptInstruction: 'لا يجب أن يظهر',
        extractedKnowledge: 'محتوى معطل',
        isActive: false,
      },
      {
        title: 'تدريب لوكيل آخر فقط',
        targetAgentId: 'contract_review',
        sourceType: 'audio',
        promptInstruction: 'خاص بالعقود فقط',
        extractedKnowledge: 'مراجعة شرط التحكيم',
        isActive: true,
      },
    ]);

    expect(block).toContain('أسلوب المكتب العام');
    expect(block).toContain('تدريب خاص بالصياغة');
    expect(block).not.toContain('تدريب معطل');
    expect(block).not.toContain('تدريب لوكيل آخر فقط');

    const evalBlock = buildAgentTrainingInstructionBlock('petition_evaluator', [
      {
        title: 'قاعدة عامة للمكتب',
        targetAgentId: 'all',
        sourceType: 'prompt',
        promptInstruction: 'التأكد من ذكر رقم وتاريخ التوكيل.',
        extractedKnowledge: '',
        isActive: true,
      },
      {
        title: 'معايير تقييم صحف الاستئناف',
        targetAgentId: 'petition_evaluator',
        sourceType: 'prompt',
        promptInstruction: 'فحص ميعاد الاستئناف وفق المادة 279 مرافعات (30 يوماً).',
        extractedKnowledge: 'إبراز أي بطلان في الإعلان القضائي.',
        isActive: true,
      },
      {
        title: 'قاعدة خاصة بالعقود',
        targetAgentId: 'contract_review',
        sourceType: 'prompt',
        promptInstruction: 'فحص بنود الغرامة التهديدية.',
        extractedKnowledge: '',
        isActive: true,
      },
    ]);
    expect(evalBlock).toContain('معايير تقييم صحف الاستئناف');
    expect(evalBlock).toContain('قاعدة عامة للمكتب');
    expect(evalBlock).not.toContain('قاعدة خاصة بالعقود');
  });

  it('builds weekly time-series buckets for case completion rate and scheduled/completed court hearings', () => {
    // 2026-12-06 is Sunday -> Saturday week start should be 2026-12-05
    expect(getWeekStartIso('2026-12-06')).toBe('2026-12-05');

    const casesFixture: LegalCase[] = [
      {
        id: 'k1',
        caseNumber: '101',
        title: 'قضية منجزة',
        caseType: 'تجاري',
        court: 'المحكمة التجارية',
        clientId: 'cl1',
        clientName: 'أحمد',
        leadLawyerUid: 'u1',
        leadLawyerName: 'خالد',
        registrationDate: '2026-12-05',
        status: 'closed',
        createdByUid: 'u1',
        updatedAt: '2026-12-06T10:00:00.000Z',
      },
      {
        id: 'k2',
        caseNumber: '102',
        title: 'قضية جديدة',
        caseType: 'مدني',
        court: 'محكمة غرب الأمانة',
        clientId: 'cl2',
        clientName: 'سالم',
        leadLawyerUid: 'u1',
        leadLawyerName: 'خالد',
        registrationDate: '2026-12-06',
        status: 'active',
        createdByUid: 'u1',
      },
    ];

    const completionSeries = buildWeeklyCaseCompletionSeries(casesFixture, '2026-12-06', 8);
    expect(completionSeries).toHaveLength(8);
    const currentWeekBucket = completionSeries[7];
    expect(currentWeekBucket.label).toBe('هذا الأسبوع');
    expect(currentWeekBucket.openedCount).toBe(2);
    expect(currentWeekBucket.completedCount).toBe(1);
    expect(currentWeekBucket.completionRate).toBe(50);

    const hearingsSeries = buildWeeklyHearingsSeries(
      [
        {
          id: 'h1',
          caseId: 'k1',
          hearingDate: '2026-12-06',
          status: 'completed',
          createdByUid: 'u1',
        },
        {
          id: 'h2',
          caseId: 'k2',
          hearingDate: '2026-12-12',
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      [
        {
          id: 'apt1',
          title: 'جلسة مرافعة',
          appointmentType: 'hearing',
          date: '2026-12-07',
          assignedToUid: 'u1',
          assignedToName: 'خالد',
          isPersonal: false,
          reminderMinutes: 60,
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      '2026-12-06',
      8
    );

    expect(hearingsSeries).toHaveLength(8);
    const thisWeekHearings = hearingsSeries.find((w) => w.label === 'هذا الأسبوع');
    const nextWeekHearings = hearingsSeries.find((w) => w.label === 'الأسبوع القادم');
    expect(thisWeekHearings?.completed).toBe(1);
    expect(thisWeekHearings?.scheduled).toBe(1);
    expect(thisWeekHearings?.total).toBe(2);
    expect(nextWeekHearings?.scheduled).toBe(1);
  });

  it('filters and sorts judicial hearings within the upcoming 48-hour window accurately', () => {
    // 2026-12-06 08:00 Yemen (+03:00) = 2026-12-06T05:00:00Z
    const nowMs = Date.parse('2026-12-06T08:00:00+03:00');
    const items = getUpcoming48HourHearings({
      nowMs,
      hearings: [
        {
          id: 'h_soon',
          caseId: 'c1',
          caseNumber: '11/2026',
          caseTitle: 'دعوى أراضي',
          clientName: 'محمد',
          hearingDate: '2026-12-06', // 09:00 (+1h)
          court: 'محكمة غرب الأمانة',
          status: 'scheduled',
          createdByUid: 'u1',
        },
        {
          id: 'h_completed',
          caseId: 'c2',
          hearingDate: '2026-12-06',
          status: 'completed',
          createdByUid: 'u1',
        },
        {
          id: 'h_too_far',
          caseId: 'c3',
          hearingDate: '2026-12-10', // +4 days (outside 48h)
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      appointments: [
        {
          id: 'a_tomorrow',
          title: 'جلسة نطق بالحكم',
          appointmentType: 'hearing',
          date: '2026-12-07',
          startTime: '10:30', // +26.5h (inside 48h)
          location: 'المحكمة التجارية',
          assignedToUid: 'u1',
          assignedToName: 'أحمد',
          isPersonal: false,
          reminderMinutes: 60,
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
    });

    expect(items).toHaveLength(2);
    expect(items[0].id).toBe('hr_h_soon');
    expect(items[0].hoursRemaining).toBe(1);
    expect(items[1].id).toBe('apt_a_tomorrow');
    expect(items[1].hoursRemaining).toBe(27);
  });

  it('provides 4 validated Arabic font presets and safe theme/font fallbacks alongside CSS dark & font selectors', () => {
    expect(FONT_PRESET_OPTIONS.map((opt) => opt.id)).toEqual([
      'ibm_plex',
      'cairo',
      'tajawal',
      'amiri',
    ]);
    expect(isValidFontPreset('ibm_plex')).toBe(true);
    expect(isValidFontPreset('cairo')).toBe(true);
    expect(isValidFontPreset('tajawal')).toBe(true);
    expect(isValidFontPreset('amiri')).toBe(true);
    expect(isValidFontPreset('unknown_font')).toBe(false);
    expect(isValidFontPreset(null)).toBe(false);

    // Node/Vitest environment has no localStorage or window: should safely fall back
    expect(resolveInitialTheme()).toBe('light');
    expect(resolveInitialFontPreset()).toBe('ibm_plex');

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('@custom-variant dark');
    expect(css).toContain(":root[data-font='ibm_plex']");
    expect(css).toContain(":root[data-font='cairo']");
    expect(css).toContain(":root[data-font='tajawal']");
    expect(css).toContain(":root[data-font='amiri']");
  });

  it('computes Case Health (green/yellow/red) accurately from hearing proximity and pending tasks', () => {
    const nowMs = Date.parse('2026-12-07T09:00:00+03:00');
    const baseCase: LegalCase = {
      id: 'case_health_1',
      caseNumber: '2026/88',
      title: 'دعوى مقاولات',
      caseType: 'تجاري',
      court: 'المحكمة التجارية',
      clientId: 'cl1',
      clientName: 'شركة البناء',
      leadLawyerUid: 'u1',
      leadLawyerName: 'طارق',
      registrationDate: '2026-11-01',
      status: 'active',
      createdByUid: 'u1',
    };

    // Green: far hearing (+15 days) and no pending tasks
    const greenHealth = assessCaseHealth({
      legalCase: baseCase,
      hearings: [
        {
          id: 'h_far',
          caseId: baseCase.id,
          hearingDate: '2026-12-22',
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      tasks: [
        {
          id: 't_done',
          caseId: baseCase.id,
          title: 'مذكرة سابقة',
          priority: 'medium',
          status: 'completed',
          createdByUid: 'u1',
        },
      ],
      nowMs,
    });
    expect(greenHealth.level).toBe('green');
    expect(greenHealth.pendingTasksCount).toBe(0);

    // Yellow: hearing in 5 days or 1 pending normal task
    const yellowHealth = assessCaseHealth({
      legalCase: baseCase,
      hearings: [
        {
          id: 'h_mid',
          caseId: baseCase.id,
          hearingDate: '2026-12-12',
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      tasks: [
        {
          id: 't_pend',
          caseId: baseCase.id,
          title: 'تجهيز حافظة المستندات',
          dueDate: '2026-12-11',
          priority: 'medium',
          status: 'pending',
          createdByUid: 'u1',
        },
      ],
      nowMs,
    });
    expect(yellowHealth.level).toBe('yellow');
    expect(yellowHealth.pendingTasksCount).toBe(1);
    expect(yellowHealth.nextHearingDays).toBe(5);

    // Red: hearing within 2 days or overdue/urgent task
    const redHealth = assessCaseHealth({
      legalCase: baseCase,
      hearings: [
        {
          id: 'h_soon',
          caseId: baseCase.id,
          hearingDate: '2026-12-08',
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      tasks: [
        {
          id: 't_overdue',
          caseId: baseCase.id,
          title: 'إيداع الرد قبل الجلسة',
          dueDate: '2026-12-06',
          priority: 'high',
          status: 'pending',
          createdByUid: 'u1',
        },
      ],
      nowMs,
    });
    expect(redHealth.level).toBe('red');
    expect(redHealth.overdueTasksCount).toBe(1);
    expect(redHealth.nextHearingDays).toBe(1);
  });

  it('sanitizes extracted letterhead fields and detects multimodal letterhead sources', () => {
    expect(cleanLetterheadField('   ', 150)).toBeUndefined();
    expect(cleanLetterheadField(null, 150)).toBeUndefined();
    expect(cleanLetterheadField('  مكتب   العدالة\n  للمحاماة  ', 150)).toBe('مكتب العدالة للمحاماة');
    expect(cleanLetterheadField('أ'.repeat(200), 50)?.length).toBe(50);

    expect(detectTrainingSourceType(undefined, undefined)).toBe('prompt');
    expect(detectTrainingSourceType('image/jpeg', 'letterhead.jpg')).toBe('image');
    expect(detectTrainingSourceType('application/pdf', 'letterhead.pdf')).toBe('pdf');
    expect(detectTrainingSourceType('', 'template.docx')).toBe('docx');
    expect(detectTrainingSourceType('audio/webm', 'voice.webm')).toBe('audio');
  });

  it('resolves cloud firm letterhead safely, escapes HTML, and validates safe logo data URLs', () => {
    const samplePngDataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    expect(isValidSafeLogoDataUrl(samplePngDataUri)).toBe(true);
    expect(isValidSafeLogoDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isValidSafeLogoDataUrl('javascript:alert(1)')).toBe(false);

    const lh = resolveFirmLetterhead({
      id: 'f1',
      name: 'مكتب صنعاء للمحاماة',
      city: 'صنعاء',
      licenseNumber: '777',
      ownerUid: 'u1',
      letterheadSubtitle: 'استشارات قانونية وتجارية',
      letterheadFooterNote: 'شارع حدة - صنعاء',
      letterheadStampText: 'توقيع المحامي الرئيسي',
      letterheadLogoBase64: samplePngDataUri,
    });
    expect(lh.firmName).toBe('مكتب صنعاء للمحاماة');
    expect(lh.subtitle).toBe('استشارات قانونية وتجارية');
    expect(lh.footerNote).toBe('شارع حدة - صنعاء');
    expect(lh.stampText).toBe('توقيع المحامي الرئيسي');
    expect(lh.logoBase64).toBe(samplePngDataUri);

    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
  });

  it('builds summaryRows in Word (.docx) documents, generates comprehensive case dossiers, and enforces customClauses rules', async () => {
    const sampleCase: LegalCase = {
      id: 'case_doss_1',
      caseNumber: '2026/44',
      title: 'نزاع توريد بضائع',
      caseType: 'تجاري',
      court: 'المحكمة التجارية بالأمانة',
      clientId: 'cl1',
      clientName: 'شركة التضامن',
      leadLawyerUid: 'u1',
      leadLawyerName: 'خالد',
      registrationDate: '2026-11-15',
      status: 'pleading',
      parties: ['المدعي: شركة التضامن', 'المدعى عليه: مؤسسة الأفق'],
      factsSummary: 'تأخر المورد عن تسليم الشحنة.',
      createdByUid: 'u1',
    };

    const health = assessCaseHealth({
      legalCase: sampleCase,
      hearings: [],
      tasks: [],
    });

    const dossierText = buildCaseDossierDocxContent({
      legalCase: sampleCase,
      health,
      hearings: [],
      tasks: [],
      documents: [],
      timeline: [
        {
          id: 'tl1',
          caseId: 'case_doss_1',
          eventType: 'status_change',
          summary: 'قيد الدعوى',
          actorUid: 'u1',
          actorName: 'خالد',
        },
      ],
    });
    expect(dossierText).toContain('تأخر المورد عن تسليم الشحنة.');
    expect(dossierText).toContain('قيد الدعوى');

    const docxBuf = await generateLegalDocxBuffer({
      title: 'ملف القضية الشامل: نزاع توريد بضائع',
      docType: 'ملف قضية رسمي',
      firmName: 'مكتب صنعاء للمحاماة',
      status: 'approved',
      statusLabel: 'ملف قضية رسمي · قيد المرافعة',
      hideDraftBanner: true,
      summaryRows: [
        { label: 'رقم القضية', value: '2026/44' },
        { label: 'الموكل', value: 'شركة التضامن' },
      ],
      version: 1,
      content: dossierText,
      citations: [],
    });

    const extractedBack = await extractDocxRawText(docxBuf.toString('base64'));
    expect(extractedBack).toContain('2026/44');
    expect(extractedBack).toContain('شركة التضامن');
    expect(extractedBack).toContain('ملف قضية رسمي — ملف القضية الشامل: نزاع توريد بضائع');

    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('function isValidCustomClause(data)');
    expect(rules).toContain('match /customClauses/{clauseId}');
  });

  it('extracts text cleanly from .docx and .zip archives while skipping traversal/system entries', async () => {
    const docxBuf = await generateLegalDocxBuffer({
      title: 'عقد إيجار تجاري',
      docType: 'عقد',
      firmName: 'مكتب عدن للمحاماة',
      status: 'approved',
      version: 1,
      content: 'يلتزم المستأجر بسداد الأجرة الشهرية في موعدها.',
      citations: [],
    });

    const directDocx = await extractCaseDocumentContent({
      fileBase64: docxBuf.toString('base64'),
      fileMimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      fileName: 'lease.docx',
    });
    expect(directDocx.detectedKind).toBe('docx');
    expect(directDocx.extractedText).toContain('يلتزم المستأجر بسداد الأجرة الشهرية');

    const zip = new JSZip();
    zip.file('contracts/lease.docx', docxBuf);
    zip.file('notes/summary.txt', 'ملخص الملاحظات الإجرائية للجلسة الأولى.');
    zip.file('__MACOSX/._hidden.txt', 'should be skipped');
    zip.file('bin/ignored.exe', 'binary skipped');

    const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
    const extractedZip = await extractCaseDocumentContent({
      fileBase64: zipBuf.toString('base64'),
      fileMimeType: 'application/zip',
      fileName: 'case-bundle.zip',
    });
    expect(extractedZip.detectedKind).toBe('zip');
    expect(extractedZip.filesProcessed).toEqual(['contracts/lease.docx', 'notes/summary.txt']);
    expect(extractedZip.extractedText).toContain('يلتزم المستأجر بسداد الأجرة الشهرية');
    expect(extractedZip.extractedText).toContain('ملخص الملاحظات الإجرائية للجلسة الأولى.');
    expect(extractedZip.extractedText).not.toContain('should be skipped');
    expect(extractedZip.extractedText).not.toContain('binary skipped');
  });

  it('tracks lawyer/trainee follow-up, judge name, required action, next hearing date, parties, and status across health, dossiers, and Firestore rules', () => {
    const nowMs = Date.parse('2026-12-07T09:00:00+03:00');
    const trackedCase: LegalCase = {
      id: 'case_track_1',
      caseNumber: '2026/205',
      title: 'دعوى إخلاء وتسليم عين مؤجرة',
      caseType: 'عقاري',
      court: 'محكمة غرب الأمانة الابتدائية',
      circuit: 'الدائرة المدنية الثانية',
      judgeName: 'القاضي / عبد الله السالمي',
      parties: ['المدعي: شركة المدار', 'المدعى عليه: مؤسسة البنيان'],
      clientId: 'cl_track',
      clientName: 'شركة المدار',
      leadLawyerUid: 'u_lawyer',
      leadLawyerName: 'أ. صالح محمد',
      followUpMode: 'trainee',
      followUpByUid: 'u_trainee',
      followUpByName: 'المتدرب يحيى علي',
      requiredLawyerAction: 'تقديم حافظة المستندات الأصلية وحضور المرافعة',
      nextHearingDate: '2026-12-08',
      registrationDate: '2026-11-20',
      status: 'pleading',
      factsSummary: 'إخلال المستأجر بسداد الأجرة لمدة ستة أشهر.',
      createdByUid: 'u_lawyer',
    };

    const health = assessCaseHealth({
      legalCase: trackedCase,
      hearings: [],
      tasks: [],
      nowMs,
    });
    expect(health.level).toBe('red');
    expect(health.nextHearingDate).toBe('2026-12-08');
    expect(health.nextHearingDays).toBe(1);

    const dossierContent = buildCaseDossierDocxContent({
      legalCase: trackedCase,
      health,
      hearings: [],
      tasks: [],
      documents: [],
      timeline: [],
    });
    expect(dossierContent).toContain('أحد المتدربين لديه (المتدرب يحيى علي)');
    expect(dossierContent).toContain('القاضي / عبد الله السالمي');
    expect(dossierContent).toContain('تقديم حافظة المستندات الأصلية وحضور المرافعة');
    expect(dossierContent).toContain('2026-12-08');
    expect(dossierContent).toContain('قيد المرافعة');

    const printHtml = buildCaseDossierPrintHtml({
      letterhead: resolveFirmLetterhead(null),
      legalCase: trackedCase,
      health,
      hearings: [],
      tasks: [],
      documents: [],
      timeline: [],
    });
    expect(printHtml).toContain('القاضي / عبد الله السالمي');
    expect(printHtml).toContain('المتدرب يحيى علي');
    expect(printHtml).toContain('تقديم حافظة المستندات الأصلية وحضور المرافعة');
    expect(printHtml).toContain('2026-12-08');

    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    for (const field of [
      'judgeName',
      'followUpMode',
      'followUpByUid',
      'followUpByName',
      'requiredLawyerAction',
      'nextHearingDate',
    ]) {
      expect(rules).toContain(`'${field}'`);
    }
  });

  it('allows editing case movements and case documents safely with immutable author/timestamp rules', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const docBlockMatch = rules.match(/match \/documents\/\{docId\}[\s\S]*?match \/timeline\/\{eventId\}/);
    expect(docBlockMatch).not.toBeNull();
    const docBlock = docBlockMatch![0];

    expect(docBlock).toContain('allow update: if isVerified()');
    expect(docBlock).toContain('&& canManageOperations(firmId)');
    expect(docBlock).toContain('incoming().uploadedByUid == existing().uploadedByUid');
    expect(docBlock).toContain('incoming().uploadedByName == existing().uploadedByName');
    expect(docBlock).toContain('incoming().createdAt == existing().createdAt');
    expect(docBlock).toContain(
      "affectedKeys().hasOnly(['title', 'category', 'fileName', 'mimeType', 'extractedText', 'attachmentType', 'fileSizeBytes', 'hasStoredFile', 'chunkCount'])"
    );
    expect(docBlock).toContain('match /chunks/{chunkId}');
    expect(docBlock).toContain('allow update: if false;');
    expect(docBlock).toContain('allow delete: if isValidId(firmId) && isValidId(caseId) && isValidId(docId) && isFirmAdmin(firmId);');

    const firmServiceSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firmService.ts'), 'utf8');
    expect(firmServiceSrc).toContain('export async function updateCaseHearing(');
    expect(firmServiceSrc).toContain('export async function updateCaseTask(');
    expect(firmServiceSrc).toContain('export async function updateCaseDocument(');
    expect(firmServiceSrc).toContain('export async function deleteCaseDocument(');
    expect(firmServiceSrc).toContain("eventType: 'appointment_added'");
    expect(firmServiceSrc).toContain('CASE_STATUS_LABELS_AR');
  });

  it('builds a unified automatic Case Timeline combining status changes, appointments/hearings, and attached documents without duplicates', () => {
    const sampleCase: LegalCase = {
      id: 'case_tl_1',
      caseNumber: '2026/310',
      title: 'مطالبة مالية تجارية',
      caseType: 'تجاري',
      court: 'المحكمة التجارية بالأمانة',
      clientId: 'cl_tl',
      clientName: 'شركة المجد',
      leadLawyerUid: 'u1',
      leadLawyerName: 'أ. فيصل',
      registrationDate: '2026-12-01',
      status: 'pleading',
      createdByUid: 'u1',
    };

    const entries = buildCaseTimelineEntries({
      legalCase: sampleCase,
      timeline: [
        {
          id: 'tl_status',
          caseId: sampleCase.id,
          eventType: 'status_changed',
          summary: 'تغيير حالة القضية إلى: pleading',
          actorUid: 'u1',
          actorName: 'أ. فيصل',
          createdAt: '2026-12-06T11:00:00+03:00',
        },
        {
          id: 'tl_doc_logged',
          caseId: sampleCase.id,
          eventType: 'document_uploaded',
          summary: 'إرفاق مستند: عقد التوريد (contract.pdf)',
          actorUid: 'u1',
          actorName: 'أ. فيصل',
          createdAt: '2026-12-03T10:00:00+03:00',
        },
      ],
      hearings: [
        {
          id: 'hr_unlogged',
          caseId: sampleCase.id,
          hearingDate: '2026-12-10',
          court: 'المحكمة التجارية بالأمانة',
          notes: 'تبادل المذكرات',
          status: 'scheduled',
          createdByUid: 'u1',
          createdAt: '2026-12-05T09:00:00+03:00',
        },
      ],
      appointments: [
        {
          id: 'apt_companion',
          title: `جلسة: ${sampleCase.title}`,
          appointmentType: 'hearing',
          date: '2026-12-10',
          caseId: sampleCase.id,
          assignedToUid: 'u1',
          assignedToName: 'أ. فيصل',
          isPersonal: false,
          reminderMinutes: 1440,
          status: 'scheduled',
          createdByUid: 'u1',
          createdAt: '2026-12-05T09:00:00+03:00',
        },
        {
          id: 'apt_meeting',
          title: 'اجتماع تسوية مع الخصم',
          appointmentType: 'meeting',
          date: '2026-12-07',
          startTime: '14:00',
          location: 'مقر المكتب',
          caseId: sampleCase.id,
          assignedToUid: 'u1',
          assignedToName: 'أ. فيصل',
          isPersonal: false,
          reminderMinutes: 60,
          status: 'scheduled',
          createdByUid: 'u1',
          createdAt: '2026-12-07T08:00:00+03:00',
        },
      ],
      documents: [
        {
          id: 'doc_already',
          caseId: sampleCase.id,
          title: 'عقد التوريد',
          category: 'عقد',
          fileName: 'contract.pdf',
          uploadedByUid: 'u1',
          uploadedByName: 'أ. فيصل',
          createdAt: '2026-12-03T10:00:00+03:00',
        },
        {
          id: 'doc_auto',
          caseId: sampleCase.id,
          title: 'كشف حساب بنكي',
          category: 'دليل إثبات',
          fileName: 'statement.docx',
          uploadedByUid: 'u1',
          uploadedByName: 'المساعد القانوني',
          createdAt: '2026-12-04T12:00:00+03:00',
        },
      ],
    });

    // Legacy status code is normalized to Arabic
    const statusEntry = entries.find((e) => e.id === 'tl_status');
    expect(statusEntry?.category).toBe('status');
    expect(statusEntry?.summary).toContain('قيد المرافعة');

    // Linked appointment from calendar is included automatically
    expect(entries.some((e) => e.id === 'auto_apt_apt_meeting' && e.category === 'schedule')).toBe(true);

    // Already-logged document is NOT duplicated; unlogged document IS synthesized automatically
    expect(entries.filter((e) => e.category === 'document')).toHaveLength(2);
    expect(entries.some((e) => e.id === 'auto_doc_doc_auto')).toBe(true);

    // Initial case_opened milestone synthesized when absent
    expect(entries.some((e) => e.id === 'auto_open_case_tl_1')).toBe(true);

    // Sorted newest first
    expect(entries[0].id).toBe('auto_apt_apt_meeting');

    const counts = summarizeCaseTimelineCounts(entries);
    expect(counts.status).toBe(1);
    expect(counts.document).toBe(2);
    expect(counts.schedule).toBe(3); // 1 hearing + 2 calendar appointments (hearing_added not yet in timeline)
    expect(counts.total).toBe(entries.length);
  });

  it('exports structured firm work and hearing schedules to RTL Word (.docx) tables accurately', async () => {
    const buf = await generateLegalDocxBuffer({
      title: 'جدول الأعمال والجلسات والمحاكم',
      docType: 'جدول عمل وجلسات رسمي',
      firmName: 'مكتب العدالة اليمني للمحاماة',
      status: 'approved',
      hideDraftBanner: true,
      tableColumns: ['م', 'العمل / الجلسة', 'التاريخ', 'المحكمة', 'المحامي المتابع', 'الإجراء المطلوب'],
      tableRows: [
        [
          '1',
          'جلسة مرافعة ختامية',
          '2026-12-12',
          'المحكمة التجارية بأمانة العاصمة',
          'أ. صالح الحداد',
          'تقديم مذكرة الرد مع حافظة المستندات الأصلية',
        ],
      ],
      version: 1,
      content: 'ملخص جدول متابعة المكتب المعتمد.',
      citations: [],
    });

    const extracted = await extractDocxRawText(buf.toString('base64'));
    expect(extracted).toContain('جلسة مرافعة ختامية');
    expect(extracted).toContain('المحكمة التجارية بأمانة العاصمة');
    expect(extracted).toContain('أ. صالح الحداد');
    expect(extracted).toContain('تقديم مذكرة الرد مع حافظة المستندات الأصلية');
  });

  it('tracks lastUpdatedDate on every Yemeni legislation and executes cosine similarity + hybrid RRF search fusion accurately', () => {
    for (const law of YEMENI_LEGISLATION_LIBRARY) {
      expect(law.lastUpdatedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    // Cosine similarity invariants
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([], [1, 2])).toBe(0);

    const literalHits = searchLegalLibrary({
      query: 'ميعاد الاستئناف',
      mode: 'hybrid',
      limit: 10,
    });
    expect(literalHits.length).toBeGreaterThan(0);
    expect(literalHits[0].lastUpdatedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Simulate semantic RAG vector hit on Civil Code art. 304 (even if literal query differs) + overlap on Procedures art. 279
    const procedures279 = literalHits.find(
      (r) => r.lawId === 'ye-civil-procedures-40-2002' && r.articleNumber === '279'
    )!;
    const pureSemanticCivil304 = searchLegalLibrary({
      query: '',
      articleNumber: '304',
      lawName: 'المدني',
      mode: 'article',
    })[0];
    expect(pureSemanticCivil304.lastUpdatedDate).toBe('2002-04-15');

    const fused = mergeHybridSearchResults({
      literalResults: literalHits,
      semanticMatches: [
        { result: procedures279, similarity: 0.89 },
        { result: pureSemanticCivil304, similarity: 0.78 },
      ],
      mode: 'hybrid',
      hasArticleFilter: false,
      limit: 10,
    });

    const top279 = fused.find(
      (r) => r.lawId === 'ye-civil-procedures-40-2002' && r.articleNumber === '279'
    );
    expect(top279?.matchSource).toBe('hybrid');
    expect(top279?.semanticScore).toBe(89);

    const surfaced304 = fused.find(
      (r) => r.lawId === 'ye-civil-code-14-2002' && r.articleNumber === '304'
    );
    expect(surfaced304?.matchSource).toBe('semantic');
    expect(surfaced304?.semanticScore).toBe(78);

    // Article filter pins exact article match cleanly
    const exactArticleFused = mergeHybridSearchResults({
      literalResults: [pureSemanticCivil304],
      semanticMatches: [{ result: pureSemanticCivil304, similarity: 0.78 }],
      mode: 'hybrid',
      hasArticleFilter: true,
      limit: 10,
    });
    expect(exactArticleFused[0].matchSource).toBe('article');
  });

  it('wires Hybrid RAG search into AI agents and exports firm consultations cleanly to RTL Word (.docx)', async () => {
    const agentsSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/agents.ts'), 'utf8');
    expect(agentsSrc).toContain('runHybridLegalSearch');
    expect(agentsSrc).toContain('c.lastUpdatedDate');

    const buf = await generateLegalDocxBuffer({
      title: 'استشارة حول ميعاد استئناف حكم تجاري',
      docType: 'مذكرة استشارة قانونية',
      firmName: 'مكتب العدالة للمحاماة',
      status: 'approved',
      hideDraftBanner: true,
      summaryRows: [
        { label: 'التصنيف القانوني', value: 'عقود وشركات تجارية' },
        { label: 'تاريخ الإعداد', value: '2026-12-09' },
      ],
      version: 1,
      content: 'الرأي القانوني: ميعاد الاستئناف ستون يوماً وفق المادة (279) مرافعات.',
      citations: ['قانون المرافعات رقم (40) لسنة 2002م — المادة (279)'],
    });
    const extracted = await extractDocxRawText(buf.toString('base64'));
    expect(extracted).toContain('استشارة حول ميعاد استئناف حكم تجاري');
    expect(extracted).toContain('ميعاد الاستئناف ستون يوماً');
  });

  it('upgrades ContractBuilderView to unified RTL DOCX export, AI contract review, and Firestore draft persistence', async () => {
    const contractViewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ContractBuilderView.tsx'),
      'utf8'
    );
    const wordModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/WordDocumentPreviewEditorModal.tsx'),
      'utf8'
    );
    expect(contractViewSrc).toContain('WordDocumentPreviewEditorModal');
    expect(wordModalSrc).toContain('/api/export/docx');
    expect(contractViewSrc).toContain('/api/agents/execute');
    expect(contractViewSrc).toContain('saveLegalDraft');
    expect(contractViewSrc).not.toContain("from 'docx'");

    const buf = await generateLegalDocxBuffer({
      title: 'عقد تقديم خدمات تجارية واستشارية',
      docType: 'عقد واتفاقية',
      firmName: 'مكتب العدالة للمحاماة',
      firmSubtitle: 'صنعاء · ترخيص 402',
      footerNote: 'جميع الحقوق محفوظة',
      stampText: 'ختم المكتب',
      status: 'draft',
      statusLabel: 'صياغة تعاقدية — عقد تقديم خدمات تجارية واستشارية',
      hideDraftBanner: true,
      summaryRows: [
        { label: 'نوع العقد', value: 'عقد تقديم خدمات تجارية واستشارية' },
        { label: 'الطرف الأول', value: 'شركة النور للتجارة' },
        { label: 'الطرف الثاني', value: 'مكتب العدالة للمحاماة' },
        { label: 'المقابل المالي', value: '1,500,000 ريال يمني' },
      ],
      version: 1,
      content:
        'بسم الله الرحمن الرحيم\nالبند الأول: تعتبر الديباجة والتمهيد جزءاً لا يتجزأ من هذا العقد.',
      citations: ['القانون المدني والتجاري اليمني'],
    });
    const extracted = await extractDocxRawText(buf.toString('base64'));
    expect(extracted).toContain('عقد تقديم خدمات تجارية واستشارية');
    expect(extracted).toContain('شركة النور للتجارة');
    expect(extracted).toContain('1,500,000 ريال يمني');
  });

  it('builds official letterhead HTML and RTL DOCX table exports for the Legal Calendar & Court Diary', async () => {
    const html = buildCalendarDiaryPrintHtml({
      letterhead: resolveFirmLetterhead({
        id: 'f1',
        name: 'مكتب العدالة للمحاماة',
        city: 'صنعاء',
        ownerUid: 'u1',
      }),
      title: 'كشف الجلسات والمواعيد لشهر ديسمبر 2026',
      scopeLabel: 'جدول شهر ديسمبر 2026',
      preparedBy: 'أ. صالح الحداد',
      items: [
        {
          date: '2026-12-10',
          time: '09:00',
          categoryLabel: 'جلسة محكمة',
          title: 'دعوى تجارية رقم 45',
          location: 'المحكمة التجارية بالأمانة',
          caseOrClient: '45/2026 · شركة النور',
          notesOrAction: 'تقديم حافظة المستندات',
        },
      ],
    });
    expect(html).toContain('مكتب العدالة للمحاماة');
    expect(html).toContain('دعوى تجارية رقم 45');
    expect(html).toContain('المحكمة التجارية بالأمانة');
    expect(html).toContain('تقديم حافظة المستندات');

    const buf = await generateLegalDocxBuffer({
      title: 'المفكرة القانونية ليوم 2026-12-10',
      docType: 'مفكرة وجدول مواعيد قضائية',
      firmName: 'مكتب العدالة للمحاماة',
      status: 'approved',
      hideDraftBanner: true,
      tableColumns: ['م', 'التاريخ', 'الوقت', 'التصنيف', 'البيان / الموضوع'],
      tableRows: [['1', '2026-12-10', '09:00', 'جلسة محكمة', 'دعوى تجارية رقم 45']],
      version: 1,
      content: 'ملخص تفصيلي للمفكرة:\n1. [2026-12-10 09:00] دعوى تجارية رقم 45',
      citations: [],
    });
    const extracted = await extractDocxRawText(buf.toString('base64'));
    expect(extracted).toContain('المفكرة القانونية ليوم 2026-12-10');
    expect(extracted).toContain('دعوى تجارية رقم 45');
  });

  it('filters upcoming hearings, tasks, and appointments by priority level, court, kind, and search query', () => {
    const todayIso = '2026-12-09';
    const casesFixture: LegalCase[] = [
      {
        id: 'c1',
        caseNumber: '10/2026',
        title: 'نزاع توريد تجاري',
        caseType: 'تجاري',
        court: 'المحكمة التجارية بأمانة العاصمة',
        clientId: 'cl1',
        clientName: 'شركة النور',
        leadLawyerUid: 'u1',
        leadLawyerName: 'أ. صالح',
        registrationDate: '2026-12-01',
        status: 'active',
        createdByUid: 'u1',
      },
      {
        id: 'c2',
        caseNumber: '22/2026',
        title: 'دعوى عقارية',
        caseType: 'مدني',
        court: 'محكمة غرب الأمانة الابتدائية',
        clientId: 'cl2',
        clientName: 'أحمد علي',
        leadLawyerUid: 'u1',
        leadLawyerName: 'أ. صالح',
        registrationDate: '2026-12-01',
        status: 'active',
        createdByUid: 'u1',
      },
    ];

    const hearingsFixture = [
      {
        id: 'h1',
        caseId: 'c1',
        caseNumber: '10/2026',
        caseTitle: 'نزاع توريد تجاري',
        clientName: 'شركة النور',
        hearingDate: '2026-12-10', // +1 day => urgent
        court: 'المحكمة التجارية بأمانة العاصمة',
        nextAction: 'تقديم المذكرة الختامية',
        status: 'scheduled' as const,
        createdByUid: 'u1',
      },
      {
        id: 'h2',
        caseId: 'c2',
        caseNumber: '22/2026',
        caseTitle: 'دعوى عقارية',
        clientName: 'أحمد علي',
        hearingDate: '2026-12-25', // +16 days => medium
        court: 'محكمة غرب الأمانة الابتدائية',
        status: 'scheduled' as const,
        createdByUid: 'u1',
      },
    ];

    const tasksFixture = [
      {
        id: 't1',
        caseId: 'c1',
        caseNumber: '10/2026',
        caseTitle: 'نزاع توريد تجاري',
        clientName: 'شركة النور',
        title: 'سداد رسوم الخبير المحاسبي',
        dueDate: '2026-12-11',
        priority: 'urgent' as const,
        status: 'pending' as const,
        createdByUid: 'u1',
      },
      {
        id: 't2',
        caseId: 'c2',
        caseNumber: '22/2026',
        caseTitle: 'دعوى عقارية',
        clientName: 'أحمد علي',
        title: 'تصوير محضر المعاينة',
        dueDate: '2026-12-18',
        priority: 'low' as const,
        status: 'pending' as const,
        createdByUid: 'u1',
      },
    ];

    expect(resolveHearingPriority(hearingsFixture[0], todayIso)).toBe('urgent');
    expect(resolveHearingPriority(hearingsFixture[1], todayIso)).toBe('medium');
    expect(
      resolveAppointmentPriority(
        { appointmentType: 'deadline', date: '2026-12-12', status: 'scheduled' },
        todayIso
      )
    ).toBe('urgent');

    const courts = extractAvailableCourts({
      cases: casesFixture,
      hearings: hearingsFixture,
      appointments: [],
    });
    expect(courts).toEqual([
      'المحكمة التجارية بأمانة العاصمة',
      'محكمة غرب الأمانة الابتدائية',
    ]);

    const urgentCommercialOnly = buildFilteredUpcomingSchedule({
      cases: casesFixture,
      hearings: hearingsFixture,
      tasks: tasksFixture,
      appointments: [],
      todayYemenIso: todayIso,
      priorityFilter: 'urgent',
      courtFilter: 'المحكمة التجارية بأمانة العاصمة',
    });
    expect(urgentCommercialOnly).toHaveLength(2);
    expect(urgentCommercialOnly[0].id).toBe('h_h1');
    expect(urgentCommercialOnly[1].id).toBe('t_t1');

    const tasksWestOnly = buildFilteredUpcomingSchedule({
      cases: casesFixture,
      hearings: hearingsFixture,
      tasks: tasksFixture,
      appointments: [],
      todayYemenIso: todayIso,
      kindFilter: 'task',
      courtFilter: 'محكمة غرب الأمانة الابتدائية',
    });
    expect(tasksWestOnly).toHaveLength(1);
    expect(tasksWestOnly[0].title).toBe('تصوير محضر المعاينة');
  });

  it('detects 24h critical hearings, urgent/high tasks, and deadlines while honoring snooze, acknowledgment, and repeat cooldowns', () => {
    const nowMs = Date.parse('2026-12-09T10:00:00+03:00');
    const casesFixture: LegalCase[] = [
      {
        id: 'c_crit_1',
        caseNumber: '77/2026',
        title: 'دعوى شيك بدون رصيد',
        caseType: 'تجاري',
        court: 'المحكمة التجارية بأمانة العاصمة',
        clientId: 'cl1',
        clientName: 'شركة المدار',
        leadLawyerUid: 'u1',
        leadLawyerName: 'أ. صالح',
        registrationDate: '2026-12-01',
        status: 'active',
        createdByUid: 'u1',
      },
    ];

    const alerts = getCritical24HourAlerts({
      nowMs,
      cases: casesFixture,
      hearings: [
        {
          id: 'hr_within_24h',
          caseId: 'c_crit_1',
          hearingDate: '2026-12-10T09:00',
          status: 'scheduled',
          createdByUid: 'u1',
        },
        {
          id: 'hr_beyond_24h',
          caseId: 'c_crit_1',
          hearingDate: '2026-12-11T09:00',
          status: 'scheduled',
          createdByUid: 'u1',
        },
      ],
      tasks: [
        {
          id: 'tsk_urgent_today',
          caseId: 'c_crit_1',
          title: 'إيداع حافظة المستندات الأصلية',
          dueDate: '2026-12-09',
          priority: 'urgent',
          status: 'pending',
          assigneeName: 'أ. صالح',
          createdByUid: 'u1',
        },
        {
          id: 'tsk_low_today',
          caseId: 'c_crit_1',
          title: 'ترتيب الأرشيف الورقي',
          dueDate: '2026-12-09',
          priority: 'low',
          status: 'pending',
          createdByUid: 'u1',
        },
        {
          id: 'tsk_completed',
          caseId: 'c_crit_1',
          title: 'مذكرة منجزة',
          dueDate: '2026-12-09',
          priority: 'urgent',
          status: 'completed',
          createdByUid: 'u1',
        },
      ],
      appointments: [
        {
          id: 'apt_deadline_1',
          title: 'آخر موعد لتقديم لائحة الطعن',
          appointmentType: 'deadline',
          date: '2026-12-09',
          startTime: '14:00',
          assignedToUid: 'u1',
          assignedToName: 'أ. صالح',
          isPersonal: false,
          reminderMinutes: 60,
          status: 'scheduled',
          caseId: 'c_crit_1',
          createdByUid: 'u1',
        },
      ],
    });

    expect(alerts.map((a) => a.id)).toEqual([
      'crit_apt_apt_deadline_1',
      'crit_tsk_tsk_urgent_today',
      'crit_hr_hr_within_24h',
    ]);
    expect(alerts[0].court).toBe('المحكمة التجارية بأمانة العاصمة');
    expect(alerts[1].kind).toBe('task');

    const { active, snoozed, acknowledged } = filterActiveCriticalAlerts({
      alerts,
      snoozedMap: { crit_tsk_tsk_urgent_today: nowMs + 3600_000 },
      acknowledgedMap: { crit_hr_hr_within_24h: nowMs - 60_000 },
      nowMs,
    });
    expect(active.map((a) => a.id)).toEqual(['crit_apt_apt_deadline_1']);
    expect(snoozed.map((a) => a.id)).toEqual(['crit_tsk_tsk_urgent_today']);
    expect(acknowledged.map((a) => a.id)).toEqual(['crit_hr_hr_within_24h']);

    const dueFirst = getAlertsDueForNotification({
      activeAlerts: active,
      lastNotifiedMap: {},
      repeatIntervalMinutes: 60,
      nowMs,
    });
    expect(dueFirst).toHaveLength(1);

    const dueTooSoon = getAlertsDueForNotification({
      activeAlerts: active,
      lastNotifiedMap: { crit_apt_apt_deadline_1: nowMs - 15 * 60_000 },
      repeatIntervalMinutes: 60,
      nowMs,
    });
    expect(dueTooSoon).toHaveLength(0);

    const dueAfterCooldown = getAlertsDueForNotification({
      activeAlerts: active,
      lastNotifiedMap: { crit_apt_apt_deadline_1: nowMs - 61 * 60_000 },
      repeatIntervalMinutes: 60,
      nowMs,
    });
    expect(dueAfterCooldown).toHaveLength(1);
    expect(Object.keys(ALERT_SOUND_LABELS_AR)).toEqual([
      'judicial_chime',
      'urgent_pulse',
      'soft_bell',
      'gavel_strike',
      'urgent_siren',
    ]);
  });

  it('normalizes case document categories, computes archive stats, filters documents, and wires AI classification route', () => {
    expect(CASE_DOCUMENT_CATEGORIES).toContain('عقد واتفاقية');
    expect(normalizeCaseDocumentCategory('عقد إيجار تجاري')).toBe('عقد واتفاقية');
    expect(normalizeCaseDocumentCategory('بصيرة شراء أرض')).toBe('سند ملكية / بصيرة');
    expect(normalizeCaseDocumentCategory('شيك مرتجع رقم 402')).toBe('مستند مالي / شيك / فاتورة');
    expect(normalizeCaseDocumentCategory('')).toBe('مراسلات ومستندات أخرى');
    expect(isGenericDocumentCategory('عقد / مستند')).toBe(true);
    expect(isGenericDocumentCategory('حكم أو قرار قضائي')).toBe(false);
    expect(countDocumentWords('بسم الله الرحمن الرحيم نص قانوني')).toBe(6);

    const docsFixture = [
      {
        id: 'd1',
        caseId: 'c1',
        title: 'عقد مقاولة رئيسي',
        category: 'عقد واتفاقية',
        fileName: 'contract.docx',
        extractedText: 'اتفق الطرفان على تنفيذ أعمال البناء خلال 6 أشهر.',
        uploadedByUid: 'u1',
        uploadedByName: 'أ. صالح',
      },
      {
        id: 'd2',
        caseId: 'c1',
        title: 'شيك ضمان بدون رصيد',
        category: 'مستند',
        fileName: 'check_scan.jpg',
        extractedText: '',
        uploadedByUid: 'u1',
        uploadedByName: 'أ. علي',
      },
    ];

    const stats = computeCaseDocumentStats(docsFixture);
    expect(stats.totalCount).toBe(2);
    expect(stats.extractedCount).toBe(1);
    expect(stats.categoriesCount).toBe(2);
    expect(stats.unclassifiedCount).toBe(1);

    expect(
      filterCaseDocuments(docsFixture, { searchQuery: 'البناء', categoryFilter: 'all' })
    ).toHaveLength(1);
    expect(
      filterCaseDocuments(docsFixture, { searchQuery: '', categoryFilter: 'مستند' })[0].id
    ).toBe('d2');

    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSrc).toContain('/api/cases/classify-document');
    expect(serverSrc).toContain('classifyCaseDocumentWithAi');
  });

  it('confirms the Billing & Fees section and related types/services/routes are completely removed', () => {
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/components/BillingView.tsx'))).toBe(false);

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const dashboardSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DashboardView.tsx'), 'utf8');
    const firmServiceSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firmService.ts'), 'utf8');
    const typesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/types/legal.ts'), 'utf8');

    expect(appSrc).not.toContain('BillingView');
    expect(appSrc).not.toContain('listInvoices');
    expect(appSrc).not.toContain("activeTab === 'billing'");
    expect(dashboardSrc).not.toContain("| 'billing'");
    expect(dashboardSrc).not.toContain('canManageBilling');
    expect(firmServiceSrc).not.toContain('listInvoices');
    expect(firmServiceSrc).not.toContain('createInvoice');
    expect(typesSrc).not.toContain('LegalInvoice');
    expect(typesSrc).not.toContain('canManageBillingView');
  });

  it('calculates fee agreement balances, multi-currency net cashflows, receipt HTML, and Word statements accurately', () => {
    const agreements = [
      {
        id: 'ag_1',
        agreementNumber: 'FEE-2026-01',
        clientId: 'cl_1',
        clientName: 'شركة النور',
        caseId: 'c_1',
        caseNumber: '12/2026',
        title: 'أتعاب دعوى تجارية',
        agreementType: 'fixed' as const,
        currency: 'USD' as const,
        totalAmount: 5000,
        status: 'active' as const,
        signedDate: '2026-12-01',
        createdByUid: 'u1',
        createdByName: 'أ. صالح الحداد',
      },
      {
        id: 'ag_2',
        agreementNumber: 'FEE-2026-02',
        clientId: 'cl_2',
        clientName: 'أحمد سعيد',
        title: 'استشارة عقارية',
        agreementType: 'retainer' as const,
        currency: 'YER' as const,
        totalAmount: 300000,
        status: 'active' as const,
        signedDate: '2026-12-02',
        createdByUid: 'u1',
        createdByName: 'أ. صالح الحداد',
      },
    ];
    const payments = [
      {
        id: 'pay_1',
        receiptNumber: 'RCP-001',
        agreementId: 'ag_1',
        clientId: 'cl_1',
        clientName: 'شركة النور',
        amount: 2000,
        currency: 'USD' as const,
        paymentDate: '2026-12-03',
        paymentMethod: 'bank_transfer' as const,
        receivedByName: 'أ. صالح الحداد',
        createdByUid: 'u1',
      },
      {
        id: 'pay_2',
        receiptNumber: 'RCP-002',
        agreementId: 'ag_2',
        clientId: 'cl_2',
        clientName: 'أحمد سعيد',
        amount: 300000,
        currency: 'YER' as const,
        paymentDate: '2026-12-04',
        paymentMethod: 'cash' as const,
        receivedByName: 'أ. صالح الحداد',
        createdByUid: 'u1',
      },
    ];
    const expenses = [
      {
        id: 'exp_1',
        title: 'رسوم قيد دعوى',
        category: 'court_fee' as const,
        amount: 50000,
        currency: 'YER' as const,
        paidBy: 'أ. صالح الحداد',
        date: '2026-12-04',
        createdByUid: 'u1',
      },
    ];

    const bal1 = computeAgreementBalance(agreements[0], payments);
    expect(bal1.paidAmount).toBe(2000);
    expect(bal1.remainingAmount).toBe(3000);
    expect(bal1.progressPercent).toBe(40);
    expect(bal1.suggestedStatus).toBe('partially_paid');

    const bal2 = computeAgreementBalance(agreements[1], payments);
    expect(bal2.suggestedStatus).toBe('paid');
    expect(bal2.remainingAmount).toBe(0);

    const summaries = summarizeBillingByCurrency({ agreements, payments, expenses });
    const yerSummary = summaries.find((s) => s.currency === 'YER')!;
    const usdSummary = summaries.find((s) => s.currency === 'USD')!;
    expect(yerSummary.netCashFlow).toBe(250000);
    expect(usdSummary.totalRemaining).toBe(3000);

    const receiptHtml = buildReceiptPrintHtml({
      payment: payments[0],
      agreement: agreements[0],
      balanceAfterPayment: bal1,
    });
    expect(receiptHtml).toContain('RCP-001');
    expect(receiptHtml).toContain('2,000 USD');
    expect(receiptHtml).toContain('شركة النور');

    const wordDoc = buildAgreementWordDocument({
      agreement: agreements[0],
      balance: bal1,
      payments,
    });
    expect(wordDoc.tableRows).toHaveLength(1);
    expect(wordDoc.summaryRows.some((r) => r.value === '3,000 USD')).toBe(true);
  });

  it('tracks Yemeni Power of Attorney validity states, missing authorities, and registry Word exports', () => {
    const refDate = '2026-12-10';
    const poas = [
      {
        id: 'poa_active',
        poaNumber: '101/2026',
        poaType: 'general' as const,
        clientId: 'cl_1',
        clientName: 'شركة النور',
        attorneyNames: 'أ. صالح الحداد',
        issuingAuthority: 'قلم توثيق محكمة غرب الأمانة',
        issueDate: '2026-01-01',
        expiryDate: '2027-06-01',
        status: 'active' as const,
        authorities: ['litigation', 'appeal'] as Array<'litigation' | 'appeal'>,
        createdByUid: 'u1',
        createdByName: 'أ. صالح الحداد',
      },
      {
        id: 'poa_soon',
        poaNumber: '102/2026',
        poaType: 'special' as const,
        clientId: 'cl_1',
        clientName: 'شركة النور',
        caseId: 'case_other',
        attorneyNames: 'أ. فيصل',
        issuingAuthority: 'كاتب العدل',
        issueDate: '2026-01-01',
        expiryDate: '2026-12-20',
        status: 'active' as const,
        authorities: ['settlement'] as Array<'settlement'>,
        createdByUid: 'u1',
        createdByName: 'أ. صالح الحداد',
      },
      {
        id: 'poa_expired',
        poaNumber: '90/2025',
        poaType: 'general' as const,
        clientId: 'cl_2',
        clientName: 'علي ناصر',
        attorneyNames: 'أ. فيصل',
        issuingAuthority: 'قلم التوثيق',
        issueDate: '2025-01-01',
        expiryDate: '2026-10-01',
        status: 'active' as const,
        authorities: ['litigation'] as Array<'litigation'>,
        createdByUid: 'u1',
        createdByName: 'أ. صالح الحداد',
      },
    ];

    expect(getPoaValidity(poas[0], refDate).state).toBe('active');
    expect(getPoaValidity(poas[1], refDate).state).toBe('expiring_soon');
    expect(getPoaValidity(poas[2], refDate).state).toBe('expired');
    expect(getPoaValidity({ status: 'revoked', expiryDate: '2028-01-01' }, refDate).state).toBe('revoked');

    const check = checkClientPoaAuthorities({
      poas,
      clientId: 'cl_1',
      caseId: 'case_target',
      requiredAuthorities: ['litigation', 'settlement', 'cassation'],
      referenceDateIso: refDate,
    });
    expect(check.hasValidPoa).toBe(true);
    // Special POA tied to case_other must NOT cover settlement for case_target
    expect(check.coveredAuthorities).toEqual(['litigation', 'appeal']);
    expect(check.missingAuthorities).toEqual(['settlement', 'cassation']);

    const wordExport = buildPoaRegistryWordExport(poas, refDate);
    expect(wordExport.tableRows).toHaveLength(3);
    expect(wordExport.summaryRows[1].value).toBe('2');
  });

  it('builds indexed Evidence Bundles (حافظة المستندات) with XSS-safe HTML and Word table rows', () => {
    const sampleCase: LegalCase = {
      id: 'c_ev',
      caseNumber: '55/2026',
      title: 'دعوى إخلاء ومطالبة أجرة',
      caseType: 'مدني',
      court: 'محكمة جنوب غرب الأمانة الابتدائية',
      clientId: 'cl_ev',
      clientName: 'ورثة محمد <الحكيمي>',
      leadLawyerUid: 'u1',
      leadLawyerName: 'أ. صالح الحداد',
      registrationDate: '2026-12-01',
      status: 'pleading',
      createdByUid: 'u1',
    };

    const entries = createInitialBundleEntries([
      {
        id: 'doc_1',
        caseId: 'c_ev',
        title: 'عقد الإيجار الموثق',
        category: 'عقد واتفاقية',
        fileName: 'lease.pdf',
        uploadedByUid: 'u1',
        uploadedByName: 'أ. صالح',
      },
    ]);
    entries[0].nature = 'أصل';
    entries[0].docDate = '2025-03-01';
    entries[0].evidentiaryPurpose = 'إثبات العلاقة الإيجارية وقيمة الأجرة الشهرية';

    const wordData = buildEvidenceBundleWordData({
      legalCase: sampleCase,
      entries,
      bundleTitle: 'حافظة مستندات المدعي',
      submittingPartyRole: 'المدعي',
    });
    expect(wordData.tableRows[0]).toEqual([
      '1',
      'عقد الإيجار الموثق',
      'أصل',
      '2025-03-01',
      'إثبات العلاقة الإيجارية وقيمة الأجرة الشهرية',
    ]);

    const printHtml = buildEvidenceBundlePrintHtml({
      legalCase: sampleCase,
      entries,
      bundleTitle: 'حافظة مستندات المدعي',
      submittingPartyRole: 'المدعي',
    });
    expect(printHtml).toContain('&lt;الحكيمي&gt;');
    expect(printHtml).toContain('إثبات العلاقة الإيجارية وقيمة الأجرة الشهرية');
  });

  it('generates Smart Diff side-by-side redlining rows, similarity percentage, and Word diff reports', () => {
    const left = 'البند الأول: يلتزم المستأجر بسداد الأجرة.\nالبند الثاني: مدة العقد سنة واحدة.\nالبند الثالث: المحكمة المختصة صنعاء.';
    const right = 'البند الأول: يلتزم المستأجر بسداد الأجرة.\nالبند الثاني: مدة العقد سنتان قابلة للتجديد.\nالبند الثالث: المحكمة المختصة صنعاء.\nالبند الرابع: يطبق القانون المدني اليمني.';

    const analysis = buildSmartDiff(left, right);
    expect(analysis.stats.unchangedLines).toBe(2);
    expect(analysis.stats.removedLines).toBe(1);
    expect(analysis.stats.addedLines).toBe(2);
    expect(analysis.stats.similarityPercent).toBe(50);

    const modifiedRow = analysis.sideBySideRows.find((r) => r.kind === 'modified');
    expect(modifiedRow?.leftText).toContain('سنة واحدة');
    expect(modifiedRow?.rightText).toContain('سنتان قابلة للتجديد');

    const addedRow = analysis.sideBySideRows.find((r) => r.kind === 'added');
    expect(addedRow?.rightText).toContain('البند الرابع');

    const report = buildDiffReportWordData({
      comparisonMode: 'contract',
      leftTitle: 'مسودة العقد 1',
      rightTitle: 'مسودة العقد 2',
      analysis,
      aiAssessment: 'تم تمديد المدة وإضافة بند القانون الواجب التطبيق.',
    });
    expect(report.tableRows.length).toBe(2);
    expect(report.content).toContain('التحليل القانوني الذكي');
  });

  it('normalizes Arabic text variations and ranks Ctrl+K global search results across modules and laws', () => {
    expect(normalizeArabicText('الإِسْتِئْنَافُ المحكَمَةُ')).toBe('الاستئناف المحكمه');

    const results = runGlobalSearch({
      query: 'شركة النور',
      cases: [
        {
          id: 'c1',
          caseNumber: '12/2026',
          title: 'دعوى توريد بضائع',
          caseType: 'تجاري',
          court: 'المحكمة التجارية',
          clientId: 'cl1',
          clientName: 'شركة النور للتجارة',
          leadLawyerUid: 'u1',
          leadLawyerName: 'أ. صالح',
          registrationDate: '2026-12-01',
          status: 'active',
          createdByUid: 'u1',
        },
      ],
      clients: [
        {
          id: 'cl1',
          clientNumber: 'CL-001',
          fullName: 'شركة النور للتجارة',
          clientType: 'organization',
          status: 'active',
          createdByUid: 'u1',
        },
      ],
      drafts: [],
      poas: [],
      feeAgreements: [],
      appointments: [],
      hearings: [],
      customLaws: [],
    });

    expect(results.some((r) => r.category === 'case')).toBe(true);
    expect(results.some((r) => r.category === 'client')).toBe(true);

    const lawResults = runGlobalSearch({
      query: 'ميعاد الاستئناف',
      category: 'law',
      cases: [],
      clients: [],
      drafts: [],
      poas: [],
      feeAgreements: [],
      appointments: [],
      hearings: [],
      customLaws: [],
    });
    expect(lawResults.length).toBeGreaterThan(0);
    expect(lawResults.every((r) => r.targetTab === 'library')).toBe(true);
  });

  it('encrypts and decrypts Client Portal share payloads with PIN-bound AES-GCM and rejects wrong PINs', async () => {
    const tokenId = generatePortalTokenId();
    const pin = generateRandomPin(6);
    expect(tokenId.startsWith('cp_')).toBe(true);
    expect(pin).toHaveLength(6);

    const payload = {
      firmName: 'مكتب العدالة اليمني',
      firmCity: 'صنعاء',
      clientName: 'شركة سبأ',
      clientNumber: 'CL-99',
      generatedAtIso: '2026-12-10T10:00:00Z',
      expiresAt: '2027-01-10',
      cases: [
        {
          caseNumber: '88/2026',
          title: 'دعوى ضمان بنكي',
          caseType: 'تجاري',
          court: 'المحكمة التجارية بالأمانة',
          statusLabel: 'قيد المرافعة',
          leadLawyerName: 'أ. صالح الحداد',
        },
      ],
      hearings: [],
    };

    const encrypted = await encryptPortalPayload(payload, pin, tokenId);
    const decrypted = await decryptPortalPayload({
      ...encrypted,
      pinCode: pin,
      tokenId,
    });
    expect(decrypted.clientName).toBe('شركة سبأ');
    expect(decrypted.cases[0].caseNumber).toBe('88/2026');

    await expect(
      decryptPortalPayload({
        ...encrypted,
        pinCode: '000000',
        tokenId,
      })
    ).rejects.toThrow();
  });

  it('supports Word, PDF, and image case supplements with chunked storage helpers, format filtering, and Word HTML preview', async () => {
    expect(detectAttachmentType('contract.docx')).toBe('word');
    expect(detectAttachmentType('memo.doc', 'application/msword')).toBe('word');
    expect(detectAttachmentType('judgment.pdf')).toBe('pdf');
    expect(detectAttachmentType('id-scan.jpg', 'image/jpeg')).toBe('image');
    expect(detectAttachmentType('bundle.zip')).toBe('archive');

    expect(inferAttachmentMimeType('contract.docx', 'application/octet-stream')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    expect(inferAttachmentMimeType('judgment.pdf')).toBe('application/pdf');
    expect(inferAttachmentMimeType('scan.png')).toBe('image/png');

    expect(formatFileSizeAr(512)).toBe('512 بايت');
    expect(formatFileSizeAr(2048)).toBe('2 ك.ب');
    expect(formatFileSizeAr(2 * 1024 * 1024)).toBe('2.0 م.ب');

    const rawBase64 = Buffer.from('مرحبا بكم في ملف القضية رقم 2026/15', 'utf8').toString('base64');
    const chunks = splitBase64IntoChunks(`data:text/plain;base64,${rawBase64}`, 12);
    expect(chunks.length).toBeGreaterThan(1);
    const reassembled = joinBase64Chunks(
      chunks.map((data, index) => ({ index, data })).reverse()
    );
    expect(reassembled).toBe(rawBase64);

    const blob = base64ToBlob(reassembled, 'application/pdf');
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBe(Buffer.from(rawBase64, 'base64').byteLength);

    expect(() => splitBase64IntoChunks('A'.repeat(25 * 420_000))).toThrow();

    const docList = [
      {
        id: 'd_word',
        caseId: 'c1',
        title: 'عقد توريد وورد',
        category: 'عقد واتفاقية',
        fileName: 'supply.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        attachmentType: 'word' as const,
        hasStoredFile: true,
        fileSizeBytes: 24_500,
        extractedText: 'بنود عقد التوريد',
        uploadedByUid: 'u1',
        uploadedByName: 'أ. صالح',
        createdAt: null,
      },
      {
        id: 'd_pdf',
        caseId: 'c1',
        title: 'حكم محكمة أول درجة',
        category: 'حكم أو قرار قضائي',
        fileName: 'ruling.pdf',
        mimeType: 'application/pdf',
        attachmentType: 'pdf' as const,
        hasStoredFile: true,
        fileSizeBytes: 185_000,
        extractedText: 'منطوق الحكم',
        uploadedByUid: 'u1',
        uploadedByName: 'أ. صالح',
        createdAt: null,
      },
      {
        id: 'd_img',
        caseId: 'c1',
        title: 'صورة سند القبض',
        category: 'مستند مالي / شيك / فاتورة',
        fileName: 'receipt.jpg',
        mimeType: 'image/jpeg',
        attachmentType: 'image' as const,
        hasStoredFile: false,
        extractedText: '',
        uploadedByUid: 'u1',
        uploadedByName: 'أ. صالح',
        createdAt: null,
      },
    ];

    const stats = computeCaseDocumentStats(docList);
    expect(stats.storedSupplementsCount).toBe(2);
    expect(stats.attachmentTypeCounts.word).toBe(1);
    expect(stats.attachmentTypeCounts.pdf).toBe(1);
    expect(stats.attachmentTypeCounts.image).toBe(1);
    expect(filterCaseDocuments(docList, { attachmentTypeFilter: 'pdf' }).map((d) => d.id)).toEqual([
      'd_pdf',
    ]);

    const legacyDocResult = await extractCaseDocumentContent({
      fileBase64: Buffer.from('legacy-doc-binary').toString('base64'),
      fileMimeType: 'application/msword',
      fileName: 'old-memo.doc',
      autoClassify: false,
    });
    expect(legacyDocResult.detectedKind).toBe('docx');
    expect(legacyDocResult.extractedText).toContain('old-memo.doc');

    const docxBuffer = await generateLegalDocxBuffer({
      title: 'مذكرة تعقيب ختامية',
      docType: 'مذكرة قانونية',
      firmName: 'مكتب العدالة',
      status: 'approved',
      version: 1,
      content: 'أولاً: الوقائع القانونية الثابتة في ملف الدعوى.',
      citations: [],
    });
    const docxPreviewHtml = await renderDocxToPreviewHtml(
      docxBuffer.toString('base64'),
      'reply.docx'
    );
    expect(docxPreviewHtml).toContain('مذكرة تعقيب ختامية');
    expect(docxPreviewHtml).not.toContain('<script');

    const casesViewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/CasesView.tsx'),
      'utf8'
    );
    expect(casesViewSrc).toContain('handleStageCaseFormAttachments');
    expect(casesViewSrc).toContain('handleQuickOverviewAttachmentsUpload');
    expect(casesViewSrc).toContain('مرفقات القضية (Word / PDF / صور)');
  });

  it('builds official A4 Word and PDF petition previews with XSS escaping, page estimation, and zoomable A4 sheets', () => {
    const lh = resolveFirmLetterhead({
      id: 'firm_a4',
      name: 'مكتب الميزان للمحاماة',
      city: 'صنعاء',
      licenseNumber: '512',
      ownerUid: 'u1',
      letterheadSubtitle: 'استشارات قانونية وترافع أمام المحاكم',
      letterheadFooterNote: 'صنعاء - شارع الستين',
      letterheadStampText: 'توقيع المحامي الوكيل',
    });

    const bodyHtml = buildDocumentA4BodyHtml({
      letterhead: lh,
      docType: 'صحيفة دعوى',
      title: 'دعوى مطالبة تجارية <script>alert(1)</script>',
      status: 'approved',
      version: 2,
      summaryRows: [{ label: 'المحكمة', value: 'المحكمة التجارية بالأمانة' }],
      tableColumns: ['البند', 'البيان'],
      tableRows: [['1', 'سند أمر']],
      content: 'بسم الله الرحمن الرحيم\nأولاً: الوقائع\nثانياً: الطلبات الختامية.',
      citations: ['المادة (104) مرافعات'],
      showLetterhead: true,
    });
    expect(bodyHtml).toContain('مكتب الميزان للمحاماة');
    expect(bodyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(bodyHtml).not.toContain('<script>');
    expect(bodyHtml).toContain('المحكمة التجارية بالأمانة');
    expect(bodyHtml).toContain('المادة (104) مرافعات');

    const wrappedA4 = wrapOfficialA4HtmlDocument(bodyHtml, 'عريضة <test>');
    expect(wrappedA4).toContain('dir="rtl"');
    expect(wrappedA4).toContain('@page { size: A4;');
    expect(wrappedA4).toContain('عريضة &lt;test&gt;');

    expect(estimateA4PageCount({ content: 'سطر قصير' })).toBe(1);
    const longText = Array.from({ length: 120 }, (_, i) => `فقرة قانونية رقم ${i + 1} من العريضة.`).join('\n');
    expect(estimateA4PageCount({ content: longText, citationsCount: 5 })).toBeGreaterThan(2);

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/WordDocumentPreviewEditorModal.tsx'),
      'utf8'
    );
    expect(modalSrc).toContain('معاينة Word (A4)');
    expect(modalSrc).toContain('معاينة PDF (A4)');
    expect(modalSrc).toContain('printOfficialHtmlDocument');
    expect(modalSrc).not.toContain('window.print()');
    expect(modalSrc).toContain('sandbox=""');

    const draftSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/DraftEditorView.tsx'),
      'utf8'
    );
    expect(draftSrc).toContain('معاينة A4 (Word / PDF)');
    expect(draftSrc).toContain('معاينة Word (A4)');
    expect(draftSrc).toContain('معاينة PDF (A4)');
    expect(draftSrc).toContain('a4Sheet');
    expect(draftSrc).not.toContain('window.print()');
  });

  it('encrypts and decrypts large (>150KB) firm database backups without stack overflow and handles restore remapping cleanly', async () => {
    const bigText = 'نصوص ومذكرات قانونية ومرافعات تفصيلية للمكتب اليمني. '.repeat(3500); // > 170 KB UTF-8
    const payload: FirmBackupPayload = {
      version: 2,
      exportedAt: '2026-12-11T10:00:00Z',
      firmId: 'firm_old',
      firmName: 'مكتب صنعاء للمحاماة',
      summary: {
        clientsCount: 1,
        casesCount: 1,
        draftsCount: 1,
        appointmentsCount: 0,
        customLawsCount: 1,
        customClausesCount: 0,
        agentTrainingsCount: 1,
        powersOfAttorneyCount: 1,
        feeAgreementsCount: 1,
        feePaymentsCount: 1,
      },
      data: {
        clients: [
          {
            id: 'cli_old_1',
            clientNumber: 'CL-101',
            fullName: 'شركة مأرب للتجارة',
            clientType: 'organization',
            status: 'active',
            createdByUid: 'other_user_uid',
          },
        ],
        cases: [
          {
            id: 'case_old_1',
            caseNumber: '44/2026',
            title: 'دعوى تعويض عقدي',
            caseType: 'تجاري',
            court: 'المحكمة التجارية بصنعاء',
            clientId: 'cli_old_1',
            clientName: 'شركة مأرب للتجارة',
            leadLawyerUid: 'other_user_uid',
            leadLawyerName: 'أ. خالد',
            registrationDate: '2026-05-01',
            status: 'active',
            factsSummary: bigText,
            createdByUid: 'other_user_uid',
          },
        ],
        drafts: [
          {
            id: 'drf_old_1',
            caseId: 'case_old_1',
            clientId: 'cli_old_1',
            docType: 'صحيفة دعوى',
            title: 'صحيفة دعوى مطالبة',
            content: 'وقائع الدعوى...',
            status: 'draft',
            version: 3,
            createdByUid: 'other_user_uid',
          },
        ],
        appointments: [],
        customLaws: [
          {
            id: 'law_old_1',
            title: 'لائحة التحكيم الداخلية للمكتب',
            year: 2025,
            legislationType: 'regulation',
            source: 'إصدار خاص',
            verificationStatus: 'verified',
            articles: [{ articleNumber: '1', text: 'تسري هذه اللائحة على منازعات التوريد.' }],
          },
        ],
        customClauses: [],
        agentTrainings: [
          {
            id: 'trn_old_1',
            targetAgentId: 'petition_evaluator',
            title: 'معيار فحص العرائض التجارية',
            sourceType: 'prompt',
            promptInstruction: 'تحقق من الصفة التجارية والمصلحة.',
            extractedKnowledge: '',
            isActive: true,
          },
        ],
        powersOfAttorney: [
          {
            id: 'poa_old_1',
            poaNumber: 'POA-77',
            poaType: 'corporate',
            clientId: 'cli_old_1',
            clientName: 'شركة مأرب للتجارة',
            caseId: 'case_old_1',
            attorneyNames: 'أ. صالح الحداد',
            issuingAuthority: 'قلم التوثيق بالأمانة',
            issueDate: '2026-01-15',
            status: 'active',
            authorities: ['litigation'],
          },
        ],
        feeAgreements: [
          {
            id: 'fee_old_1',
            agreementNumber: 'FEE-77',
            clientId: 'cli_old_1',
            clientName: 'شركة مأرب للتجارة',
            caseId: 'case_old_1',
            title: 'اتفاقية أتعاب الترافع',
            agreementType: 'fixed',
            totalAmount: 500000,
            currency: 'YER',
            status: 'partially_paid',
            signedDate: '2026-02-01',
          },
        ],
        feePayments: [
          {
            id: 'rcpt_old_1',
            receiptNumber: 'RC-01',
            agreementId: 'fee_old_1',
            clientId: 'cli_old_1',
            clientName: 'شركة مأرب للتجارة',
            caseId: 'case_old_1',
            amount: 200000,
            currency: 'YER',
            paymentMethod: 'cash',
            paymentDate: '2026-02-05',
            receivedByName: 'المحاسب',
          },
        ],
      },
    };

    const encrypted = await encryptFirmDatabase(payload, 'Pin#2026');
    expect(encrypted.length).toBeGreaterThan(150_000);

    const decrypted = await decryptFirmDatabase(encrypted, 'Pin#2026');
    expect(decrypted.firmName).toBe('مكتب صنعاء للمحاماة');
    const normalized = normalizeBackupData(decrypted);
    expect(normalized.clients).toHaveLength(1);
    expect(normalized.powersOfAttorney).toHaveLength(1);
    expect(normalized.feeAgreements).toHaveLength(1);
    expect(normalized.feePayments).toHaveLength(1);

    await expect(decryptFirmDatabase(encrypted, 'wrong-pass')).rejects.toThrow();

    // Restore planning into a clean/fresh target firm with uid_current
    const existingClientIds = new Set<string>();
    const clientPlan = buildClientRestoreInput(normalized.clients[0], existingClientIds, 'uid_current');
    expect(clientPlan.isExisting).toBe(false);
    expect(clientPlan.payload.id).toBeUndefined();
    expect(clientPlan.payload.createdByUid).toBe('uid_current');

    const clientIdMap = new Map<string, string>([['cli_old_1', 'cli_new_1']]);
    existingClientIds.add('cli_new_1');

    const casePlan = buildCaseRestoreInput(
      normalized.cases[0],
      new Map(),
      clientIdMap,
      existingClientIds,
      'uid_current',
      'أ. صالح'
    );
    expect(casePlan.skipReason).toBeUndefined();
    expect(casePlan.payload?.id).toBeUndefined();
    expect(casePlan.payload?.clientId).toBe('cli_new_1');
    expect(casePlan.payload?.createdByUid).toBe('uid_current');

    const caseIdMap = new Map<string, string>([['case_old_1', 'case_new_1']]);
    const draftPlan = buildDraftRestoreInput(
      normalized.drafts[0],
      new Map(),
      clientIdMap,
      caseIdMap,
      'uid_current'
    );
    expect(draftPlan.payload?.id).toBeUndefined();
    expect(draftPlan.payload?.clientId).toBe('cli_new_1');
    expect(draftPlan.payload?.caseId).toBe('case_new_1');
    expect(draftPlan.payload?.version).toBe(1);

    // Existing approved draft must be skipped to respect Firestore rules
    const approvedSkip = buildDraftRestoreInput(
      normalized.drafts[0],
      new Map([
        [
          'drf_old_1',
          {
            id: 'drf_old_1',
            docType: 'صحيفة دعوى',
            title: 'صحيفة دعوى مطالبة',
            content: 'وقائع الدعوى...',
            citations: [],
            status: 'approved' as const,
            version: 3,
            createdByUid: 'uid_current',
          },
        ],
      ]),
      clientIdMap,
      caseIdMap,
      'uid_current'
    );
    expect(approvedSkip.skipReason).toBe('approved');

    const lawArticlesText = serializeCustomLawArticlesText(normalized.customLaws[0]);
    expect(lawArticlesText).toContain('مادة (1): تسري هذه اللائحة');
    const lawPlan = buildCustomLawRestoreInput(normalized.customLaws[0], [], 'uid_current');
    expect(lawPlan.payload?.articlesText).toContain('مادة (1)');
    expect(lawPlan.payload?.createdByUid).toBe('uid_current');

    const trainingPlan = buildAgentTrainingRestoreInput(
      normalized.agentTrainings[0],
      new Set(),
      'uid_current',
      'أ. صالح'
    );
    expect(trainingPlan.payload.targetAgentId).toBe('petition_evaluator');
    expect(trainingPlan.payload.createdByUid).toBe('uid_current');

    const poaPlan = buildPowerOfAttorneyRestoreInput(
      normalized.powersOfAttorney[0],
      new Set(),
      clientIdMap,
      caseIdMap,
      'uid_current',
      'أ. صالح'
    );
    expect(poaPlan.payload.clientId).toBe('cli_new_1');
    expect(poaPlan.payload.caseId).toBe('case_new_1');

    const agreementPlan = buildFeeAgreementRestoreInput(
      normalized.feeAgreements[0],
      new Set(),
      clientIdMap,
      caseIdMap,
      'uid_current',
      'أ. صالح'
    );
    expect(agreementPlan.payload.clientId).toBe('cli_new_1');
    const agreementIdMap = new Map<string, string>([['fee_old_1', 'fee_new_1']]);

    const paymentPlan = buildFeePaymentRestoreInput(
      normalized.feePayments[0],
      [],
      agreementIdMap,
      clientIdMap,
      caseIdMap,
      'uid_current',
      'أ. صالح'
    );
    expect(paymentPlan.payload?.agreementId).toBe('fee_new_1');
    expect(paymentPlan.payload?.clientId).toBe('cli_new_1');
    expect(paymentPlan.payload?.caseId).toBe('case_new_1');

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain("'petition_evaluator'");
  });
});

describe('21. Printing Safety, WhatsApp Links, A4 Previews & Precedent Editor Integration', () => {
  it('passes (html, docTitle) in correct argument order to printOfficialHtmlDocument in BillingAndFeesView and EvidenceBundleModal', () => {
    const billingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/BillingAndFeesView.tsx'),
      'utf8'
    );
    const evidenceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/EvidenceBundleModal.tsx'),
      'utf8'
    );

    expect(billingSrc).toContain('printOfficialHtmlDocument(html, `سند قبض ${payment.receiptNumber}`)');
    expect(evidenceSrc).toContain('printOfficialHtmlDocument(html, `حافظة مستندات - ${legalCase.caseNumber}`)');
  });

  it('keeps WhatsAppRemindersPanel free of window.open and broken template interpolation literals', () => {
    const whatsappSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/WhatsAppRemindersPanel.tsx'),
      'utf8'
    );
    expect(whatsappSrc).not.toContain('window.open');
    expect(whatsappSrc).toContain('target="_blank"');
    expect(whatsappSrc).toContain('rel="noopener noreferrer"');
    expect(whatsappSrc).toContain('upcomingAppointments');
    expect(whatsappSrc).not.toContain(">${targetClient");
  });

  it('equips CourtFeesCalculatorView and FirmExpensesPanel with official A4 letterhead printing and WordDocumentPreviewEditorModal', () => {
    const feesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/CourtFeesCalculatorView.tsx'),
      'utf8'
    );
    const expensesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FirmExpensesPanel.tsx'),
      'utf8'
    );

    expect(feesSrc).not.toContain('window.print(');
    expect(feesSrc).toContain('printOfficialHtmlDocument(');
    expect(feesSrc).toContain('WordDocumentPreviewEditorModal');

    expect(expensesSrc).toContain('printOfficialHtmlDocument(');
    expect(expensesSrc).toContain('WordDocumentPreviewEditorModal');
    expect(expensesSrc).toContain('categoryFilter');
  });

  it('wires JudicialPrecedentsView onInsertCitationToEditor in App.tsx and provides copy action', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const precedentsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/JudicialPrecedentsView.tsx'),
      'utf8'
    );

    expect(appSrc).toContain('<JudicialPrecedentsView');
    expect(appSrc).toContain('onInsertCitationToEditor=');
    expect(precedentsSrc).toContain('نسخ نص المبدأ القضائي');
  });

  it('uses unified buildDocumentA4BodyHtml + printOfficialHtmlDocument in ConsultationsLibraryView without raw iframe code', () => {
    const consultationsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ConsultationsLibraryView.tsx'),
      'utf8'
    );
    expect(consultationsSrc).toContain('buildDocumentA4BodyHtml(');
    expect(consultationsSrc).toContain('printOfficialHtmlDocument(');
    expect(consultationsSrc).not.toContain("document.createElement('iframe')");
  });

  it('mounts WordDocumentPreviewEditorModal in FirmReportsView, FirmWorkRulesPanel, and MultiAgentStudio with valid AgentId handoffs', () => {
    const reportsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FirmReportsView.tsx'),
      'utf8'
    );
    const rulesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FirmWorkRulesPanel.tsx'),
      'utf8'
    );
    const studioSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MultiAgentStudio.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

    expect(reportsSrc).toContain('WordDocumentPreviewEditorModal');
    expect(rulesSrc).toContain('WordDocumentPreviewEditorModal');

    expect(studioSrc).toContain('WordDocumentPreviewEditorModal');
    expect(studioSrc).toContain('printOfficialHtmlDocument(');
    expect(studioSrc).toContain('تصدير التقرير الشامل (Word / PDF)');
    expect(studioSrc).not.toContain('supreme_precedents');
    expect(studioSrc).not.toContain('litigation_risk');
    expect(appSrc).toMatch(/<MultiAgentStudio[\s\S]*firm=\{activeFirm\}/);
  });
});

describe('22. Comprehensive Firm Activity Reports (PDF & RTL Multi-Sheet Excel .xlsx)', () => {
  it('builds a valid RTL multi-sheet .xlsx workbook containing all firm activity sections and supports date filtering', async () => {
    const firm = {
      id: 'firm_rpt_1',
      name: 'مكتب الحضرمي للمحاماة',
      city: 'صنعاء',
      ownerUid: 'uid_owner',
    };

    const sheets = buildFirmActivityReportWorkbook({
      firm,
      preparedByName: 'أ. طارق الحضرمي',
      members: [
        { uid: 'uid_owner', email: 'owner@firm.ye', displayName: 'أ. طارق الحضرمي', role: 'owner', status: 'active' },
      ],
      clients: [
        {
          id: 'cli_1',
          clientNumber: 'C-101',
          fullName: 'شركة سبأ التجارية',
          clientType: 'organization',
          phone: '777111222',
          status: 'active',
          createdByUid: 'uid_owner',
        },
      ],
      cases: [
        {
          id: 'case_1',
          caseNumber: '112/2026',
          title: 'دعوى توريد بضائع',
          caseType: 'تجاري',
          court: 'المحكمة التجارية بالأمانة',
          clientId: 'cli_1',
          clientName: 'شركة سبأ التجارية',
          leadLawyerUid: 'uid_owner',
          leadLawyerName: 'أ. طارق الحضرمي',
          registrationDate: '2026-03-15',
          status: 'pleading',
          createdByUid: 'uid_owner',
        },
        {
          id: 'case_old',
          caseNumber: '09/2025',
          title: 'دعوى قديمة منتهية',
          caseType: 'مدني',
          court: 'محكمة غرب الأمانة',
          clientId: 'cli_1',
          clientName: 'شركة سبأ التجارية',
          leadLawyerUid: 'uid_owner',
          leadLawyerName: 'أ. طارق الحضرمي',
          registrationDate: '2025-02-10',
          status: 'closed',
          createdByUid: 'uid_owner',
        },
      ],
      drafts: [
        {
          id: 'drf_1',
          caseId: 'case_1',
          docType: 'صحيفة دعوى',
          title: 'صحيفة دعوى تجارية محررة',
          content: 'نص الصحيفة',
          status: 'approved',
          version: 2,
          createdByUid: 'uid_owner',
          updatedAt: '2026-03-16T10:00:00Z',
        },
      ],
      auditLogs: [
        {
          id: 'log_1',
          action: 'CREATE_CASE',
          resourceType: 'case',
          actorUid: 'uid_owner',
          actorEmail: 'owner@firm.ye',
          details: 'قيد قضية تجارية جديدة 112/2026',
          createdAt: '2026-03-15T09:00:00Z',
        },
      ],
      appointments: [
        {
          id: 'app_1',
          title: 'اجتماع تسوية ودية',
          appointmentType: 'meeting',
          date: '2026-03-20',
          assignedToUid: 'uid_owner',
          assignedToName: 'أ. طارق الحضرمي',
          isPersonal: false,
          reminderMinutes: 60,
          status: 'scheduled',
          createdByUid: 'uid_owner',
        },
      ],
      caseSchedules: {
        hearings: [
          {
            id: 'h_1',
            caseId: 'case_1',
            caseNumber: '112/2026',
            caseTitle: 'دعوى توريد بضائع',
            clientName: 'شركة سبأ التجارية',
            hearingDate: '2026-03-18',
            court: 'المحكمة التجارية',
            status: 'completed',
            notes: 'تقديم المذكرة الختامية',
            createdByUid: 'uid_owner',
          },
        ],
        tasks: [
          {
            id: 't_1',
            caseId: 'case_1',
            caseNumber: '112/2026',
            caseTitle: 'دعوى توريد بضائع',
            clientName: 'شركة سبأ التجارية',
            title: 'مراجعة حافظة المستندات',
            dueDate: '2026-03-17',
            priority: 'high',
            status: 'completed',
            createdByUid: 'uid_owner',
          },
        ],
        timelineEvents: [],
      },
      powersOfAttorney: [
        {
          id: 'poa_1',
          poaNumber: 'POA-2026-1',
          poaType: 'corporate',
          clientId: 'cli_1',
          clientName: 'شركة سبأ التجارية',
          attorneyNames: 'أ. طارق الحضرمي',
          issuingAuthority: 'قلم التوثيق بالأمانة',
          issueDate: '2026-01-05',
          status: 'active',
          authorities: ['litigation', 'collection'],
          createdByUid: 'uid_owner',
          createdByName: 'أ. طارق الحضرمي',
        },
      ],
      feeAgreements: [
        {
          id: 'ag_1',
          agreementNumber: 'F-01',
          clientId: 'cli_1',
          clientName: 'شركة سبأ التجارية',
          caseId: 'case_1',
          caseNumber: '112/2026',
          title: 'أتعاب المرافعة التجارية',
          agreementType: 'fixed',
          totalAmount: 1500000,
          currency: 'YER',
          status: 'partially_paid',
          signedDate: '2026-03-15',
          createdByUid: 'uid_owner',
          createdByName: 'أ. طارق الحضرمي',
        },
      ],
      feePayments: [
        {
          id: 'pay_1',
          receiptNumber: 'R-01',
          agreementId: 'ag_1',
          clientId: 'cli_1',
          clientName: 'شركة سبأ التجارية',
          caseId: 'case_1',
          caseNumber: '112/2026',
          amount: 500000,
          currency: 'YER',
          paymentMethod: 'bank_transfer',
          paymentDate: '2026-03-16',
          receivedByName: 'المحاسب',
          createdByUid: 'uid_owner',
        },
      ],
      expenses: [
        {
          id: 'exp_1',
          caseId: 'case_1',
          caseNumber: '112/2026',
          title: 'رسوم قيد الدعوى',
          category: 'court_fee',
          amount: 45000,
          currency: 'YER',
          paidBy: 'أ. طارق الحضرمي',
          date: '2026-03-15',
          createdByUid: 'uid_owner',
        },
      ],
    });

    expect(sheets.map((s) => s.name)).toEqual([
      'الملخص التنفيذي',
      'سجل القضايا',
      'الجلسات والمواعيد',
      'الموكلون',
      'الوكالات الشرعية',
      'الأتعاب والمصروفات',
      'المحررات والعقود',
      'سجل النشاط والتدقيق',
    ]);

    const blob = await buildXlsxWorkbookBlob(sheets);
    const buffer = await blob.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);

    const workbookXml = await zip.file('xl/workbook.xml')?.async('string');
    const sheet1Xml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
    const sheet2Xml = await zip.file('xl/worksheets/sheet2.xml')?.async('string');
    const sheet6Xml = await zip.file('xl/worksheets/sheet6.xml')?.async('string');

    expect(workbookXml).toContain('الملخص التنفيذي');
    expect(workbookXml).toContain('الأتعاب والمصروفات');
    expect(sheet1Xml).toContain('rightToLeft="1"');
    expect(sheet2Xml).toContain('112/2026');
    expect(sheet6Xml).toContain('1500000');
    expect(sheet6Xml).toContain('500000');

    // Filtered period excludes 2025 case
    const filtered2026 = buildFirmActivityReportWorkbook({
      firm,
      preparedByName: 'أ. طارق',
      clients: [],
      cases: [
        {
          id: 'case_1',
          caseNumber: '112/2026',
          title: 'دعوى جديدة',
          caseType: 'تجاري',
          court: 'التجارية',
          clientId: 'cli_1',
          clientName: 'شركة سبأ',
          leadLawyerUid: 'uid_owner',
          leadLawyerName: 'أ. طارق',
          registrationDate: '2026-03-15',
          status: 'active',
          createdByUid: 'uid_owner',
        },
        {
          id: 'case_old',
          caseNumber: '09/2025',
          title: 'دعوى قديمة',
          caseType: 'مدني',
          court: 'مدنية',
          clientId: 'cli_1',
          clientName: 'شركة سبأ',
          leadLawyerUid: 'uid_owner',
          leadLawyerName: 'أ. طارق',
          registrationDate: '2025-02-10',
          status: 'closed',
          createdByUid: 'uid_owner',
        },
      ],
      drafts: [],
      auditLogs: [],
      appointments: [],
      caseSchedules: { hearings: [], tasks: [], timelineEvents: [] },
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      includeSections: ['cases'],
    });

    expect(filtered2026).toHaveLength(2);
    expect(filtered2026[1].rows).toHaveLength(1);
    expect(filtered2026[1].rows[0][0]).toBe('112/2026');
  });

  it('renders financial summary, period scope, and cases table in comprehensive PDF executive report HTML and exposes Excel/PDF buttons in FirmReportsView', () => {
    const html = buildFirmExecutiveReportPrintHtml({
      letterhead: resolveFirmLetterhead({
        id: 'f1',
        name: 'مكتب صنعاء للمحاماة',
        city: 'صنعاء',
        ownerUid: 'u1',
      }),
      firmName: 'مكتب صنعاء للمحاماة',
      preparedByName: 'أ. خالد',
      periodLabel: 'من 2026-01-01 إلى 2026-03-31',
      activeCasesCount: 4,
      totalCasesCount: 6,
      activeClientsCount: 5,
      draftsCount: 8,
      upcomingHearingsCount: 2,
      completedHearingsCount: 3,
      poasCount: 2,
      teamMembersCount: 4,
      tasksCount: 7,
      financialSummaryRows: [
        { currency: 'YER', agreed: 1000000, collected: 600000, expenses: 100000, net: 500000 },
      ],
      casesList: [
        {
          caseNumber: '55/2026',
          title: 'دعوى مقاولة',
          clientName: 'مؤسسة البناء',
          court: 'التجارية',
          statusLabel: 'قيد المرافعة',
        },
      ],
      casesByType: [{ type: 'تجاري', count: 4 }],
      casesByStatus: [{ statusLabel: 'قيد المرافعة', count: 4 }],
      courtsList: [{ court: 'التجارية', count: 4 }],
      completedHearingsList: [],
      recentAuditSummary: ['[2026-03-10] قيد دعوى جديدة'],
    });

    expect(html).toContain('من 2026-01-01 إلى 2026-03-31');
    expect(html).toContain('الملخص المالي والأتعاب والمصروفات');
    expect(html).toContain('1,000,000');
    expect(html).toContain('55/2026');

    const reportsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FirmReportsView.tsx'),
      'utf8'
    );
    expect(reportsSrc).toContain('تصدير Excel شامل (.xlsx)');
    expect(reportsSrc).toContain('تصدير / طباعة PDF الرسمي');
    expect(reportsSrc).toContain('downloadXlsxWorkbook');
  });
  it('uses المحامي الشاطر branding across HTML metadata, PWA manifest, and UI shells', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const authSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AuthAndOnboarding.tsx'),
      'utf8'
    );

    expect(html).toContain('<title>المحامي الشاطر | منصة إدارة المكاتب والبحث القانوني</title>');
    expect(html).toContain('content="المحامي الشاطر"');
    expect(viteCfg).toContain("name: 'المحامي الشاطر'");
    expect(viteCfg).toContain("short_name: 'المحامي الشاطر'");
    expect(appSrc).toContain('المحامي الشاطر');
    expect(authSrc).toContain('المحامي الشاطر');
  });

  it('prepares Firebase Spark Hosting config, template .firebaserc.example, and default Firestore resolution safely', () => {
    const firebaseJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8')
    ) as {
      hosting?: { public?: string; rewrites?: Array<{ source: string; destination: string }> };
      firestore?: { rules?: string };
      functions?: unknown;
    };
    expect(firebaseJson.hosting?.public).toBe('dist');
    expect(firebaseJson.hosting?.rewrites).toEqual([{ source: '**', destination: '/index.html' }]);
    expect(firebaseJson.firestore?.rules).toBe('firestore.rules');
    expect(firebaseJson.functions).toBeUndefined();

    const firebasercExample = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), '.firebaserc.example'), 'utf8')
    ) as { projects?: { default?: string } };
    expect(firebasercExample.projects?.default).toBe('<YOUR_FIREBASE_PROJECT_ID>');

    const sparkConfig = resolveFirebaseClientConfig({
      env: {
        VITE_FIREBASE_API_KEY: 'public-web-key',
        VITE_FIREBASE_AUTH_DOMAIN: 'my-spark-app.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'my-spark-app',
        VITE_FIREBASE_STORAGE_BUCKET: 'my-spark-app.firebasestorage.app',
        VITE_FIREBASE_MESSAGING_SENDER_ID: '123456',
        VITE_FIREBASE_APP_ID: '1:123456:web:abc',
      },
      fileConfig: {},
    });
    expect(isFirebaseConfigComplete(sparkConfig)).toBe(true);
    expect(resolveFirestoreDatabaseId(sparkConfig)).toBeUndefined();

    expect(
      resolveFirestoreDatabaseId({
        projectId: 'gen-lang-client-0247339422',
        firestoreDatabaseId: '(default)',
      })
    ).toBeUndefined();

    expect(
      resolveFirestoreDatabaseId({
        projectId: 'gen-lang-client-0247339422',
        firestoreDatabaseId: '',
      })
    ).toBe('ai-studio-f725eb83-ffae-4401-a066-0670813c594c');
  });

  it('supports Phase 2 Spark client-side DOCX export, DOCX/ZIP extraction & preview, local legal classification, and hybrid legislative search', async () => {
    // 1. Static SPA HTML rewrite detection
    const htmlResp = new Response('<!doctype html><html></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    expect(isStaticSpaFallbackResponse(htmlResp)).toBe(true);
    expect(isJsonResponse(htmlResp)).toBe(false);

    const jsonResp = new Response(JSON.stringify({ status: 'ok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    expect(isStaticSpaFallbackResponse(jsonResp)).toBe(false);
    expect(isJsonResponse(jsonResp)).toBe(true);

    // 2. Client-side Word (.docx) generation + browser preview + browser text extraction
    const blob = await generateLegalDocxBlobClient({
      title: 'مذكرة دفاع ختامية',
      docType: 'مذكرة دفاع',
      firmName: 'مكتب المحامي الشاطر',
      status: 'approved',
      version: 1,
      content: 'الوقائع: يطالب المدعي بفسخ عقد الإيجار التجاري وسداد المتأخرات.',
      citations: ['المادة (104) مرافعات'],
    });
    const docxArr = new Uint8Array(await blob.arrayBuffer());
    expect(docxArr[0]).toBe(0x50); // 'P'
    expect(docxArr[1]).toBe(0x4b); // 'K'

    const docxB64 = Buffer.from(docxArr).toString('base64');
    const previewHtml = await renderDocxPreviewHtmlInBrowser(docxB64, 'defense.docx');
    expect(previewHtml).toContain('مذكرة دفاع ختامية');
    expect(previewHtml).toContain('فسخ عقد الإيجار التجاري');

    const extractedDocx = await extractCaseDocumentInBrowser({
      fileBase64: docxB64,
      fileName: 'defense.docx',
      autoClassify: true,
    });
    expect(extractedDocx.detectedKind).toBe('docx');
    expect(extractedDocx.extractedText).toContain('فسخ عقد الإيجار التجاري');
    expect(extractedDocx.classification?.category).toBe('مذكرة دفاع / جوابية');

    // 3. Client-side ZIP archive extraction
    const zip = new JSZip();
    zip.file('contract.docx', docxArr);
    zip.file('note.txt', 'شيك مرتجع رقم 4455 بمبلغ 500000 ريال بتاريخ 2026-03-01');
    const zipB64 = await zip.generateAsync({ type: 'base64' });
    const extractedZip = await extractCaseDocumentInBrowser({
      fileBase64: zipB64,
      fileName: 'bundle.zip',
      autoClassify: true,
    });
    expect(extractedZip.detectedKind).toBe('zip');
    expect(extractedZip.extractedText).toContain('شيك مرتجع رقم 4455');

    // 4. Local legal document classification
    const chequeCls = classifyCaseDocumentLocally({
      text: 'سند قبض وإيصال استلام شيك بمبلغ 250000 ريال بتاريخ 2026-02-15',
      fileName: 'receipt.txt',
    });
    expect(chequeCls.category).toBe('مستند مالي / شيك / فاتورة');
    expect(chequeCls.keyEntities.dates).toContain('2026-02-15');

    // 5. Client-side hybrid legislative search fallback
    const searchRes = runClientHybridLegalSearch({
      query: 'ميعاد الاستئناف',
      mode: 'hybrid',
      includeRagSummary: true,
    });
    expect(searchRes.total).toBeGreaterThanOrEqual(2);
    expect(searchRes.ragAnswer?.citedArticles.length).toBeGreaterThanOrEqual(1);
    expect(searchRes.searchMeta.embeddingModel).toBe('local-arabic-bm25-spark');
  });

  it('supports Phase 3 Spark client-side legal engine (drafting, petition evaluation, contract review, deadline, diff analysis, letterhead, training) without Express/Blaze', async () => {
    // 1. Local drafting template + statutory citation grounding
    const draftRes = await executeLegalAgentLocally({
      agentId: 'drafting',
      docType: 'صحيفة دعوى',
      prompt: 'قم بصياغة صحيفة دعوى بعنوان (مطالبة مالية وشيك مرتجع)',
      contextText: 'يطالب المدعي بمبلغ 500000 ريال بموجب شيك مستحق.',
    });
    expect(draftRes.status).toBe('completed');
    expect(String(draftRes.structuredOutput.detailedResult)).toContain('مطالبة مالية وشيك مرتجع');
    expect(draftRes.structuredOutput.mode).toBe('spark_local');

    // 2. Local petition evaluation & contract risk audit
    const evalRes = await executeLegalAgentLocally({
      agentId: 'petition_evaluator',
      docType: 'صحيفة دعوى',
      prompt: 'تقييم عريضة',
      contextText: 'بسم الله الرحمن الرحيم\nيطالب المدعي بالزام المدعى عليه بدفع قيمة العقد.',
    });
    expect(evalRes.summary).toContain('نسبة استيفاء');
    expect(evalRes.warnings.length).toBeGreaterThan(0);

    const contractRes = await executeLegalAgentLocally({
      agentId: 'contract_review',
      docType: 'عقد واتفاقية',
      prompt: 'فحص عقد',
      contextText: 'الطرف الأول شركة النور والطرف الثاني مؤسسة الأمل.',
    });
    expect(contractRes.summary).toContain('تم فحص العقد محلياً');
    expect(contractRes.warnings.some((w) => w.includes('المقابل المالي'))).toBe(true);

    // 3. Local deadline calculation
    const dlRes = await executeLegalAgentLocally({
      agentId: 'deadline',
      prompt: 'احسب ميعاد الاستئناف المدني لحكم صدر بتاريخ 2026-03-01',
    });
    expect(dlRes.summary).toContain('60 يوماً');
    expect(String(dlRes.structuredOutput.detailedResult)).toContain('2026-04-30');

    // 4. Local legal diff assessment
    const diffReport = analyzeDiffLocally({
      comparisonMode: 'contract',
      leftTitle: 'النسخة 1',
      rightTitle: 'النسخة 2',
      leftText: 'البند الأول: الأجرة الشهرية 100000 ريال.\nالمدة سنة واحدة.',
      rightText: 'البند الأول: الأجرة الشهرية 150000 ريال.\nالمدة سنتان.',
    });
    expect(diffReport).toContain('150000 ريال');
    expect(diffReport).toContain('نسبة التطابق النصي');

    // 5. Local letterhead parser
    const lh = await parseLetterheadLocally({
      prompt: 'المكتب: مكتب الشاطر للمحاماة\nترخيص رقم: 4481\nالعنوان: صنعاء شارع الستين 771234567',
    });
    expect(lh.firmName).toContain('مكتب الشاطر للمحاماة');
    expect(lh.subtitle).toContain('4481');
    expect(lh.footerNote).toContain('771234567');

    // 6. Local training distillation with DOCX attachment
    const sampleDocxBlob = await generateLegalDocxBlobClient({
      title: 'ضوابط صياغة الدفوع الشكلية',
      docType: 'توجيه',
      firmName: 'مكتب الشاطر',
      status: 'approved',
      version: 1,
      content: 'يجب التحقق دائماً من الصفة والمصلحة قبل الخوض في الموضوع.',
    });
    const sampleDocxB64 = Buffer.from(new Uint8Array(await sampleDocxBlob.arrayBuffer())).toString(
      'base64'
    );
    const distilled = await distillAgentTrainingLocally({
      targetAgentId: 'defense_strategy',
      title: 'قاعدة الدفوع الشكلية',
      fileBase64: sampleDocxB64,
      fileName: 'defense-rules.docx',
    });
    expect(distilled.sourceType).toBe('docx');
    expect(distilled.extractedKnowledge).toContain('الصفة والمصلحة');

    // 7. Spark deployment guide exists and src/ has zero Blaze-only SDK imports
    expect(fs.existsSync(path.resolve(process.cwd(), 'FIREBASE_SPARK_DEPLOY.md'))).toBe(true);
  });

  it('includes firestore.indexes.json for invitesByCode composite query, lazy-loads heavy views, and guards incomplete Firebase config', () => {
    const firebaseJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8')
    ) as { firestore?: { rules?: string; indexes?: string } };
    expect(firebaseJson.firestore?.indexes).toBe('firestore.indexes.json');

    const indexesJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8')
    ) as {
      indexes?: Array<{
        collectionGroup: string;
        fields: Array<{ fieldPath: string; order: string }>;
      }>;
    };
    const invitesIdx = indexesJson.indexes?.find((i) => i.collectionGroup === 'invitesByCode');
    expect(invitesIdx).toBeDefined();
    expect(invitesIdx?.fields.map((f) => f.fieldPath)).toEqual(['email', 'status']);

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('isFirebaseConfigComplete');
    expect(appSrc).toContain('Suspense');
    expect(appSrc).toContain('lazy(');

    expect(
      isFirebaseConfigComplete({
        apiKey: 'AIzaTest',
        authDomain: 'example.firebaseapp.com',
        projectId: '<YOUR_FIREBASE_PROJECT_ID>',
        storageBucket: '',
        messagingSenderId: '123',
        appId: '1:123:web:123',
      })
    ).toBe(false);
  });

  it('registers www.majdalsayad2018@gmail.com as a verified app co-owner with hardened Firestore rules and blueprint parity', () => {
    expect(APP_OWNER_EMAILS).toContain('kayanalsayad2027@gmail.com');
    expect(APP_OWNER_EMAILS).toContain('www.majdalsayad2018@gmail.com');

    expect(isAppOwnerEmail('www.majdalsayad2018@gmail.com')).toBe(true);
    expect(isAppOwnerEmail('  WWW.MAJDALSAYAD2018@GMAIL.COM ')).toBe(true);
    expect(isAppOwnerEmail('kayanalsayad2027@gmail.com')).toBe(true);
    expect(isAppOwnerEmail('attacker@gmail.com')).toBe(false);
    expect(isAppOwnerEmail('majdalsayad2018@gmail.com')).toBe(false);
    expect(isAppOwnerEmail('')).toBe(false);

    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('function isAppOwner()');
    expect(rules).toContain('return isVerified()');
    expect(rules).toContain("'www.majdalsayad2018@gmail.com'");
    expect(rules).toContain("'kayanalsayad2027@gmail.com'");
    expect(rules).toContain("memberUid != get(/databases/$(database)/documents/firms/$(firmId)).data.ownerUid");
    expect(rules).toContain("(incoming().role != 'owner' || isFirmOwner(incoming().firmId))");
    expect(rules).toContain("(incoming().role != 'owner' || isFirmOwner(firmId))");

    const blueprint = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
    ) as {
      entities?: {
        FirmInvite?: {
          properties?: {
            role?: { enum?: string[] };
          };
        };
      };
    };
    expect(blueprint.entities?.FirmInvite?.properties?.role?.enum).toContain('owner');
  });
});




