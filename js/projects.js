/**
 * NGS Project Hub — Projects CRUD, Auto-Code Generator,
 * Duplicate Student Detector, Completeness Checker & Eval Status Helpers
 */

import { dbAdapter, draftManager, generateId, requireFullBackup } from './firebase-config.js';
import {
  EVAL_PENDING,
  EVAL_READY,
  EVAL_REJECTED,
  EVAL_STATUSES,
  LEGACY_EVAL_PENALTY_20,
  PROJECT_MODULE_KEYS,
  QUICK_PENALTY,
  ROUNDS,
  canonicalProjectType,
  getSubjectCode,
  getSubjectEn,
  inferProjectModule,
  normalizeKhmerNameKey,
  normalizeText,
  toSafeUrl,
} from './constants.js';
import {
  canAddProject,
  canBulkManageProjects,
  canDeleteProject,
  canEditEvalStatus,
  canEditProject,
  canManageProjects,
  canResetData,
  canScreenProject,
  findUserReferences,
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
 * Ensure Step 2 evaluation/scoring fields exist with safe defaults.
 */
export function normalizeProjectRecord(p) {
  const isLegacyPenalty = p.evalStatus === LEGACY_EVAL_PENALTY_20;
  const evalStatus = isLegacyPenalty ? EVAL_READY : p.evalStatus || EVAL_PENDING;
  const penalty = Number(p.penalty) > 0 ? Number(p.penalty) : isLegacyPenalty ? QUICK_PENALTY : 0;
  const round = ROUNDS.includes(p.round) ? p.round : 'ជុំទី១';
  const projectType = canonicalProjectType(p.projectType);
  const module = inferProjectModule(p.module, projectType);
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
    supportNote: '',
    score1: null,
    comment1: '',
    score2: null,
    comment2: '',
    rawAverage: null,
    finalScore: null,
    result: '',
    rank: null,
    ...p,
    evalStatus,
    penalty,
    round,
    module,
    projectType,
    // Stage 1 note: always a string, never confused with the evaluators' comment1/2
    supportNote: typeof p.supportNote === 'string' ? p.supportNote : '',
    // Pages build HTML from the students list, so it must always be a list of objects
    students: Array.isArray(p.students) ? p.students.filter((s) => s && typeof s === 'object') : [],
  };
}

/**
 * Derive rawAverage, finalScore and result from the two scores, the penalty and the status:
 * - មិនអាចវាយតម្លៃបាន: always ធ្លាក់, with no final score (so it is never ranked)
 * - រង់ចាំពិនិត្យ: score is calculated but there is no result yet
 * - វាយតម្លៃបាន: ជាប់ when finalScore >= 50, otherwise ធ្លាក់
 */
export function applyEvaluationRules(rawProject) {
  const p = normalizeProjectRecord(rawProject);
  const toNum = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const score1 = toNum(p.score1);
  const score2 = toNum(p.score2);
  const scores = [score1, score2].filter((v) => v !== null);
  const rawAverage = scores.length
    ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2))
    : null;

  let finalScore = rawAverage === null ? null : Number(Math.max(0, rawAverage - p.penalty).toFixed(2));
  let result = '';
  if (p.evalStatus === EVAL_REJECTED) {
    finalScore = null;
    result = 'ធ្លាក់';
  } else if (p.evalStatus === EVAL_READY && finalScore !== null) {
    result = finalScore >= 50 ? 'ជាប់' : 'ធ្លាក់';
  }

  return { ...p, score1, score2, rawAverage, finalScore, result };
}

function parsePenalty(value) {
  const num = Number(value || 0);
  if (Number.isNaN(num) || num < 0 || num > 100) {
    throw new Error('ពិន្ទុដកត្រូវតែជាលេខចន្លោះពី 0 ដល់ 100។');
  }
  return Number(num.toFixed(2));
}

/**
 * Compute summary counts by official module (project type; '' = unrecognized) and rounds (ជុំទី១ / ជុំទី២).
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

/** Canonical campus key (trimmed, upper-case) so ' bt ' and 'BT' match. */
export function normalizeCampusKey(campus) {
  return normalizeText(campus).toUpperCase();
}

