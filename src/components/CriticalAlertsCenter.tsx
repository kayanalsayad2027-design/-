import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Gavel,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
  Sparkles,
  Moon,
} from 'lucide-react';
import {
  getCritical24HourAlerts,
  type Critical24hAlertItem,
  type Upcoming48HourHearing,
} from '../lib/caseAnalytics.ts';
import {
  ALERT_SOUND_LABELS_AR,
  ALERT_VISUAL_THEMES_AR,
  filterActiveCriticalAlerts,
  getAlertsDueForNotification,
  loadCriticalAlertPreferences,
  loadTimestampMap,
  playCriticalAlertSound,
  saveCriticalAlertPreferences,
  saveTimestampMap,
  type AlertSoundProfile,
  type AlertVisualTheme,
  type CriticalAlertPreferences,
} from '../lib/criticalAlerts.ts';
import type { CaseHearing, CaseTask, LegalAppointment, LegalCase } from '../types/legal.ts';

export interface CriticalAlertsController {
  prefs: CriticalAlertPreferences;
  updatePrefs: (patch: Partial<CriticalAlertPreferences>) => void;
  all24hAlerts: Critical24hAlertItem[];
  activeAlerts: Critical24hAlertItem[];
  snoozedAlerts: Critical24hAlertItem[];
  acknowledgedAlerts: Critical24hAlertItem[];
  audioBlocked: boolean;
  desktopPermission: NotificationPermission | 'unsupported';
  testSound: (overrideProfile?: AlertSoundProfile) => Promise<void>;
  snoozeAlert: (id: string, minutes: number) => void;
  unsnoozeAlert: (id: string) => void;
  acknowledgeAlert: (id: string) => void;
  acknowledgeAll: () => void;
  resetAcknowledged: () => void;
  requestDesktopPermission: () => Promise<void>;
}

