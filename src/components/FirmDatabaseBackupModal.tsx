import React, { useState } from 'react';
import {
  Shield,
  Lock,
  Unlock,
  Download,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
  Database,
  FileText,
} from 'lucide-react';
import type {
  AgentTrainingEntry,
  ClientRecord,
  CustomClause,
  FeeAgreement,
  FeePayment,
  Firm,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  PowerOfAttorney,
  YemeniLegislation,
} from '../types/legal.ts';
import {
  decryptFirmDatabase,
  encryptFirmDatabase,
  type FirmBackupPayload,
} from '../lib/encryptedBackup.ts';
import {
  buildAgentTrainingRestoreInput,
  buildAppointmentRestoreInput,
  buildCaseRestoreInput,
  buildClientRestoreInput,
  buildCustomClauseRestoreInput,
  buildCustomLawRestoreInput,
  buildDraftRestoreInput,
  buildFeeAgreementRestoreInput,
  buildFeePaymentRestoreInput,
  buildPowerOfAttorneyRestoreInput,
  normalizeBackupData,
} from '../lib/backupRestore.ts';
import {
  addCustomLaw,
  recordFeePayment,
  saveAgentTraining,
  saveAppointment,
  saveCase,
  saveClient,
  saveCustomClause,
  saveFeeAgreement,
  saveLegalDraft,
  savePowerOfAttorney,
} from '../services/firmService.ts';

interface FirmDatabaseBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  firm: Firm;
  currentUserUid: string;
  currentUserName?: string;
  currentUserEmail?: string;
  clients: ClientRecord[];
  cases: LegalCase[];
  drafts: LegalDraft[];
  appointments: LegalAppointment[];
  customLaws: YemeniLegislation[];
  customClauses: CustomClause[];
  agentTrainings: AgentTrainingEntry[];
  powersOfAttorney?: PowerOfAttorney[];
  feeAgreements?: FeeAgreement[];
  feePayments?: FeePayment[];
  onRestored?: () => Promise<void>;
}

