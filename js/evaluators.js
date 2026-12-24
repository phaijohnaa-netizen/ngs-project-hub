/**
 * NGS Project Hub — Step 2: Evaluator Committee Auto-Assign, Manual Swap,
 * Workload Summary & Support Committee Assignment
 *
 * STRICT HARD RULES (MUST NEVER BE VIOLATED):
 *  1. evaluator is never the project's mentor (by id OR by Khmer name)
 *  2. evaluator1Id !== evaluator2Id
 *  3. auto-assign only uses own-subject, then related-subject evaluators
 */

import { dbAdapter } from './firebase-config.js';
import {
  canonicalSubjectKm,
  getCommitteeModule,
  getSubjectByKm,
  getSubjectRelation,
  isEligibleForEvaluation,
  normalizeKhmerNameKey,
  normalizeText,
} from './constants.js';
import { canManageCommittee } from './auth.js';
import { normalizeProjectRecord } from './projects.js';

/**
 * Conflict of interest: the evaluator is the project's mentor by id, or by Khmer name
 * (catches duplicate accounts and projects whose mentorId is empty).
 */
export function isProjectMentor(project, evaluator) {
  if (!project || !evaluator) return false;
  if (project.mentorId && evaluator.id === project.mentorId) return true;
  const mentorKey = normalizeKhmerNameKey(project.mentorNameKm || '');
  const evKey = normalizeKhmerNameKey(evaluator.nameKm || evaluator.name || '');
  return Boolean(mentorKey && evKey && mentorKey === evKey);
}

/**
 * Validate the hard conflict rules for a single project's evaluator assignment.
 * `users` lets the check also match the mentor by name; ids alone only match mentorId.
 */
export function validateEvaluatorPair(project, evaluator1Id, evaluator2Id, users = []) {
  const find = (id) => users.find((u) => u.id === id) || { id };
  if (evaluator1Id && isProjectMentor(project, find(evaluator1Id))) {
    return 'គណៈកម្មការវាយតម្លៃទី១ មិនអាចជាគ្រូដឹកនាំរបស់គម្រោងនេះបានទេ។';
  }
  if (evaluator2Id && isProjectMentor(project, find(evaluator2Id))) {
    return 'គណៈកម្មការវាយតម្លៃទី២ មិនអាចជាគ្រូដឹកនាំរបស់គម្រោងនេះបានទេ។';
  }
  if (evaluator1Id && evaluator2Id && evaluator1Id === evaluator2Id) {
    return 'គណៈកម្មការវាយតម្លៃទី១ និងទី២ ត្រូវតែជាមនុស្សពីរនាក់ផ្សេងគ្នា។';
  }
  return null;
}

/**
 * Deduplicate users in Evaluator Pool & Support Committee lists by normalized
 * Khmer/English name + campus so the same mentor never appears twice.
 * Optionally filters by campus (e.g., 'BT', 'YK', 'SW', or '' for all).
 */
