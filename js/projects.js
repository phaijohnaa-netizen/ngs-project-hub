/**
 * NGS Project Hub — Projects CRUD, Auto-Code Generator,
 * Duplicate Student Detector, Completeness Checker & Eval Status Helpers
 */

import { dbAdapter, draftManager, generateId } from './firebase-config.js';
import { PROJECT_MODULE_KEYS, ROUNDS, getSubjectCode, getSubjectEn, inferProjectModule, normalizeText } from './constants.js';
import {
  canAddProject,
  canBulkManageProjects,
  canDeleteProject,
  canEditEvalStatus,
  canEditProject,
  canResetData,
  isMentor,
} from './auth.js';

/**
 * Extract uppercase initials from English mentor name (e.g., "Hun Lina" -> "HL").
 */
export function getMentorInitials(mentorNameEn) {
  const cleaned = normalizeText(mentorNameEn).replace(/[^A-Za-z\s]/g, ' ').trim();
  if (!cleaned) return 'XX';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return parts
    .slice(0, 3)
    .map((p) => p[0].toUpperCase())
    .join('');
}

/**
 * Auto-generate project code in format: [SubjectCode]-[MentorInitials]-[01]
 * Example: Ba-HL-01
 */
export function generateProjectCode(subjectKm, mentorNameEn, existingProjects = [], excludeProjectId = null) {
  const subjectCode = getSubjectCode(subjectKm);
  const initials = getMentorInitials(mentorNameEn);
  const prefix = `${subjectCode}-${initials}-`;

  let maxNum = 0;
  for (const p of existingProjects) {
    if (excludeProjectId && p.id === excludeProjectId) continue;
    if (p.code && p.code.startsWith(prefix)) {
      const suffix = parseInt(p.code.slice(prefix.length), 10);
      if (!Number.isNaN(suffix) && suffix > maxNum) {
        maxNum = suffix;
      }
    }
  }

  const nextNum = String(maxNum + 1).padStart(2, '0');
  return `${prefix}${nextNum}`;
}

/**
 * Normalize student name for duplicate detection (case-insensitive, trimmed, ZWS stripped).
 */
export function normalizeStudentKey(name) {
  return normalizeText(name).toLowerCase();
}

/**
 * Scan all existing projects in the SAME campus for duplicate students (by nameKm or nameEn).
 * Also detects duplicates entered twice inside the same form.
 */
export function detectDuplicateStudents(students = [], campus, existingProjects = [], excludeProjectId = null) {
  const conflicts = [];
  const sameCampusProjects = existingProjects.filter(
    (p) => p.campus === campus && p.id !== excludeProjectId
  );

  const existingKmMap = new Map();
  const existingEnMap = new Map();

  for (const proj of sameCampusProjects) {
    for (const st of proj.students || []) {
      const kmKey = normalizeStudentKey(st.nameKm);
      const enKey = normalizeStudentKey(st.nameEn);
      if (kmKey) existingKmMap.set(kmKey, { proj, student: st });
      if (enKey) existingEnMap.set(enKey, { proj, student: st });
    }
  }

  const seenInFormKm = new Set();
  const seenInFormEn = new Set();

  students.forEach((st, idx) => {
    const kmKey = normalizeStudentKey(st.nameKm);
    const enKey = normalizeStudentKey(st.nameEn);

    if (!kmKey && !enKey) return;

    if ((kmKey && seenInFormKm.has(kmKey)) || (enKey && seenInFormEn.has(enKey))) {
      conflicts.push({
        studentIndex: idx + 1,
        enteredName: st.nameKm || st.nameEn,
        existingProjectCode: 'ក្នុងទម្រង់តែមួយ',
        existingProjectTopic: 'ឈ្មោះសិស្សដូចគ្នាត្រូវបានបញ្ចូលលើសពី ១ ដង',
        existingMentorName: '-',
      });
    }
    if (kmKey) seenInFormKm.add(kmKey);
    if (enKey) seenInFormEn.add(enKey);

    const match = (kmKey && existingKmMap.get(kmKey)) || (enKey && existingEnMap.get(enKey));
    if (match) {
      conflicts.push({
        studentIndex: idx + 1,
        enteredName: st.nameKm || st.nameEn,
        existingProjectCode: match.proj.code || '(គ្មានកូដ)',
        existingProjectTopic: match.proj.topicKm || match.proj.topicEn || '-',
        existingMentorName: match.proj.mentorNameKm || match.proj.mentorNameEn || '-',
      });
    }
  });

  return conflicts;
}

