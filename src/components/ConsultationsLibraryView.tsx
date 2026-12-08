import React, { useState, useMemo } from 'react';
import {
  MessageSquareQuote,
  Search,
  Plus,
  Sparkles,
  HelpCircle,
  CheckCircle2,
  Tag,
  Calendar,
  User,
  FileText,
  FileCheck2,
} from 'lucide-react';
import {
  type Firm,
  type FirmMember,
  type ClientRecord,
  type LegalCase,
} from '../types/legal.ts';

interface ConsultationItem {
  id: string;
  category: 'commercial' | 'labor' | 'real_estate' | 'civil' | 'criminal';
  title: string;
  question: string;
  expertAnswer: string;
  yemeniLawBasis: string;
  authorName: string;
  createdAt: string;
  tags: string[];
  status: 'published' | 'draft' | 'verified';
}

const INITIAL_CONSULTATIONS: ConsultationItem[] = [
  {
    id: 'c_1',
    category: 'commercial',
    title: 'شروط تأسيس شركة مساهمة مقفلة في الجمهورية اليمنية',
    question: 'ما هي الحد الأدنى لرأس المال والإجراءات القانونية المعتمدة لدى وزارة الصناعة والتجارة في صنعاء أو عدن لتأسيس شركة مساهمة مقفلة؟',
    expertAnswer: 'وفقاً لقانون الشركات التجارية اليمني رقم (22) لسنة 1997 وتعديلاته، يُشترط ألا يقل رأس المال عن الحد المقرر قانوناً لكل نوع من الشركات، وتقديم عقد التأسيس والنظام الأساسي موثقين، مع استخراج السجل التجاري والبطاقة الضريبية.',
    yemeniLawBasis: 'قانون الشركات التجارية اليمني رقم (22) لسنة 1997 وتعديلاته - المواد 12 إلى 35',
    authorName: 'المحامي المستشار / أحمد الحجري',
    createdAt: '2026-11-15',
    tags: ['شركات تجارية', 'وزارة الصناعة', 'تأسيس شركات', 'رأس المال'],
    status: 'verified',
  },
  {
    id: 'c_2',
    category: 'labor',
    title: 'مكافأة نهاية الخدمة والتعويض عن الفصل التعسفي',
    question: 'عامل يعمل في منشأة تجارية لمدة 5 سنوات وتم فصله دون إنذار مسبق أو سبب مشروع، ما هي مستحقاته القانونية وفق قانون العمل اليمني؟',
    expertAnswer: 'وفقاً لقانون العمل اليمني رقم (5) لسنة 1995، يحق للعامل مكافأة نهاية خدمة بواقع أجور نصف شهر عن كل سنة من السنوات الخمس الأولى، إضافة إلى تعويض عن الفصل التعسفي لا يقل عن أجور ثلاثة أشهر مع أجور فترة الإنذار.',
    yemeniLawBasis: 'قانون العمل اليمني رقم (5) لسنة 1995 - المواد 36 و 45 و 82',
    authorName: 'المحامية / فاطمة العنسي',
    createdAt: '2026-11-20',
    tags: ['قانون العمل', 'فصل تعسفي', 'مكافأة نهاية الخدمة', 'مكتب العمل'],
    status: 'verified',
  },
  {
    id: 'c_3',
    category: 'real_estate',
    title: 'إخلاء العين المؤجرة لعدم دفع الأجرة الشهرية',
    question: 'مستأجر لم يقم بدفع الأجرة لمدة ثلاثة أشهر متتالية رغم الإنذار الرسمي، ما هي الإجراءات القانونية لإخلائه أمام قاضي الأمور المستعجلة أو المحكمة الابتدائية؟',
    expertAnswer: 'يحق للمؤجر إقامة دعوى مستعجلة أو طلب إخلاء أمام المحكمة الابتدائية المختصة استناداً لقانون تنظيم علاقة المالك والمستأجر، بعد ثبوت إعذار المستأجر خطياً بانقضاء الميعاد وتخلفه عن السداد.',
    yemeniLawBasis: 'قانون تنظيم علاقة المالك والمستأجر اليمني والقانون المدني',
    authorName: 'المستشار القانوني / عبدالرحمن الضلعي',
    createdAt: '2026-12-01',
    tags: ['إيجارات', 'إخلاء', 'عقار', 'المحكمة الابتدائية'],
    status: 'published',
  },
];

