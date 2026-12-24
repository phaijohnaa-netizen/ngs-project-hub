/**
 * NGS Project Hub — Firebase Authentication, 4-Role RBAC, Project Titles
 * & Secondary-App Account Provisioning
 *
 * System Access Roles:
 *  - system_admin (អ្នកគ្រប់គ្រងប្រព័ន្ធ): Full system owner across all campuses, user/role provisioning,
 *      destructive data cleanup/reset, cloud migration, and all project/committee/report controls.
 *  - project_lead (ប្រធានគម្រោង): Campus-level project chair — edit projects, committee assignments,
 *      lock/unlock registration, print reports; cannot modify system_admin, system settings, or wipe DB.
 *  - vice_admin (អនុប្រធានគម្រោង): Edit projects, manage committees, review scores, print reports;
 *      cannot modify user system roles or system settings.
 *  - mentor (គ្រូដឹកនាំ / គណៈកម្មការ): Register/edit own mentored projects (when unlocked) & score
 *      only projects assigned as Evaluator 1 or Evaluator 2.
 */

import {
  DEFAULT_DEMO_USERS,
  SYSTEM_OWNER_EMAIL,
  clearFirestoreDiskCache,
  clearMemoryCache,
  clearSessionData,
  createAuthUserWithSecondaryApp,
  dbAdapter,
  generateId,
  hasSyncedAllWrites,
  isUsingDemoMode,
  requireFullBackup,
  setOfflineModeForced,
} from './firebase-config.js';
import { ROLES, normalizeText } from './constants.js';

const SESSION_KEY = 'ngs_hub_current_user_v2';

export function normalizeRole(role) {
  if (role === 'admin') return 'system_admin'; // graceful legacy mapping
  if (ROLES[role]) return role;
  return 'mentor';
}

export function normalizeUserRecord(user) {
  if (!user) return null;
  const role = normalizeRole(user.role);
  const roleMeta = ROLES[role] || ROLES.mentor;
  return {
    ...user,
    role,
    projectTitle: normalizeText(user.projectTitle) || roleMeta.labelKm,
  };
}

/**
 * Format header/profile badge text combining System Role & Official Project Title.
 * Example for ផៃ ចន: "អ្នកគ្រប់គ្រងប្រព័ន្ធ • អនុប្រធានគម្រោង"
 */
export function formatUserRoleTitleBadge(user) {
  const u = normalizeUserRecord(user);
  if (!u) return '-';
  const roleLabel = ROLES[u.role]?.labelKm || u.role;
  if (u.projectTitle && u.projectTitle !== roleLabel) {
    return `${roleLabel} • ${u.projectTitle}`;
  }
  return roleLabel;
}