/**
 * Evaluate project completeness:
 * Complete if topic (KM or EN), projectType, subjectKm, and at least 1 student with full info
 * (nameKm, nameEn, gender, className) are filled.
 */
export function evaluateCompleteness(project) {
  const missing = [];
  const hasTopic = Boolean(normalizeText(project.topicKm) || normalizeText(project.topicEn));
  if (!hasTopic) missing.push('ប្រធានបទគម្រោង');
  if (!normalizeText(project.projectType)) missing.push('ប្រភេទគម្រោង');
  if (!normalizeText(project.subjectKm)) missing.push('មុខវិជ្ជា');

  const validStudents = (project.students || []).filter(
    (s) =>
      normalizeText(s.nameKm) &&
      normalizeText(s.nameEn) &&
      normalizeText(s.gender) &&
      normalizeText(s.className)
  );
  if (validStudents.length === 0) {
    missing.push('ព័ត៌មានសិស្សពេញលេញយ៉ាងតិច ១ នាក់ (ខ្មែរ, EN, ភេទ, ថ្នាក់)');
  }

  return {
    isComplete: missing.length === 0,
    missingFields: missing,
  };
}

/**
 * Resolve a project's module. A projectType that explicitly maps to a module wins over the stored
 * value (which may be a stale 'ផលិតផល'); otherwise the stored module is kept.
 */
function resolveProjectModule(moduleVal, projectType) {
  const type = normalizeText(projectType);
  const fromType = inferProjectModule('', type);
  // 'ផលិតផល' is also inferProjectModule's fallback, so it only counts when projectType says exactly that
  if (fromType !== 'ផលិតផល' || type === 'ផលិតផល') return fromType;
  return inferProjectModule(moduleVal, type);
}

/**
 * Ensure Step 2 evaluation/scoring fields exist with safe defaults.
 */
export function normalizeProjectRecord(p) {
  const evalStatus = p.evalStatus || 'រង់ចាំពិនិត្យ';
  const round = ROUNDS.includes(p.round) ? p.round : 'ជុំទី១';
  const module = resolveProjectModule(p.module, p.projectType);
  return {
    round,
    module,
    evalStatus,
    evaluator1Id: '',
    evaluator1Name: '',
    evaluator2Id: '',
    evaluator2Name: '',
    supportCommitteeId: '',
    supportCommitteeName: '',
    score1: null,
    comment1: '',
    score2: null,
    comment2: '',
    rawAverage: null,
    penalty: evalStatus === 'វាយតម្លៃដក២០ពិន្ទុ' ? 20 : 0,
    finalScore: null,
    result: '',
    rank: null,
    ...p,
    round,
    module,
  };
}

/**
 * Compute summary counts by 3 standardized modules (ផលិតផល / ស្រាវជ្រាវ / ពិសោធន៍) and rounds (ជុំទី១ / ជុំទី២).
 */
export function computeProjectModuleRoundSummary(projects = []) {
  const byModule = {};
  PROJECT_MODULE_KEYS.forEach((k) => { byModule[k] = 0; });
  const byRound = {};
  ROUNDS.forEach((r) => { byRound[r] = 0; });

  for (const raw of projects) {
    const p = normalizeProjectRecord(raw);
    byModule[p.module] = (byModule[p.module] || 0) + 1;
    byRound[p.round] = (byRound[p.round] || 0) + 1;
  }
  return { byModule, byRound, total: projects.length };
}

/**
 * Fetch projects scoped by user role (mentor sees only their own mentored projects).
 */
export async function listProjectsForUser(user, forceRefresh = false) {
  const all = (await dbAdapter.getCollection('projects', forceRefresh)).map(normalizeProjectRecord);
  if (isMentor(user)) {
    return all.filter((p) => p.mentorId === user.id);
  }
  return all;
}

/**
 * Create or update a project with lock enforcement, auto-code, completeness & duplicate check.
 */