export function deduplicateUsersPool(users = [], campusFilter = '') {
  const roleWeight = { system_admin: 400, project_lead: 300, vice_admin: 200, mentor: 100 };
  const scoreUser = (u) => {
    let s = roleWeight[u.role] || 50;
    const email = String(u.email || '').trim().toLowerCase();
    if (email && !email.startsWith('support.') && !email.startsWith('auto.')) s += 20;
    const subj = normalizeText(u.subjectKm);
    if (subj && subj !== 'ផ្សេងៗ' && subj !== '-') s += 10;
    if (normalizeText(u.nameEn)) s += 5;
    if (normalizeText(u.phone)) s += 5;
    return s;
  };

  const map = new Map();
  for (const u of users) {
    if (!u) continue;
    const uCampus = normalizeText(u.campus || '').toUpperCase();
    if (campusFilter && uCampus !== campusFilter.toUpperCase()) continue;

    const nameKey = normalizeKhmerNameKey(u.nameKm || u.name || u.nameEn || '');
    const key = nameKey ? `${nameKey}::${uCampus}` : String(u.id || u.email || Math.random());

    const existing = map.get(key);
    if (!existing || scoreUser(u) > scoreUser(existing)) {
      map.set(key, u);
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    String(a.nameKm || a.nameEn || '').localeCompare(String(b.nameKm || b.nameEn || ''))
  );
}

/**
 * Return allowed evaluator dropdown options for a given project & slot (1 or 2),
 * always excluding the project's mentor and the other assigned evaluator.
 * Each option carries `relation` ('own' | 'related' | 'unrelated') and the list is
 * ordered own → related → unrelated.
 */
export function getAllowedEvaluatorsForSlot(project, slot, evaluatorPool = [], module = getCommitteeModule(project)) {
  // A project only belongs to one committee: nobody is allowed on it from the other module's table
  if (getCommitteeModule(project) !== module) return [];
  const otherId = slot === 1 ? project.evaluator2Id : project.evaluator1Id;
  const rank = { own: 0, related: 1, unrelated: 2 };
  return deduplicateUsersPool(evaluatorPool)
    .filter((ev) => !isProjectMentor(project, ev) && (!otherId || ev.id !== otherId))
    .map((ev) => ({ ...ev, relation: getSubjectRelation(project.subjectKm, ev.subjectKm) }))
    .sort((a, b) => rank[a.relation] - rank[b.relation]);
}

/** True once either evaluator has entered a score; such a committee must not be replaced automatically. */
export function isScoredProject(p) {
  return [p.score1, p.score2].some((v) => v !== null && v !== undefined && v !== '');
}

/**
 * Pure strict-subject Auto-Assign Algorithm.
 * Per slot: Tier A (own subject) → Tier B (related subject) → otherwise left empty.
 * Never uses an evaluator from an unrelated subject or the project's own mentor.
 * Inside a tier the least-loaded evaluator wins (totalLoad → slotLoad → id); mentors with the
 * most projects are scheduled first. Only eligible (វាយតម្លៃបាន, incl. penalised) unscored
 * projects are touched.
 * Returns { projects, warnings } — warnings list projects with unfilled slots and why.
 */
export function computeAutoAssignments(projects = [], selectedEvaluators = [], round = '', module = 'general') {
  const inScope = projects
    .map(normalizeProjectRecord)
    .filter(
      (p) =>
        (!round || p.round === round) &&
        getCommitteeModule(p) === module &&
        isEligibleForEvaluation(p.evalStatus)
    );

  if (inScope.length === 0) {
    throw new Error('មិនមានគម្រោងដែលមានស្ថានភាព "វាយតម្លៃបាន" សម្រាប់ចាត់តាំងទេ។');
  }

  const eligible = inScope.filter((p) => !isScoredProject(p));
  if (eligible.length === 0) {
    throw new Error('គម្រោងទាំងអស់មានពិន្ទុរួចហើយ ដូច្នេះមិនមានគណៈកម្មការណាត្រូវផ្លាស់ប្តូរទេ។');
  }

  if (selectedEvaluators.length < 1) {
    throw new Error('សូមជ្រើសរើសគណៈកម្មការវាយតម្លៃយ៉ាងតិច ១ នាក់។');
  }

  // Count how many eligible projects each mentor owns so heavy mentors are scheduled first
  const mentorClubCounts = new Map();
  for (const p of eligible) {
    const key = p.mentorId || p.mentorNameKm || p.id;
    mentorClubCounts.set(key, (mentorClubCounts.get(key) || 0) + 1);
  }

  const ordered = [...eligible].sort((a, b) => {
    const ca = mentorClubCounts.get(a.mentorId || a.mentorNameKm || a.id) || 0;
    const cb = mentorClubCounts.get(b.mentorId || b.mentorNameKm || b.id) || 0;
    if (cb !== ca) return cb - ca;
    return (a.code || '').localeCompare(b.code || '');
  });

  const totalLoad = new Map();
  const slot1Load = new Map();
  const slot2Load = new Map();
  selectedEvaluators.forEach((ev) => {
    totalLoad.set(ev.id, 0);
    slot1Load.set(ev.id, 0);
    slot2Load.set(ev.id, 0);
  });
  // Committees kept on scored projects still count towards each evaluator's workload
  for (const p of inScope.filter(isScoredProject)) {
    [[p.evaluator1Id, slot1Load], [p.evaluator2Id, slot2Load]].forEach(([id, slotLoad]) => {
      if (!totalLoad.has(id)) return;
      totalLoad.set(id, totalLoad.get(id) + 1);
      slotLoad.set(id, slotLoad.get(id) + 1);
    });
  }

  const warnings = [];
  const pickLeastLoaded = (list, slotLoad) =>
    [...list].sort((a, b) => {
      const diffTotal = totalLoad.get(a.id) - totalLoad.get(b.id);
      if (diffTotal !== 0) return diffTotal;
      const diffSlot = slotLoad.get(a.id) - slotLoad.get(b.id);
      if (diffSlot !== 0) return diffSlot;
      return a.id.localeCompare(b.id);
    })[0] || null;

  const assignedProjects = ordered.map((proj) => {
    const projSubject = canonicalSubjectKm(proj.subjectKm);
    const notMentor = selectedEvaluators.filter((ev) => !isProjectMentor(proj, ev));
    const tierOf = (ev) => getSubjectRelation(proj.subjectKm, ev.subjectKm);

    // Strict tiers: own subject first, then related; unrelated evaluators are never used
    const pickForSlot = (excludeId, slotLoad) => {
      const pool = notMentor.filter((ev) => ev.id !== excludeId);
      return (
        pickLeastLoaded(pool.filter((ev) => tierOf(ev) === 'own'), slotLoad) ||
        pickLeastLoaded(pool.filter((ev) => tierOf(ev) === 'related'), slotLoad)
      );
    };

    const ev1 = pickForSlot(null, slot1Load);
    if (ev1) {
      totalLoad.set(ev1.id, totalLoad.get(ev1.id) + 1);
      slot1Load.set(ev1.id, slot1Load.get(ev1.id) + 1);
    }
    const ev2 = pickForSlot(ev1?.id, slot2Load);
    if (ev2) {
      totalLoad.set(ev2.id, totalLoad.get(ev2.id) + 1);
      slot2Load.set(ev2.id, slot2Load.get(ev2.id) + 1);
    }

    const conflictErr = validateEvaluatorPair(proj, ev1?.id, ev2?.id, selectedEvaluators);
    if (conflictErr) {
      throw new Error(`Conflict detected on ${proj.code}: ${conflictErr}`);
    }

    const missing = [!ev1 && 1, !ev2 && 2].filter(Boolean);
    if (missing.length) {
      let reason;
      if (!projSubject) {
        reason = `មុខវិជ្ជារបស់គម្រោង "${proj.subjectKm || '-'}" មិនស្គាល់`;
      } else if (notMentor.length === 0) {
        reason = 'គណៈកម្មការទាំងអស់ក្នុងបញ្ជីជាគ្រូដឹកនាំរបស់គម្រោងនេះ';
      } else {
        const qualified = notMentor.filter((ev) => tierOf(ev) !== 'unrelated').length;
        reason = `មានគណៈកម្មការមុខវិជ្ជា "${projSubject}" ឬមុខវិជ្ជាពាក់ព័ន្ធត្រឹម ${qualified} នាក់ (ត្រូវការ ២ នាក់)`;
      }
      warnings.push({
        projectId: proj.id,
        code: proj.code,
        subjectKm: proj.subjectKm,
        missingSlots: missing,
        message: `${proj.code} (${proj.subjectKm || '-'}) · ខ្វះ គ.ក ទី${missing.join(' និង ')} · ${reason}`,
      });
    }

    return {
      ...proj,
      evaluator1Id: ev1?.id || '',
      evaluator1Name: ev1 ? ev1.nameKm || ev1.nameEn : '',
      evaluator2Id: ev2?.id || '',
      evaluator2Name: ev2 ? ev2.nameKm || ev2.nameEn : '',
      updatedAt: new Date().toISOString(),
    };
  });

  return { projects: assignedProjects, warnings };
}

/** Patches holding only the id and the listed fields, so a write never carries scores or other data. */
function pickProjectFields(projects, fields) {
  return projects.map((p) => Object.fromEntries(['id', ...fields].map((key) => [key, p[key]])));
}

const SUPPORT_FIELDS = ['supportCommitteeId', 'supportCommitteeName', 'updatedAt'];

/**
 * Run Auto-Assign and persist all updated projects in a single batch write.
 * `confirmPlan({ assign, replace, skipped })` must approve first; returns null when it does not.
 */
export async function runAutoAssignEvaluators(selectedEvaluatorIds = [], round = '', actor, { confirmPlan, module = 'general' } = {}) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចចាត់តាំងគណៈកម្មការបាន។');
  }

  const [allProjects, allUsers] = await Promise.all([
    dbAdapter.getCollection('projects', true),
    dbAdapter.getCollection('users'),
  ]);

  const idSet = new Set(selectedEvaluatorIds);
  const selectedEvaluators = allUsers.filter((u) => idSet.has(u.id));

  const planPreview = computeAutoAssignments(allProjects, selectedEvaluators, round, module);
  const planned = planPreview.projects;
  const plannedIds = new Set(planned.map((p) => p.id));
  const inScope = allProjects
    .map(normalizeProjectRecord)
    .filter((p) => (!round || p.round === round) && getCommitteeModule(p) === module && isEligibleForEvaluation(p.evalStatus));
  const approved = confirmPlan && (await confirmPlan({
    assign: planned.length,
    warnings: planPreview.warnings,
    replace: inScope.filter((p) => plannedIds.has(p.id) && (p.evaluator1Id || p.evaluator2Id)).length,
    skipped: inScope.filter(isScoredProject).length,
  }));
  if (!approved) return null;

  // Read again: a score may have arrived while the question was open
  const final = computeAutoAssignments(
    await dbAdapter.getCollection('projects', true), selectedEvaluators, round, module
  );
  const updatedProjects = final.projects;
  await dbAdapter.mergeCollectionBatch(
    'projects',
    pickProjectFields(updatedProjects, ['evaluator1Id', 'evaluator1Name', 'evaluator2Id', 'evaluator2Name', 'updatedAt'])
  );
  return { projects: updatedProjects, warnings: final.warnings };
}

