/**
 * NGS Project Hub — Live Firebase Configuration (ngs-project-hub)
 *
 * Replace "PASTE_FULL_API_KEY_HERE" with your full unclipped Web API Key from
 * Firebase Console → Project Settings → General → Your apps → SDK setup.
 *
 * While apiKey is still the placeholder (or when the user chooses Offline Mode),
 * the app runs seamlessly in Local Offline Mode (localStorage).
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyDoAmpfPjHR8zHw6BsNJYjbLW3sdKEjvH4',
  authDomain: 'ngs-project-hub.firebaseapp.com',
  projectId: 'ngs-project-hub',
  storageBucket: 'ngs-project-hub.firebasestorage.app',
  messagingSenderId: '530245605091',
  appId: '1:530245605091:web:03f7ea523a730c351f17d6'
};



export const FIREBASE_CONFIG = firebaseConfig;
export const FIREBASE_CDN_BASE = 'https://www.gstatic.com/firebasejs/10.14.1';

const OFFLINE_MODE_KEY = 'ngs_hub_force_offline_v1';

export function hasRealFirebaseKey() {
  return Boolean(
    firebaseConfig.apiKey &&
      !firebaseConfig.apiKey.includes('PASTE_FULL_API_KEY') &&
      !firebaseConfig.apiKey.startsWith('YOUR_') &&
      firebaseConfig.projectId
  );
}

export function isOfflineModeForced() {
  try {
    return localStorage.getItem(OFFLINE_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setOfflineModeForced(forced) {
  try {
    if (forced) localStorage.setItem(OFFLINE_MODE_KEY, 'true');
    else localStorage.removeItem(OFFLINE_MODE_KEY);
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function isUsingDemoMode() {
  return !hasRealFirebaseKey() || isOfflineModeForced();
}

export const IS_DEMO_MODE = !hasRealFirebaseKey();

// Re-export unified storage, draft auto-save & cloud backup helpers from js/db.js
export {
  DEFAULT_DEMO_USERS,
  SYSTEM_OWNER_EMAIL,
  buildFullBackupSnapshot,
  clearMemoryCache,
  clearFirestoreDiskCache,
  clearSessionData,
  createAuthUserWithSecondaryApp,
  dbAdapter,
  deduplicateUsersInDb,
  draftManager,
  exportFullBackupJson,
  generateId,
  hasSyncedAllWrites,
  migrateLocalDataToFirebase,
  parseBackupJson,
  planUserDeduplication,
  requireFullBackup,
  resetDemoStorage,
  restoreFullBackupJson,
} from './db.js';