const CATEGORY_LABELS_AR: Record<ConsultationItem['category'], string> = {
  commercial: 'عقود وشركات تجارية',
  labor: 'منازعات وعقود العمل',
  real_estate: 'عقارات وإيجارات',
  civil: 'معاملات مدنية والتزامات',
  criminal: 'دفاع وجنايات تجارية',
};

interface ConsultationsLibraryViewProps {
  firm: Firm;
  currentMember: FirmMember;
  clients: ClientRecord[];
  cases: LegalCase[];
  onSendToEditor: (seed: { title: string; content: string; caseId?: string }) => void;
}

export const ConsultationsLibraryView: React.FC<ConsultationsLibraryViewProps> = ({
  firm,
  currentMember,
  clients,
  cases,
  onSendToEditor,
}) => {
  const [consultations, setConsultations] = useState<ConsultationItem[]>(INITIAL_CONSULTATIONS);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ConsultationItem['category'] | 'all'>('all');
  const [selectedConsultation, setSelectedConsultation] = useState<ConsultationItem | null>(consultations[0]);

  // Modal for new consultation query / advisory
  const [showAddModal, setShowAddModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ConsultationItem['category']>('commercial');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newLawBasis, setNewLawBasis] = useState('');
  const [newTags, setNewTags] = useState('قانون يمني, استشارة');
  const [msg, setMsg] = useState('');

  const filteredConsultations = useMemo(() => {
    return consultations.filter((c) => {
      const matchCat = selectedCategory === 'all' || c.category === selectedCategory;
      const q = searchQuery.toLowerCase();
      const matchText =
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.question.toLowerCase().includes(q) ||
        c.expertAnswer.toLowerCase().includes(q) ||
        c.yemeniLawBasis.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q));
      return matchCat && matchText;
    });
  }, [consultations, selectedCategory, searchQuery]);

  const handleCreateConsultation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newQuestion.trim()) return;

    const item: ConsultationItem = {
      id: `cons_${Date.now()}`,
      category: newCategory,
      title: newTitle.trim(),
      question: newQuestion.trim(),
      expertAnswer: newAnswer.trim() || 'تم تقديم الإستشارة القانونية وتدقيقها وفق التشريعات والسوابق القضائية اليمنية السارية.',
      yemeniLawBasis: newLawBasis.trim() || 'القوانين والتشريعات النافذة في الجمهورية اليمنية',
      authorName: `${currentMember.displayName} (${currentMember.role === 'owner' ? 'رئيس المكتب' : 'محامي'})`,
      createdAt: new Date().toISOString().slice(0, 10),
      tags: newTags.split(',').map((t) => t.trim()).filter(Boolean),
      status: 'verified',
    };

    setConsultations([item, ...consultations]);
    setSelectedConsultation(item);
    setShowAddModal(false);
    setNewTitle('');
    setNewQuestion('');
    setNewAnswer('');
    setNewLawBasis('');
    setMsg('تم إضافة ونشر الاستشارة القانونية التفاعلية بنجاح.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              مكتبة الاستشارات القانونية التفاعلية (Interactive Consultations Library)
            </h1>
            <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-full text-[11px] font-medium">
              مرجع معتمد لخيارات الفتوى والاستشارات
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            بنك استشاري متكامل للاستشارات القانونية والشرعية المرتبطة بالقوانين واللوائح اليمنية مع إمكانية تحويلها للعريضة والمذكرات
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-500 flex items-center gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة استشارة قانونية جديدة</span>
        </button>
      </div>

      {msg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px]">
          <Search className="absolute right-3.5 top-3 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="بحث في الاستشارات، المواد القانونية، أو الموضوعات..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pr-10 pl-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as any)}
            className="px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="all">جميع التصنيفات القانونية</option>
            {Object.entries(CATEGORY_LABELS_AR).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Consultations List Sidebar */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 max-h-[650px] overflow-y-auto">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200">
            <span>قائمة الاستشارات ({filteredConsultations.length})</span>
            <span className="font-mono-num text-slate-400">{firm.name}</span>
          </div>

          {filteredConsultations.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد استشارات مطابقة لبحثك الحالي.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredConsultations.map((item) => {
                const isSelected = selectedConsultation?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedConsultation(item)}
                    className={`w-full text-right p-3 rounded-xl border transition-all ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/40 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                          {CATEGORY_LABELS_AR[item.category]}
                        </span>
                        <span className="font-mono-num text-slate-400">{item.createdAt}</span>
                      </div>
                      <p className="font-bold text-xs leading-relaxed line-clamp-2">{item.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                        {item.yemeniLawBasis}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Consultation Detail View */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          {selectedConsultation ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300">
                      {CATEGORY_LABELS_AR[selectedConsultation.category]}
                    </span>
                    <span className="text-xs font-mono-num text-slate-400">
                      تاريخ النشر: {selectedConsultation.createdAt}
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {selectedConsultation.title}
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const content = `استشارة قانونية معتمدة:\nالموضوع: ${selectedConsultation.title}\n\nالسؤال والاستفسار:\n${selectedConsultation.question}\n\nالرأي القانوني والإجابة:\n${selectedConsultation.expertAnswer}\n\nالسند القانوني:\n${selectedConsultation.yemeniLawBasis}\n\nالمستشار: ${selectedConsultation.authorName}`;
                      onSendToEditor({
                        title: selectedConsultation.title,
                        content,
                      });
                      setMsg('تم إرسال الاستشارة القانونية إلى محرر العرائض والمذكرات بنجاح.');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded-lg hover:bg-slate-800 flex items-center gap-1.5 shadow-sm"
                  >
                    <FileCheck2 className="w-3.5 h-3.5 text-amber-400" />
                    <span>فتح في المحرر</span>
                  </button>
                </div>
              </div>

              <div className="space-y-5 text-xs">
                {/* Question Box */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <span className="font-bold text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                    <HelpCircle className="w-4 h-4" />
                    <span>الاستفسار / السؤال القانوني:</span>
                  </span>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
                    {selectedConsultation.question}
                  </p>
                </div>

                {/* Expert Answer Box */}
                <div className="p-4 rounded-xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 space-y-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    <span>الرأي القانوني والإجابة المعتمدة:</span>
                  </span>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {selectedConsultation.expertAnswer}
                  </p>
                </div>

                {/* Yemeni Law Basis */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">السند التشريعي والقانوني:</span>
                  <p className="text-slate-900 dark:text-slate-100 font-medium">
                    {selectedConsultation.yemeniLawBasis}
                  </p>
                </div>

                {/* Metadata & Tags */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-amber-700" />
                    <span>إعداد ومراجعة: {selectedConsultation.authorName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-slate-400" />
                    {selectedConsultation.tags.map((t, i) => (
                      <span key={i} className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-mono-num">
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="py-24 text-center text-xs text-slate-500 dark:text-slate-400">
              اختر استشارة من القائمة الجانبية لعرض تفاصيلها القانونية الكاملة.
            </div>
          )}
        </div>
      </div>

      {/* Add New Consultation Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl p-6 space-y-5 shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                إضافة استشارة قانونية تفاعلية جديدة
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateConsultation} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">عنوان الاستشارة</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="مثال: الحكم القانوني لتنازل الشركاء عن الحصص في شركة ذات مسؤولية محدودة..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">التصنيف القانوني</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {Object.entries(CATEGORY_LABELS_AR).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">السؤال / الاستفسار القانوني</label>
                <textarea
                  rows={3}
                  required
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="اكتب نص السؤال أو المشكلة القانونية بدقة..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">الرأي القانوني والإجابة المفصلة</label>
                <textarea
                  rows={4}
                  required
                  value={newAnswer}
                  onChange={(e) => setNewAnswer(e.target.value)}
                  placeholder="اكتب الفتوى أو الرأي القانوني المدعوم بالنصوص..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">السند القانوني اليمني</label>
                  <input
                    type="text"
                    value={newLawBasis}
                    onChange={(e) => setNewLawBasis(e.target.value)}
                    placeholder="مثال: القانون المدني اليمني - م. 312"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">الوسوم (مفصولة بفواصل)</label>
                  <input
                    type="text"
                    value={newTags}
                    onChange={(e) => setNewTags(e.target.value)}
                    placeholder="شركات, عقود, استشارات"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:bg-slate-800 font-medium"
                >
                  نشر وحفظ الاستشارة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