/**
 * Manually swap Evaluator 1 or Evaluator 2 on a single project with strict conflict validation.
 */
export async function manualSwapEvaluator(projectId, slot, evaluatorId, actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចកែប្រែគណៈកម្មការបាន។');
  }

  const [freshDoc, allUsers] = await Promise.all([
    dbAdapter.getDocFresh('projects', projectId),
    dbAdapter.getCollection('users'),
  ]);

  if (!freshDoc) throw new Error('រកមិនឃើញគម្រោងទេ។');
  const target = normalizeProjectRecord(freshDoc);
  const slotNo = slot === 1 ? 1 : 2;

  const evUser = evaluatorId ? allUsers.find((u) => u.id === evaluatorId) : null;
  const nextEval1Id = slotNo === 1 ? (evUser?.id || '') : target.evaluator1Id;
  const nextEval2Id = slotNo === 2 ? (evUser?.id || '') : target.evaluator2Id;

  const conflictErr = validateEvaluatorPair(target, nextEval1Id, nextEval2Id, allUsers);
  if (conflictErr) {
    throw new Error(conflictErr);
  }

  const fields = {
    [`evaluator${slotNo}Id`]: evUser?.id || '',
    [`evaluator${slotNo}Name`]: evUser ? (evUser.nameKm || evUser.nameEn) : '',
    updatedAt: new Date().toISOString(),
  };
  await dbAdapter.mergeDocFields('projects', projectId, fields);
  return { ...target, ...fields };
}

