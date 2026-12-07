import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateLegalDocxBuffer } from '../server/exportDocx.ts';
import {
  buildActiveCasesByCourt,
  buildActiveCasesByStatus,
  buildWeeklyCaseCompletionSeries,
  buildWeeklyHearingsSeries,
  getUpcoming48HourHearings,
  getWeekStartIso,
} from '../src/lib/caseAnalytics.ts';
import { computeLineDiff } from '../src/lib/lineDiff.ts';
import { normalizeArabic, searchLegalLibrary } from '../src/lib/searchEngine.ts';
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

  it('defines all 9 specialized legal AI agents', () => {
    expect(AGENT_CATALOG.length).toBe(9);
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

  it('generates a valid RTL Word (.docx) buffer for legal petitions and memos', async () => {
    const buf = await generateLegalDocxBuffer({
      title: 'صحيفة دعوى تجارية',
      docType: 'صحيفة دعوى',
      firmName: 'مكتب العدالة للمحاماة',
      status: 'draft',
      version: 1,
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
});
