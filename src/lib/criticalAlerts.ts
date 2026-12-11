import type { Critical24hAlertItem } from './caseAnalytics.ts';

export type AlertSoundProfile =
  | 'judicial_chime'
  | 'urgent_pulse'
  | 'soft_bell'
  | 'gavel_strike'
  | 'urgent_siren';

export const ALERT_SOUND_LABELS_AR: Record<AlertSoundProfile, string> = {
  judicial_chime: 'نغمة قضائية متدرجة (موصى به)',
  urgent_pulse: 'تنبيه حرج مزدوج للحالات الطارئة',
  soft_bell: 'جرس هادئ ومختصر',
  gavel_strike: 'ضربات مطرقة القاضي (رنانة)',
  urgent_siren: 'إنذار طوارئ تصاعدي',
};

export type AlertVisualTheme = 'crimson' | 'amber' | 'emerald';

export const ALERT_VISUAL_THEMES_AR: Record<
  AlertVisualTheme,
  { label: string; borderRight: string; bannerBg: string; badge: string; accentColor: string; swatchDot: string }
> = {
  crimson: {
    label: 'أحمر استعجالي (قرمزي)',
    borderRight: 'border-r-red-600 dark:border-r-red-500',
    bannerBg: 'bg-red-50/95 dark:bg-red-950/45 border-red-200 dark:border-red-900/70',
    badge: 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300',
    accentColor: 'text-red-700 dark:text-red-400',
    swatchDot: 'bg-red-600',
  },
  amber: {
    label: 'عنبري قضائي تحذيري',
    borderRight: 'border-r-amber-600 dark:border-r-amber-500',
    bannerBg: 'bg-amber-50/95 dark:bg-amber-950/45 border-amber-200 dark:border-amber-900/70',
    badge: 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300',
    accentColor: 'text-amber-700 dark:text-amber-400',
    swatchDot: 'bg-amber-600',
  },
  emerald: {
    label: 'أخضر متزن ووقور',
    borderRight: 'border-r-emerald-600 dark:border-r-emerald-500',
    bannerBg: 'bg-emerald-50/95 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-900/70',
    badge: 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300',
    accentColor: 'text-emerald-700 dark:text-emerald-400',
    swatchDot: 'bg-emerald-600',
  },
};

export interface CriticalAlertPreferences {
  visualEnabled: boolean;
  showTopBanner: boolean;
  visualTheme: AlertVisualTheme;
  pulseAnimation: boolean;
  onlyCourtHearings: boolean;
  audioEnabled: boolean;
  soundProfile: AlertSoundProfile;
  volume: number; // 0.1 to 1.0
  repeatIntervalMinutes: 0 | 15 | 30 | 60 | 120;
  nightSilenceMode: boolean;
  desktopNotificationsEnabled: boolean;
}

export const DEFAULT_CRITICAL_ALERT_PREFS: CriticalAlertPreferences = {
  visualEnabled: true,
  showTopBanner: true,
  visualTheme: 'crimson',
  pulseAnimation: true,
  onlyCourtHearings: false,
  audioEnabled: true,
  soundProfile: 'judicial_chime',
  volume: 0.7,
  repeatIntervalMinutes: 60,
  nightSilenceMode: true,
  desktopNotificationsEnabled: true,
};

const PREFS_STORAGE_KEY = 'yla_critical_24h_alert_prefs_v1';
const SNOOZE_STORAGE_KEY = 'yla_critical_24h_snoozed_v1';
const ACK_STORAGE_KEY = 'yla_critical_24h_ack_v1';

export type SnoozedAlertsMap = Record<string, number>;
export type AcknowledgedAlertsMap = Record<string, number>;