export function useCritical24hAlerts(params: {
  hearings: Array<CaseHearing & { caseNumber?: string; caseTitle?: string; clientName?: string }>;
  tasks: Array<CaseTask & { caseNumber?: string; caseTitle?: string; clientName?: string }>;
  appointments: LegalAppointment[];
  cases: LegalCase[];
}): CriticalAlertsController {
  const { hearings, tasks, appointments, cases } = params;
  const [prefs, setPrefs] = useState<CriticalAlertPreferences>(() => loadCriticalAlertPreferences());
  const [snoozedMap, setSnoozedMap] = useState<Record<string, number>>(() => loadTimestampMap('snooze'));
  const [acknowledgedMap, setAcknowledgedMap] = useState<Record<string, number>>(() =>
    loadTimestampMap('ack')
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [desktopPermission, setDesktopPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const lastNotifiedRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      setSnoozedMap((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, until] of Object.entries(prev)) {
          if (until > t) next[k] = until;
          else changed = true;
        }
        if (changed) saveTimestampMap('snooze', next);
        return changed ? next : prev;
      });
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const updatePrefs = useCallback((patch: Partial<CriticalAlertPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveCriticalAlertPreferences(next);
      return next;
    });
  }, []);

  const all24hAlerts = useMemo(() => {
    const raw = getCritical24HourAlerts({
      hearings,
      tasks,
      appointments,
      cases,
      nowMs,
    });
    if (prefs.onlyCourtHearings) {
      return raw.filter((item) => item.kind === 'hearing');
    }
    return raw;
  }, [appointments, cases, hearings, nowMs, tasks, prefs.onlyCourtHearings]);

  const { active: activeAlerts, snoozed: snoozedAlerts, acknowledged: acknowledgedAlerts } = useMemo(
    () =>
      filterActiveCriticalAlerts({
        alerts: all24hAlerts,
        snoozedMap,
        acknowledgedMap,
        nowMs,
      }),
    [acknowledgedMap, all24hAlerts, nowMs, snoozedMap]
  );

  const testSound = useCallback(
    async (overrideProfile?: AlertSoundProfile) => {
      const played = await playCriticalAlertSound(
        overrideProfile || prefs.soundProfile,
        prefs.volume
      );
      setAudioBlocked(!played);
    },
    [prefs.soundProfile, prefs.volume]
  );

  const requestDesktopPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') {
      setDesktopPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setDesktopPermission(result);
      if (result === 'granted') {
        updatePrefs({ desktopNotificationsEnabled: true });
      }
    } catch {
      // ignore restricted notification environments
    }
  }, [updatePrefs]);

  // Emit Audio + Browser Notifications when unacknowledged critical 24h items cross cooldown
  useEffect(() => {
    if (!prefs.visualEnabled && !prefs.audioEnabled && !prefs.desktopNotificationsEnabled) return;
    if (activeAlerts.length === 0) return;

    const dueItems = getAlertsDueForNotification({
      activeAlerts,
      lastNotifiedMap: lastNotifiedRef.current,
      repeatIntervalMinutes: prefs.repeatIntervalMinutes,
      nowMs,
    });
    if (dueItems.length === 0) return;

    dueItems.forEach((item) => {
      lastNotifiedRef.current[item.id] = nowMs;
    });

    const currentHour = new Date(nowMs).getHours();
    const isNightTime = currentHour >= 22 || currentHour < 7;
    const canPlayAudio = prefs.audioEnabled && (!prefs.nightSilenceMode || !isNightTime);

    if (canPlayAudio) {
      void playCriticalAlertSound(prefs.soundProfile, prefs.volume).then((ok) => {
        setAudioBlocked(!ok);
      });
    }

    if (
      prefs.desktopNotificationsEnabled &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      const top = dueItems[0];
      const extra = dueItems.length > 1 ? ` (+${dueItems.length - 1} تنبيهات حرجة أخرى)` : '';
      try {
        new Notification(`تنبيه حرج (24 ساعة): ${top.title}`, {
          body: `${top.kindLabelAr} · ${top.court} · ${top.date} (${top.time}) — ${top.countdownLabel}${extra}`,
        });
      } catch {
        // ignore restricted environments
      }
    }
  }, [
    activeAlerts,
    nowMs,
    prefs.audioEnabled,
    prefs.desktopNotificationsEnabled,
    prefs.repeatIntervalMinutes,
    prefs.soundProfile,
    prefs.visualEnabled,
    prefs.volume,
  ]);

  const snoozeAlert = useCallback((id: string, minutes: number) => {
    const until = Date.now() + minutes * 60_000;
    setSnoozedMap((prev) => {
      const next = { ...prev, [id]: until };
      saveTimestampMap('snooze', next);
      return next;
    });
  }, []);

  const unsnoozeAlert = useCallback((id: string) => {
    setSnoozedMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      saveTimestampMap('snooze', next);
      return next;
    });
  }, []);

  const acknowledgeAlert = useCallback((id: string) => {
    const ts = Date.now();
    setAcknowledgedMap((prev) => {
      const next = { ...prev, [id]: ts };
      saveTimestampMap('ack', next);
      return next;
    });
  }, []);

  const acknowledgeAll = useCallback(() => {
    const ts = Date.now();
    setAcknowledgedMap((prev) => {
      const next = { ...prev };
      for (const item of activeAlerts) {
        next[item.id] = ts;
      }
      saveTimestampMap('ack', next);
      return next;
    });
  }, [activeAlerts]);

  const resetAcknowledged = useCallback(() => {
    setAcknowledgedMap({});
    saveTimestampMap('ack', {});
  }, []);

  return {
    prefs,
    updatePrefs,
    all24hAlerts,
    activeAlerts,
    snoozedAlerts,
    acknowledgedAlerts,
    audioBlocked,
    desktopPermission,
    testSound,
    snoozeAlert,
    unsnoozeAlert,
    acknowledgeAlert,
    acknowledgeAll,
    resetAcknowledged,
    requestDesktopPermission,
  };
}

interface CriticalAlertBellMenuProps {
  controller: CriticalAlertsController;
  upcoming48h: Upcoming48HourHearing[];
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  activeMenuTab: 'critical24h' | 'upcoming48h' | 'settings';
  setActiveMenuTab: (tab: 'critical24h' | 'upcoming48h' | 'settings') => void;
  onOpenCase: (caseId: string) => void;
  onOpenCalendar: () => void;
}