/**
 * Calculate Workload Summary per Evaluator (matching the official PDF summary).
 */
export function computeEvaluatorWorkload(projects = [], users = [], round = '') {
  const userById = new Map(users.map((u) => [u.id, u]));
  const statsMap = new Map();

  const ensureEntry = (id, fallbackName) => {
    if (!id) return null;
    if (!statsMap.has(id)) {
      const u = userById.get(id);
      statsMap.set(id, {
        evaluatorId: id,
        nameKm: u?.nameKm || fallbackName || id,
        nameEn: u?.nameEn || '',
        subjectKm: u?.subjectKm || '-',
        eval1Count: 0,
        eval2Count: 0,
        totalClubs: 0,
      });
    }
    return statsMap.get(id);
  };

  for (const raw of projects) {
    const p = normalizeProjectRecord(raw);
    if (round && p.round !== round) continue;
    if (!isEligibleForEvaluation(p.evalStatus)) continue;

    if (p.evaluator1Id) {
      const e1 = ensureEntry(p.evaluator1Id, p.evaluator1Name);
      e1.eval1Count++;
      e1.totalClubs++;
    }
    if (p.evaluator2Id) {
      const e2 = ensureEntry(p.evaluator2Id, p.evaluator2Name);
      e2.eval2Count++;
      e2.totalClubs++;
    }
  }

  return Array.from(statsMap.values()).sort((a, b) => {
    if (b.totalClubs !== a.totalClubs) return b.totalClubs - a.totalClubs;
    return a.nameKm.localeCompare(b.nameKm);
  });
}

// ==================== SUPPORT COMMITTEE (គណៈកម្មការជួយគាំទ្រ) ====================

/**
 * Aggregate unique Mentors with their subject and total club count for a round.
 */
function canonicalSubjectKey(subjectKm) {
  const found = getSubjectByKm(subjectKm);
  return found ? found.km : normalizeText(subjectKm);
}

/**
 * Conflict of interest: true when the support member is the project's (or mentor row's) own mentor.
 * Matches by user id, or by normalized Khmer/English name to catch duplicate accounts.
 */
export function isOwnSupportProject(project, member) {
  if (!project || !member) return false;
  if (project.mentorId && project.mentorId === member.id) return true;
  return ['Km', 'En'].some((lang) => {
    const mentorKey = normalizeKhmerNameKey(project[`mentorName${lang}`]);
    return Boolean(mentorKey) && mentorKey === normalizeKhmerNameKey(member[`name${lang}`]);
  });
}

/**
 * Aggregate Mentors with their subject, club count, and Support Committee assignment for a round.
 * Supports both mentor-level `support` docs and project-level `supportCommitteeId` (including older split data).
 */
export function groupMentorsForSupport(projects = [], supportAssignments = [], round = 'ជុំទី១') {
  const rowMap = new Map();
  const supportByMentor = new Map();

  for (const s of supportAssignments) {
    if (!round || s.round === round) {
      if (!supportByMentor.has(s.mentorId)) {
        supportByMentor.set(s.mentorId, s);
      }
    }
  }

  for (const raw of projects) {
    const p = normalizeProjectRecord(raw);
    if (round && p.round !== round) continue;
    const mentorKey = p.mentorId || p.mentorNameKm || p.mentorNameEn;
    if (!mentorKey) continue;

    const savedSup = supportByMentor.get(mentorKey);
    // Ignore previously saved self-support assignments
    const fallbackSup = isOwnSupportProject(p, { id: savedSup?.supportCommitteeId, nameKm: savedSup?.supportCommitteeName })
      ? null
      : savedSup;
    const supId = p.supportCommitteeId || fallbackSup?.supportCommitteeId || '';
    const supName = p.supportCommitteeName || fallbackSup?.supportCommitteeName || '';
    const rowKey = supId ? `${mentorKey}__${supId}` : mentorKey;

    if (!rowMap.has(rowKey)) {
      rowMap.set(rowKey, {
        mentorId: mentorKey,
        mentorNameKm: p.mentorNameKm || p.mentorNameEn || '-',
        mentorNameEn: p.mentorNameEn || '',
        subjectKm: p.subjectKm || '-',
        clubCount: 0,
        supportCommitteeId: supId,
        supportCommitteeName: supName,
      });
    }
    rowMap.get(rowKey).clubCount++;
  }

  return Array.from(rowMap.values()).sort((a, b) => {
    if (b.clubCount !== a.clubCount) return b.clubCount - a.clubCount;
    return a.mentorNameKm.localeCompare(b.mentorNameKm);
  });
}

/**
 * Assign a Support Committee member to a specific mentor for a round.
 */
