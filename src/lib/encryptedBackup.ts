export interface FirmBackupPayload {
  version: number;
  exportedAt: string;
  firmId: string;
  firmName: string;
  summary: {
    clientsCount: number;
    casesCount: number;
    draftsCount: number;
    appointmentsCount: number;
    customLawsCount: number;
    customClausesCount: number;
    agentTrainingsCount: number;
    powersOfAttorneyCount?: number;
    feeAgreementsCount?: number;
    feePaymentsCount?: number;
  };
  data: {
    clients: unknown[];
    cases: unknown[];
    drafts: unknown[];
    appointments: unknown[];
    customLaws: unknown[];
    customClauses: unknown[];
    agentTrainings: unknown[];
    powersOfAttorney?: unknown[];
    feeAgreements?: unknown[];
    feePayments?: unknown[];
  };
}

function getWebCrypto(): Crypto {
  const cryptoObj = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('متصفحك لا يدعم واجهة التشفير الآمنة Web Crypto API.');
  }
  return cryptoObj;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('ملف النسخة الاحتياطية فارغ أو غير صالح.');
  }
  const binStr = atob(cleaned);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

export async function encryptFirmDatabase(payload: FirmBackupPayload, password: string): Promise<string> {
  if (!password || password.trim().length < 4) {
    throw new Error('يرجى إدخال كلمة مرور أو رمز PIN من 4 خانات على الأقل لتشفير النسخة الاحتياطية.');
  }
  const cryptoObj = getWebCrypto();
  const enc = new TextEncoder();
  const salt = cryptoObj.getRandomValues(new Uint8Array(16));
  const iv = cryptoObj.getRandomValues(new Uint8Array(12));

  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    enc.encode(password.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const key = await cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const encrypted = await cryptoObj.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(JSON.stringify(payload))
  );

  const combined = new Uint8Array(salt.length + iv.length + encrypted.byteLength);
  combined.set(salt, 0);
  combined.set(iv, salt.length);
  combined.set(new Uint8Array(encrypted), salt.length + iv.length);

  return bytesToBase64(combined);
}

export async function decryptFirmDatabase(base64Cipher: string, password: string): Promise<FirmBackupPayload> {
  if (!password || !password.trim()) {
    throw new Error('يرجى إدخال كلمة المرور لفك تشفير النسخة الاحتياطية.');
  }
  const cryptoObj = getWebCrypto();
  const bytes = base64ToBytes(base64Cipher);
  if (bytes.length < 29) {
    throw new Error('ملف النسخة الاحتياطية غير مكتمل أو تالف.');
  }

  const salt = bytes.slice(0, 16);
  const iv = bytes.slice(16, 28);
  const encrypted = bytes.slice(28);

  const enc = new TextEncoder();
  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    enc.encode(password.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const key = await cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  let decrypted: ArrayBuffer;
  try {
    decrypted = await cryptoObj.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      encrypted
    );
  } catch {
    throw new Error('كلمة المرور غير صحيحة أو أن الملف تالف ولا يمكن فك تشفيره.');
  }

  const dec = new TextDecoder();
  const parsed = JSON.parse(dec.decode(decrypted)) as FirmBackupPayload;
  if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error('بنية ملف النسخة الاحتياطية غير متوافقة مع قاعدة بيانات المكتب.');
  }
  return parsed;
}
