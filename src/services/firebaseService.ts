import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  Firestore,
  doc,
  setDoc,
  getDoc,
  collection,
  getDocs,
  deleteDoc,
  setLogLevel,
} from 'firebase/firestore';
import { ApiProviderAccount, ProcessingHistoryEntry, StudioProjectRecord } from '../types/studio';
import { StudioPreferences, sanitizeProviderMetadata } from './preferences';

// Operator-supplied Firebase configuration (audio-visualizer-studio)
const firebaseConfig = {
  apiKey: 'AIzaSyALu7bSIw4S4jEUaRx14GGKztfTI9bHvVk',
  authDomain: 'audio-visualizer-studio.firebaseapp.com',
  projectId: 'audio-visualizer-studio',
  storageBucket: 'audio-visualizer-studio.firebasestorage.app',
  messagingSenderId: '342334535095',
  appId: '1:342334535095:web:7a6afc2952b56cdc5c2432',
  measurementId: 'G-SHDD0YJPZJ',
};

export type FirebaseConnectionState = 'connected' | 'local_fallback' | 'checking';

export interface FirebaseStatusInfo {
  projectId: string;
  authDomain: string;
  state: FirebaseConnectionState;
  lastCheckedAt: string | null;
  detailMessage: string;
}

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let firestoreReachable: boolean | null = null;
let reachabilityCheckPromise: Promise<boolean> | null = null;

export function getFirebaseClient(): { app: FirebaseApp | null; db: Firestore | null } {
  try {
    if (!appInstance) {
      appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    }
    if (!dbInstance && appInstance) {
      setLogLevel('silent');
      dbInstance = getFirestore(appInstance);
    }
    return { app: appInstance, db: dbInstance };
  } catch {
    return { app: null, db: null };
  }
}

async function ensureFirestoreReachable(): Promise<boolean> {
  if (firestoreReachable !== null) return firestoreReachable;
  if (reachabilityCheckPromise) return reachabilityCheckPromise;

  reachabilityCheckPromise = (async () => {
    const { db } = getFirebaseClient();
    if (!db) {
      firestoreReachable = false;
      return false;
    }
    try {
      await getDoc(doc(db, 'photo_studio_settings', 'workspace_prefs'));
      firestoreReachable = true;
      return true;
    } catch {
      firestoreReachable = false;
      return false;
    } finally {
      reachabilityCheckPromise = null;
    }
  })();

  return reachabilityCheckPromise;
}

export function getFirebaseProjectMetadata() {
  return {
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    storageBucket: firebaseConfig.storageBucket,
  };
}

export async function testFirebaseConnectivity(): Promise<FirebaseStatusInfo> {
  const meta = getFirebaseProjectMetadata();
  const { db } = getFirebaseClient();
  if (!db) {
    firestoreReachable = false;
    return {
      projectId: meta.projectId,
      authDomain: meta.authDomain,
      state: 'local_fallback',
      lastCheckedAt: new Date().toISOString(),
      detailMessage: 'Firestore SDK failed to initialize; operating in Local-First mode.',
    };
  }
  try {
    const ref = doc(db, 'photo_studio_settings', 'workspace_prefs');
    await getDoc(ref);
    firestoreReachable = true;
    return {
      projectId: meta.projectId,
      authDomain: meta.authDomain,
      state: 'connected',
      lastCheckedAt: new Date().toISOString(),
      detailMessage: 'Firestore reachable. Non-sensitive settings and metadata sync enabled (images & API keys stay local).',
    };
  } catch (err: unknown) {
    firestoreReachable = false;
    const msg = err instanceof Error ? err.message : 'Unavailable';
    return {
      projectId: meta.projectId,
      authDomain: meta.authDomain,
      state: 'local_fallback',
      lastCheckedAt: new Date().toISOString(),
      detailMessage: `Firestore unavailable (${msg}). Operating seamlessly in Local-First mode via IndexedDB & LocalStorage.`,
    };
  }
}

export async function syncPreferencesToFirestore(prefs: StudioPreferences): Promise<boolean> {
  if (!(await ensureFirestoreReachable())) return false;
  const { db } = getFirebaseClient();
  if (!db) return false;
  try {
    await setDoc(
      doc(db, 'photo_studio_settings', 'workspace_prefs'),
      { ...prefs, updatedAt: Date.now() },
      { merge: true }
    );
    firestoreReachable = true;
    return true;
  } catch {
    firestoreReachable = false;
    return false;
  }
}

/**
 * Syncs ONLY sanitized non-sensitive provider metadata (NEVER apiKey) to Firestore.
 */
export async function syncProviderMetadataToFirestore(accounts: ApiProviderAccount[]): Promise<boolean> {
  if (!(await ensureFirestoreReachable())) return false;
  const { db } = getFirebaseClient();
  if (!db) return false;
  try {
    const sanitized = accounts.map(sanitizeProviderMetadata);
    await setDoc(
      doc(db, 'photo_studio_settings', 'provider_metadata'),
      { accounts: sanitized, updatedAt: Date.now() },
      { merge: true }
    );
    firestoreReachable = true;
    return true;
  } catch {
    firestoreReachable = false;
    return false;
  }
}

export async function syncProjectMetadataToFirestore(project: StudioProjectRecord): Promise<boolean> {
  if (!(await ensureFirestoreReachable())) return false;
  const { db } = getFirebaseClient();
  if (!db) return false;
  try {
    // Strip heavy thumbnail DataURL if large; keep layout/metadata
    const { thumbnailDataUrl, ...meta } = project;
    void thumbnailDataUrl;
    await setDoc(doc(db, 'photo_studio_projects', project.id), meta, { merge: true });
    firestoreReachable = true;
    return true;
  } catch {
    firestoreReachable = false;
    return false;
  }
}

export async function deleteProjectMetadataFromFirestore(projectId: string): Promise<void> {
  if (!(await ensureFirestoreReachable())) return;
  const { db } = getFirebaseClient();
  if (!db) return;
  try {
    await deleteDoc(doc(db, 'photo_studio_projects', projectId));
    firestoreReachable = true;
  } catch {
    firestoreReachable = false;
  }
}

export async function syncHistoryEntryToFirestore(entry: ProcessingHistoryEntry): Promise<boolean> {
  if (!(await ensureFirestoreReachable())) return false;
  const { db } = getFirebaseClient();
  if (!db) return false;
  try {
    await setDoc(doc(db, 'photo_studio_history', entry.id), entry, { merge: true });
    firestoreReachable = true;
    return true;
  } catch {
    firestoreReachable = false;
    return false;
  }
}

export async function fetchFirestoreProjectsMetadata(): Promise<StudioProjectRecord[]> {
  if (!(await ensureFirestoreReachable())) return [];
  const { db } = getFirebaseClient();
  if (!db) return [];
  try {
    const snap = await getDocs(collection(db, 'photo_studio_projects'));
    firestoreReachable = true;
    return snap.docs.map((d) => d.data() as StudioProjectRecord);
  } catch {
    firestoreReachable = false;
    return [];
  }
}