/**
 * Canonical round label: accepts 'ជុំទី១', 'ជុំទី ១', 'ជុំទី1', '1', '១', '2' … Empty/unknown → default 'ជុំទី១'.
 */
export function normalizeRoundLabel(round) {
  const raw = normalizeText(String(round ?? ''));
  const digit = raw.replace(/[១-៩]/g, (d) => String('១២៣៤៥៦៧៨៩'.indexOf(d) + 1)).match(/[1-9]/);
  const label = digit ? ROUND_LABELS_BY_DIGIT[digit[0]] : '';
  return label || (ROUNDS.includes(raw) ? raw : 'ជុំទី១');
}
const ROUND_LABELS_BY_DIGIT = Object.fromEntries(ROUNDS.map((r, i) => [String(i + 1), r]));

/**
 * Sort: campus -> round -> Excel row order (projects without `order` come after ordered ones)
 * -> natural code order (Ba-HL-2 before Ba-HL-10).
 */
export function compareProjectsByExcelOrder(a, b) {
  const campusCmp = normalizeCampusKey(a.campus).localeCompare(normalizeCampusKey(b.campus));
  if (campusCmp) return campusCmp;
  const roundCmp = ROUNDS.indexOf(normalizeRoundLabel(a.round)) - ROUNDS.indexOf(normalizeRoundLabel(b.round));
  if (roundCmp) return roundCmp;
  const hasA = Number.isFinite(a.order);
  const hasB = Number.isFinite(b.order);
  if (hasA !== hasB) return hasA ? -1 : 1;
  if (hasA && a.order !== b.order) return a.order - b.order;
  return String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });
}

/**
 * Fetch projects scoped by user role (mentor sees only their own mentored projects).
 */
export async function listProjectsForUser(user, forceRefresh = false) {
  const all = (await dbAdapter.getCollection('projects', forceRefresh))
    .map(normalizeProjectRecord)
    .sort(compareProjectsByExcelOrder);
  if (isMentor(user)) {
    return all.filter((p) => p.mentorId === user.id);
  }
  return all;
}

/** JSON text with sorted object keys, for comparing two values regardless of key order. */
export function stableStringify(value) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v
  );
}

/** The fields the project form owns, cleaned the same way for the submitted form and the one it opened with. */
function pickFormFields(source, fallbackCampus) {
  const subjectKm = normalizeText(source.subjectKm);
  const projectType = canonicalProjectType(source.projectType);
  return {
    campus: source.campus || fallbackCampus || 'BT',
    round: normalizeText(source.round) || 'ជុំទី១',
    module: inferProjectModule(source.module, projectType),
    evalStatus: normalizeText(source.evalStatus) || 'រង់ចាំពិនិត្យ',
    code: normalizeText(source.code),
    subjectKm,
    subjectEn: normalizeText(source.subjectEn) || getSubjectEn(subjectKm),
    mentorId: source.mentorId || '',
    mentorNameKm: normalizeText(source.mentorNameKm),
    mentorNameEn: normalizeText(source.mentorNameEn),
    mentorGender: normalizeText(source.mentorGender) || 'ប្រុស',
    mentorPhone: normalizeText(source.mentorPhone),
    topicKm: normalizeText(source.topicKm),
    topicEn: normalizeText(source.topicEn),
    projectType,
    students: (source.students || [])
      .slice(0, 4)
      .map((s) => ({
        nameKm: normalizeText(s.nameKm),
        nameEn: normalizeText(s.nameEn),
        gender: normalizeText(s.gender) || 'ប្រុស',
        className: normalizeText(s.className),
      }))
      .filter((s) => s.nameKm || s.nameEn),
    reportLink: normalizeText(source.reportLink),
    shortList: normalizeText(source.shortList) || 'រង់ចាំពិនិត្យ',
  };
}

/**
 * Create or update a project with lock enforcement, auto-code, completeness & duplicate check.
 *
 * An existing project is read fresh from the server and only the fields the user changed in the form
 * are written, so scores, committee assignments and other people's edits are never overwritten.
 * `base` is what the form showed when it opened.
 */