export function getCurrentUser() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    return raw ? normalizeUserRecord(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function setCurrentUser(user) {
  if (!user) {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
    return;
  }
  const safeUser = normalizeUserRecord({ ...user });
  delete safeUser.passcode;
  const serialized = JSON.stringify(safeUser);
  sessionStorage.setItem(SESSION_KEY, serialized);
  try {
    localStorage.setItem(SESSION_KEY, serialized);
  } catch (err) {
    // Storage full: stay signed in for this tab only, and drop any older session
    console.warn('Session kept for this tab only:', err);
    localStorage.removeItem(SESSION_KEY);
  }
}

const PROFILE_NOT_FOUND_MESSAGE = 'រកមិនឃើញគណនីនេះក្នុងប្រព័ន្ធ (ngs_users) ទេ។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។';
const EMAIL_NOT_REGISTERED_MESSAGE = (email) =>
  `អ៊ីមែល ${email} មិនទាន់បានចុះឈ្មោះក្នុងប្រព័ន្ធទេ។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។`;

const GOOGLE_ERROR_MESSAGES = {
  'auth/popup-closed-by-user': 'អ្នកបានបិទផ្ទាំងចូលប្រើ Google មុនពេលបញ្ចប់។',
  'auth/cancelled-popup-request': 'អ្នកបានបិទផ្ទាំងចូលប្រើ Google មុនពេលបញ្ចប់។',
  'auth/popup-blocked': 'Browser បានទប់ស្កាត់ផ្ទាំង Popup។ សូមអនុញ្ញាត Popup រួចព្យាយាមម្តងទៀត។',
  'auth/unauthorized-domain': 'ដែនគេហទំព័រនេះមិនទាន់ត្រូវបានអនុញ្ញាតក្នុង Firebase Authentication ទេ។',
  'auth/operation-not-allowed': 'ការចូលប្រើដោយ Google មិនទាន់ត្រូវបានបើកក្នុង Firebase Console ទេ។',
  'auth/account-exists-with-different-credential': 'អ៊ីមែលនេះមានគណនីពាក្យសម្ងាត់រួចហើយ។ សូមចូលដោយអ៊ីមែល/ពាក្យសម្ងាត់។',
  'auth/network-request-failed': 'មិនអាចភ្ជាប់អ៊ីនធឺណិតបានទេ។ សូមពិនិត្យការតភ្ជាប់ រួចព្យាយាមម្តងទៀត។',
  'auth/user-disabled': 'គណនីនេះត្រូវបានផ្អាក។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។',
  'permission-denied': 'គ្មានសិទ្ធិភ្ជាប់គណនី Google ទេ។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ (Firestore Rules)។',
};

/** Auto-provision System Owner (ផៃ ចន) profile in ngs_users on first live Firebase Auth login */
async function provisionSystemOwnerProfile(firebaseUid) {
  const ownerTemplate = DEFAULT_DEMO_USERS[0];
  return dbAdapter.saveDoc('users', {
    ...ownerTemplate,
    id: firebaseUid || ownerTemplate.id,
    email: SYSTEM_OWNER_EMAIL,
    role: 'system_admin',
    projectTitle: 'អនុប្រធានគម្រោង',
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Match a Firebase account with a VERIFIED email to an existing ngs_users profile and record
 * ngs_auth_links/{uid}. Profiles are never created, renamed or re-keyed here (System Owner excepted).
 * Returns null when no profile has this email.
 */
async function findAndLinkProfile(authUser) {
  const email = normalizeText(authUser.email).toLowerCase();
  const matches = await dbAdapter.findUsersByEmail(email);
  let profile = matches.find((u) => u.id === authUser.uid) || matches[0];

  if (matches.length > 1 && profile.id !== authUser.uid) {
    throw new Error(`មានគណនីច្រើនប្រើអ៊ីមែល ${email}។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។`);
  }
  if (!profile && email === SYSTEM_OWNER_EMAIL) {
    profile = await provisionSystemOwnerProfile(authUser.uid);
  }
  if (!profile) return null;

  await dbAdapter.ensureAuthLink(authUser.uid, profile.id, email);
  return profile;
}

/**
 * Authenticate via Firebase Auth (`signInWithEmailAndPassword`) in Cloud Mode,
 * or local demo accounts in Local Offline Mode.
 */
export async function login(email, password) {
  const cleanEmail = normalizeText(email).toLowerCase();
  const cleanPass = String(password || '').trim();

  if (!cleanEmail || !cleanPass) {
    throw new Error('សូមបញ្ចូលអ៊ីមែល និងពាក្យសម្ងាត់។');
  }

  let fbAuth = null;
  let authUser = null;
  if (!isUsingDemoMode()) {
    fbAuth = await dbAdapter.getFirebaseAuth();
    if (fbAuth) {
      const cred = await fbAuth.authMod.signInWithEmailAndPassword(fbAuth.auth, cleanEmail, cleanPass);
      authUser = cred.user || null;
    }
  }

  try {
    if (authUser?.emailVerified) {
      // Best effort: a password login whose profile id is the uid works without a link
      await findAndLinkProfile(authUser).catch((err) => console.warn('Auth link skipped:', err));
    }

    const users = await dbAdapter.getCollection('users', !isUsingDemoMode());
    let found = users.find((u) => normalizeText(u.email).toLowerCase() === cleanEmail);

    if (!found && !isUsingDemoMode() && cleanEmail === SYSTEM_OWNER_EMAIL) {
      found = await provisionSystemOwnerProfile(authUser?.uid);
    }

    if (!found) throw new Error(PROFILE_NOT_FOUND_MESSAGE);

    if (isUsingDemoMode() && found.passcode && found.passcode !== cleanPass) {
      throw new Error('ពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។');
    }

    setCurrentUser(found);
    return getCurrentUser();
  } catch (err) {
    if (authUser) await fbAuth.authMod.signOut(fbAuth.auth);
    if (err.code === 'permission-denied') {
      throw new Error('គណនីពាក្យសម្ងាត់នេះមិនទាន់ភ្ជាប់ជាមួយប្រវត្តិរូបក្នុងប្រព័ន្ធទេ។ សូមចូលដោយប៊ូតុង "Sign in with Google"។');
    }
    throw err;
  }
}

/**
 * Google Sign-In (Cloud Mode only): the verified Google email must match an existing ngs_users profile.
 * The app keeps using that profile's id, so projects and committee assignments stay linked.
 */
export async function loginWithGoogle() {
  const fbAuth = await dbAdapter.getFirebaseAuth();
  if (!fbAuth) throw new Error('ការចូលប្រើដោយ Google ត្រូវការការភ្ជាប់ Firebase Cloud។');

  let authUser = null;
  try {
    const provider = new fbAuth.authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    authUser = (await fbAuth.authMod.signInWithPopup(fbAuth.auth, provider)).user;

    if (!authUser.email || !authUser.emailVerified) {
      throw new Error('អ៊ីមែល Google នេះមិនទាន់បានផ្ទៀងផ្ទាត់ទេ។');
    }

    const profile = await findAndLinkProfile(authUser);
    if (!profile) {
      throw new Error(EMAIL_NOT_REGISTERED_MESSAGE(normalizeText(authUser.email).toLowerCase()));
    }

    clearMemoryCache();
    await dbAdapter.getCollection('users', true);
    setCurrentUser(profile);
    return getCurrentUser();
  } catch (err) {
    if (authUser) {
      await fbAuth.authMod.signOut(fbAuth.auth);
      setCurrentUser(null);
    }
    if (!err.code) throw err;
    throw new Error(GOOGLE_ERROR_MESSAGES[err.code] || `មិនអាចចូលប្រើដោយ Google បានទេ (${err.code})។`);
  }
}

/**
 * Explicitly enter Local Offline Mode (fallback for offline testing even if Firebase keys are set).
 */
export async function loginOfflineDemo(email = SYSTEM_OWNER_EMAIL, password = 'admin123') {
  setOfflineModeForced(true);
  clearMemoryCache();
  return login(email, password);
}

export async function logout() {
  const cloud = !isUsingDemoMode();
  let synced = true;
  if (cloud) {
    const fbAuth = await dbAdapter.getFirebaseAuth();
    // Before sign-out: queued writes can only be sent while still signed in
    synced = await hasSyncedAllWrites();
    if (fbAuth) {
      await fbAuth.authMod.signOut(fbAuth.auth);
    }
  }
  setCurrentUser(null);
  clearSessionData();
  // Unsent writes exist only in the disk cache, so it is kept until they reach the server
  const diskCacheCleared = !cloud || (synced && (await clearFirestoreDiskCache()));
  return { diskCacheCleared };
}

// ==================== 4-ROLE PERMISSION HELPERS ====================

export function isSystemAdmin(user) {
  return normalizeRole(user?.role) === 'system_admin';
}

export function isProjectLead(user) {
  return normalizeRole(user?.role) === 'project_lead';
}

export function isViceAdmin(user) {
  return normalizeRole(user?.role) === 'vice_admin';
}

export function isMentor(user) {
  return normalizeRole(user?.role) === 'mentor';
}

// Backward-compatible alias used across modules
export function isAdmin(user) {
  return isSystemAdmin(user);
}

/** Full system owner privileges: user/role provisioning, destructive cleanup/reset, cloud sync, system settings */
export function canManageSystem(user) {
  return isSystemAdmin(user);
}

/** Project management: view/edit campus projects, bulk updates, evalStatus, official reports */
export function canManageProjects(user) {
  return isSystemAdmin(user) || isProjectLead(user) || isViceAdmin(user);
}

/** Evaluator & Support Committee auto/manual assignment */
export function canAssignCommittees(user) {
  return isSystemAdmin(user) || isProjectLead(user) || isViceAdmin(user);
}

export function canManageUsers(user) {
  return canManageSystem(user);
}

export function canViewUsers(user) {
  return canManageProjects(user);
}

export function canViewSettings(user) {
  return canManageProjects(user);
}

/** Registration lock/unlock: system_admin and project_lead only */
export function canEditSettings(user) {
  return isSystemAdmin(user) || isProjectLead(user);
}

export function canImportExcel(user) {
  return isSystemAdmin(user) || isProjectLead(user);
}

export function canManageCommittee(user) {
  return canAssignCommittees(user);
}

export function canEditEvalStatus(user) {
  return canManageProjects(user);
}

export function canViewAllScoring(user) {
  return canManageProjects(user);
}

export function canBulkManageProjects(user) {
  return canManageProjects(user);
}

/** Destructive database reset/wipe: system_admin ONLY */
export function canResetData(user) {
  return canManageSystem(user);
}

/** Migrate LocalStorage data to Cloud Firestore: system_admin ONLY */
export function canMigrateToCloud(user) {
  return canManageSystem(user);
}

/**
 * Check which evaluator slot (1 or 2) a user can score for a given project.
 * Strict rule: mentor can NEVER score their own mentored project.
 */
export function getUserEvaluatorSlot(user, project) {
  if (!user || !project) return null;
  if (project.mentorId && project.mentorId === user.id) return null;
  if (project.evaluator1Id === user.id) return 1;
  if (project.evaluator2Id === user.id) return 2;
  return null;
}

export function canScoreProject(user, project) {
  if (!user || !project) return false;
  if (getUserEvaluatorSlot(user, project) !== null) return true;
  return canManageProjects(user) && project.mentorId !== user.id;
}

/**
 * Stage 1 (preliminary screening): the user is the Support Committee member of this project
 * and is not its mentor. Mirrors `isSupportFor` in firestore.rules.
 */
export function isSupportForProject(user, project) {
  if (!user?.id || !project) return false;
  return project.supportCommitteeId === user.id && project.mentorId !== user.id;
}

/**
 * Who may set the preliminary status of a project: its Support Committee member, or a manager.
 * Nobody may screen a project they mentor themselves, whatever their role.
 */
export function canScreenProject(user, project) {
  if (!user || !project) return false;
  if (user.id === project.mentorId) return false;
  return canManageProjects(user) || isSupportForProject(user, project);
}

export function isRegistrationLocked(settings) {
  if (!settings) return false;
  if (!settings.isOpen) return true;
  if (settings.deadline) {
    const deadlineMs = new Date(settings.deadline).getTime();
    if (!Number.isNaN(deadlineMs) && Date.now() > deadlineMs) {
      return true;
    }
  }
  return false;
}

export function canAddProject(user, settings) {
  if (!user) return false;
  if (canManageProjects(user)) return true;
  if (isMentor(user)) return !isRegistrationLocked(settings);
  return false;
}

export function canEditProject(user, project, settings) {
  if (!user || !project) return false;
  if (canManageProjects(user)) return true;
  if (isMentor(user)) {
    return project.mentorId === user.id && !isRegistrationLocked(settings);
  }
  return false;
}

/** Monthly reports: mentors only for their own project; project managers for any */
export function canSaveMentorReport(user, project) {
  if (!user || !project) return false;
  return canManageProjects(user) || project.mentorId === user.id;
}

/** Full JSON backup: system_admin and project_lead only */
export function canBackupData(user) {
  return isSystemAdmin(user) || isProjectLead(user);
}

/** Every delete needs a full backup first, so only roles that can make one may delete. */
export function canDeleteProject(user, project, settings) {
  return canBackupData(user) && canEditProject(user, project, settings);
}

// ==================== USER CRUD & PROVISIONING (SYSTEM ADMIN ONLY) ====================

export async function listUsers(forceRefresh = false) {
  const list = await dbAdapter.getCollection('users', forceRefresh);
  return list.map(normalizeUserRecord);
}

export async function saveUser(userData, actor) {
  if (!canManageUsers(actor)) {
    throw new Error('មានតែអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) ប៉ុណ្ណោះដែលអាចបន្ថែម ឬកែប្រែគណនី និងតួនាទីបាន។');
  }

  const users = await listUsers();
  const cleanEmail = normalizeText(userData.email).toLowerCase();
  if (!cleanEmail) throw new Error('សូមបញ្ចូលអ៊ីមែល។');

  const duplicateEmail = users.find(
    (u) => normalizeText(u.email).toLowerCase() === cleanEmail && u.id !== userData.id
  );
  if (duplicateEmail) {
    throw new Error(`អ៊ីមែល ${cleanEmail} ត្រូវបានប្រើប្រាស់រួចហើយ។`);
  }

  const existing = userData.id ? users.find((u) => u.id === userData.id) : null;
  const nextRole = normalizeRole(userData.role || 'mentor');

  // Protect System Owner from accidental downgrade
  if (existing && existing.email === SYSTEM_OWNER_EMAIL && nextRole !== 'system_admin') {
    throw new Error('មិនអាចបន្ទាបតួនាទីគណនីអ្នកគ្រប់គ្រងប្រព័ន្ធដើម (System Owner) បានទេ។');
  }

  let provisionedUid = null;
  let authProvisioned = false;
  const rawPassword = String(userData.password || '').trim();

  // When creating a new user in Live Firebase mode, provision their Firebase Auth account via Secondary App
  if (!existing && !isUsingDemoMode() && rawPassword.length >= 6) {
    const authRes = await createAuthUserWithSecondaryApp(cleanEmail, rawPassword);
    if (authRes.provisionedInFirebaseAuth) {
      provisionedUid = authRes.uid;
      authProvisioned = true;
    }
  }

  const record = {
    id: existing ? existing.id : (provisionedUid || generateId('usr')),
    email: cleanEmail,
    passcode: rawPassword || existing?.passcode || 'ngs12345',
    nameKm: normalizeText(userData.nameKm),
    nameEn: normalizeText(userData.nameEn),
    gender: userData.gender || 'ប្រុស',
    phone: normalizeText(userData.phone),
    subjectKm: userData.subjectKm || '',
    campus: userData.campus || 'BT',
    role: nextRole,
    projectTitle: normalizeText(userData.projectTitle) || ROLES[nextRole]?.labelKm || '',
    updatedAt: new Date().toISOString(),
  };

  // Local mode replaces the whole record, so carry the user's own photo over (Cloud merge keeps it).
  if (isUsingDemoMode() && existing?.photoURL) {
    record.photoURL = existing.photoURL;
    record.photoUpdatedAt = existing.photoUpdatedAt || '';
  }

  const saved = await dbAdapter.saveDoc('users', record);
  return { ...normalizeUserRecord(saved), authProvisioned };
}

export async function resetUserPassword(userId, newPassword, actor) {
  if (!canManageUsers(actor)) {
    throw new Error('គ្មានសិទ្ធិកំណត់ពាក្យសម្ងាត់ឡើងវិញទេ។');
  }
  const users = await dbAdapter.getCollection('users');
  const target = users.find((u) => u.id === userId);
  if (!target) throw new Error('រកមិនឃើញគណនីទេ។');

  target.passcode = String(newPassword || 'ngs12345').trim();
  target.updatedAt = new Date().toISOString();
  return dbAdapter.saveDoc('users', target);
}

/** Projects that still point at this user: as mentor, evaluator or support committee. */
export function findUserReferences(userId, projects = []) {
  return projects.filter((p) =>
    [p.mentorId, p.evaluator1Id, p.evaluator2Id, p.supportCommitteeId].includes(userId)
  );
}

export async function deleteUser(userId, actor, { confirmBackup } = {}) {
  if (!canManageUsers(actor)) {
    throw new Error('គ្មានសិទ្ធិលុបគណនីទេ។');
  }
  if (actor.id === userId) {
    throw new Error('មិនអាចលុបគណនីដែលកំពុងប្រើប្រាស់បានទេ។');
  }
  const users = await listUsers();
  const target = users.find((u) => u.id === userId);
  if (target && (target.role === 'system_admin' || target.email === SYSTEM_OWNER_EMAIL)) {
    throw new Error('មិនអាចលុបគណនីអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) បានទេ។');
  }
  // Checked on the server's own copy, so a stale or offline cache can never allow the delete
  const used = findUserReferences(userId, await dbAdapter.getCollectionFromServer('projects'));
  if (used.length > 0) {
    const codes = used.slice(0, 5).map((p) => p.code || p.id).join(', ');
    throw new Error(
      `មិនអាចលុបគណនីនេះបានទេ ព្រោះនៅជាប់ក្នុង ${used.length} គម្រោង (${codes}${used.length > 5 ? ', …' : ''}) ` +
        'ជាគ្រូដឹកនាំ ឬគណៈកម្មការ។ សូមប្តូរអ្នកទទួលខុសត្រូវជាមុនសិន។'
    );
  }
  await requireFullBackup(actor, confirmBackup);
  return dbAdapter.deleteDoc('users', userId);
}

// ==================== SELF-SERVICE ACCOUNT SETTINGS (ALL ROLES) ====================

export const MIN_PASSWORD_LENGTH = 6;
export const MAX_PHOTO_DATA_URL_LENGTH = 200 * 1024;
const MAX_PHOTO_URL_LENGTH = 2048;

/** Return the photo value if it is a safe image source (http/https URL or raster data URL), else ''. */
export function toSafePhotoUrl(value) {
  const raw = String(value || '').trim();
  if (/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(raw)) {
    return raw.length <= MAX_PHOTO_DATA_URL_LENGTH ? raw : '';
  }
  if (!/^https?:\/\//i.test(raw) || raw.length > MAX_PHOTO_URL_LENGTH) return '';
  try {
    return new URL(raw).href;
  } catch {
    return '';
  }
}

const PASSWORD_ERROR_MESSAGES = {
  'auth/wrong-password': 'ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវទេ។',
  'auth/invalid-credential': 'ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវទេ។',
  'auth/invalid-login-credentials': 'ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវទេ។',
  'auth/weak-password': 'ពាក្យសម្ងាត់ថ្មីខ្សោយពេក។ សូមប្រើពាក្យសម្ងាត់ដែលរឹងមាំជាងនេះ។',
  'auth/password-does-not-meet-requirements': 'ពាក្យសម្ងាត់ថ្មីមិនត្រូវតាមលក្ខខណ្ឌសុវត្ថិភាពរបស់ប្រព័ន្ធទេ។',
  'auth/too-many-requests': 'បានព្យាយាមច្រើនដងពេក។ សូមរង់ចាំមួយរយៈ រួចព្យាយាមម្តងទៀត។',
  'auth/network-request-failed': 'មិនអាចភ្ជាប់អ៊ីនធឺណិតបានទេ។ សូមពិនិត្យការតភ្ជាប់ រួចព្យាយាមម្តងទៀត។',
  'auth/requires-recent-login': 'សូមចាកចេញ ហើយចូលប្រព័ន្ធម្តងទៀត មុនពេលប្តូរពាក្យសម្ងាត់។',
  'auth/user-token-expired': 'វគ្គចូលប្រើបានផុតកំណត់។ សូមចាកចេញ ហើយចូលប្រព័ន្ធម្តងទៀត។',
  'auth/user-disabled': 'គណនីនេះត្រូវបានផ្អាក។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។',
};

/**
 * Change the signed-in user's own password.
 * Cloud Mode: reauthenticate with Firebase Auth, then updatePassword().
 * Local Offline Mode: verify and replace the local demo passcode.
 */
export async function changeOwnPassword({ currentPassword, newPassword, confirmPassword }) {
  const user = getCurrentUser();
  if (!user) throw new Error('សូមចូលប្រព័ន្ធជាមុនសិន។');

  // login() trims passwords, so surrounding spaces in a new password could never be typed back in
  const current = String(currentPassword || '').trim();
  const next = String(newPassword || '');

  if (!current || !next || !confirmPassword) {
    throw new Error('សូមបំពេញពាក្យសម្ងាត់ទាំងបីប្រអប់។');
  }
  if (next !== next.trim()) {
    throw new Error('ពាក្យសម្ងាត់ថ្មីមិនអាចចាប់ផ្តើម ឬបញ្ចប់ដោយដកឃ្លាបានទេ។');
  }
  if (next.length < MIN_PASSWORD_LENGTH) {
    throw new Error('ពាក្យសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៦ តួអក្សរ។');
  }
  if (next !== confirmPassword) {
    throw new Error('ពាក្យសម្ងាត់ថ្មី និងការបញ្ជាក់មិនដូចគ្នាទេ។');
  }
  if (next === current) {
    throw new Error('ពាក្យសម្ងាត់ថ្មីត្រូវខុសពីពាក្យសម្ងាត់បច្ចុប្បន្ន។');
  }

  if (isUsingDemoMode()) {
    const record = await dbAdapter.getDocFresh('users', user.id);
    if (!record) throw new Error('រកមិនឃើញគណនីទេ។');
    if (record.passcode && record.passcode !== current) {
      throw new Error('ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវទេ។');
    }
    await dbAdapter.mergeDocFields('users', user.id, { passcode: next, updatedAt: new Date().toISOString() });
    return;
  }

  try {
    const fbAuth = await dbAdapter.getFirebaseAuth();
    await fbAuth?.auth.authStateReady?.();
    const authUser = fbAuth?.auth.currentUser;
    if (!authUser || normalizeText(authUser.email).toLowerCase() !== normalizeText(user.email).toLowerCase()) {
      throw new Error('វគ្គចូលប្រើបានផុតកំណត់។ សូមចាកចេញ ហើយចូលប្រព័ន្ធម្តងទៀត។');
    }
    if (!authUser.providerData?.some((p) => p.providerId === 'password')) {
      throw new Error('គណនីនេះមិនបានចូលដោយអ៊ីមែល/ពាក្យសម្ងាត់ទេ ដូច្នេះមិនអាចប្តូរពាក្យសម្ងាត់នៅទីនេះបានទេ។');
    }
    const credential = fbAuth.authMod.EmailAuthProvider.credential(authUser.email, current);
    await fbAuth.authMod.reauthenticateWithCredential(authUser, credential);
    await fbAuth.authMod.updatePassword(authUser, next);
  } catch (err) {
    if (!err.code) throw err;
    throw new Error(PASSWORD_ERROR_MESSAGES[err.code] || `មិនអាចប្តូរពាក្យសម្ងាត់បានទេ (${err.code})។`);
  }
}

/** Save (or remove, with '') the signed-in user's own profile photo and refresh the session. */
export async function updateOwnProfilePhoto(photo) {
  const user = getCurrentUser();
  if (!user) throw new Error('សូមចូលប្រព័ន្ធជាមុនសិន។');

  const photoURL = photo ? toSafePhotoUrl(photo) : '';
  if (photo && !photoURL) {
    throw new Error('រូបភាព ឬតំណរូបភាពមិនត្រឹមត្រូវទេ។');
  }

  try {
    // Write only the photo fields: Firestore rules let non-admins change nothing else
    await dbAdapter.mergeDocFields('users', user.id, { photoURL, photoUpdatedAt: new Date().toISOString() });
  } catch (err) {
    if (err.code === 'permission-denied') {
      throw new Error('គ្មានសិទ្ធិរក្សាទុករូបថតទេ។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ (Firestore Rules)។');
    }
    if (err.name === 'QuotaExceededError') {
      throw new Error('ទំហំផ្ទុកក្នុង Browser ពេញហើយ។ សូមប្រើតំណរូបភាព (URL) ជំនួសវិញ។');
    }
    throw err;
  }

  setCurrentUser({ ...user, photoURL });
  return getCurrentUser();
}