export function loadCriticalAlertPreferences(): CriticalAlertPreferences {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_CRITICAL_ALERT_PREFS;
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_CRITICAL_ALERT_PREFS;
    const parsed = JSON.parse(raw) as Partial<CriticalAlertPreferences>;
    const soundProfile: AlertSoundProfile =
      parsed.soundProfile === 'urgent_pulse' ||
      parsed.soundProfile === 'soft_bell' ||
      parsed.soundProfile === 'judicial_chime' ||
      parsed.soundProfile === 'gavel_strike' ||
      parsed.soundProfile === 'urgent_siren'
        ? parsed.soundProfile
        : 'judicial_chime';
    const visualTheme: AlertVisualTheme =
      parsed.visualTheme === 'amber' || parsed.visualTheme === 'emerald'
        ? parsed.visualTheme
        : 'crimson';
    const repeatIntervalMinutes =
      parsed.repeatIntervalMinutes === 0 ||
      parsed.repeatIntervalMinutes === 15 ||
      parsed.repeatIntervalMinutes === 30 ||
      parsed.repeatIntervalMinutes === 60 ||
      parsed.repeatIntervalMinutes === 120
        ? parsed.repeatIntervalMinutes
        : 60;
    const volume =
      typeof parsed.volume === 'number' && !Number.isNaN(parsed.volume)
        ? Math.min(1, Math.max(0.1, parsed.volume))
        : 0.7;
    return {
      visualEnabled: parsed.visualEnabled !== false,
      showTopBanner: parsed.showTopBanner !== false,
      visualTheme,
      pulseAnimation: parsed.pulseAnimation !== false,
      onlyCourtHearings: Boolean(parsed.onlyCourtHearings),
      audioEnabled: parsed.audioEnabled !== false,
      soundProfile,
      volume,
      repeatIntervalMinutes,
      nightSilenceMode: parsed.nightSilenceMode !== false,
      desktopNotificationsEnabled: parsed.desktopNotificationsEnabled !== false,
    };
  } catch {
    return DEFAULT_CRITICAL_ALERT_PREFS;
  }
}