export async function saveProject(projectInput, user, settings) {
  const allProjects = (await dbAdapter.getCollection('projects')).map(normalizeProjectRecord);
  const existing = projectInput.id ? allProjects.find((p) => p.id === projectInput.id) : null;

  if (existing) {
    if (!canEditProject(user, existing, settings)) {
      throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិកែប្រែគម្រោងនេះទេ។');
    }
  } else {
    if (!canAddProject(user, settings)) {
      throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិបន្ថែមគម្រោងថ្មីទេ។');
    }
  }

  const cleanStudents = (projectInput.students || [])
    .slice(0, 4)
    .map((s) => ({
      nameKm: normalizeText(s.nameKm),
      nameEn: normalizeText(s.nameEn),
      gender: normalizeText(s.gender) || 'ប្រុស',
      className: normalizeText(s.className),
    }))
    .filter((s) => s.nameKm || s.nameEn);

  const campus = projectInput.campus || user.campus || 'BT';

  const duplicates = detectDuplicateStudents(cleanStudents, campus, allProjects, existing?.id || null);
  if (duplicates.length > 0) {
    const err = new Error('DUPLICATE_STUDENTS');
    err.code = 'DUPLICATE_STUDENTS';
    err.conflicts = duplicates;
    throw err;
  }

  const subjectKm = normalizeText(projectInput.subjectKm);
  const subjectEn = normalizeText(projectInput.subjectEn) || getSubjectEn(subjectKm);
  const mentorNameEn = normalizeText(projectInput.mentorNameEn);
  const code =
    normalizeText(projectInput.code) ||
    generateProjectCode(subjectKm, mentorNameEn, allProjects, existing?.id || null);

  const evalStatus = canEditEvalStatus(user)
    ? (normalizeText(projectInput.evalStatus) || existing?.evalStatus || 'រង់ចាំពិនិត្យ')
    : (existing?.evalStatus || 'រង់ចាំពិនិត្យ');

  const projectType = normalizeText(projectInput.projectType);
  const module = resolveProjectModule(projectInput.module || existing?.module, projectType);

  const record = normalizeProjectRecord({
    ...(existing || {}),
    id: existing ? existing.id : generateId('prj'),
    campus,
    round: normalizeText(projectInput.round) || existing?.round || 'ជុំទី១',
    module,
    evalStatus,
    code,
    subjectKm,
    subjectEn,
    // Never reassign an existing project to the editing admin/lead/vice_admin:
    // keep existing mentorId unless a new mentor was explicitly chosen. Only new projects default to the creator.
    mentorId: isMentor(user)
      ? (existing?.mentorId || user.id)
      : existing
        ? (projectInput.mentorId || existing.mentorId || '')
        : (projectInput.mentorId || user.id),
    mentorNameKm: normalizeText(projectInput.mentorNameKm),
    mentorNameEn,
    mentorGender: normalizeText(projectInput.mentorGender) || 'ប្រុស',
    mentorPhone: normalizeText(projectInput.mentorPhone),
    topicKm: normalizeText(projectInput.topicKm),
    topicEn: normalizeText(projectInput.topicEn),
    projectType,
    students: cleanStudents,
    studentCount: cleanStudents.length,
    reportLink: normalizeText(projectInput.reportLink),
    shortList: normalizeText(projectInput.shortList) || 'រង់ចាំពិនិត្យ',
    penalty: evalStatus === 'វាយតម្លៃដក២០ពិន្ទុ' ? 20 : 0,
    updatedAt: new Date().toISOString(),
  });

  const { isComplete } = evaluateCompleteness(record);
  record.isComplete = isComplete;

  const saved = await dbAdapter.saveDoc('projects', record);
  // Layer 1: Clear local draft once confirmed saved
  draftManager.clearDraft(existing ? `project_${existing.id}` : 'project_new');
  draftManager.clearDraft(`project_${saved.id}`);
  return saved;
}

/**
 * Quick update of evalStatus for a single project (Admin & Vice-Admin).
 */
export async function updateProjectEvalStatus(projectId, evalStatus, user) {
  if (!canEditEvalStatus(user)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចកំណត់ស្ថានភាពវាយតម្លៃបាន។');
  }
  const all = (await dbAdapter.getCollection('projects')).map(normalizeProjectRecord);
  const target = all.find((p) => p.id === projectId);
  if (!target) throw new Error('រកមិនឃើញគម្រោងទេ។');

  target.evalStatus = evalStatus;
  target.penalty = evalStatus === 'វាយតម្លៃដក២០ពិន្ទុ' ? 20 : 0;
  if (target.rawAverage !== null && target.rawAverage !== undefined) {
    target.finalScore = Math.max(0, Number((target.rawAverage - target.penalty).toFixed(2)));
    target.result = target.finalScore >= 50 ? 'ជាប់' : 'ធ្លាក់';
  }
  target.updatedAt = new Date().toISOString();
  return dbAdapter.saveDoc('projects', target);
}

