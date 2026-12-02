/**
 * NGS Project Hub — Step 2: Evaluator Committee Auto-Assign, Manual Swap,
 * Workload Summary & Support Committee Assignment
 *
 * 3 STRICT HARD RULES (MUST NEVER BE VIOLATED):
 *  1. evaluator1Id !== project.mentorId
 *  2. evaluator2Id !== project.mentorId
 *  3. evaluator1Id !== evaluator2Id
 */

import { dbAdapter } from './firebase-config.js';
import { isEligibleForEvaluation, normalizeKhmerNameKey } from './constants.js';
import { canManageCommittee } from './auth.js';
import { normalizeProjectRecord } from './projects.js';

/**
 * Validate the 3 hard conflict rules for a single project's evaluator assignment.
 */
export function validateEvaluatorPair(project, evaluator1Id, evaluator2Id) {
  if (evaluator1Id && project.mentorId && evaluator1Id === project.mentorId) {
    return 'គណៈកម្មការវាយតម្លៃទី១ មិនអាចជាគ្រូដឹកនាំរបស់គម្រោងនេះបានទេ។';
  }
  if (evaluator2Id && project.mentorId && evaluator2Id === project.mentorId) {
    return 'គណៈកម្មការវាយតម្លៃទី២ មិនអាចជាគ្រូដឹកនាំរបស់គម្រោងនេះបានទេ។';
  }
  if (evaluator1Id && evaluator2Id && evaluator1Id === evaluator2Id) {
    return 'គណៈកម្មការវាយតម្លៃទី១ និងទី២ ត្រូវតែជាមនុស្សពីរនាក់ផ្សេងគ្នា។';
  }
  return null;
}

/**
 * Return allowed evaluator dropdown options for a given project & slot (1 or 2),
 * automatically excluding the project's mentor and the other assigned evaluator.
 */
export function getAllowedEvaluatorsForSlot(project, slot, evaluatorPool = []) {
  const otherId = slot === 1 ? project.evaluator2Id : project.evaluator1Id;
  return evaluatorPool.filter(
    (ev) => ev.id !== project.mentorId && (!otherId || ev.id !== otherId)
  );
}

/**
 * Pure Auto-Assign Algorithm (Cross-subject allowed, least-loaded greedy,
 * assigns mentors with the most projects first to guarantee workload diff <= 1).
 */
export function computeAutoAssignments(projects = [], selectedEvaluators = [], round = '') {
  const eligible = projects
    .map(normalizeProjectRecord)
    .filter((p) => (!round || p.round === round) && isEligibleForEvaluation(p.evalStatus));

  if (eligible.length === 0) {
    throw new Error('មិនមានគម្រោងដែលមានស្ថានភាព "វាយតម្លៃបាន" ឬ "វាយតម្លៃដក២០ពិន្ទុ" សម្រាប់ចាត់តាំងទេ។');
  }

  if (selectedEvaluators.length < 2) {
    throw new Error('សូមជ្រើសរើសគណៈកម្មការវាយតម្លៃយ៉ាងតិច ២ នាក់ (ឬ ៣ នាក់ ប្រសិនបើមានគ្រូដឹកនាំនៅក្នុងបញ្ជី)។');
  }

  // Verify every eligible project has at least 2 valid non-mentor evaluators in the pool
  for (const p of eligible) {
    const validForProj = selectedEvaluators.filter((ev) => ev.id !== p.mentorId);
    if (validForProj.length < 2) {
      throw new Error(
        `គម្រោង ${p.code} មិនមានគណៈកម្មការគ្រប់គ្រាន់ (ត្រូវការយ៉ាងតិច ២ នាក់ដែលមិនមែនជាគ្រូដឹកនាំ ${p.mentorNameKm})។ សូមជ្រើសរើសគណៈកម្មការបន្ថែម។`
      );
    }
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

  const assignedProjects = ordered.map((proj) => {
    // Pick Evaluator 1: not mentor, lowest totalLoad, tie-break by slot1Load
    const candidates1 = selectedEvaluators
      .filter((ev) => ev.id !== proj.mentorId)
      .sort((a, b) => {
        const diffTotal = totalLoad.get(a.id) - totalLoad.get(b.id);
        if (diffTotal !== 0) return diffTotal;
        const diffSlot = slot1Load.get(a.id) - slot1Load.get(b.id);
        if (diffSlot !== 0) return diffSlot;
        return a.id.localeCompare(b.id);
      });
    const ev1 = candidates1[0];
    totalLoad.set(ev1.id, totalLoad.get(ev1.id) + 1);
    slot1Load.set(ev1.id, slot1Load.get(ev1.id) + 1);

    // Pick Evaluator 2: not mentor AND not ev1, lowest totalLoad, tie-break by slot2Load
    const candidates2 = selectedEvaluators
      .filter((ev) => ev.id !== proj.mentorId && ev.id !== ev1.id)
      .sort((a, b) => {
        const diffTotal = totalLoad.get(a.id) - totalLoad.get(b.id);
        if (diffTotal !== 0) return diffTotal;
        const diffSlot = slot2Load.get(a.id) - slot2Load.get(b.id);
        if (diffSlot !== 0) return diffSlot;
        return a.id.localeCompare(b.id);
      });
    const ev2 = candidates2[0];
    totalLoad.set(ev2.id, totalLoad.get(ev2.id) + 1);
    slot2Load.set(ev2.id, slot2Load.get(ev2.id) + 1);

    const conflictErr = validateEvaluatorPair(proj, ev1.id, ev2.id);
    if (conflictErr) {
      throw new Error(`Conflict detected on ${proj.code}: ${conflictErr}`);
    }

    return {
      ...proj,
      evaluator1Id: ev1.id,
      evaluator1Name: ev1.nameKm || ev1.nameEn,
      evaluator2Id: ev2.id,
      evaluator2Name: ev2.nameKm || ev2.nameEn,
      updatedAt: new Date().toISOString(),
    };
  });

  return assignedProjects;
}

/**
 * Run Auto-Assign and persist all updated projects in a single batch write.
 */
export async function runAutoAssignEvaluators(selectedEvaluatorIds = [], round = '', actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចចាត់តាំងគណៈកម្មការបាន។');
  }

  const [allProjects, allUsers] = await Promise.all([
    dbAdapter.getCollection('projects'),
    dbAdapter.getCollection('users'),
  ]);

  const idSet = new Set(selectedEvaluatorIds);
  const selectedEvaluators = allUsers.filter((u) => idSet.has(u.id));

  const updatedProjects = computeAutoAssignments(allProjects, selectedEvaluators, round);
  await dbAdapter.saveCollectionBatch('projects', updatedProjects);
  return updatedProjects;
}