export async function assignSupportCommittee(mentorRecord, supportUserId, round = 'ជុំទី១', actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចចាត់តាំងគណៈកម្មការជួយគាំទ្របាន។');
  }

  const [users, projects] = await Promise.all([
    dbAdapter.getCollection('users'),
    dbAdapter.getCollection('projects', true),
  ]);
  const supUser = supportUserId ? users.find((u) => u.id === supportUserId) : null;
  const supId = supUser?.id || '';
  const supName = supUser ? (supUser.nameKm || supUser.nameEn) : '';

  if (supUser && isOwnSupportProject(mentorRecord, supUser)) {
    throw new Error('សមាជិកគណៈកម្មការជួយគាំទ្រ មិនអាចគាំទ្រគម្រោងដែលខ្លួនជាគ្រូដឹកនាំបានទេ។');
  }

  const mentorProjects = projects
    .map(normalizeProjectRecord)
    .filter((p) => (!round || p.round === round) && (p.mentorId || p.mentorNameKm || p.mentorNameEn) === mentorRecord.mentorId)
    .map((p) => ({
      ...p,
      supportCommitteeId: supId,
      supportCommitteeName: supName,
      updatedAt: new Date().toISOString(),
    }));
  if (mentorProjects.length > 0) {
    await dbAdapter.mergeCollectionBatch('projects', pickProjectFields(mentorProjects, SUPPORT_FIELDS));
  }

  const docId = `sup_${round}_${mentorRecord.mentorId}`;
  return dbAdapter.saveDoc('support', {
    id: docId,
    round,
    mentorId: mentorRecord.mentorId,
    mentorNameKm: mentorRecord.mentorNameKm,
    subjectKm: mentorRecord.subjectKm,
    clubCount: mentorRecord.clubCount,
    supportCommitteeId: supId,
    supportCommitteeName: supName,
    updatedAt: new Date().toISOString(),
  });
}

/** Fisher-Yates shuffle (returns a new array). */
function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Largest gap in total projects between members before subject matches are traded for balance
const SUPPORT_MAX_SPREAD = 3;
// How far above the average load a member may go while taking same-subject mentors
const SUPPORT_SUBJECT_OVERSHOOT = 1;

/**
 * Bundle projects into one indivisible unit per mentor. Mentors are matched by normalized
 * name, so duplicate accounts of one person stay together. A project with no mentor is its own unit.
 */
function buildMentorUnits(projects) {
  const units = new Map();
  for (const p of projects) {
    const key = normalizeKhmerNameKey(p.mentorNameKm || p.mentorNameEn) || p.mentorId || p;
    if (!units.has(key)) units.set(key, []);
    units.get(key).push(p);
  }
  return Array.from(units.values());
}

/**
 * Give every mentor unit to exactly one member:
 *  1. Never to the mentor themselves (hard rule).
 *  2. Same-subject mentors first, while the member stays near the average load.
 *  3. Remaining mentors, largest first, to the member with the lowest total.
 *  4. Move or swap whole mentors until totals are within SUPPORT_MAX_SPREAD where possible.
 * Ties are random.
 */
function matchSupportMembers(projects, members, random) {
  const units = shuffled(buildMentorUnits(projects), random).map((list) => {
    const eligible = members.filter((m) => !list.some((p) => isOwnSupportProject(p, m)));
    if (eligible.length === 0) {
      throw new Error(
        `គ្រូដឹកនាំ ${list[0].mentorNameKm || list[0].mentorNameEn} មិនមានគណៈកម្មការជួយគាំទ្រផ្សេងទេ។ សូមជ្រើសរើសសមាជិកបន្ថែម។`
      );
    }
    const subjects = list.map((p) => canonicalSubjectKey(p.subjectKm));
    const sameSubject = new Map(
      members.map((m) => {
        const subj = canonicalSubjectKey(m.subjectKm);
        return [m.id, subj ? subjects.filter((s) => s === subj).length : 0];
      })
    );
    return { projects: list, size: list.length, eligible, sameSubject, owner: null };
  });
  // Stable sort keeps the shuffled order among mentors of equal size
  units.sort((a, b) => b.size - a.size);

  const load = new Map(members.map((m) => [m.id, 0]));
  const assign = (unit, member) => {
    if (unit.owner) load.set(unit.owner.id, load.get(unit.owner.id) - unit.size);
    unit.owner = member;
    load.set(member.id, load.get(member.id) + unit.size);
  };
  const lightest = (candidates) =>
    shuffled(candidates, random).reduce((best, m) => (load.get(m.id) < load.get(best.id) ? m : best));

  const cap = Math.ceil(projects.length / members.length) + SUPPORT_SUBJECT_OVERSHOOT;
  for (const unit of units) {
    const matches = unit.eligible.filter(
      (m) => unit.sameSubject.get(m.id) > 0 && load.get(m.id) + unit.size <= cap
    );
    if (matches.length) assign(unit, lightest(matches));
  }
  for (const unit of units) {
    if (!unit.owner) assign(unit, lightest(unit.eligible));
  }

  // Each step strictly lowers the sum of squared loads, so this always terminates
  for (;;) {
    const totals = Array.from(load.values());
    const max = Math.max(...totals);
    const min = Math.min(...totals);
    if (max - min <= SUPPORT_MAX_SPREAD) break;

    let best = null;
    for (const unit of units) {
      const from = unit.owner;
      for (const to of unit.eligible) {
        const gap = load.get(from.id) - load.get(to.id);
        if (gap <= 0 || (load.get(from.id) !== max && load.get(to.id) !== min)) continue;
        // null = plain move; otherwise swap with one of the receiver's mentors
        for (const back of [null, ...units.filter((u) => u.owner === to && u.eligible.includes(from))]) {
          const shift = unit.size - (back?.size || 0);
          if (shift <= 0 || shift >= gap) continue;
          const lost =
            unit.sameSubject.get(from.id) - unit.sameSubject.get(to.id) +
            (back ? back.sameSubject.get(to.id) - back.sameSubject.get(from.id) : 0);
          const gain = shift * (gap - shift);
          if (!best || lost < best.lost || (lost === best.lost && gain > best.gain)) {
            best = { unit, back, from, to, lost, gain };
          }
        }
      }
    }
    if (!best) break;
    assign(best.unit, best.to);
    if (best.back) assign(best.back, best.from);
  }

  const owned = new Map(members.map((m) => [m.id, []]));
  for (const unit of units) owned.get(unit.owner.id).push(...unit.projects);
  return owned;
}

