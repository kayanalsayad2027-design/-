import React, { useState } from 'react';
import { FileCode, Wand2, Copy, CheckCircle2, ArrowLeft } from 'lucide-react';
import type { ClientRecord, Firm } from '../types/legal.ts';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';

interface Props {
  firm?: Firm;
  clients: ClientRecord[];
  onSendToDrafts?: (title: string, content: string, docType: string) => void;
}

export const InteractiveDraftWizardView: React.FC<Props> = ({ firm, clients, onSendToDrafts }) => {
  const [templateType, setTemplateType] = useState<'petition' | 'defense' | 'appeal' | 'warning' | 'contract'>('petition');
  const [title, setTitle] = useState('صحيفة دعوى مطالبة مالية وتجارية');
  const [clientName, setClientName] = useState(clients[0]?.fullName || 'شركة الأمل للتجارة والاستثمار');
  const [opponentName, setOpponentName] = useState('مؤسسة النور للتوريدات العامة');
  const [courtName, setNameCourt] = useState('محكمة وادي الدواس الابتدائي التجارية بأمانة العاصمة');
  const [claimSubject, setClaimSubject] = useState('المطالبة بسداد قيمة بضائع وتوريدات تجارية استلامية بمبلغ 5,000,000 ريال يمني مع التعويض.');
  const [legalBasis, setLegalBasis] = useState('المادتان (211) و (225) من القانون المدني اليمني بشأن العقد شريعة المتعاقدين وحسن النية، وقانون التجارة.');
  const [requestedRelief, setRequestedRelief] = useState('إلزام المدعى عليه بأن يؤدي للمدعي مبلغ وقدره (5,000,000) ريال يمني مع إلزامه بالرسوم والمصاريف وأتعاب المحاماة.');

  const [generatedText, setGeneratedText] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [wordPreviewModalOpen, setWordPreviewModalOpen] = useState(false);

  const generateDocument = () => {
    let header = '';
    let docTitle = title;

    if (templateType === 'petition') {
      header = `إلى فضيلة رئيس وأعضاء ${courtName}\nحفظهم الله ورعاهم،،،\n\nالسلام عليكم ورحمة الله وبركاته، وبعد،،،`;
      docTitle = `صحيفة دعوى: ${title}`;
    } else if (templateType === 'defense') {
      header = `أمام فضيلة رئيس وأعضاء ${courtName}\n\nمذكرة دفاع جوابية مقدمة من / ${clientName} (المدعى عليه)\nضد / ${opponentName} (المدعي)\nفي القضية رقم (...) لسنة (...) هـ\n\nالسلام عليكم ورحمة الله وبركاته، وبعد،،،`;
    } else if (templateType === 'warning') {
      header = `إنذار عدلي / قانوني رسمي\nموجه إلى / ${opponentName}\nمن قبل الموكل / ${clientName}\n\nالتاريخ: ${new Date().toLocaleDateString('ar-YE')}\n\nتحية طيبة وبعد،،،`;
    } else if (templateType === 'contract') {
      header = `عقد اتفاقية تعاون وشراكة تجارية\n\nالمحرر بين كل من:\n1. الطرف الأول: ${clientName}\n2. الطرف الثاني: ${opponentName}\n\nإنه في يوم ${new Date().toLocaleDateString('ar-YE')} تم الاتفاق والتراضي بين الطرفين على ما يلي:\n`;
    } else {
      header = `مذكرة طعن استئنافية\nمقدمة أمام محكمة الاستئناف\n\nضد الحكم الصادر في القضية رقم (...)`;
    }

    const body = `
========================================
${docTitle}
========================================

أولاً: أطراف النزاع
- المدعي / الطرف الأول: ${clientName}
- المدعى عليه / الطرف الثاني: ${opponentName}

ثانياً: موضوع النزاع والوقائع
${claimSubject}

ثالثاً: التأصيل القانوني والشرعي
استناداً إلى أحكام التشريعات النافذة في الجمهورية اليمنية، ولا سيما:
${legalBasis}

رابعاً: الطلبات الختامية
بناءً على ما سبق بيانه من وقائع وأسانيد قانونية، يلتمس الموكل من عدالة المحكمة الموقرة الحكم بما يلي:
1. ${requestedRelief}
2. الاحتفاظ بكافة حقوق الموكل الأخرى أياً كانت.

ولعدالة المحكمة وافر الشكر والتقدير،،،

التقدير والتوقيع / 
عن الموكل: ${clientName}
المحامي الوكيل: ....................
    `.trim();

    setGeneratedText(`${header}\n\n${body}`);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const resolvedDocType =
    templateType === 'petition'
      ? 'صحيفة دعوى'
      : templateType === 'defense'
      ? 'مذكرة دفاع'
      : templateType === 'warning'
      ? 'إنذار عدلي'
      : templateType === 'contract'
      ? 'عقد واتفاقية'
      : 'مذكرة استئناف';

  const handleSendToDrafts = () => {
    if (onSendToDrafts && generatedText) {
      onSendToDrafts(title, generatedText, resolvedDocType);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
            <Wand2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">معالج العقود وصحف الدعاوى التفاعلي</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">توليد صحف الدعاوى والمذكرات والعقود الاحترافية وفقاً للقانون اليمني خطوة بخطوة</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="font-bold text-slate-900 dark:text-white text-base border-b border-slate-100 dark:border-slate-800 pb-3">
            بيانات المستند والمذكرة
          </h3>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">نوع المستند القانوني</label>
            <select
              value={templateType}
              onChange={(e) => {
                const val = e.target.value as any;
                setTemplateType(val);
                if (val === 'petition') setTitle('صحيفة دعوى مطالبة مالية');
                else if (val === 'defense') setTitle('مذكرة دفاع جوابية');
                else if (val === 'warning') setTitle('إنذار عدلي قانوني');
                else if (val === 'contract') setTitle('عقد اتفاقية تجارية');
                else setTitle('مذكرة طعن استئنافية');
              }}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none"
            >
              <option value="petition">صحيفة دعوى قضائية</option>
              <option value="defense">مذكرة دفاع ودفوع</option>
              <option value="warning">إنذار عدلي رسمي</option>
              <option value="contract">عقد اتفاقية تجارية</option>
              <option value="appeal">مذكرة استئناف</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">عنوان المستند</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-sm focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">اسم الموكل / المدعي</label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">اسم الخصم / المدعى عليه</label>
              <input
                type="text"
                value={opponentName}
                onChange={(e) => setOpponentName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">المحكمة المختصة</label>
            <input
              type="text"
              value={courtName}
              onChange={(e) => setNameCourt(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">موضوع الدعوى والوقائع باختصار</label>
            <textarea
              rows={3}
              value={claimSubject}
              onChange={(e) => setClaimSubject(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">التأصيل الشرعي والقانوني</label>
            <input
              type="text"
              value={legalBasis}
              onChange={(e) => setLegalBasis(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">الطلبات الختامية</label>
            <input
              type="text"
              value={requestedRelief}
              onChange={(e) => setRequestedRelief(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 text-xs focus:outline-none"
            />
          </div>

          <button
            onClick={generateDocument}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 text-sm"
          >
            <Wand2 className="w-4 h-4" />
            <span>توليد وصياغة المستند الاحترافي بالذكاء الاصطناعي</span>
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 flex flex-col h-full">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-base">معاينة المستند الناتج</h3>
            <div className="flex flex-wrap items-center gap-2">
              {generatedText && (
                <>
                  <button
                    type="button"
                    onClick={() => setWordPreviewModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors shadow-xs"
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    <span>معاينة A4 (Word / PDF) وتحرير</span>
                  </button>
                  <button
                    onClick={handleCopy}
                    className="flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-lg transition-colors"
                  >
                    {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
                  </button>
                  {onSendToDrafts && (
                    <button
                      onClick={handleSendToDrafts}
                      className="flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 text-xs font-medium rounded-lg transition-colors"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>إرسال لمحرر المسودات</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex-1 bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap overflow-y-auto min-h-[420px]">
            {generatedText || 'اضغط على زر "توليد وصياغة المستند" أعلاه لإنشاء النص القانوني المحكم...'}
          </div>
        </div>
      </div>

      {wordPreviewModalOpen && generatedText && (
        <WordDocumentPreviewEditorModal
          key={`${templateType}-${wordPreviewModalOpen}`}
          isOpen={wordPreviewModalOpen}
          onClose={() => setWordPreviewModalOpen(false)}
          initialTitle={title}
          initialDocType={resolvedDocType}
          initialContent={generatedText}
          initialCitations={legalBasis ? [legalBasis] : []}
          initialStatus="draft"
          summaryRows={[
            { label: 'نوع المحرر', value: resolvedDocType },
            { label: 'الموكل / الطرف الأول', value: clientName },
            { label: 'الخصم / الطرف الثاني', value: opponentName },
            { label: 'المحكمة المختصة', value: courtName },
          ]}
          letterhead={resolveFirmLetterhead(firm)}
          onApplyChanges={({ title: updatedTitle, content: updatedContent }) => {
            setTitle(updatedTitle);
            setGeneratedText(updatedContent);
          }}
        />
      )}
    </div>
  );
};