/**
 * Manually swap Evaluator 1 or Evaluator 2 on a single project with strict conflict validation.
 */
export async function manualSwapEvaluator(projectId, slot, evaluatorId, actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('មានតែប្រធាន និងអនុប្រធានប៉ុណ្ណោះដែលអាចកែប្រែគណៈកម្មការបាន។');
  }

  const [allProjects, allUsers] = await Promise.all([
    dbAdapter.getCollection('projects'),
    dbAdapter.getCollection('users'),
  ]);

  const target = allProjects.map(normalizeProjectRecord).find((p) => p.id === projectId);
  if (!target) throw new Error('រកមិនឃើញគម្រោងទេ។');

  const evUser = evaluatorId ? allUsers.find((u) => u.id === evaluatorId) : null;
  const nextEval1Id = slot === 1 ? (evUser?.id || '') : target.evaluator1Id;
  const nextEval2Id = slot === 2 ? (evUser?.id || '') : target.evaluator2Id;

  const conflictErr = validateEvaluatorPair(target, nextEval1Id, nextEval2Id);
  if (conflictErr) {
    throw new Error(conflictErr);
  }

  target.evaluator1Id = nextEval1Id;
  target.evaluator1Name = slot === 1 ? (evUser ? (evUser.nameKm || evUser.nameEn) : '') : target.evaluator1Name;
  target.evaluator2Id = nextEval2Id;
  target.evaluator2Name = slot === 2 ? (evUser ? (evUser.nameKm || evUser.nameEn) : '') : target.evaluator2Name;
  target.updatedAt = new Date().toISOString();

  return dbAdapter.saveDoc('projects', target);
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
export function groupMentorsForSupport(projects = [], supportAssignments = [], round = 'ជុំទី១') {
  const mentorMap = new Map();
  const supportByMentor = new Map();

  for (const s of supportAssignments) {
    if (!round || s.round === round) {
      supportByMentor.set(s.mentorId, s);
    }
  }

  for (const raw of projects) {
    const p = normalizeProjectRecord(raw);
    if (round && p.round !== round) continue;
    const key = p.mentorId || p.mentorNameKm || p.mentorNameEn;
    if (!key) continue;

    if (!mentorMap.has(key)) {
      const existingSup = supportByMentor.get(key);
      mentorMap.set(key, {
        mentorId: key,
        mentorNameKm: p.mentorNameKm || p.mentorNameEn || '-',
        mentorNameEn: p.mentorNameEn || '',
        subjectKm: p.subjectKm || '-',
        clubCount: 0,
        supportCommitteeId: existingSup?.supportCommitteeId || '',
        supportCommitteeName: existingSup?.supportCommitteeName || '',
      });
    }
    mentorMap.get(key).clubCount++;
  }

  return Array.from(mentorMap.values()).sort((a, b) => {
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

  const users = await dbAdapter.getCollection('users');
  const supUser = supportUserId ? users.find((u) => u.id === supportUserId) : null;

  const docId = `sup_${round}_${mentorRecord.mentorId}`;
  return dbAdapter.saveDoc('support', {
    id: docId,
    round,
    mentorId: mentorRecord.mentorId,
    mentorNameKm: mentorRecord.mentorNameKm,
    subjectKm: mentorRecord.subjectKm,
    clubCount: mentorRecord.clubCount,
    supportCommitteeId: supUser?.id || '',
    supportCommitteeName: supUser ? (supUser.nameKm || supUser.nameEn) : '',
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Auto-balance Support Committee assignments across selected committee members
 * so total clubs supported by each member are evenly balanced.
 */
export async function autoBalanceSupportCommittee(supportMemberIds = [], round = 'ជុំទី១', actor) {
  if (!canManageCommittee(actor)) {
    throw new Error('គ្មានសិទ្ធិចាត់តាំងគណៈកម្មការជួយគាំទ្រទេ។');
  }

  const [projects, users, existingSupport] = await Promise.all([
    dbAdapter.getCollection('projects'),
    dbAdapter.getCollection('users'),
    dbAdapter.getCollection('support'),
  ]);

  const members = users.filter((u) => supportMemberIds.includes(u.id));
  if (members.length === 0) {
    throw new Error('សូមជ្រើសរើសសមាជិកគណៈកម្មការជួយគាំទ្រយ៉ាងតិច ១ នាក់។');
  }

  const mentors = groupMentorsForSupport(projects, existingSupport, round);
  if (mentors.length === 0) {
    throw new Error('មិនមានគ្រូដឹកនាំសម្រាប់ចាត់តាំងទេ។');
  }

  const load = new Map(members.map((m) => [m.id, 0]));
  const docsToSave = mentors.map((mentor) => {
    // Prefer a support member who is not the mentor themselves when >1 member is selected
    const pool = members.length > 1
      ? members.filter((m) => m.id !== mentor.mentorId)
      : members;

    pool.sort((a, b) => {
      const diff = load.get(a.id) - load.get(b.id);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    const chosen = pool[0];
    load.set(chosen.id, load.get(chosen.id) + mentor.clubCount);

    return {
      id: `sup_${round}_${mentor.mentorId}`,
      round,
      mentorId: mentor.mentorId,
      mentorNameKm: mentor.mentorNameKm,
      subjectKm: mentor.subjectKm,
      clubCount: mentor.clubCount,
      supportCommitteeId: chosen.id,
      supportCommitteeName: chosen.nameKm || chosen.nameEn,
      updatedAt: new Date().toISOString(),
    };
  });

  await dbAdapter.saveCollectionBatch('support', docsToSave);
  return docsToSave;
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
    dbAdapter.getCollection('projects'),
    dbAdapter.getCollection('users'),
    dbAdapter.getCollection('support'),
  ]);

  const userByKey = new Map(users.map((u) => [normalizeKhmerNameKey(u.nameKm), u]));
  const existingEmails = new Set(users.map((u) => String(u.email || '').toLowerCase()));
  let createdCommitteeUsers = 0;

  const mentorToSupportMap = new Map();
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
      mentorToSupportMap.set(normalizeKhmerNameKey(mName), supUser);
    }
  }

  const mentorRows = groupMentorsForSupport(projects, existingSupport, round);
  const docsToSave = [];

  for (const m of mentorRows) {
    const mKey = normalizeKhmerNameKey(m.mentorNameKm);
    let matchedSupport = mentorToSupportMap.get(mKey);

    if (!matchedSupport) {
      for (const [presetKey, supUser] of mentorToSupportMap.entries()) {
        if (presetKey && mKey && (mKey.endsWith(presetKey) || presetKey.endsWith(mKey))) {
          matchedSupport = supUser;
          break;
        }
      }
    }

    if (matchedSupport) {
      docsToSave.push({
        id: `sup_${round}_${m.mentorId}`,
        round,
        mentorId: m.mentorId,
        mentorNameKm: m.mentorNameKm,
        subjectKm: m.subjectKm,
        clubCount: m.clubCount,
        supportCommitteeId: matchedSupport.id,
        supportCommitteeName: matchedSupport.nameKm || matchedSupport.nameEn,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  if (docsToSave.length > 0) {
    await dbAdapter.saveCollectionBatch('support', docsToSave);
  }

  return {
    matchedMentors: docsToSave.length,
    totalMentors: mentorRows.length,
    createdCommitteeUsers,
  };
}
