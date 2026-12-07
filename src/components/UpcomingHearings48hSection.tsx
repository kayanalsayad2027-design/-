import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  Bell,
  BellOff,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Gavel,
  X,
} from 'lucide-react';
import {
  connectGoogleCalendar,
  getGoogleCalendarAccessToken,
} from '../lib/firebase.ts';
import { createGoogleCalendarEvent } from '../services/googleCalendarService.ts';
import {
  getUpcoming48HourHearings,
  type Upcoming48HourHearing,
} from '../lib/caseAnalytics.ts';
import type { FirmCaseScheduleBundle } from '../services/firmService.ts';
import type { LegalAppointment } from '../types/legal.ts';

interface UpcomingHearings48hSectionProps {
  caseSchedules: FirmCaseScheduleBundle;
  appointments: LegalAppointment[];
  onOpenCase: (caseId: string) => void;
  onNavigateCalendar: () => void;
}

interface ReminderPreferences {
  enabled: boolean;
  leadHours: 1 | 3 | 12 | 24;
  soundEnabled: boolean;
}

const STORAGE_KEY = 'yla_auto_hearing_reminder_prefs';

function loadSavedPreferences(): ReminderPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReminderPreferences>;
      const validLead =
        parsed.leadHours === 1 ||
        parsed.leadHours === 3 ||
        parsed.leadHours === 12 ||
        parsed.leadHours === 24
          ? parsed.leadHours
          : 24;
      return {
        enabled: Boolean(parsed.enabled),
        leadHours: validLead,
        soundEnabled: parsed.soundEnabled !== false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { enabled: true, leadHours: 24, soundEnabled: true };
}

function playGentleReminderTone(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // ignore autoplay restriction
  }
}