/**
 * Fair Support Committee Auto-Assignment, by whole mentor (applies to every subject):
 * - A mentor's projects are never split across support members.
 * - No self-support: a member is never assigned to themselves as mentor.
 * - Total projects are balanced across all selected members.
 * - Same-subject (`subjectKm`) mentors are preferred within the balanced load.
 */
export function computeSubjectPrioritySupportAssignments(projects = [], members = [], round = 'ជុំទី១', random = Math.random) {
  const roundProjects = projects
    .map(normalizeProjectRecord)
    .filter((p) => !round || p.round === round);

  if (members.length === 0) {
    throw new Error('សូមជ្រើសរើសសមាជិកគណៈកម្មការជួយគាំទ្រយ៉ាងតិច ១ នាក់។');
  }
  if (roundProjects.length === 0) {
    throw new Error('មិនមានគម្រោងសម្រាប់ចាត់តាំងគណៈកម្មការជួយគាំទ្រទេ។');
  }

  const owned = matchSupportMembers(roundProjects, members, random);
  const assignedByProjectId = new Map();
  for (const m of members) {
    for (const p of owned.get(m.id)) assignedByProjectId.set(p.id, m);
  }

  const nowIso = new Date().toISOString();
  const updatedProjects = roundProjects.map((p) => {
    const chosen = assignedByProjectId.get(p.id);
    return {
      ...p,
      supportCommitteeId: chosen?.id || '',
      supportCommitteeName: chosen ? (chosen.nameKm || chosen.nameEn) : '',
      updatedAt: nowIso,
    };
  });

  const docMap = new Map();
  for (const p of updatedProjects) {
    const mentorKey = p.mentorId || p.mentorNameKm || p.mentorNameEn;
    if (!mentorKey) continue;
    if (!docMap.has(mentorKey)) {
      docMap.set(mentorKey, {
        id: `sup_${round}_${mentorKey}`,
        round,
        mentorId: mentorKey,
        mentorNameKm: p.mentorNameKm || p.mentorNameEn || '-',
        subjectKm: p.subjectKm || '-',
        clubCount: 0,
        supportCommitteeId: p.supportCommitteeId,
        supportCommitteeName: p.supportCommitteeName,
        updatedAt: nowIso,
      });
    }
    docMap.get(mentorKey).clubCount++;
  }

  const supportDocs = Array.from(docMap.values());
  const memberSummary = members.map((m) => {
    const mine = owned.get(m.id);
    const subj = canonicalSubjectKey(m.subjectKm);
    const sameSubjectCount = mine.filter((p) => subj && canonicalSubjectKey(p.subjectKm) === subj).length;
    return {
      id: m.id,
      nameKm: m.nameKm || m.nameEn,
      subjectKm: m.subjectKm || '-',
      totalAssigned: mine.length,
      sameSubjectCount,
      crossSubjectCount: mine.length - sameSubjectCount,
    };
  });

  return { updatedProjects, supportDocs, memberSummary };
}

/**
 * Auto-balance Support Committee assignments (see computeSubjectPrioritySupportAssignments) and persist them.
 */
export async function autoBalanceSupportCommittee(supportMemberIds = [], round = 'ជុំទី១', actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('គ្មានសិទ្ធិចាត់តាំងគណៈកម្មការជួយគាំទ្រទេ។');
  }

  const [projects, users] = await Promise.all([
    dbAdapter.getCollection('projects', true),
    dbAdapter.getCollection('users'),
  ]);

  const members = users.filter((u) => supportMemberIds.includes(u.id));
  const result = computeSubjectPrioritySupportAssignments(projects, members, round);

  await Promise.all([
    dbAdapter.mergeCollectionBatch('projects', pickProjectFields(result.updatedProjects, SUPPORT_FIELDS)),
    dbAdapter.saveCollectionBatch('support', result.supportDocs),
  ]);

  return result;
}

/**
 * Group mentors by their assigned Support Committee member for the official 6-column summary table:
 * (ល.រ, ឈ្មោះគ្រូដឹកនាំ, មុខវិជ្ជា, ចំនួន, សរុប, គណៈកម្មការជួយគាំទ្រ)
 */
export function buildSupportSummaryGroups(mentorRows = []) {
  const groups = new Map();

  for (const row of mentorRows) {
    const key = row.supportCommitteeId || '__unassigned__';
    if (!groups.has(key)) {
      groups.set(key, {
        supportCommitteeId: row.supportCommitteeId || '',
        supportCommitteeName: row.supportCommitteeName || 'មិនទាន់ចាត់តាំង',
        totalClubs: 0,
        mentors: [],
      });
    }
    const g = groups.get(key);
    g.mentors.push(row);
    g.totalClubs += row.clubCount;
  }

  return Array.from(groups.values()).sort((a, b) => {
    if (!a.supportCommitteeId) return 1;
    if (!b.supportCommitteeId) return -1;
    return b.totalClubs - a.totalClubs;
  });
}