/**
 * Bulk-set evalStatus = "វាយតម្លៃបាន" for all complete projects in a given round that are currently "រង់ចាំពិនិត្យ".
 */
export async function bulkApproveCompleteProjects(round, user) {
  if (!canEditEvalStatus(user)) {
    throw new Error('គ្មានសិទ្ធិអនុវត្តសកម្មភាពនេះទេ។');
  }
  const all = (await dbAdapter.getCollection('projects')).map(normalizeProjectRecord);
  const toUpdate = all.filter(
    (p) =>
      (!round || p.round === round) &&
      p.isComplete &&
      p.evalStatus === 'រង់ចាំពិនិត្យ'
  );
  if (toUpdate.length === 0) return 0;

  const updated = toUpdate.map((p) => ({
    ...p,
    evalStatus: 'វាយតម្លៃបាន',
    penalty: 0,
    updatedAt: new Date().toISOString(),
  }));
  await dbAdapter.saveCollectionBatch('projects', updated);
  return updated.length;
}

export async function deleteProject(projectId, user, settings) {
  const allProjects = await dbAdapter.getCollection('projects');
  const existing = allProjects.find((p) => p.id === projectId);
  if (!existing) throw new Error('រកមិនឃើញគម្រោងទេ។');
  if (!canDeleteProject(user, existing, settings)) {
    throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិលុបគម្រោងនេះទេ។');
  }
  return dbAdapter.deleteDoc('projects', projectId);
}

/**
 * Bulk update evalStatus and/or round on selected project IDs (Admin & Vice-Admin only).
 */