export async function saveProject(projectInput, user, settings, { base = null } = {}) {
  const allProjects = (await dbAdapter.getCollection('projects')).map(normalizeProjectRecord);
  let existing = null;
  if (projectInput.id) {
    const fresh = await dbAdapter.getDocFresh('projects', projectInput.id);
    if (!fresh) throw new Error('រកមិនឃើញគម្រោងទេ។ គម្រោងនេះប្រហែលត្រូវបានលុបរួចហើយ។');
    existing = normalizeProjectRecord(fresh);
  }

  if (existing) {
    if (!canEditProject(user, existing, settings)) {
      throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិកែប្រែគម្រោងនេះទេ។');
    }
  } else {
    if (!canAddProject(user, settings)) {
      throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិបន្ថែមគម្រោងថ្មីទេ។');
    }
  }

  const form = pickFormFields(projectInput, user.campus);
  let changes = form;
  if (existing) {
    const before = pickFormFields(base || existing, user.campus);
    changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => stableStringify(value) !== stableStringify(before[key]))
    );
    // Keep the mentor unless a new one was explicitly chosen; a mentor can never reassign
    if (isMentor(user) || !form.mentorId) delete changes.mentorId;
    if (!canEditEvalStatus(user)) delete changes.evalStatus;
  }
  const merged = { ...(existing || {}), ...changes };

  const duplicates = detectDuplicateStudents(merged.students, merged.campus, allProjects, existing?.id || null);
  if (duplicates.length > 0) {
    const err = new Error('DUPLICATE_STUDENTS');
    err.code = 'DUPLICATE_STUDENTS';
    err.conflicts = duplicates;
    throw err;
  }

  const newCode = () =>
    generateProjectCode(merged.subjectKm, merged.mentorNameEn, allProjects, existing?.id || null);
  const updatedAt = new Date().toISOString();
  let saved;

  const needsConnection = () =>
    new Error('ត្រូវការអ៊ីនធឺណិត ដើម្បីពិនិត្យកុំឱ្យកូដគម្រោងជាន់គ្នា។ ទិន្នន័យព្រាងនៅរក្សាទុក — សូមចុច Save ម្តងទៀតពេលភ្ជាប់បានវិញ។');
  const offline = () => !dbAdapter.isDemoMode && typeof navigator !== 'undefined' && navigator.onLine === false;
  const checkedOnline = async (action) => {
    if (offline()) throw needsConnection();
    try {
      return await action();
    } catch (err) {
      if (err.code === 'unavailable') throw needsConnection();
      throw err;
    }
  };

  if (existing) {
    const write = { ...changes, updatedAt };
    if ('code' in write && !write.code) write.code = newCode();
    const codeMoved =
      ('code' in write && write.code !== existing.code) || ('campus' in write && write.campus !== existing.campus);
    if (codeMoved) {
      const taken = await checkedOnline(() =>
        dbAdapter.isProjectCodeTaken(merged.campus, write.code || existing.code, existing.id)
      );
      if (taken) {
        throw new Error(`កូដគម្រោង ${write.code || existing.code} មានគេប្រើរួចហើយ។ សូមចុច ↻ ដើម្បីបង្កើតកូដថ្មី។`);
      }
    }
    if (write.students) write.studentCount = write.students.length;
    if (write.evalStatus) {
      const evaluated = applyEvaluationRules(merged);
      for (const key of ['penalty', 'rawAverage', 'finalScore', 'result']) write[key] = evaluated[key];
    }
    const { isComplete } = evaluateCompleteness(merged);
    if (isComplete !== existing.isComplete) write.isComplete = isComplete;

    await dbAdapter.mergeDocFields('projects', existing.id, write);
    saved = normalizeProjectRecord({ ...existing, ...write });
  } else {
    const record = applyEvaluationRules({
      ...form,
      id: generateId('prj'),
      code: form.code || newCode(),
      evalStatus: canEditEvalStatus(user) ? form.evalStatus : 'រង់ចាំពិនិត្យ',
      // A manager who picks no mentor leaves it unassigned rather than becoming the mentor
      mentorId: isMentor(user) ? user.id : form.mentorId,
      studentCount: form.students.length,
      penalty: 0,
      updatedAt,
    });
    record.isComplete = evaluateCompleteness(record).isComplete;
    // Only a manager's new project inherits the mentor's Support Committee. A mentor's own registration
    // must keep supportCommitteeId '' (firestore.rules: isCleanNewMentorProject), so it waits for a manager.
    if (canManageProjects(user)) {
      const inherited = getInheritedSupport(record, await dbAdapter.getCollection('support').catch(() => []));
      if (inherited) Object.assign(record, inherited);
    }
    // supportNote only exists once Stage 1 writes it, so a new document stays valid under older rules too
    if (!record.supportNote) delete record.supportNote;
    // M11: the form's code comes from this browser's copy; a code taken meanwhile gets the next number
    saved = await checkedOnline(() => dbAdapter.createProject(record));
  }

  // Layer 1: Clear local draft once confirmed saved
  draftManager.clearDraft(existing ? `project_${existing.id}` : 'project_new');
  draftManager.clearDraft(`project_${saved.id}`);
  return saved;
}

