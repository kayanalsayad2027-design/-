export type BackendAvailability = 'unknown' | 'express_online' | 'spark_static';

let cachedAvailability: BackendAvailability = 'unknown';
let lastCheckTimestamp = 0;
const HEALTH_CACHE_TTL_MS = 30_000;

export function isJsonResponse(resp: Response): boolean {
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json');
}

export function isStaticSpaFallbackResponse(resp: Response): boolean {
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) return true;
  if (resp.status === 404 || resp.status === 405 || resp.status === 502 || resp.status === 503) {
    return true;
  }
  return false;
}

export function getCachedBackendAvailability(): BackendAvailability {
  return cachedAvailability;
}

export function resetBackendAvailabilityCache(): void {
  cachedAvailability = 'unknown';
  lastCheckTimestamp = 0;
}

/**
 * Probes `/api/health` and verifies the response is genuine JSON (`{ status: 'ok' }`),
 * distinguishing an active Express backend from Firebase Spark static SPA rewrites
 * (where `/api/health` returns `index.html` with status 200).
 */
export async function probeExpressBackend(force = false): Promise<{
  available: boolean;
  mode: 'express_online' | 'spark_static';
  latencyMs: number;
  service?: string;
}> {
  const now = Date.now();
  if (!force && cachedAvailability !== 'unknown' && now - lastCheckTimestamp < HEALTH_CACHE_TTL_MS) {
    return {
      available: cachedAvailability === 'express_online',
      mode: cachedAvailability,
      latencyMs: 0,
    };
  }

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const resp = await fetch('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    );

    if (!resp.ok || !isJsonResponse(resp)) {
      cachedAvailability = 'spark_static';
      lastCheckTimestamp = now;
      return { available: false, mode: 'spark_static', latencyMs };
    }

    const data = (await resp.json().catch(() => null)) as { status?: string; service?: string } | null;
    if (data && data.status === 'ok') {
      cachedAvailability = 'express_online';
      lastCheckTimestamp = now;
      return {
        available: true,
        mode: 'express_online',
        latencyMs,
        service: data.service,
      };
    }

    cachedAvailability = 'spark_static';
    lastCheckTimestamp = now;
    return { available: false, mode: 'spark_static', latencyMs };
  } catch {
    const latencyMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    );
    cachedAvailability = 'spark_static';
    lastCheckTimestamp = now;
    return { available: false, mode: 'spark_static', latencyMs };
  }
}

export class SparkStaticBackendUnavailableError extends Error {
  constructor(message?: string) {
    super(
      message ||
        'التطبيق يعمل حالياً بوضع Firebase Spark المجاني المستقل (بدون خادم خلفي للذكاء الاصطناعي). تعمل إدارة القضايا والموكلين والبحث التشريعي وتصدير Word/Excel/PDF بالكامل محلياً وسحابياً عبر Firestore.'
    );
    this.name = 'SparkStaticBackendUnavailableError';
  }
}

export async function postApiJson<TResponse>(
  endpoint: string,
  body: unknown,
  token?: string | null,
  fallbackErrorMsg = 'تعذر تنفيذ الطلب عبر الخادم.'
): Promise<TResponse> {
  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    cachedAvailability = 'spark_static';
    lastCheckTimestamp = Date.now();
    throw new SparkStaticBackendUnavailableError();
  }

  if (isStaticSpaFallbackResponse(resp)) {
    cachedAvailability = 'spark_static';
    lastCheckTimestamp = Date.now();
    throw new SparkStaticBackendUnavailableError();
  }

  if (!isJsonResponse(resp)) {
    throw new SparkStaticBackendUnavailableError();
  }

  const data = (await resp.json().catch(() => ({}))) as TResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || fallbackErrorMsg);
  }

  cachedAvailability = 'express_online';
  lastCheckTimestamp = Date.now();
  return data;
}