// ==================== BT 2026-2027 SUPPORT COMMITTEE PRESET ====================

export const BT_2026_2027_SUPPORT_PRESET = [
  {
    supportNameKm: 'រដ្ឋ ណារ័ក្ស',
    mentors: ['ផា ផាន់ណា', 'ម៉ៃ ម៉ាល័យ', 'ស្រុង សុភក្ត្រា'],
  },
  {
    supportNameKm: 'សុខនី ឡេហ្សា',
    mentors: ['ថៃ ប៊ុនថែ', 'ធូ វ៉ាន់ឌី', 'ប៉ុល ម៉ាណា', 'នឿន លីដា', 'រ័ត្ន ដាណេ', 'សាយ រក្សា', 'ហោ លីនដា'],
  },
  {
    supportNameKm: 'ម៉េត បញ្ញារិទ្ធ',
    mentors: ['ធឿន សុភ័ស', 'អូន ណែត', 'ហេន រចនីថ', 'ស៊្រុន ពន្លឺ', 'ចុង ស្រីមាស', 'អ៊ឹម ម៉ារី', 'ជន កញ្ចនា', 'អុល ពេជ្របុប្ផា'],
  },
  {
    supportNameKm: 'យេន ស៊ីង',
    mentors: ['ឃឹម សុខឡូត', 'លៀង បុប្ផា', 'សុខុម រីណា', 'ងួន វិមាន', 'ជឹម ចំណាន', 'ឈៀង ឆាន្នី'],
  },
  {
    supportNameKm: 'បូ ចន្ទី',
    mentors: ['យេន ស៊ីង', 'ធឿន ស្រីនិច', 'សំ សុភានី', 'ស្រី ស្រីនី', 'គង់ ស្រីលីន'],
  },
  {
    supportNameKm: 'សំ សុភានី',
    mentors: ['ខែម សុផល', 'សំណាង', 'បូ ចន្ទី', 'ស៊ុន ចាន់ណា'],
  },
  {
    supportNameKm: 'គង់ ស្រីលីន',
    mentors: ['សូវ ពុទ្ធិ', 'ណាន់ ចន្ទ្រា', 'ស៊ឹម សូលីដា', 'សុខ គឹមសី', 'ស៊ន សុជាតិ'],
  },
  {
    supportNameKm: 'គាង រិទ្ធី',
    mentors: ['គាង រិទ្ធី', 'រ៉ន ដាលិ', 'ឈូង រួចល័ក្ខ', 'សុខ ស្រីល័ក្ខ', 'ហ៊ាន សុខនា', 'ទិត អ៊ុ', 'សុខនី ឡេហ្សា'],
  },
  {
    supportNameKm: 'នឹម ស៊ាងហេង',
    mentors: ['សុទ្ធឬទ្ធា ហាណា', 'អ៊ែល ហុកសេង', 'ចក់ ស្រីពៅ', 'ភ តុលា', 'សឿន ពេជ្រអេដា'],
  },
  {
    supportNameKm: 'ស៊ឹម សូលីដា',
    mentors: ['ស៊ិ លេញ', 'រដ្ឋ ណារ័ក្ស', 'ឆយ វិចិត្រ', 'វ៉ន ស្រីទូច', 'ចឹក បញ្ញា', 'ឃន ស្រីនាង'],
  },
];

/**
 * One-click BT 2026-2027 Round 1 Support Committee Preset Loader:
 * - Auto-creates any missing Support Committee user in `users` if needed
 * - Matches mentors in the current project list using normalized Khmer names
 * - Persists assignments in the `support` collection
 */
