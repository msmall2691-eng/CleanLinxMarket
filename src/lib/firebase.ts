import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Local testing only: `VITE_USE_FIREBASE_EMULATORS=true npm run dev` (with the server's
// FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST set too) points the
// app at the Firebase emulators (auth on 9099, Firestore on 8080) so the whole
// sign-up flow can be tried with made-up accounts and no live data.
if (import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.acls',
  'https://www.googleapis.com/auth/calendar.acls.readonly',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/calendar.calendars.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.events.owned.readonly',
  'https://www.googleapis.com/auth/calendar.events.public.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.settings.readonly',
] as const;

export const calendarGoogleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_CALENDAR_SCOPES) {
  calendarGoogleProvider.addScope(scope);
}
calendarGoogleProvider.setCustomParameters({
  include_granted_scopes: 'true',
  prompt: 'consent select_account',
});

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
  code: string;
  operationType: OperationType;
  path: string | null;
  signedIn: boolean;
}

function friendlyFirestoreMessage(code: string, operationType: OperationType): string {
  if (code === 'permission-denied') {
    return operationType === OperationType.GET || operationType === OperationType.LIST
      ? "We couldn't load this. Please refresh the page and try again."
      : "We couldn't save that. Please check the details and try again.";
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return "We couldn't reach Linx. Check your connection and try again.";
  }
  if (code === 'resource-exhausted') {
    return 'Linx is busy right now. Please try again in a few minutes.';
  }
  if (code === 'unauthenticated') {
    return 'Your session ended. Please sign in again.';
  }
  return 'Something went wrong. Please try again.';
}

/**
 * Logs a Firestore failure for debugging and throws an Error whose message is
 * safe to show on screen. The message never includes ids, emails or raw
 * database errors.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    code,
    operationType,
    path,
    signedIn: Boolean(auth.currentUser),
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(friendlyFirestoreMessage(code, operationType));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