export const CriticalAlertBellMenu: React.FC<CriticalAlertBellMenuProps> = ({
  controller,
  upcoming48h,
  isOpen,
  setIsOpen,
  activeMenuTab,
  setActiveMenuTab,
  onOpenCase,
  onOpenCalendar,
}) => {
  const {
    prefs,
    updatePrefs,
    activeAlerts,
    snoozedAlerts,
    acknowledgedAlerts,
    audioBlocked,
    desktopPermission,
    testSound,
    snoozeAlert,
    unsnoozeAlert,
    acknowledgeAlert,
    acknowledgeAll,
    resetAcknowledged,
    requestDesktopPermission,
  } = controller;

  const criticalCount = activeAlerts.length;
  const totalCount = criticalCount > 0 ? criticalCount : upcoming48h.length;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`relative min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-2 rounded-lg border transition-colors flex items-center justify-center ${
          criticalCount > 0
            ? 'text-red-800 dark:text-red-300 bg-red-50/90 dark:bg-red-950/50 border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-950/70'
            : 'text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
        title="التنبيهات الحرجة (24 ساعة) والقادمة (48 ساعة)"
      >
        {criticalCount > 0 ? (
          <BellRing className="w-4 h-4 animate-pulse" />
        ) : (
          <Bell className="w-4 h-4" />
        )}
        {totalCount > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 text-[10px] font-mono-num font-bold text-white rounded flex items-center justify-center ${
              criticalCount > 0 ? 'bg-red-600' : 'bg-amber-600'
            }`}
          >
            {totalCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="fixed sm:absolute left-3 right-3 sm:right-auto sm:left-0 top-16 sm:top-full sm:mt-2 sm:w-[440px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-50 overflow-hidden">
          {/* Popover Header */}
          <div className="p-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
              <BellRing className="w-4 h-4 text-red-700 dark:text-red-400" />
              <span>مركز التنبيهات القضائية</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => updatePrefs({ audioEnabled: !prefs.audioEnabled })}
                className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                title={prefs.audioEnabled ? 'كتم الصوت' : 'تفعيل الصوت'}
              >
                {prefs.audioEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                aria-label="إغلاق مركز التنبيهات"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setActiveMenuTab('critical24h')}
              className={`py-2.5 px-2 text-center border-b-2 transition-colors ${
                activeMenuTab === 'critical24h'
                  ? 'border-red-600 text-red-800 dark:text-red-300 bg-red-50/40 dark:bg-red-950/20 font-bold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              حرجة 24س ({activeAlerts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveMenuTab('upcoming48h')}
              className={`py-2.5 px-2 text-center border-b-2 transition-colors ${
                activeMenuTab === 'upcoming48h'
                  ? 'border-amber-700 text-amber-900 dark:text-amber-300 bg-amber-50/40 dark:bg-amber-950/20 font-bold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              قادمة 48س ({upcoming48h.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveMenuTab('settings')}
              className={`py-2.5 px-2 text-center border-b-2 transition-colors flex items-center justify-center gap-1 ${
                activeMenuTab === 'settings'
                  ? 'border-slate-900 dark:border-amber-500 text-slate-900 dark:text-slate-100 bg-slate-100/70 dark:bg-slate-800 font-bold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>الإعدادات</span>
            </button>
          </div>

          {/* Tab Content */}
          <div className="p-3 max-h-[65vh] overflow-y-auto space-y-3">
            {activeMenuTab === 'critical24h' && (
              <>
                {audioBlocked && prefs.audioEnabled && activeAlerts.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                    <span>حظر المتصفح التشغيل التلقائي للصوت حتى التفاعل الأول.</span>
                    <button
                      type="button"
                      onClick={() => void testSound()}
                      className="px-2.5 py-1 bg-amber-800 text-white rounded font-semibold shrink-0 hover:bg-amber-900"
                    >
                      تشغيل الصوت
                    </button>
                  </div>
                )}

                {activeAlerts.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pb-1 border-b border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => void testSound()}
                      className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>اختبار النغمة</span>
                    </button>
                    <button
                      type="button"
                      onClick={acknowledgeAll}
                      className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 rounded-lg flex items-center gap-1.5 font-bold shadow-xs transition-colors"
                      title="تحديد كافة التنبيهات الحرجة كمقروءة دفعة واحدة"
                    >
                      <CheckCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>تحديد الكل كمقروء (مقروءة دفعة واحدة)</span>
                    </button>
                  </div>
                )}

                {activeAlerts.length === 0 ? (
                  <div className="py-6 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                    <p>لا توجد جلسات أو مهام حرجة نشطة خلال الـ 24 ساعة القادمة.</p>
                    {acknowledgedAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={resetAcknowledged}
                        className="inline-flex items-center gap-1 text-[11px] text-amber-800 dark:text-amber-400 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>استعادة التنبيهات المُقرّ بها ({acknowledgedAlerts.length})</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeAlerts.map((item) => (
                      <div
                        key={item.id}
                        className={`p-2.5 rounded-lg border border-r-4 text-xs space-y-2 ${
                          item.isOverdue || item.priority === 'urgent'
                            ? 'bg-red-50/60 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 border-r-red-600'
                            : 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 border-r-amber-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-bold px-1.5 py-0.5 border border-red-300 dark:border-red-800 rounded text-red-900 dark:text-red-300 bg-white/80 dark:bg-slate-900/60">
                                {item.kindLabelAr}
                              </span>
                              <span className="font-mono-num text-[11px] font-semibold text-red-800 dark:text-red-300">
                                {item.countdownLabel}
                              </span>
                            </div>
                            <p className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {item.title}
                            </p>
                          </div>
                          <span className="font-mono-num text-[11px] text-slate-700 dark:text-slate-300 shrink-0">
                            {item.time}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {item.court}
                          {item.caseNumber ? ` · قضية ${item.caseNumber}` : ''}
                          {item.assigneeName ? ` · المكلف: ${item.assigneeName}` : ''}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-red-200/50 dark:border-red-900/40 text-[11px]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => snoozeAlert(item.id, 60)}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              تأجيل 1س
                            </button>
                            <button
                              type="button"
                              onClick={() => snoozeAlert(item.id, 180)}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              تأجيل 3س
                            </button>
                            <button
                              type="button"
                              onClick={() => acknowledgeAlert(item.id)}
                              className="px-2 py-1 rounded border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              <span>اطلعت</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setIsOpen(false);
                              if (item.caseId) onOpenCase(item.caseId);
                              else onOpenCalendar();
                            }}
                            className="font-semibold text-slate-900 dark:text-amber-400 hover:underline"
                          >
                            {item.caseId ? 'فتح القضية ←' : 'المفكرة ←'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {snoozedAlerts.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      تنبيهات مؤجلة مؤقتاً ({snoozedAlerts.length})
                    </p>
                    {snoozedAlerts.map((s) => (
                      <div
                        key={`snz_${s.id}`}
                        className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate text-slate-700 dark:text-slate-300">{s.title}</span>
                        <button
                          type="button"
                          onClick={() => unsnoozeAlert(s.id)}
                          className="text-amber-800 dark:text-amber-400 hover:underline shrink-0"
                        >
                          إلغاء التأجيل
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {activeMenuTab === 'upcoming48h' && (
              <>
                {upcoming48h.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                    لا توجد جلسات أو مواعيد في الـ 48 ساعة القادمة.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {upcoming48h.map((h) => (
                      <div
                        key={h.id}
                        onClick={() => {
                          setIsOpen(false);
                          if (h.caseId) onOpenCase(h.caseId);
                          else onOpenCalendar();
                        }}
                        className="p-2.5 bg-amber-50/50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 rounded-lg text-xs space-y-1 cursor-pointer hover:bg-amber-100/60 dark:hover:bg-amber-950/60 transition-colors"
                      >
                        <div className="flex items-center justify-between font-bold text-slate-900 dark:text-slate-100">
                          <span className="truncate">{h.title}</span>
                          <span className="font-mono-num text-amber-900 dark:text-amber-300 text-[11px]">
                            {h.time}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400">
                          {h.court} {h.caseNumber ? `· قضية ${h.caseNumber}` : ''}
                        </p>
                        <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-400">
                          {h.urgencyLabel}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {activeMenuTab === 'settings' && (
              <div className="space-y-4 text-xs">
                {/* Visual Customization Group */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
                  <div className="flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-slate-800">
                    <Sparkles className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      تخصيص التنبيهات المرئية (24 ساعة)
                    </span>
                  </div>

                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      إظهار شريط التنبيه المرئي أعلى المنصة
                    </span>
                    <input
                      type="checkbox"
                      checked={prefs.visualEnabled && prefs.showTopBanner}
                      onChange={(e) =>
                        updatePrefs({
                          visualEnabled: e.target.checked,
                          showTopBanner: e.target.checked,
                        })
                      }
                      className="accent-amber-700"
                    />
                  </label>

                  <div className="space-y-1.5 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    <span className="block font-medium text-slate-700 dark:text-slate-300">
                      نمط ولون التمييز البصري للشريط:
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(Object.keys(ALERT_VISUAL_THEMES_AR) as AlertVisualTheme[]).map((themeKey) => {
                        const vt = ALERT_VISUAL_THEMES_AR[themeKey];
                        const isSelected = (prefs.visualTheme || 'crimson') === themeKey;
                        return (
                          <button
                            key={themeKey}
                            type="button"
                            onClick={() => updatePrefs({ visualTheme: themeKey })}
                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                              isSelected
                                ? 'bg-white dark:bg-slate-900 border-amber-800 text-amber-900 dark:text-amber-200 shadow-xs ring-1 ring-amber-700'
                                : 'bg-slate-100 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/60'
                            }`}
                          >
                            <span className={`w-2.5 h-2.5 rounded-full ${vt.swatchDot}`} />
                            <span className="truncate">{vt.label.split(' ')[0]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800 cursor-pointer">
                    <div>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        تأثير الوميض والنبض البصري المتوهج
                      </span>
                      <p className="text-[10px] text-slate-500">
                        يجذب انتباه العين فورياً للجلسات المعقودة خلال 24 ساعة
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.pulseAnimation}
                      onChange={(e) => updatePrefs({ pulseAnimation: e.target.checked })}
                      className="accent-amber-700"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800 cursor-pointer">
                    <div>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        تنبيه جلسات المحاكم الرسمية فقط
                      </span>
                      <p className="text-[10px] text-slate-500">
                        استبعاد المهام والمواعيد المكتبية للتركيز على الجلسات القضائية
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.onlyCourtHearings}
                      onChange={(e) => updatePrefs({ onlyCourtHearings: e.target.checked })}
                      className="accent-amber-700"
                    />
                  </label>
                </div>

                {/* Audio Customization Group */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        تخصيص التنبيهات الصوتية
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void testSound()}
                      className="px-2 py-0.5 bg-slate-900 dark:bg-amber-700 text-white rounded text-[10px] hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center gap-1"
                    >
                      <Volume2 className="w-2.5 h-2.5" />
                      <span>تجربة النغمة</span>
                    </button>
                  </div>

                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      تفعيل التنبيه الصوتي للجلسات الحرجة
                    </span>
                    <input
                      type="checkbox"
                      checked={prefs.audioEnabled}
                      onChange={(e) => updatePrefs({ audioEnabled: e.target.checked })}
                      className="accent-amber-700"
                    />
                  </label>

                  <div className="space-y-1">
                    <span className="block font-medium text-slate-700 dark:text-slate-300">
                      نغمة التنبيه الصوتي
                    </span>
                    <select
                      value={prefs.soundProfile}
                      onChange={(e) => {
                        const nextProfile = e.target.value as AlertSoundProfile;
                        updatePrefs({ soundProfile: nextProfile });
                        void testSound(nextProfile);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      {Object.entries(ALERT_SOUND_LABELS_AR).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                      <span>مستوى صوت التنبيه</span>
                      <span className="font-mono-num font-bold">{Math.round(prefs.volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round(prefs.volume * 100)}
                      onChange={(e) => updatePrefs({ volume: Number(e.target.value) / 100 })}
                      className="w-full accent-amber-700"
                    />
                  </div>

                  <label className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800 cursor-pointer">
                    <div>
                      <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1">
                        <Moon className="w-3 h-3 text-slate-500" />
                        <span>وضع الهدوء الليلي التلقائي (10م - 7ص)</span>
                      </span>
                      <p className="text-[10px] text-slate-500">
                        كتم الصوت ليلاً لمنع الإزعاج والإبقاء على التنبيهات المرئية
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.nightSilenceMode}
                      onChange={(e) => updatePrefs({ nightSilenceMode: e.target.checked })}
                      className="accent-amber-700"
                    />
                  </label>

                  <div className="space-y-1 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    <span className="block font-medium text-slate-700 dark:text-slate-300">
                      وتيرة تكرار التنبيه الصوتي
                    </span>
                    <select
                      value={prefs.repeatIntervalMinutes}
                      onChange={(e) =>
                        updatePrefs({
                          repeatIntervalMinutes: Number(e.target.value) as 0 | 15 | 30 | 60 | 120,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value={0}>مرة واحدة فقط لكل تنبيه</option>
                      <option value={15}>إعادة التنبيه كل 15 دقيقة</option>
                      <option value={30}>إعادة التنبيه كل 30 دقيقة</option>
                      <option value={60}>إعادة التنبيه كل ساعة</option>
                      <option value={120}>إعادة التنبيه كل ساعتين</option>
                    </select>
                  </div>
                </div>

                {/* Desktop Notifications Group */}
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      إشعارات سطح المكتب والنظام
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      الحالة:{' '}
                      {desktopPermission === 'granted'
                        ? 'مسموح ومفعل'
                        : desktopPermission === 'denied'
                        ? 'محجوب من إعدادات المتصفح'
                        : desktopPermission === 'unsupported'
                        ? 'غير مدعوم'
                        : 'بانتظار الموافقة'}
                    </p>
                  </div>
                  {desktopPermission !== 'granted' && desktopPermission !== 'unsupported' ? (
                    <button
                      type="button"
                      onClick={() => void requestDesktopPermission()}
                      className="px-2.5 py-1.5 bg-amber-800 text-white rounded text-[11px] hover:bg-amber-900 shrink-0"
                    >
                      تفعيل الإشعارات
                    </button>
                  ) : (
                    <input
                      type="checkbox"
                      checked={prefs.desktopNotificationsEnabled}
                      disabled={desktopPermission !== 'granted'}
                      onChange={(e) =>
                        updatePrefs({ desktopNotificationsEnabled: e.target.checked })
                      }
                      className="accent-amber-700"
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface CriticalAlertBannerProps {
  controller: CriticalAlertsController;
  onOpenCase: (caseId: string) => void;
  onOpenCalendar: () => void;
  onOpenAlertSettings: () => void;
}

export const CriticalAlertBanner: React.FC<CriticalAlertBannerProps> = ({
  controller,
  onOpenCase,
  onOpenCalendar,
  onOpenAlertSettings,
}) => {
  const {
    prefs,
    updatePrefs,
    activeAlerts,
    audioBlocked,
    testSound,
    snoozeAlert,
    acknowledgeAlert,
    acknowledgeAll,
  } = controller;

  if (!prefs.visualEnabled || !prefs.showTopBanner || activeAlerts.length === 0) {
    return null;
  }

  const themeKey = prefs.visualTheme || 'crimson';
  const themeCfg = ALERT_VISUAL_THEMES_AR[themeKey] || ALERT_VISUAL_THEMES_AR.crimson;
  const visibleItems = activeAlerts.slice(0, 3);
  const hiddenCount = Math.max(0, activeAlerts.length - visibleItems.length);

  return (
    <section
      aria-label="تنبيه الجلسات والمهام الحرجة خلال 24 ساعة"
      className={`mb-5 ${themeCfg.bannerBg} border-r-4 ${themeCfg.borderRight} rounded-xl p-4 shadow-sm space-y-3 no-print transition-all ${
        prefs.pulseAnimation ? 'ring-2 ring-red-400/35 dark:ring-red-600/35' : ''
      }`}
    >
      {/* Banner Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                themeKey === 'emerald' ? 'bg-emerald-500' : themeKey === 'amber' ? 'bg-amber-500' : 'bg-red-500'
              }`}
            />
            <span
              className={`relative inline-flex rounded-full h-3 w-3 ${
                themeKey === 'emerald' ? 'bg-emerald-600' : themeKey === 'amber' ? 'bg-amber-600' : 'bg-red-600'
              }`}
            />
          </span>
          <AlertTriangle className={`w-4 h-4 shrink-0 ${themeCfg.accentColor}`} />
          <div className="min-w-0 flex flex-wrap items-center gap-2">
            <h2 className="text-xs sm:text-sm font-bold text-slate-950 dark:text-slate-100">
              تنبيه حرج قبل الموعد بـ 24 ساعة: لديك{' '}
              <span className="font-mono-num">{activeAlerts.length}</span>{' '}
              {activeAlerts.length === 1 ? 'جلسة أو مهمة عاجلة' : 'جلسات ومهام عاجلة'}
            </h2>
            {prefs.onlyCourtHearings && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                جلسات المحاكم فقط
              </span>
            )}
            {prefs.nightSilenceMode && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                <Moon className="w-2.5 h-2.5" />
                <span>الهدوء الليلي مفعل (10م - 7ص)</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {audioBlocked && prefs.audioEnabled && (
            <button
              type="button"
              onClick={() => void testSound()}
              className="px-2.5 py-1 bg-red-700 text-white rounded-md font-semibold hover:bg-red-800 flex items-center gap-1"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>تفعيل الصوت الآن</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void testSound()}
            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-slate-800 dark:text-slate-200 rounded-md hover:bg-red-100/50 dark:hover:bg-red-950/60 flex items-center gap-1"
            title="تشغيل نغمة التنبيه"
          >
            <Volume2 className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />
            <span className="hidden sm:inline">اختبار الصوت</span>
          </button>
          <button
            type="button"
            onClick={() => updatePrefs({ audioEnabled: !prefs.audioEnabled })}
            className="px-2 py-1 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-red-100/50 dark:hover:bg-red-950/60 flex items-center gap-1"
            title={prefs.audioEnabled ? 'كتم التنبيه الصوتي' : 'تفعيل التنبيه الصوتي'}
          >
            {prefs.audioEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenAlertSettings}
            className="px-2 py-1 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-red-100/50 dark:hover:bg-red-950/60 flex items-center gap-1"
            title="إعدادات الإشعارات"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={acknowledgeAll}
            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200 rounded-md hover:bg-red-100/60 dark:hover:bg-red-950/70 font-medium"
          >
            إقرار للكل
          </button>
          <button
            type="button"
            onClick={() => updatePrefs({ showTopBanner: false })}
            className="p-1 text-red-700 dark:text-red-300 hover:text-red-950 dark:hover:text-white"
            title="طيّ الشريط (تبقى التنبيهات في الجرس)"
            aria-label="طيّ الشريط"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top Critical Items Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {visibleItems.map((item) => (
          <div
            key={`bnr_${item.id}`}
            className="p-3 rounded-lg bg-white dark:bg-slate-900/95 border border-red-200/90 dark:border-red-900/70 flex flex-col justify-between gap-2 text-xs"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300">
                  {item.kind === 'hearing' ? (
                    <Gavel className="w-3 h-3" />
                  ) : item.kind === 'deadline' ? (
                    <CalendarClock className="w-3 h-3" />
                  ) : (
                    <Clock className="w-3 h-3" />
                  )}
                  <span>{item.kindLabelAr}</span>
                </span>
                <span className="font-mono-num text-[11px] font-bold text-red-700 dark:text-red-400">
                  {item.date} · {item.time}
                </span>
              </div>

              <p className="font-bold text-slate-900 dark:text-slate-100 truncate" title={item.title}>
                {item.title}
              </p>

              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {item.court}
                {item.caseNumber ? ` · قضية ${item.caseNumber}` : ''}
              </p>

              <p className="text-[11px] font-semibold text-red-800 dark:text-red-300">
                {item.countdownLabel}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => snoozeAlert(item.id, 60)}
                  className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  تأجيل 1س
                </button>
                <button
                  type="button"
                  onClick={() => acknowledgeAlert(item.id)}
                  className="px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                >
                  اطلعت
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (item.caseId) onOpenCase(item.caseId);
                  else onOpenCalendar();
                }}
                className="font-bold text-slate-900 dark:text-amber-400 hover:underline"
              >
                {item.caseId ? 'فتح الملف ←' : 'المفكرة ←'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {hiddenCount > 0 && (
        <div className="flex items-center justify-between text-[11px] text-red-900 dark:text-red-200">
          <span>
            توجد <span className="font-mono-num font-bold">{hiddenCount}</span> تنبيهات حرجة إضافية
            خلال الـ 24 ساعة القادمة.
          </span>
          <button
            type="button"
            onClick={onOpenCalendar}
            className="font-semibold underline hover:no-underline"
          >
            استعراض جميع المواعيد في التقويم ←
          </button>
        </div>
      )}
    </section>
  );
};
