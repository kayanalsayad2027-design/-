export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  status?: string;
  start: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
  end: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
}

export interface GoogleCalendarEventPayload {
  summary: string;
  description?: string;
  location?: string;
  date: string; // YYYY-MM-DD
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  reminderMinutes?: number;
}

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const YEMEN_TZ = 'Asia/Aden';

export function buildGoogleCalendarEventBody(payload: GoogleCalendarEventPayload): Record<string, unknown> {
  const hasTime = Boolean(payload.startTime && /^\d{2}:\d{2}$/.test(payload.startTime));
  let start: Record<string, string>;
  let end: Record<string, string>;

  if (hasTime && payload.startTime) {
    const startDt = `${payload.date}T${payload.startTime}:00+03:00`;
    let computedEndTime = payload.endTime;
    if (!computedEndTime || !/^\d{2}:\d{2}$/.test(computedEndTime)) {
      const [hh, mm] = payload.startTime.split(':').map(Number);
      const endHour = Math.min(23, hh + 1);
      computedEndTime = `${String(endHour).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    const endDt = `${payload.date}T${computedEndTime}:00+03:00`;
    start = { dateTime: startDt, timeZone: YEMEN_TZ };
    end = { dateTime: endDt, timeZone: YEMEN_TZ };
  } else {
    const nextDay = new Date(`${payload.date}T00:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    start = { date: payload.date };
    end = { date: nextDay.toISOString().slice(0, 10) };
  }

  const body: Record<string, unknown> = {
    summary: payload.summary,
    description: payload.description || '',
    location: payload.location || '',
    start,
    end,
  };

  if (typeof payload.reminderMinutes === 'number' && payload.reminderMinutes > 0) {
    body.reminders = {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: payload.reminderMinutes }],
    };
  }

  return body;
}

async function handleCalendarResponse(res: Response): Promise<unknown> {
  if (res.status === 401 || res.status === 403) {
    throw new Error('GOOGLE_CALENDAR_AUTH_EXPIRED');
  }
  if (res.status === 204) {
    return null;
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `فشل الاتصال بتقويم Google (${res.status})`);
  }
  return data;
}

export async function listGoogleCalendarEvents(
  accessToken: string,
  timeMinIso: string,
  timeMaxIso: string
): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: timeMinIso,
    timeMax: timeMaxIso,
    maxResults: '100',
  });
  const res = await fetch(`${CALENDAR_API_BASE}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await handleCalendarResponse(res)) as { items?: GoogleCalendarEvent[] };
  return Array.isArray(data?.items) ? data.items : [];
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  payload: GoogleCalendarEventPayload
): Promise<GoogleCalendarEvent> {
  const body = buildGoogleCalendarEventBody(payload);
  const res = await fetch(CALENDAR_API_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return (await handleCalendarResponse(res)) as GoogleCalendarEvent;
}

export async function updateGoogleCalendarEvent(
  accessToken: string,
  eventId: string,
  payload: GoogleCalendarEventPayload
): Promise<GoogleCalendarEvent> {
  const body = buildGoogleCalendarEventBody(payload);
  const res = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return (await handleCalendarResponse(res)) as GoogleCalendarEvent;
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  eventId: string
): Promise<void> {
  const res = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  await handleCalendarResponse(res);
}

export function extractGoogleEventDate(ev: GoogleCalendarEvent): string {
  if (ev.start.date) return ev.start.date;
  if (ev.start.dateTime) return ev.start.dateTime.slice(0, 10);
  return '';
}

export function extractGoogleEventTime(ev: GoogleCalendarEvent): string {
  if (ev.start.dateTime && ev.start.dateTime.length >= 16) {
    return ev.start.dateTime.slice(11, 16);
  }
  return '';
}
