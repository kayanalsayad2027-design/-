import type { PublicClientPortalPayload } from '../types/legal.ts';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('تنسيق التشفير غير صالح');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

export function generatePortalTokenId(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `cp_${toHex(bytes)}`;
}

export function generateRandomPin(digits = 6): string {
  const bytes = new Uint8Array(digits);
  crypto.getRandomValues(bytes);
  let pin = '';
  for (let i = 0; i < digits; i += 1) {
    pin += String(bytes[i] % 10);
  }
  return pin;
}

async function deriveAesGcmKey(
  pinCode: string,
  tokenId: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const secretMaterial = `${pinCode.trim()}::${tokenId.trim()}`;
  const encoded = new TextEncoder().encode(secretMaterial);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoded,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 60000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPortalPayload(
  payload: PublicClientPortalPayload,
  pinCode: string,
  tokenId: string
): Promise<{
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
}> {
  const cleanPin = pinCode.trim();
  if (cleanPin.length < 4) {
    throw new Error('يجب أن يتكون رمز الدخول من 4 أرقام أو رموز على الأقل.');
  }

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesGcmKey(cleanPin, tokenId, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    encryptedPayload: toBase64(new Uint8Array(ciphertext)),
    saltHex: toHex(salt),
    ivHex: toHex(iv),
  };
}

export async function decryptPortalPayload(params: {
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
  pinCode: string;
  tokenId: string;
}): Promise<PublicClientPortalPayload> {
  const cleanPin = params.pinCode.trim();
  if (!cleanPin) {
    throw new Error('يرجى إدخال رمز الدخول (PIN).');
  }

  const salt = fromHex(params.saltHex);
  const iv = fromHex(params.ivHex);
  const ciphertext = fromBase64(params.encryptedPayload);

  const key = await deriveAesGcmKey(cleanPin, params.tokenId, salt);

  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as PublicClientPortalPayload;
  } catch {
    throw new Error('رمز الدخول غير صحيح أو تعذر فك تشفير بيانات البوابة.');
  }
}