/**
 * Update evaluation status and/or penalty of one project (Admin & Vice-Admin).
 * Reads the latest document and writes only the evaluation fields, so scores are never overwritten.
 */
export async function updateProjectEvaluation(projectId, updates, user) {
  if (!canEditEvalStatus(user)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចកំណត់ស្ថានភាពវាយតម្លៃបាន។');
  }
  const fresh = await dbAdapter.getDocFresh('projects', projectId);
  if (!fresh) throw new Error('រកមិនឃើញគម្រោងទេ។');
  const current = normalizeProjectRecord(fresh);

  const next = applyEvaluationRules({
    ...current,
    evalStatus: updates.evalStatus || current.evalStatus,
    penalty: updates.penalty === undefined ? current.penalty : parsePenalty(updates.penalty),
  });
  const saved = await dbAdapter.mergeDocFields('projects', projectId, {
    evalStatus: next.evalStatus,
    penalty: next.penalty,
    rawAverage: next.rawAverage,
    finalScore: next.finalScore,
    result: next.result,
    updatedAt: new Date().toISOString(),
  });
  return normalizeProjectRecord(saved);
}

/**
 * Support Committee member already chosen for this project's mentor (`ngs_support` doc
 * `sup_{round}_{mentorKey}`, mentorKey = mentorId, else the mentor's Khmer / English name).
 * Returns { supportCommitteeId, supportCommitteeName } or null: no assignment, or it would make the
 * mentor their own support.
 */
export function getInheritedSupport(project, supportDocs = []) {
  const round = project?.round || 'ជុំទី១';
  const keys = [project?.mentorId, project?.mentorNameKm, project?.mentorNameEn].filter(Boolean);
  if (keys.length === 0) return null;
  const doc = supportDocs.find((d) => d.round === round && d.supportCommitteeId && keys.includes(d.mentorId));
  if (!doc) return null;
  const supName = doc.supportCommitteeName || '';
  const sameName = [project.mentorNameKm, project.mentorNameEn].some(
    (n) => normalizeKhmerNameKey(n) && normalizeKhmerNameKey(n) === normalizeKhmerNameKey(supName)
  );
  if (doc.supportCommitteeId === project.mentorId || sameName) return null;
  return { supportCommitteeId: doc.supportCommitteeId, supportCommitteeName: supName };
}

export const SUPPORT_NOTE_MAX = 500;

/**
 * Stage 1 (preliminary screening) in ONE write: status, penalty and the screening note, plus the totals
 * that follow from them. Scores, comments, rubrics and forms are never touched.
 * Support Committee members may only toggle the penalty 0 <-> 20, and keep a manager's custom penalty as it is.
 */