export async function bulkUpdateSelectedProjects(projectIds = [], updates = {}, actor) {
  if (!canBulkManageProjects(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចកែប្រែជាក្រុមបាន។');
  }
  if (!projectIds.length) return 0;

  const idSet = new Set(projectIds);
  const all = (await dbAdapter.getCollection('projects')).map(normalizeProjectRecord);
  const targets = all.filter((p) => idSet.has(p.id));
  if (targets.length === 0) return 0;

  const nextDocs = targets.map((p) => {
    const nextEvalStatus = updates.evalStatus || p.evalStatus;
    const nextRound = updates.round || p.round;
    const penalty = nextEvalStatus === 'វាយតម្លៃដក២០ពិន្ទុ' ? 20 : 0;
    const nextFinal =
      p.rawAverage !== null && p.rawAverage !== undefined
        ? Number(Math.max(0, p.rawAverage - penalty).toFixed(2))
        : p.finalScore;
    const nextResult =
      nextFinal !== null && nextFinal !== undefined
        ? nextFinal >= 50
          ? 'ជាប់'
          : 'ធ្លាក់'
        : p.result;

    return {
      ...p,
      evalStatus: nextEvalStatus,
      round: nextRound,
      penalty,
      finalScore: nextFinal,
      result: nextResult,
      updatedAt: new Date().toISOString(),
    };
  });

  await dbAdapter.saveCollectionBatch('projects', nextDocs);
  return nextDocs.length;
}

export const RESET_CONFIRM_PHRASE = 'លុបទិន្នន័យ';

/**
 * Preview how many records & which codes will be affected by a Data Reset / Cleanup scope.
 * Scopes: 'demo' | 'selected' | 'scores' | 'all'
 */
export function previewDataCleanup({ scope, selectedIds = [], campus = '', round = '' }, allProjects = [], allUsers = [], currentUserId = '') {
  const normalizedProjects = allProjects.map(normalizeProjectRecord);

  if (scope === 'demo') {
    const demoProjects = normalizedProjects.filter((p) => String(p.id || '').startsWith('prj_demo_'));
    const demoUsers = allUsers.filter(
      (u) =>
        u.id !== currentUserId &&
        /^usr_(mentor|vice|admin)_0\d$/.test(String(u.id || ''))
    );
    return {
      scope,
      projectCount: demoProjects.length,
      userCount: demoUsers.length,
      totalCount: demoProjects.length + demoUsers.length,
      codes: demoProjects.map((p) => p.code),
      label: 'លុបតែទិន្នន័យសាកល្បង (Clear Demo Data Only)',
    };
  }

  if (scope === 'selected') {
    const idSet = new Set(selectedIds);
    const matched = normalizedProjects.filter((p) => idSet.has(p.id));
    return {
      scope,
      projectCount: matched.length,
      userCount: 0,
      totalCount: matched.length,
      codes: matched.map((p) => p.code),
      label: 'លុបតែគម្រោងដែលបានជ្រើសរើស (Selected Rows Only)',
    };
  }

  if (scope === 'scores') {
    const matched = normalizedProjects.filter(
      (p) => (!campus || p.campus === campus) && (!round || p.round === round)
    );
    return {
      scope,
      projectCount: matched.length,
      userCount: 0,
      totalCount: matched.length,
      codes: matched.map((p) => p.code),
      label: 'សម្អាតតែពិន្ទុ និងការចាត់តាំងគណៈកម្មការ (Clear Scores & Assignments)',
    };
  }

  const matched = normalizedProjects.filter(
    (p) => (!campus || p.campus === campus) && (!round || p.round === round)
  );
  return {
    scope: 'all',
    projectCount: matched.length,
    userCount: 0,
    totalCount: matched.length,
    codes: matched.map((p) => p.code),
    label: 'លុបគម្រោងទាំងអស់ (Delete All Filtered Projects)',
  };
}

/**
 * Execute a Two-Step Confirmed Data Reset / Cleanup action (Admin & Vice-Admin only).
 * Enforces confirmChecked === true AND confirmText === 'លុបទិន្នន័យ'.
 */
export async function executeDataCleanup(
  { scope, selectedIds = [], campus = '', round = '', confirmChecked = false, confirmText = '' },
  actor
) {
  if (!canResetData(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចសម្អាត ឬលុបទិន្នន័យបាន។');
  }
  if (!confirmChecked || String(confirmText || '').trim() !== RESET_CONFIRM_PHRASE) {
    throw new Error(`សូមធីកប្រអប់បញ្ជាក់ និងវាយពាក្យ "${RESET_CONFIRM_PHRASE}" ឱ្យបានត្រឹមត្រូវ។`);
  }

  const [allProjects, allUsers] = await Promise.all([
    dbAdapter.getCollection('projects'),
    dbAdapter.getCollection('users'),
  ]);
  const normalizedProjects = allProjects.map(normalizeProjectRecord);

  if (scope === 'demo') {
    const demoProjects = normalizedProjects.filter((p) => String(p.id || '').startsWith('prj_demo_'));
    const demoUsers = allUsers.filter(
      (u) =>
        u.id !== actor.id &&
        /^usr_(mentor|vice|admin)_0\d$/.test(String(u.id || ''))
    );
    for (const p of demoProjects) await dbAdapter.deleteDoc('projects', p.id);
    for (const u of demoUsers) await dbAdapter.deleteDoc('users', u.id);
    return { deletedProjects: demoProjects.length, deletedUsers: demoUsers.length, clearedScores: 0 };
  }

  if (scope === 'selected') {
    const idSet = new Set(selectedIds);
    const targets = normalizedProjects.filter((p) => idSet.has(p.id));
    for (const p of targets) await dbAdapter.deleteDoc('projects', p.id);
    return { deletedProjects: targets.length, deletedUsers: 0, clearedScores: 0 };
  }

  if (scope === 'scores') {
    const targets = normalizedProjects.filter(
      (p) => (!campus || p.campus === campus) && (!round || p.round === round)
    );
    const cleared = targets.map((p) => ({
      ...p,
      evaluator1Id: '',
      evaluator1Name: '',
      evaluator2Id: '',
      evaluator2Name: '',
      score1: null,
      comment1: '',
      score2: null,
      comment2: '',
      rawAverage: null,
      finalScore: null,
      result: '',
      rank: null,
      updatedAt: new Date().toISOString(),
    }));
    if (cleared.length > 0) {
      await dbAdapter.saveCollectionBatch('projects', cleared);
    }
    return { deletedProjects: 0, deletedUsers: 0, clearedScores: cleared.length };
  }

  const targets = normalizedProjects.filter(
    (p) => (!campus || p.campus === campus) && (!round || p.round === round)
  );
  for (const p of targets) await dbAdapter.deleteDoc('projects', p.id);
  return { deletedProjects: targets.length, deletedUsers: 0, clearedScores: 0 };
}
