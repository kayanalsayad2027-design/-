import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import {
  isFirebaseConfigComplete,
  resolveFirebaseClientConfig,
  resolveFirestoreDatabaseId,
} from '../config/firebaseConfig.ts';

export const firebaseClientConfig = resolveFirebaseClientConfig();

const app = initializeApp(firebaseClientConfig);

export const activeFirestoreDatabaseId = resolveFirestoreDatabaseId(firebaseClientConfig);

export const db = activeFirestoreDatabaseId
  ? getFirestore(app, activeFirestoreDatabaseId)
  : getFirestore(app);

let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: [
      browserLocalPersistence,
      browserSessionPersistence,
      inMemoryPersistence,
    ],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  authInstance = getAuth(app);
}

export const auth = authInstance;

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
] as const;

export const googleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_CALENDAR_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory caching for OAuth access token (never localStorage/sessionStorage)
let cachedCalendarAccessToken: string | null = null;
let calendarConnectPromise: Promise<string> | null = null;

export function getGoogleCalendarAccessToken(): string | null {
  return cachedCalendarAccessToken;
}

export function setGoogleCalendarAccessToken(token: string | null): void {
  cachedCalendarAccessToken = token;
}

export async function connectGoogleCalendar(): Promise<string> {
  if (calendarConnectPromise) {
    return calendarConnectPromise;
  }
  calendarConnectPromise = (async () => {
    const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('لم يتم الحصول على إذن الوصول إلى تقويم Google من نافذة المصادقة.');
    }
    cachedCalendarAccessToken = credential.accessToken;
    return credential.accessToken;
  })();
  try {
    return await calendarConnectPromise;
  } finally {
    calendarConnectPromise = null;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (!isFirebaseConfigComplete(firebaseClientConfig)) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
      return false;
    }
    // Permission denied on test/connection proves server connectivity is live
    return true;
  }
}

void testFirestoreConnection();