export const FirmDatabaseBackupModal: React.FC<FirmDatabaseBackupModalProps> = ({
  isOpen,
  onClose,
  firm,
  currentUserUid,
  currentUserName,
  currentUserEmail,
  clients,
  cases,
  drafts,
  appointments,
  customLaws,
  customClauses,
  agentTrainings,
  powersOfAttorney = [],
  feeAgreements = [],
  feePayments = [],
  onRestored,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'import'>('export');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFileContent, setImportFileContent] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importPassword, setImportPassword] = useState<string>('');
  const [importPreviewMeta, setImportPreviewMeta] = useState<FirmBackupPayload | null>(null);
  const [restoreProgressText, setRestoreProgressText] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (password.trim().length < 4) {
      setError('يرجى إدخال كلمة مرور أو رمز PIN من 4 خانات على الأقل.');
      return;
    }
    if (password.trim() !== confirmPassword.trim()) {
      setError('كلمة المرور وتأكيدها غير متطابقين.');
      return;
    }

    setExporting(true);
    try {
      const payload: FirmBackupPayload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        firmId: firm.id,
        firmName: firm.name,
        summary: {
          clientsCount: clients.length,
          casesCount: cases.length,
          draftsCount: drafts.length,
          appointmentsCount: appointments.length,
          customLawsCount: customLaws.length,
          customClausesCount: customClauses.length,
          agentTrainingsCount: agentTrainings.length,
          powersOfAttorneyCount: powersOfAttorney.length,
          feeAgreementsCount: feeAgreements.length,
          feePaymentsCount: feePayments.length,
        },
        data: {
          clients,
          cases,
          drafts,
          appointments,
          customLaws,
          customClauses,
          agentTrainings,
          powersOfAttorney,
          feeAgreements,
          feePayments,
        },
      };

      const encryptedCipher = await encryptFirmDatabase(payload, password.trim());
      const blob = new Blob([encryptedCipher], { type: 'application/octet-stream;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `backup-${firm.name.replace(/\s+/g, '-')}-${dateStr}.yla-enc`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setMsg('تم إنشاء وتصدير النسخة الاحتياطية المشفرة (.yla-enc) بكافة بيانات المكتب بنجاح.');
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية المشفرة.');
    } finally {
      setExporting(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setError('');
    setMsg('');
    setImportPreviewMeta(null);
    if (!file) return;

    try {
      setImportFileName(file.name);
      const text = await file.text();
      setImportFileContent(text.trim());
      setMsg(`تم تحميل ملف النسخة الاحتياطية (${file.name}). يرجى إدخال كلمة المرور لفك التشفير.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة ملف النسخة الاحتياطية.');
    }
  };

  const handleDecryptAndPreview = async () => {
    setError('');
    setMsg('');
    if (!importFileContent) {
      setError('يرجى اختيار ملف النسخة الاحتياطية أولاً.');
      return;
    }
    if (!importPassword.trim()) {
      setError('يرجى إدخال كلمة المرور المفتاحية لفك التشفير.');
      return;
    }

    try {
      const decrypted = await decryptFirmDatabase(importFileContent, importPassword.trim());
      setImportPreviewMeta(decrypted);
      setMsg('تم فتح وفك تشفير النسخة الاحتياطية بنجاح. يمكنك الآن مراجعة الملخص وتأكيد الاستعادة.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'كلمة المرور غير صالحة أو الملف تالف.');
    }
  };

  const handleExecuteRestore = async () => {
    if (!importPreviewMeta) return;
    setImporting(true);
    setError('');
    setMsg('');
    setRestoreProgressText('جارٍ تحضير وتطابق المعرفات...');

    try {
      const collections = normalizeBackupData(importPreviewMeta);
      const actorEmail = currentUserEmail || 'admin@yla.ye';
      const actorName = currentUserName?.trim() || 'مدير استعادة النسخة الاحتياطية';

      const existingClientIds = new Set(clients.map((c) => c.id));
      const existingCaseMap = new Map(cases.map((c) => [c.id, c]));
      const existingDraftMap = new Map(drafts.map((d) => [d.id, d]));
      const existingAppointmentIds = new Set(appointments.map((a) => a.id));
      const existingClauseIds = new Set(customClauses.map((c) => c.id));
      const existingTrainingIds = new Set(agentTrainings.map((t) => t.id));
      const existingPoaIds = new Set(powersOfAttorney.map((p) => p.id));
      const existingAgreementIds = new Set(feeAgreements.map((a) => a.id));

      const clientIdMap = new Map<string, string>();
      const caseIdMap = new Map<string, string>();
      const agreementIdMap = new Map<string, string>();
      const workingLaws = [...customLaws];
      const workingPayments = [...feePayments];

      let created = 0;
      let updated = 0;
      let skipped = 0;
      let failed = 0;

      // 1. Clients
      setRestoreProgressText('جارٍ استعادة سجلات الموكلين...');
      for (const rawClient of collections.clients) {
        try {
          const plan = buildClientRestoreInput(rawClient, existingClientIds, currentUserUid);
          const saved = await saveClient(firm.id, plan.payload, actorEmail);
          if (plan.originalId) {
            clientIdMap.set(plan.originalId, saved.id);
          }
          existingClientIds.add(saved.id);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 2. Cases (resolving clientId foreign keys cleanly)
      setRestoreProgressText('جارٍ استعادة ملفات القضايا...');
      for (const rawCase of collections.cases) {
        try {
          let plan = buildCaseRestoreInput(
            rawCase,
            existingCaseMap,
            clientIdMap,
            existingClientIds,
            currentUserUid,
            actorName
          );

          if (plan.skipReason === 'missing_client') {
            const clientName =
              typeof rawCase.clientName === 'string' && rawCase.clientName.trim().length >= 2
                ? rawCase.clientName.trim().slice(0, 200)
                : 'موكل مستعاد';
            const fallbackClient = await saveClient(
              firm.id,
              {
                clientNumber: `CL-${Date.now().toString().slice(-5)}`,
                fullName: clientName,
                clientType: 'individual',
                status: 'active',
                createdByUid: currentUserUid,
              },
              actorEmail
            );
            const oldClientId = typeof rawCase.clientId === 'string' ? rawCase.clientId.trim() : '';
            if (oldClientId) clientIdMap.set(oldClientId, fallbackClient.id);
            existingClientIds.add(fallbackClient.id);
            plan = buildCaseRestoreInput(
              { ...rawCase, clientId: fallbackClient.id },
              existingCaseMap,
              clientIdMap,
              existingClientIds,
              currentUserUid,
              actorName
            );
          }

          if (plan.skipReason || !plan.payload) {
            skipped++;
            continue;
          }

          const saved = await saveCase(firm.id, plan.payload, actorName, actorEmail);
          if (plan.originalId) {
            caseIdMap.set(plan.originalId, saved.id);
          }
          existingCaseMap.set(saved.id, saved);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 3. Drafts
      setRestoreProgressText('جارٍ استعادة المسودات والعرائض...');
      for (const rawDraft of collections.drafts) {
        try {
          const plan = buildDraftRestoreInput(
            rawDraft,
            existingDraftMap,
            clientIdMap,
            caseIdMap,
            currentUserUid
          );
          if (plan.skipReason || !plan.payload) {
            skipped++;
            continue;
          }
          const saved = await saveLegalDraft(firm.id, plan.payload, actorName, 'استعادة من نسخة مشفرة');
          existingDraftMap.set(saved.id, saved);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 4. Appointments
      setRestoreProgressText('جارٍ استعادة المواعيد والمفكرة...');
      for (const rawApt of collections.appointments) {
        try {
          const plan = buildAppointmentRestoreInput(
            rawApt,
            existingAppointmentIds,
            clientIdMap,
            caseIdMap,
            currentUserUid,
            actorName
          );
          const saved = await saveAppointment(firm.id, plan.payload, actorEmail, {
            actorUid: currentUserUid,
            actorName,
            skipCaseTimeline: true,
          });
          existingAppointmentIds.add(saved.id);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 5. Custom Laws
      setRestoreProgressText('جارٍ استعادة التشريعات المخصصة...');
      for (const rawLaw of collections.customLaws) {
        try {
          const plan = buildCustomLawRestoreInput(rawLaw, workingLaws, currentUserUid);
          if (plan.skipReason || !plan.payload) {
            skipped++;
            continue;
          }
          await addCustomLaw(firm.id, plan.payload);
          workingLaws.push({
            id: `restored_${workingLaws.length}`,
            title: plan.payload.title,
            lawNumber: plan.payload.lawNumber || 'مخصص',
            year: plan.payload.year,
            legislationType: plan.payload.legislationType,
            source: plan.payload.source,
            publishedDate: plan.payload.publishedDate || String(plan.payload.year),
            verificationStatus: plan.payload.verificationStatus,
            versionDate: plan.payload.publishedDate || String(plan.payload.year),
            lastUpdatedDate: String(plan.payload.year),
            articles: [],
          });
          created++;
        } catch {
          failed++;
        }
      }

      // 6. Custom Clauses
      setRestoreProgressText('جارٍ استعادة مكتبة البنود والصياغات...');
      for (const rawClause of collections.customClauses) {
        try {
          const plan = buildCustomClauseRestoreInput(
            rawClause,
            existingClauseIds,
            currentUserUid,
            actorName
          );
          const saved = await saveCustomClause(firm.id, plan.payload, actorEmail);
          existingClauseIds.add(saved.id);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 7. Agent Trainings
      setRestoreProgressText('جارٍ استعادة توجيهات تدريب الوكلاء...');
      for (const rawTraining of collections.agentTrainings) {
        try {
          const plan = buildAgentTrainingRestoreInput(
            rawTraining,
            existingTrainingIds,
            currentUserUid,
            actorName
          );
          const saved = await saveAgentTraining(firm.id, plan.payload, actorEmail);
          existingTrainingIds.add(saved.id);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 8. Powers of Attorney
      setRestoreProgressText('جارٍ استعادة سجل الوكالات الشرعية...');
      for (const rawPoa of collections.powersOfAttorney) {
        try {
          const plan = buildPowerOfAttorneyRestoreInput(
            rawPoa,
            existingPoaIds,
            clientIdMap,
            caseIdMap,
            currentUserUid,
            actorName
          );
          const saved = await savePowerOfAttorney(firm.id, plan.payload, actorEmail);
          existingPoaIds.add(saved.id);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 9. Fee Agreements
      setRestoreProgressText('جارٍ استعادة اتفاقيات الأتعاب...');
      for (const rawAgreement of collections.feeAgreements) {
        try {
          const plan = buildFeeAgreementRestoreInput(
            rawAgreement,
            existingAgreementIds,
            clientIdMap,
            caseIdMap,
            currentUserUid,
            actorName
          );
          const saved = await saveFeeAgreement(firm.id, plan.payload, actorEmail);
          if (plan.originalId) {
            agreementIdMap.set(plan.originalId, saved.id);
          }
          existingAgreementIds.add(saved.id);
          if (plan.isExisting) updated++;
          else created++;
        } catch {
          failed++;
        }
      }

      // 10. Fee Payments
      setRestoreProgressText('جارٍ استعادة سندات القبض والدفعات...');
      for (const rawPayment of collections.feePayments) {
        try {
          const plan = buildFeePaymentRestoreInput(
            rawPayment,
            workingPayments,
            agreementIdMap,
            clientIdMap,
            caseIdMap,
            currentUserUid,
            actorName
          );
          if (plan.skipReason || !plan.payload) {
            skipped++;
            continue;
          }
          const saved = await recordFeePayment(firm.id, plan.payload, actorEmail);
          workingPayments.push(saved);
          created++;
        } catch {
          failed++;
        }
      }

      if (onRestored) {
        await onRestored();
      }

      const summaryText = `اكتملت الاستعادة: تم إنشاء ${created} سجل، وتحديث ${updated} سجل${
        skipped > 0 ? `، وتخطي ${skipped} سجل غير قابل للتعديل أو مكرر` : ''
      }.`;
      if (failed > 0) {
        setError(`تعذر استعادة ${failed} سجل بسبب قيود الصلاحيات أو البيانات. ${summaryText}`);
      } else {
        setMsg(summaryText);
        setTimeout(() => {
          onClose();
        }, 1600);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء استعادة البيانات.');
    } finally {
      setImporting(false);
      setRestoreProgressText('');
    }
  };

  const previewCollections = importPreviewMeta ? normalizeBackupData(importPreviewMeta) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs animate-fadeIn no-print-backdrop">
      <div
        dir="rtl"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-400 rounded-xl">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                إدارة النسخ الاحتياطي المشفر لقاعدة البيانات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تصدير أو استعادة كامل بيانات الموكلين، القضايا، المسودات، الوكالات والأتعاب بملف مشفر محلياً (.yla-enc)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex bg-slate-100 dark:bg-slate-950 p-1.5 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab('export');
              setError('');
              setMsg('');
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'export'
                ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Download className="w-4 h-4" />
            <span>تصدير نسخة احتياطية مشفرة (Backup)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('import');
              setError('');
              setMsg('');
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'import'
                ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>استعادة البيانات من نسخة (Restore)</span>
          </button>
        </div>

        {/* Messages */}
        <div className="px-6 pt-4 space-y-2">
          {msg && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{msg}</span>
            </div>
          )}
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {activeTab === 'export' ? (
            <form onSubmit={handleExport} className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                  <span>تشفير عالي الأمان بنظام AES-GCM 256-bit</span>
                </p>
                <p>
                  سيتم حزم سجلات الموكلين ({clients.length})، القضايا ({cases.length})، المسودات ({drafts.length})، المواعيد ({appointments.length})، التشريعات والبنود ({customLaws.length + customClauses.length})، الوكالات ({powersOfAttorney.length})، واتفاقيات وسندات الأتعاب ({feeAgreements.length + feePayments.length}) في ملف مشفر محلياً.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  كلمة المرور أو رمز PIN لتشفير النسخة الاحتياطية *
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="4 خانات على الأقل..."
                  className="w-full px-3.5 py-2.5 font-mono-num border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  تأكيد كلمة المرور أو رمز PIN *
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="أعد إدخال كلمة المرور..."
                  className="w-full px-3.5 py-2.5 font-mono-num border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
                >
                  إغلاق
                </button>
                <button
                  type="submit"
                  disabled={exporting}
                  className="px-5 py-2.5 bg-amber-800 hover:bg-amber-900 text-white font-medium rounded-xl text-xs shadow-sm flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>{exporting ? 'جارٍ التشفير والتنزيل...' : 'تصدير وتحميل النسخة المشفرة (.yla-enc)'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-2">
                <p className="font-bold">خطوات استعادة قاعدة البيانات:</p>
                <ol className="list-decimal pr-4 space-y-1">
                  <li>اختر ملف النسخة الاحتياطية المشفرة بصيغة <code className="font-mono text-amber-800 dark:text-amber-400">.yla-enc</code></li>
                  <li>أدخل كلمة المرور التي استخدمتها عند إنشاء النسخة</li>
                  <li>انقر فوق فحص ومعاينة المحتوى، ثم تأكيد الاستعادة لدمج السجلات في حساب المكتب</li>
                </ol>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  ملف النسخة الاحتياطية (.yla-enc)
                </label>
                <div className="flex items-center gap-3">
                  <label className="flex-1 flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-xs text-slate-700 dark:text-slate-300 transition-colors">
                    <FileText className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    <span>{importFileName || 'اختر ملف النسخة المشفرة...'}</span>
                    <input type="file" accept=".yla-enc,.json" onChange={handleFileSelected} className="hidden" />
                  </label>
                </div>
              </div>

              {importFileContent && !importPreviewMeta && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800 animate-fadeIn">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      كلمة مرور فك التشفير *
                    </label>
                    <input
                      type="password"
                      value={importPassword}
                      onChange={(e) => setImportPassword(e.target.value)}
                      placeholder="كلمة المرور الخاصة بهذا الملف..."
                      className="w-full px-3.5 py-2.5 font-mono-num border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleDecryptAndPreview}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-xs flex items-center gap-1.5 transition-colors"
                    >
                      <Unlock className="w-4 h-4" />
                      <span>فك التشفير ومعاينة البيانات</span>
                    </button>
                  </div>
                </div>
              )}

              {importPreviewMeta && previewCollections && (
                <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800 animate-fadeIn">
                  <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs space-y-2 text-emerald-900 dark:text-emerald-200">
                    <p className="font-bold flex items-center gap-1.5">
                      <Database className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      <span>معاينة محتوى النسخة الاحتياطية:</span>
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-num pt-1">
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">الموكلون</span>
                        <span className="font-bold text-sm">{previewCollections.clients.length}</span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">القضايا</span>
                        <span className="font-bold text-sm">{previewCollections.cases.length}</span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">المسودات</span>
                        <span className="font-bold text-sm">{previewCollections.drafts.length}</span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">المواعيد</span>
                        <span className="font-bold text-sm">{previewCollections.appointments.length}</span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">التشريعات والبنود</span>
                        <span className="font-bold text-sm">
                          {previewCollections.customLaws.length + previewCollections.customClauses.length}
                        </span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">توجيهات الوكلاء</span>
                        <span className="font-bold text-sm">{previewCollections.agentTrainings.length}</span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">الوكالات الشرعية</span>
                        <span className="font-bold text-sm">{previewCollections.powersOfAttorney.length}</span>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800">
                        <span className="text-slate-500 block text-[10px]">الأتعاب والسندات</span>
                        <span className="font-bold text-sm">
                          {previewCollections.feeAgreements.length + previewCollections.feePayments.length}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                      اسم المكتب الأصلي: <strong>{importPreviewMeta.firmName}</strong> · تاريخ التصدير:{' '}
                      {new Date(importPreviewMeta.exportedAt).toLocaleString('ar-YE')}
                    </p>
                  </div>

                  {restoreProgressText && (
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                      {restoreProgressText}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setImportPreviewMeta(null)}
                      disabled={importing}
                      className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 disabled:opacity-50"
                    >
                      إلغاء واختيار ملف آخر
                    </button>
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleExecuteRestore}
                      className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-medium rounded-xl text-xs shadow-sm flex items-center gap-2 transition-colors disabled:opacity-50"
                    >
                      <Database className="w-4 h-4" />
                      <span>{importing ? 'جارٍ استيراد ودمج البيانات...' : 'تأكيد واستعادة قاعدة البيانات بالكامل'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
