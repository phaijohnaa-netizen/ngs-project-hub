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
  clearMemoryCache,
  createAuthUserWithSecondaryApp,
  dbAdapter,
  generateId,
  isUsingDemoMode,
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
  localStorage.setItem(SESSION_KEY, serialized);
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

  let firebaseUid = null;
  if (!isUsingDemoMode()) {
    const fbAuth = await dbAdapter.getFirebaseAuth();
    if (fbAuth) {
      const cred = await fbAuth.authMod.signInWithEmailAndPassword(fbAuth.auth, cleanEmail, cleanPass);
      firebaseUid = cred.user?.uid || null;
    }
  }

  const users = await dbAdapter.getCollection('users', !isUsingDemoMode());
  let found = users.find((u) => normalizeText(u.email).toLowerCase() === cleanEmail);

  // Auto-provision System Owner (ផៃ ចន) profile in ngs_users on first live Firebase Auth login
  if (!found && !isUsingDemoMode() && cleanEmail === SYSTEM_OWNER_EMAIL) {
    const ownerTemplate = DEFAULT_DEMO_USERS[0];
    found = await dbAdapter.saveDoc('users', {
      ...ownerTemplate,
      id: firebaseUid || ownerTemplate.id,
      email: SYSTEM_OWNER_EMAIL,
      role: 'system_admin',
      projectTitle: 'អនុប្រធានគម្រោង',
      updatedAt: new Date().toISOString(),
    });
  }

  if (!found) {
    throw new Error('រកមិនឃើញគណនីនេះក្នុងប្រព័ន្ធ (ngs_users) ទេ។ សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។');
  }

  if (isUsingDemoMode() && found.passcode && found.passcode !== cleanPass) {
    throw new Error('ពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។');
  }

  setCurrentUser(found);
  return getCurrentUser();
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
  if (!isUsingDemoMode()) {
    const fbAuth = await dbAdapter.getFirebaseAuth();
    if (fbAuth) {
      await fbAuth.authMod.signOut(fbAuth.auth);
    }
  }
  setCurrentUser(null);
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

export function canDeleteProject(user, project, settings) {
  return canEditProject(user, project, settings);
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

export async function deleteUser(userId, actor) {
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
  return dbAdapter.deleteDoc('users', userId);
}