export function saveCriticalAlertPreferences(prefs: CriticalAlertPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function loadTimestampMap(kind: 'snooze' | 'ack', nowMs = Date.now()): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const key = kind === 'snooze' ? SNOOZE_STORAGE_KEY : ACK_STORAGE_KEY;
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    const maxAckAgeMs = 72 * 3600_000;
    for (const [id, val] of Object.entries(parsed)) {
      if (typeof val !== 'number' || Number.isNaN(val)) continue;
      if (kind === 'snooze' && val > nowMs) {
        clean[id] = val;
      } else if (kind === 'ack' && nowMs - val < maxAckAgeMs) {
        clean[id] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveTimestampMap(kind: 'snooze' | 'ack', map: Record<string, number>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const key = kind === 'snooze' ? SNOOZE_STORAGE_KEY : ACK_STORAGE_KEY;
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function filterActiveCriticalAlerts(params: {
  alerts: Critical24hAlertItem[];
  snoozedMap: SnoozedAlertsMap;
  acknowledgedMap: AcknowledgedAlertsMap;
  nowMs?: number;
}): {
  active: Critical24hAlertItem[];
  snoozed: Critical24hAlertItem[];
  acknowledged: Critical24hAlertItem[];
} {
  const { alerts, snoozedMap, acknowledgedMap, nowMs = Date.now() } = params;
  const active: Critical24hAlertItem[] = [];
  const snoozed: Critical24hAlertItem[] = [];
  const acknowledged: Critical24hAlertItem[] = [];

  for (const item of alerts) {
    if (acknowledgedMap[item.id]) {
      acknowledged.push(item);
      continue;
    }
    const snoozeUntil = snoozedMap[item.id];
    if (typeof snoozeUntil === 'number' && snoozeUntil > nowMs) {
      snoozed.push(item);
      continue;
    }
    active.push(item);
  }

  return { active, snoozed, acknowledged };
}

export function getAlertsDueForNotification(params: {
  activeAlerts: Critical24hAlertItem[];
  lastNotifiedMap: Record<string, number>;
  repeatIntervalMinutes: 0 | 15 | 30 | 60 | 120;
  nowMs?: number;
}): Critical24hAlertItem[] {
  const { activeAlerts, lastNotifiedMap, repeatIntervalMinutes, nowMs = Date.now() } = params;
  const cooldownMs = repeatIntervalMinutes > 0 ? repeatIntervalMinutes * 60_000 : Number.POSITIVE_INFINITY;

  return activeAlerts.filter((item) => {
    const prevTs = lastNotifiedMap[item.id];
    if (typeof prevTs !== 'number') return true;
    if (!Number.isFinite(cooldownMs)) return false;
    return nowMs - prevTs >= cooldownMs;
  });
}

interface ToneStep {
  freq: number;
  startSec: number;
  durationSec: number;
  type: OscillatorType;
  gainScale: number;
}

const SOUND_PATTERNS: Record<AlertSoundProfile, ToneStep[]> = {
  judicial_chime: [
    { freq: 523.25, startSec: 0, durationSec: 0.16, type: 'triangle', gainScale: 0.85 },
    { freq: 659.25, startSec: 0.15, durationSec: 0.16, type: 'triangle', gainScale: 0.9 },
    { freq: 783.99, startSec: 0.3, durationSec: 0.22, type: 'sine', gainScale: 1.0 },
    { freq: 1046.5, startSec: 0.48, durationSec: 0.32, type: 'sine', gainScale: 0.9 },
  ],
  urgent_pulse: [
    { freq: 880, startSec: 0, durationSec: 0.14, type: 'triangle', gainScale: 1.0 },
    { freq: 660, startSec: 0.15, durationSec: 0.14, type: 'triangle', gainScale: 0.9 },
    { freq: 880, startSec: 0.36, durationSec: 0.14, type: 'triangle', gainScale: 1.0 },
    { freq: 1046.5, startSec: 0.52, durationSec: 0.26, type: 'sine', gainScale: 1.0 },
  ],
  soft_bell: [
    { freq: 587.33, startSec: 0, durationSec: 0.22, type: 'sine', gainScale: 0.8 },
    { freq: 880, startSec: 0.2, durationSec: 0.34, type: 'sine', gainScale: 0.85 },
  ],
  gavel_strike: [
    { freq: 220, startSec: 0, durationSec: 0.14, type: 'triangle', gainScale: 1.0 },
    { freq: 110, startSec: 0.02, durationSec: 0.22, type: 'sine', gainScale: 0.8 },
    { freq: 240, startSec: 0.22, durationSec: 0.16, type: 'triangle', gainScale: 1.1 },
    { freq: 120, startSec: 0.24, durationSec: 0.28, type: 'sine', gainScale: 0.9 },
  ],
  urgent_siren: [
    { freq: 740, startSec: 0, durationSec: 0.14, type: 'sawtooth', gainScale: 0.75 },
    { freq: 980, startSec: 0.15, durationSec: 0.16, type: 'sawtooth', gainScale: 0.9 },
    { freq: 740, startSec: 0.32, durationSec: 0.14, type: 'sawtooth', gainScale: 0.8 },
    { freq: 1100, startSec: 0.47, durationSec: 0.25, type: 'triangle', gainScale: 1.0 },
  ],
};

export async function playCriticalAlertSound(
  profile: AlertSoundProfile = 'judicial_chime',
  volume = 0.7
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      void ctx.close().catch(() => {});
      return false;
    }

    const baseGain = Math.min(0.22, Math.max(0.02, volume * 0.2));
    const steps = SOUND_PATTERNS[profile] || SOUND_PATTERNS.judicial_chime;
    const now = ctx.currentTime + 0.02;

    let maxEnd = 0;
    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freq, now + step.startSec);

      const peak = baseGain * step.gainScale;
      const t0 = now + step.startSec;
      const tEnd = t0 + step.durationSec;
      maxEnd = Math.max(maxEnd, step.startSec + step.durationSec);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(tEnd + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, Math.ceil((maxEnd + 0.35) * 1000));

    return true;
  } catch {
    return false;
  }
}
