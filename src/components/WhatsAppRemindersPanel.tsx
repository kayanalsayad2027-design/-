import React, { useMemo, useState } from 'react';
import { MessageSquare, Send, CheckCircle2, Copy, Calendar, Check } from 'lucide-react';
import type { ClientRecord, LegalAppointment, LegalCase } from '../types/legal.ts';

interface WhatsAppRemindersPanelProps {
  firmName: string;
  clients: ClientRecord[];
  cases: LegalCase[];
  appointments: LegalAppointment[];
}

export const WhatsAppRemindersPanel: React.FC<WhatsAppRemindersPanelProps> = ({
  firmName,
  clients,
  cases,
  appointments,
}) => {
  const [selectedClientId, setSelectedClientId] = useState(clients[0]?.id || '');
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.id || '');
  const [selectedAppointmentId, setSelectedAppointmentId] = useState('');
  const [customMsg, setCustomMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const targetClient = clients.find((c) => c.id === selectedClientId);
  const targetCase = cases.find((c) => c.id === selectedCaseId);

  const upcomingAppointments = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return appointments
      .filter((a) => a.status === 'scheduled' && a.date >= today)
      .filter((a) => {
        if (!selectedClientId && !selectedCaseId) return true;
        return (
          (selectedClientId && a.clientId === selectedClientId) ||
          (selectedCaseId && a.caseId === selectedCaseId) ||
          (!a.clientId && !a.caseId)
        );
      })
      .sort((a, b) => `${a.date} ${a.startTime || ''}`.localeCompare(`${b.date} ${b.startTime || ''}`));
  }, [appointments, selectedCaseId, selectedClientId]);

  const targetAppointment = upcomingAppointments.find((a) => a.id === selectedAppointmentId) || null;

  const defaultTemplate = useMemo(() => {
    const clientLine = `الأخ/الأخت الفاضل ${targetClient?.fullName || 'الموكل الكريم'} المحترم،`;
    const caseLine = targetCase
      ? `الخاصة بقضيتكم رقم (${targetCase.caseNumber} - ${targetCase.title}) أمام (${targetCase.court})`
      : 'الخاصة بملفكم لدى المكتب';
    const aptLine = targetAppointment
      ? `نذكركم بموعد (${targetAppointment.title}) بتاريخ ${targetAppointment.date}${
          targetAppointment.startTime ? ` الساعة ${targetAppointment.startTime}` : ''
        }${targetAppointment.location ? ` في (${targetAppointment.location})` : ''}، ${caseLine}.`
      : `نذكركم بموعد الجلسة أو المراجعة القادمة ${caseLine}.`;

    return `${clientLine}\nتحية طيبة من ${firmName}.\n${aptLine}\nنرجو التواصل مع المكتب لأي استفسار، ودمتم بخير.`;
  }, [firmName, targetAppointment, targetCase, targetClient?.fullName]);

  const messageToSend = customMsg.trim() ? customMsg : defaultTemplate;
  const cleanPhone = (targetClient?.phone || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
  const whatsappUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageToSend)}`
    : '';

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(messageToSend);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <span>إرسال تنبيهات ورسائل الواتساب للموكلين</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          إعداد وتوليد رسائل تذكير بالمواعيد والجلسات عبر WhatsApp ونسخها أو إرسالها مباشرة للموكل
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        {copied && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>تم نسخ نص التذكير إلى الحافظة بنجاح.</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">اختر الموكل:</label>
            <select
              value={selectedClientId}
              onChange={(e) => {
                setSelectedClientId(e.target.value);
                setSelectedAppointmentId('');
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">-- اختر الموكل --</option>
              {clients.map((cl) => (
                <option key={cl.id} value={cl.id}>
                  {cl.fullName} ({cl.phone || 'بدون هاتف'})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">القضية المرتبطة:</label>
            <select
              value={selectedCaseId}
              onChange={(e) => {
                setSelectedCaseId(e.target.value);
                setSelectedAppointmentId('');
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">بدون قضية محددة</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  قضية {c.caseNumber}: {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
              <span>تذكير بموعد مجدول (اختياري):</span>
            </label>
            <select
              value={selectedAppointmentId}
              onChange={(e) => {
                setSelectedAppointmentId(e.target.value);
                setCustomMsg('');
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">قالب تذكير عام</option>
              {upcomingAppointments.map((apt) => (
                <option key={apt.id} value={apt.id}>
                  {apt.date} — {apt.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              نص الرسالة الجاهزة للإرسال:
            </label>
            {customMsg && (
              <button
                type="button"
                onClick={() => setCustomMsg('')}
                className="text-[11px] text-amber-800 dark:text-amber-400 hover:underline"
              >
                استعادة القالب التلقائي
              </button>
            )}
          </div>
          <textarea
            rows={5}
            value={customMsg || defaultTemplate}
            onChange={(e) => setCustomMsg(e.target.value)}
            className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={handleCopyMessage}
            className="px-4 py-2.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl flex items-center gap-2 transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'تم النسخ' : 'نسخ نص الرسالة'}</span>
          </button>

          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-2.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl flex items-center gap-2 shadow-sm transition-colors"
            >
              <Send className="w-4 h-4" />
              <span>إرسال عبر WhatsApp ({targetClient?.phone})</span>
            </a>
          ) : (
            <span className="px-5 py-2.5 text-xs font-medium bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-xl flex items-center gap-2 cursor-not-allowed">
              <Send className="w-4 h-4" />
              <span>إرسال عبر WhatsApp (رقم غير متوفر)</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