export async function submitPreliminaryScreening(projectId, { evalStatus, penalty, supportNote } = {}, user) {
  const fresh = await dbAdapter.getDocFresh('projects', projectId);
  if (!fresh) throw new Error('រកមិនឃើញគម្រោងទេ។');
  const current = normalizeProjectRecord(fresh);

  if (!canScreenProject(user, current)) {
    throw new Error('មានតែគណៈកម្មការជួយគាំទ្រនៃគម្រោងនេះ ឬប្រធាន/អនុប្រធាន (ដែលមិនមែនគ្រូដឹកនាំគម្រោងនេះ) ប៉ុណ្ណោះដែលអាចវាយតម្លៃបឋមបាន។');
  }
  if (!EVAL_STATUSES.includes(evalStatus)) {
    throw new Error('ស្ថានភាពវាយតម្លៃមិនត្រឹមត្រូវ។');
  }

  const isManager = canManageProjects(user);
  let nextPenalty = current.penalty;
  if (penalty !== undefined) {
    const requested = parsePenalty(penalty);
    const customLocked = current.penalty !== 0 && current.penalty !== QUICK_PENALTY;
    if (requested !== current.penalty && !isManager) {
      if (customLocked) {
        throw new Error(`ពិន្ទុដក ${current.penalty} ត្រូវបានកំណត់ដោយប្រធាន/អនុប្រធាន។ អ្នកមិនអាចកែវាបានទេ។`);
      }
      if (requested !== 0 && requested !== QUICK_PENALTY) {
        throw new Error('គណៈកម្មការជួយគាំទ្រអាចដកពិន្ទុបានតែ ០ ឬ ២០ ពិន្ទុប៉ុណ្ណោះ។');
      }
    }
    nextPenalty = requested;
  }

  let nextNote = current.supportNote;
  if (supportNote !== undefined) {
    if (typeof supportNote !== 'string') throw new Error('កំណត់ចំណាំត្រូវតែជាអក្សរ។');
    nextNote = supportNote.trim();
    if (nextNote.length > SUPPORT_NOTE_MAX) {
      throw new Error(`កំណត់ចំណាំវែងពេក (អតិបរមា ${SUPPORT_NOTE_MAX} តួអក្សរ)។`);
    }
  }

  const next = applyEvaluationRules({ ...current, evalStatus, penalty: nextPenalty });
  const saved = await dbAdapter.mergeDocFields('projects', projectId, {
    evalStatus: next.evalStatus,
    penalty: next.penalty,
    supportNote: nextNote,
    rawAverage: next.rawAverage,
    finalScore: next.finalScore,
    result: next.result,
    updatedAt: new Date().toISOString(),
  });
  return normalizeProjectRecord(saved);
}

export function updateProjectEvalStatus(projectId, evalStatus, user) {
  return updateProjectEvaluation(projectId, { evalStatus }, user);
}

/**
 * Save only the Google Drive report link (project managers, or the mentor while registration is open).
 * An empty value removes the link.
 */
