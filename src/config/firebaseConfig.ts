import defaultFileConfig from '../../firebase-applet-config.json';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
  firestoreDatabaseId?: string;
}

export const DEFAULT_FIRESTORE_DATABASE_ID = '(default)';
const LEGACY_AISTUDIO_PROJECT_ID = 'gen-lang-client-0247339422';
const LEGACY_AISTUDIO_DATABASE_ID = 'ai-studio-f725eb83-ffae-4401-a066-0670813c594c';

type EnvRecord = Record<string, string | undefined>;

function cleanEnvValue(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function getRuntimeViteEnv(): EnvRecord {
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return import.meta.env as unknown as EnvRecord;
  }
  return {};
}

/**
 * Resolves the active Firebase Web SDK configuration from replaceable JSON
 * (`firebase-applet-config.json`) with optional `VITE_FIREBASE_*` overrides.
 * Only public Firebase Web App identifiers belong here—never server secrets.
 */
export function resolveFirebaseClientConfig(options?: {
  env?: EnvRecord;
  fileConfig?: Partial<FirebaseClientConfig>;
}): FirebaseClientConfig {
  const env = options?.env ?? getRuntimeViteEnv();
  const base: Partial<FirebaseClientConfig> =
    options?.fileConfig ?? (defaultFileConfig as Partial<FirebaseClientConfig>);

  return {
    apiKey: cleanEnvValue(env.VITE_FIREBASE_API_KEY) ?? base.apiKey ?? '',
    authDomain: cleanEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN) ?? base.authDomain ?? '',
    projectId: cleanEnvValue(env.VITE_FIREBASE_PROJECT_ID) ?? base.projectId ?? '',
    storageBucket: cleanEnvValue(env.VITE_FIREBASE_STORAGE_BUCKET) ?? base.storageBucket ?? '',
    messagingSenderId:
      cleanEnvValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID) ?? base.messagingSenderId ?? '',
    appId: cleanEnvValue(env.VITE_FIREBASE_APP_ID) ?? base.appId ?? '',
    measurementId: cleanEnvValue(env.VITE_FIREBASE_MEASUREMENT_ID) ?? base.measurementId ?? '',
    oAuthClientId: base.oAuthClientId ?? '',
    recaptchaSiteKey: base.recaptchaSiteKey ?? '',
    firestoreDatabaseId:
      cleanEnvValue(env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) ?? base.firestoreDatabaseId ?? '',
  };
}

/**
 * Determines which Firestore database ID to connect to:
 * - Returns `undefined` when targeting Firebase's standard `(default)` database
 *   (used automatically for personal Firebase Spark projects or when set to "(default)").
 * - Returns a named database ID only when explicitly configured (or for the legacy
 *   pre-provisioned AI Studio database if no override is specified).
 */
export function resolveFirestoreDatabaseId(
  config: Pick<FirebaseClientConfig, 'projectId' | 'firestoreDatabaseId'>,
  envDatabaseId?: string
): string | undefined {
  const candidate = cleanEnvValue(envDatabaseId) ?? cleanEnvValue(config.firestoreDatabaseId);

  if (candidate) {
    return candidate === DEFAULT_FIRESTORE_DATABASE_ID ? undefined : candidate;
  }

  if (config.projectId === LEGACY_AISTUDIO_PROJECT_ID) {
    return LEGACY_AISTUDIO_DATABASE_ID;
  }

  return undefined;
}

export function isFirebaseConfigComplete(config: FirebaseClientConfig): boolean {
  return Boolean(
    config.apiKey &&
      config.authDomain &&
      config.projectId &&
      config.appId &&
      !config.projectId.startsWith('<')
  );
}