export async function applyBTSupportCommitteePreset(round = 'ជុំទី១', actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចផ្ទុកបញ្ជីគណៈកម្មការជួយគាំទ្របាន។');
  }

  const [projects, users, existingSupport] = await Promise.all([
    dbAdapter.getCollection('projects', true),
    dbAdapter.getCollection('users'),
    dbAdapter.getCollection('support'),
  ]);

  const userByKey = new Map(users.map((u) => [normalizeKhmerNameKey(u.nameKm), u]));
  const existingEmails = new Set(users.map((u) => String(u.email || '').toLowerCase()));
  let createdCommitteeUsers = 0;

  const mentorToSupportMap = new Map();
  const presetNameByKey = new Map(); // normalized key -> the name as written in the preset
  let idx = 1;
  for (const group of BT_2026_2027_SUPPORT_PRESET) {
    const supKey = normalizeKhmerNameKey(group.supportNameKm);
    let supUser = userByKey.get(supKey);
    if (!supUser) {
      let email = `support.bt.${idx++}@ngs.edu.kh`;
      while (existingEmails.has(email)) email = `support.bt.${idx++}@ngs.edu.kh`;
      existingEmails.add(email);
      supUser = await dbAdapter.saveDoc('users', {
        id: `usr_sup_bt_${Date.now().toString(36)}_${idx}`,
        email,
        passcode: 'ngs12345',
        nameKm: group.supportNameKm,
        nameEn: group.supportNameKm,
        gender: 'ប្រុស',
        phone: '',
        subjectKm: 'ផ្សេងៗ',
        campus: 'BT',
        role: 'mentor',
        createdAt: new Date().toISOString(),
      });
      userByKey.set(supKey, supUser);
      createdCommitteeUsers++;
    }

    for (const mName of group.mentors) {
      const key = normalizeKhmerNameKey(mName);
      mentorToSupportMap.set(key, supUser);
      presetNameByKey.set(key, mName);
    }
  }

  const mentorRows = groupMentorsForSupport(projects, existingSupport, round);
  const docsToSave = [];
  const projectPatches = [];
  const skippedSelfMentors = [];
  const matchedPresetKeys = new Set();
  const unmatchedMentorNames = [];

  for (const m of mentorRows) {
    // Exact match only (whitespace ignored): a guessed match could hand a club to the wrong teacher
    const mKey = normalizeKhmerNameKey(m.mentorNameKm);
    const matchedSupport = mKey ? mentorToSupportMap.get(mKey) : undefined;
    if (matchedSupport) matchedPresetKeys.add(mKey);
    else unmatchedMentorNames.push(m.mentorNameKm);

    if (matchedSupport && isOwnSupportProject(m, matchedSupport)) {
      skippedSelfMentors.push(m.mentorNameKm);
    } else if (matchedSupport) {
      const supportName = matchedSupport.nameKm || matchedSupport.nameEn;
      docsToSave.push({
        id: `sup_${round}_${m.mentorId}`,
        round,
        mentorId: m.mentorId,
        mentorNameKm: m.mentorNameKm,
        subjectKm: m.subjectKm,
        clubCount: m.clubCount,
        supportCommitteeId: matchedSupport.id,
        supportCommitteeName: supportName,
        updatedAt: new Date().toISOString(),
      });

      // Stage 1 reads supportCommitteeId from the project itself, so the preset must write it there too
      // (a project the member mentors personally is never given to them).
      for (const raw of projects) {
        const p = normalizeProjectRecord(raw);
        if (p.round !== round || (p.mentorId || p.mentorNameKm || p.mentorNameEn) !== m.mentorId) continue;
        if (isOwnSupportProject(p, matchedSupport)) continue;
        projectPatches.push({
          id: p.id,
          supportCommitteeId: matchedSupport.id,
          supportCommitteeName: supportName,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  if (docsToSave.length > 0) {
    await dbAdapter.saveCollectionBatch('support', docsToSave);
  }
  // One patch per project (a mentor can appear in two rows when older data was split)
  const uniquePatches = Array.from(new Map(projectPatches.map((patch) => [patch.id, patch])).values());
  if (uniquePatches.length > 0) {
    // Only the support fields, so scores, status and notes are never touched
    await dbAdapter.mergeCollectionBatch('projects', uniquePatches);
  }

  // Preset names no project mentor matched exactly, and project mentors the preset does not list:
  // both are left untouched (a stored assignment is neither rewritten nor cleared) for a manual assignment.
  const unmatchedPresetNames = [...presetNameByKey]
    .filter(([key]) => !matchedPresetKeys.has(key))
    .map(([, name]) => name);

  return {
    updatedProjects: uniquePatches.length,
    matchedMentors: docsToSave.length,
    totalMentors: mentorRows.length,
    createdCommitteeUsers,
    skippedSelfMentors,
    unmatchedPresetNames,
    unmatchedMentorNames,
  };
}

// ==================== COMMITTEE POOLS (ngs_settings/committee_pools) ====================

/** Non-scoring observers (ប្រធាន/អនុប្រធាន) of the Self-Evaluation committee, used until a pool is saved. */
export const DEFAULT_SELF_EVAL_OBSERVERS = [
  { role: 'ប្រធាន', name: 'ថៃ ប៊ុនថែ' },
  { role: 'អនុប្រធាន', name: 'ស៊ិ លេញ' },
  { role: 'អនុប្រធាន', name: 'ផៃ ចន' },
];

/** Complete, well-formed pools object (also for a missing or older document). */
export function normalizeCommitteePools(raw) {
  const ids = (list) => (Array.isArray(list) ? list.filter((id) => typeof id === 'string' && id) : []);
  const observers = Array.isArray(raw?.self?.observers)
    ? raw.self.observers
        .map((o) => ({ role: String(o?.role || '').trim(), name: String(o?.name || '').trim() }))
        .filter((o) => o.name)
    : DEFAULT_SELF_EVAL_OBSERVERS.map((o) => ({ ...o }));
  return {
    general: { evaluatorIds: ids(raw?.general?.evaluatorIds) },
    self: { evaluatorIds: ids(raw?.self?.evaluatorIds), observers },
  };
}

export async function loadCommitteePools() {
  return normalizeCommitteePools(await dbAdapter.getCommitteePools());
}

/** Save one module's evaluator ids; the other module's pool and the observers are kept as stored. */
export async function saveCommitteePool(module, evaluatorIds, actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចរក្សាទុកបញ្ជីគណៈកម្មការបាន។');
  }
  const key = module === 'self' ? 'self' : 'general';
  const pools = await loadCommitteePools();
  pools[key].evaluatorIds = [...new Set(evaluatorIds)];
  return dbAdapter.saveCommitteePools(pools);
}