export async function updateProjectReportLink(projectId, link, user, settings) {
  const fresh = await dbAdapter.getDocFresh('projects', projectId);
  if (!fresh) throw new Error('រកមិនឃើញគម្រោងទេ។');
  if (!canEditProject(user, fresh, settings)) {
    throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិកែប្រែគម្រោងនេះទេ។');
  }
  const reportLink = normalizeText(link) ? toSafeUrl(link) : '';
  if (normalizeText(link) && !reportLink) {
    throw new Error('តំណភ្ជាប់មិនត្រឹមត្រូវ។ សូមបិទភ្ជាប់តំណដែលចាប់ផ្តើមដោយ https://');
  }
  return dbAdapter.mergeDocFields('projects', projectId, {
    reportLink,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Bulk-set evalStatus = "វាយតម្លៃបាន" for all complete projects in a given round that are currently "រង់ចាំពិនិត្យ".
 */
/** Merge only the evaluation-derived fields of an evaluated record (never touches scores/evaluators). */
function pickEvaluationFields(p, extra = {}) {
  return {
    evalStatus: p.evalStatus,
    penalty: p.penalty,
    rawAverage: p.rawAverage,
    finalScore: p.finalScore,
    result: p.result,
    ...extra,
    updatedAt: new Date().toISOString(),
  };
}

async function mergeFieldsForProjects(projects, buildFields) {
  await Promise.all(projects.map((p) => dbAdapter.mergeDocFields('projects', p.id, buildFields(p))));
}

export async function bulkApproveCompleteProjects(round, user) {
  if (!canEditEvalStatus(user)) {
    throw new Error('គ្មានសិទ្ធិអនុវត្តសកម្មភាពនេះទេ។');
  }
  const all = (await dbAdapter.getCollection('projects', true)).map(normalizeProjectRecord);
  const toUpdate = all.filter(
    (p) =>
      (!round || p.round === round) &&
      p.isComplete &&
      p.evalStatus === EVAL_PENDING
  );
  if (toUpdate.length === 0) return 0;

  const updated = toUpdate.map((p) => applyEvaluationRules({ ...p, evalStatus: EVAL_READY }));
  await mergeFieldsForProjects(updated, (p) => pickEvaluationFields(p));
  return updated.length;
}

export async function deleteProject(projectId, user, settings, { confirmBackup } = {}) {
  const allProjects = await dbAdapter.getCollection('projects');
  const existing = allProjects.find((p) => p.id === projectId);
  if (!existing) throw new Error('រកមិនឃើញគម្រោងទេ។');
  if (!canDeleteProject(user, existing, settings)) {
    throw new Error('ការចុះឈ្មោះត្រូវបានបិទ ឬអ្នកគ្មានសិទ្ធិលុបគម្រោងនេះទេ។');
  }
  await requireFullBackup(user, confirmBackup);
  return dbAdapter.deleteDoc('projects', projectId);
}

/**
 * Bulk update evalStatus, penalty and/or round on selected project IDs (Admin & Vice-Admin only).
 */
export async function bulkUpdateSelectedProjects(projectIds = [], updates = {}, actor) {
  if (!canBulkManageProjects(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចកែប្រែជាក្រុមបាន។');
  }
  if (!projectIds.length) return 0;

  const idSet = new Set(projectIds);
  const all = (await dbAdapter.getCollection('projects', true)).map(normalizeProjectRecord);
  const targets = all.filter((p) => idSet.has(p.id));
  if (targets.length === 0) return 0;

  const nextDocs = targets.map((p) =>
    applyEvaluationRules({
      ...p,
      evalStatus: updates.evalStatus || p.evalStatus,
      round: updates.round || p.round,
      penalty: updates.penalty === undefined ? p.penalty : parsePenalty(updates.penalty),
    })
  );

  await mergeFieldsForProjects(nextDocs, (p) => pickEvaluationFields(p, { round: p.round }));
  return nextDocs.length;
}

export const RESET_CONFIRM_PHRASE = 'delete';

/**
 * Preview how many records & which codes will be affected by a Data Reset / Cleanup scope.
 * Scopes: 'demo' | 'selected' | 'scores' | 'all'
 */
export function previewDataCleanup({ scope, selectedIds = [], campus = '', round = '' }, allProjects = [], allUsers = [], currentUserId = '') {
  const normalizedProjects = allProjects.map(normalizeProjectRecord);

  if (scope === 'demo') {
    const demoProjects = normalizedProjects.filter((p) => String(p.id || '').startsWith('prj_demo_'));
    const keptProjects = normalizedProjects.filter((p) => !demoProjects.includes(p));
    const demoUsers = allUsers.filter(
      (u) =>
        u.id !== currentUserId &&
        /^usr_(mentor|vice|admin)_0\d$/.test(String(u.id || '')) &&
        findUserReferences(u.id, keptProjects).length === 0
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
 * Enforces confirmChecked === true AND confirmText === 'delete' (case-insensitive, zero-width chars ignored).
 */
const DELETE_CHUNK_SIZE = 10;

/** Delete docs in parallel chunks (Promise.all per chunk) instead of one-by-one. */
async function deleteDocsInChunks(collectionName, ids) {
  for (let i = 0; i < ids.length; i += DELETE_CHUNK_SIZE) {
    await Promise.all(ids.slice(i, i + DELETE_CHUNK_SIZE).map((id) => dbAdapter.deleteDoc(collectionName, id)));
  }
}

/** Delete projects plus every mentor report that belongs to them (no orphaned reports). */
async function deleteProjectsWithReports(projectIds) {
  const idSet = new Set(projectIds);
  const reports = await dbAdapter.getCollection('mentorReports', true);
  const reportIds = reports.filter((r) => idSet.has(r.projectId)).map((r) => r.id);
  await deleteDocsInChunks('projects', projectIds);
  await deleteDocsInChunks('mentorReports', reportIds);
  return reportIds.length;
}

export async function executeDataCleanup(
  { scope, selectedIds = [], campus = '', round = '', confirmChecked = false, confirmText = '', confirmBackup },
  actor
) {
  if (!canResetData(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចសម្អាត ឬលុបទិន្នន័យបាន។');
  }
  if (!confirmChecked || normalizeText(confirmText).toLowerCase() !== RESET_CONFIRM_PHRASE) {
    throw new Error(`សូមធីកប្រអប់បញ្ជាក់ និងវាយពាក្យ "${RESET_CONFIRM_PHRASE}" ឱ្យបានត្រឹមត្រូវ។`);
  }

  const [allProjects, allUsers] = await Promise.all([
    dbAdapter.getCollection('projects', true),
    dbAdapter.getCollection('users'),
  ]);
  const normalizedProjects = allProjects.map(normalizeProjectRecord);
  const backupFirst = async (count) => {
    if (count) await requireFullBackup(actor, confirmBackup);
  };

  if (scope === 'demo') {
    const demoProjects = normalizedProjects.filter((p) => String(p.id || '').startsWith('prj_demo_'));
    const keptProjects = normalizedProjects.filter((p) => !demoProjects.includes(p));
    const demoUsers = allUsers.filter(
      (u) =>
        u.id !== actor.id &&
        /^usr_(mentor|vice|admin)_0\d$/.test(String(u.id || '')) &&
        findUserReferences(u.id, keptProjects).length === 0
    );
    await backupFirst(demoProjects.length + demoUsers.length);
    const deletedReports = await deleteProjectsWithReports(demoProjects.map((p) => p.id));
    await deleteDocsInChunks('users', demoUsers.map((u) => u.id));
    return { deletedProjects: demoProjects.length, deletedUsers: demoUsers.length, deletedReports, clearedScores: 0 };
  }

  if (scope === 'selected') {
    const idSet = new Set(selectedIds);
    const targets = normalizedProjects.filter((p) => idSet.has(p.id));
    await backupFirst(targets.length);
    const deletedReports = await deleteProjectsWithReports(targets.map((p) => p.id));
    return { deletedProjects: targets.length, deletedUsers: 0, deletedReports, clearedScores: 0 };
  }

  if (scope === 'scores') {
    const targets = normalizedProjects.filter(
      (p) => (!campus || p.campus === campus) && (!round || p.round === round)
    );
    const clearedFields = {
      evaluator1Id: '',
      evaluator1Name: '',
      evaluator2Id: '',
      evaluator2Name: '',
      score1: null,
      comment1: '',
      score2: null,
      comment2: '',
      rubric1: null,
      rubric2: null,
      evalForm1: null,
      evalForm2: null,
      rawAverage: null,
      finalScore: null,
      result: '',
      rank: null,
    };
    await backupFirst(targets.length);
    await mergeFieldsForProjects(targets, () => ({ ...clearedFields, updatedAt: new Date().toISOString() }));
    return { deletedProjects: 0, deletedUsers: 0, clearedScores: targets.length };
  }

  const targets = normalizedProjects.filter(
    (p) => (!campus || p.campus === campus) && (!round || p.round === round)
  );
  await backupFirst(targets.length);
  const deletedReports = await deleteProjectsWithReports(targets.map((p) => p.id));
  return { deletedProjects: targets.length, deletedUsers: 0, deletedReports, clearedScores: 0 };
}