export const UpcomingHearings48hSection: React.FC<UpcomingHearings48hSectionProps> = ({
  caseSchedules,
  appointments,
  onOpenCase,
  onNavigateCalendar,
}) => {
  const [prefs, setPrefs] = useState<ReminderPreferences>(loadSavedPreferences);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [activeAlertHearings, setActiveAlertHearings] = useState<Upcoming48HourHearing[]>([]);
  const [permissionNotice, setPermissionNotice] = useState('');
  const [pendingGoogleSync, setPendingGoogleSync] = useState<Upcoming48HourHearing | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const upcoming48h = useMemo(
    () =>
      getUpcoming48HourHearings({
        hearings: caseSchedules.hearings,
        appointments,
        nowMs: nowTickMs,
      }),
    [appointments, caseSchedules.hearings, nowTickMs]
  );

  // Automatic Reminder Evaluator
  useEffect(() => {
    if (!prefs.enabled) {
      setActiveAlertHearings([]);
      return;
    }

    const due = upcoming48h.filter(
      (h) => h.hoursRemaining <= prefs.leadHours && !dismissedIds.includes(h.id)
    );
    setActiveAlertHearings(due);

    const freshToNotify = due.filter((h) => !notifiedIdsRef.current.has(h.id));
    if (freshToNotify.length === 0) return;

    freshToNotify.forEach((h) => notifiedIdsRef.current.add(h.id));

    if (prefs.soundEnabled) {
      playGentleReminderTone();
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const first = freshToNotify[0];
      const extraText =
        freshToNotify.length > 1
          ? ` (+${freshToNotify.length - 1} جلسات أخرى خلال ${prefs.leadHours} ساعة)`
          : '';
      try {
        new Notification(`تذكير بجلسة قضائية قريبة: ${first.title}`, {
          body: `${first.court} · ${first.date} الساعة ${first.time} (${first.urgencyLabel})${extraText}`,
        });
      } catch {
        // ignore restricted notification environments
      }
    }
  }, [dismissedIds, prefs.enabled, prefs.leadHours, prefs.soundEnabled, upcoming48h]);

  const handleToggleAutoReminder = async () => {
    const nextEnabled = !prefs.enabled;
    setPermissionNotice('');
    setPrefs((prev) => ({ ...prev, enabled: nextEnabled }));

    if (nextEnabled && typeof Notification !== 'undefined') {
      if (Notification.permission === 'default') {
        try {
          const result = await Notification.requestPermission();
          if (result === 'denied') {
            setPermissionNotice(
              'تم تفعيل التذكير داخل المنصة؛ لإظهار إشعارات سطح المكتب يرجى السماح بالإشعارات في المتصفح.'
            );
          }
        } catch {
          // ignore
        }
      } else if (Notification.permission === 'denied') {
        setPermissionNotice(
          'تم تفعيل التنبيه التلقائي داخل لوحة التحكم (إشعارات المتصفح محجوبة حالياً).'
        );
      }
    }
  };

  const handleConfirmGoogleReminder = async () => {
    if (!pendingGoogleSync) return;
    setSyncBusy(true);
    setSyncMessage('');
    try {
      let token = getGoogleCalendarAccessToken();
      if (!token) {
        token = await connectGoogleCalendar();
      }
      await createGoogleCalendarEvent(token, {
        summary: pendingGoogleSync.title,
        location: pendingGoogleSync.court,
        description: `تذكير تلقائي من المساعد القانوني اليمني\n${
          pendingGoogleSync.caseNumber ? `رقم القضية: ${pendingGoogleSync.caseNumber}\n` : ''
        }${pendingGoogleSync.clientName ? `الموكل: ${pendingGoogleSync.clientName}\n` : ''}${
          pendingGoogleSync.notes || ''
        }`.trim(),
        date: pendingGoogleSync.date,
        startTime: pendingGoogleSync.time,
        reminderMinutes: prefs.leadHours * 60,
      });
      setSyncMessage(
        `تمت إضافة "${pendingGoogleSync.title}" وتفعيل تذكير منبثق قبل ${prefs.leadHours} ساعة في Google Calendar.`
      );
      setPendingGoogleSync(null);
    } catch (err) {
      setSyncMessage(
        err instanceof Error ? err.message : 'تعذر مزامنة التذكير مع تقويم Google حالياً.'
      );
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      {/* Header & Auto-Reminder Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Gavel className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              الجلسات القضائية خلال الـ 48 ساعة القادمة
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي الجلسات القريبة:{' '}
            <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
              {upcoming48h.length}
            </span>{' '}
            جلسة · توقيت صنعاء (GMT+3)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="توقيت التذكير التلقائي"
            value={prefs.leadHours}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                leadHours: Number(e.target.value) as 1 | 3 | 12 | 24,
              }))
            }
            disabled={!prefs.enabled}
            className="px-2.5 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50"
          >
            <option value={24}>تذكير قبل 24 ساعة</option>
            <option value={12}>تذكير قبل 12 ساعة</option>
            <option value={3}>تذكير قبل 3 ساعات</option>
            <option value={1}>تذكير قبل ساعة</option>
          </select>

          <button
            type="button"
            onClick={handleToggleAutoReminder}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors flex items-center gap-2 whitespace-nowrap ${
              prefs.enabled
                ? 'bg-amber-800 dark:bg-amber-700 text-white border-amber-800 dark:border-amber-700 hover:bg-amber-900 dark:hover:bg-amber-600'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            {prefs.enabled ? (
              <Bell className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <BellOff className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {prefs.enabled ? 'التذكير التلقائي مفعّل' : 'تفعيل التذكير التلقائي'}
            </span>
          </button>
        </div>
      </div>

      {permissionNotice && (
        <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
          {permissionNotice}
        </p>
      )}

      {syncMessage && (
        <div className="p-3 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-lg flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{syncMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setSyncMessage('')}
            className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-100 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Automatic Reminder Alert Banner */}
      {prefs.enabled && activeAlertHearings.length > 0 && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-950 dark:text-amber-200">
              <AlarmClock className="w-4 h-4 text-amber-800 dark:text-amber-400 shrink-0" />
              <span>
                تنبيه تلقائي: لديك {activeAlertHearings.length} جلسة ضمن نطاق التذكير (≤{' '}
                {prefs.leadHours} ساعة)
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setDismissedIds((prev) => [
                  ...prev,
                  ...activeAlertHearings.map((a) => a.id),
                ])
              }
              className="text-xs text-amber-900 dark:text-amber-300 hover:underline whitespace-nowrap"
            >
              تجاهل التنبيه الآن
            </button>
          </div>
          <div className="divide-y divide-amber-200/60 dark:divide-amber-800/40">
            {activeAlertHearings.map((alertItem) => (
              <div
                key={`al_${alertItem.id}`}
                className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
              >
                <span className="font-medium">
                  {alertItem.title} — {alertItem.court}
                </span>
                <span className="font-mono-num">
                  {alertItem.date} · {alertItem.time} ({alertItem.urgencyLabel})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Google Calendar Confirmation Bar */}
      {pendingGoogleSync && (
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-800 dark:text-slate-200">
            تثبيت تذكير الجلسة «{pendingGoogleSync.title}» في Google Calendar قبل الموعد بـ{' '}
            {prefs.leadHours} ساعة؟
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncBusy}
              onClick={handleConfirmGoogleReminder}
              className="px-3 py-1.5 bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 disabled:opacity-60"
            >
              {syncBusy ? 'جارٍ التثبيت...' : 'تأكيد وإضافة للتقويم'}
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => setPendingGoogleSync(null)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Hearings List */}
      {upcoming48h.length === 0 ? (
        <div className="py-8 text-center space-y-2.5 text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
          <p>لا توجد جلسات قضائية مجدولة خلال الـ 48 ساعة القادمة.</p>
          <button
            type="button"
            onClick={onNavigateCalendar}
            className="px-4 py-2 font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
          >
            جدولة جلسة أو مراجعة المفكرة
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {upcoming48h.map((item) => {
            const isCritical = item.hoursRemaining <= 12;
            return (
              <div
                key={item.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{item.title}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span
                      className={`font-medium ${
                        isCritical ? 'text-red-700 dark:text-red-400' : 'text-amber-800 dark:text-amber-400'
                      }`}
                    >
                      {item.urgencyLabel}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
                    <span>{item.court}</span>
                    {item.circuit && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.circuit}</span>
                      </>
                    )}
                    {item.caseNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">قضية {item.caseNumber}</span>
                      </>
                    )}
                    {item.clientName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>الموكل: {item.clientName}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <span className="font-mono-num text-slate-800 dark:text-slate-200 font-medium flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                    <span>
                      {item.date} ({item.time})
                    </span>
                  </span>

                  <button
                    type="button"
                    onClick={() => setPendingGoogleSync(item)}
                    className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <CalendarPlus className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                    <span>تذكير Google</span>
                  </button>

                  {item.caseId && (
                    <button
                      type="button"
                      onClick={() => onOpenCase(item.caseId!)}
                      className="text-slate-900 dark:text-amber-400 font-medium hover:underline"
                    >
                      ملف القضية ←
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
