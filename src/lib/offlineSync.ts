import type { OfflineDraftMutation } from '../types/legal.ts';

const STORAGE_PREFIX = 'yla_enc_drafts_v1_';

async function deriveAesKey(uid: string, firmId: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${uid}:${firmId}:yemeni-legal-assistant-offline-v1`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`yla-salt-${firmId}`),
      iterations: 60_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function saveEncryptedOfflineMutations(
  uid: string,
  firmId: string,
  items: OfflineDraftMutation[]
): Promise<void> {
  const storageKey = `${STORAGE_PREFIX}${uid}_${firmId}`;
  if (items.length === 0) {
    localStorage.removeItem(storageKey);
    return;
  }
  const aesKey = await deriveAesKey(uid, firmId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(items));
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
  const envelope = {
    v: 1,
    iv: toBase64(iv),
    ct: toBase64(new Uint8Array(cipherBuffer)),
  };
  localStorage.setItem(storageKey, JSON.stringify(envelope));
}

export async function loadEncryptedOfflineMutations(
  uid: string,
  firmId: string
): Promise<OfflineDraftMutation[]> {
  const storageKey = `${STORAGE_PREFIX}${uid}_${firmId}`;
  const raw = localStorage.getItem(storageKey);
  if (!raw) return [];
  try {
    const envelope = JSON.parse(raw) as { v: number; iv: string; ct: string };
    const aesKey = await deriveAesKey(uid, firmId);
    const iv = fromBase64(envelope.iv);
    const ct = fromBase64(envelope.ct);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv) },
      aesKey,
      new Uint8Array(ct)
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuffer));
    return Array.isArray(parsed) ? (parsed as OfflineDraftMutation[]) : [];
  } catch {
    return [];
  }
}

export function clearEncryptedOfflineMutations(uid: string, firmId: string): void {
  localStorage.removeItem(`${STORAGE_PREFIX}${uid}_${firmId}`);
}
