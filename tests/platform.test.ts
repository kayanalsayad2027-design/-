import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateLegalDocxBuffer } from '../server/exportDocx.ts';
import {
  assessCaseHealth,
  buildActiveCasesByCourt,
  buildActiveCasesByStatus,
  buildWeeklyCaseCompletionSeries,
  buildWeeklyHearingsSeries,
  getUpcoming48HourHearings,
  getWeekStartIso,
} from '../src/lib/caseAnalytics.ts';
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
import { extractCaseDocumentContent } from '../server/documentExtractor.ts';
import {
  buildCaseDossierDocxContent,
  buildCaseDossierPrintHtml,
  buildInvoiceReminderMessage,
  escapeHtml,
  isValidSafeLogoDataUrl,
  resolveFirmLetterhead,
} from '../src/lib/letterhead.ts';
import {
  FONT_PRESET_OPTIONS,
  isValidFontPreset,
  resolveInitialFontPreset,
  resolveInitialTheme,
} from '../src/lib/uiPreferences.tsx';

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
    expect(ROLE_PERMISSIONS.billing.canManageCases).toBe(false);
    expect(ROLE_PERMISSIONS.billing.canManageBillingView).toBe(true);
  });

  it('guarantees Firestore rules enforce multi-tenant firm isolation, billing RBAC, and prevent cross-firm leakage', () => {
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
    // Billing / Invoices restricted to owner/partner/billing
    expect(rules).toContain('function canManageBilling(firmId)');
    expect(rules).toContain("firmRole(firmId) in ['owner', 'partner', 'billing']");
    // Legal appointments & diary validation
    expect(rules).toContain('function isValidAppointment(data, appointmentId)');
    expect(rules).toContain('match /appointments/{appointmentId}');
    // Custom AI agent trainings validation
    expect(rules).toContain('function isValidAgentTraining(data, trainingId)');
    expect(rules).toContain('match /agentTrainings/{trainingId}');
    // Trainee supervision tasks & direct owner-trainee communication rules
    expect(rules).toContain('function isValidTraineeTask(data, taskId)');
    expect(rules).toContain('match /traineeTasks/{taskId}');
    expect(rules).toContain('function isValidTraineeMessage(data, messageId)');
    expect(rules).toContain('match /traineeMessages/{messageId}');
    // Firm work rules & internal directives
    expect(rules).toContain('function isValidFirmWorkRule(data, ruleId)');
    expect(rules).toContain('match /workRules/{ruleId}');
    // Structured firm work & hearing schedules
    expect(rules).toContain('function isValidFirmWorkSchedule(data, scheduleId)');
    expect(rules).toContain('match /workSchedules/{scheduleId}');
    // Persisted firm legal consultations
    expect(rules).toContain('function isValidLegalConsultation(data, consultationId)');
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

    const reminder = buildInvoiceReminderMessage({
      firmName: 'مكتب صنعاء للمحاماة',
      invoice: {
        id: 'inv1',
        invoiceNumber: 'INV-2026-005',
        clientId: 'cl1',
        clientName: 'محمد علي',
        description: 'أتعاب مرافعة ابتدائية',
        amount: 200000,
        paidAmount: 50000,
        currency: 'YER',
        dueDate: '2026-12-20',
        status: 'partial',
        createdByUid: 'u1',
      },
    });
    expect(reminder).toContain('INV-2026-005');
    expect(reminder).toContain('150,000 YER');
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
    expect(rules).toContain('function isValidCustomClause(data, clauseId)');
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
    expect(docBlock).toContain("affectedKeys().hasOnly(['title', 'category', 'fileName', 'mimeType', 'extractedText'])");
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
    expect(contractViewSrc).toContain('/api/export/docx');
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
});

