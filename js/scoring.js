/**
 * NGS Project Hub — Step 2: Scoring Workspace, -20 Penalty Rule,
 * Pass/Fail Threshold (>= 50), and Automatic Ranking
 */

import { dbAdapter, draftManager } from './firebase-config.js';
import { canManageCommittee, canViewAllScoring, getUserEvaluatorSlot } from './auth.js';
import { normalizeProjectRecord } from './projects.js';

/**
 * Parse and validate a score value (0..100 or null).
 */
export function parseScore(val) {
  if (val === '' || val === null || val === undefined) return null;
  const num = Number(val);
  if (Number.isNaN(num) || num < 0 || num > 100) {
    throw new Error('ពិន្ទុត្រូវតែជាលេខចន្លោះពី 0 ដល់ 100។');
  }
  return Number(num.toFixed(2));
}

/**
 * Compute rawAverage, penalty (-20 if evalStatus === "វាយតម្លៃដក២០ពិន្ទុ"),
 * finalScore (clamped >= 0), and result ("ជាប់" >= 50 / "ធ្លាក់" < 50).
 */
export function recalculateProjectScoreFields(rawProject) {
  const p = normalizeProjectRecord(rawProject);
  const s1 = p.score1 === null || p.score1 === undefined || p.score1 === '' ? null : Number(p.score1);
  const s2 = p.score2 === null || p.score2 === undefined || p.score2 === '' ? null : Number(p.score2);
  const penalty = p.evalStatus === 'វាយតម្លៃដក២០ពិន្ទុ' ? 20 : 0;

  let rawAverage = null;
  if (s1 !== null && s2 !== null) {
    rawAverage = Number(((s1 + s2) / 2).toFixed(2));
  } else if (s1 !== null) {
    rawAverage = Number(s1.toFixed(2));
  } else if (s2 !== null) {
    rawAverage = Number(s2.toFixed(2));
  }

  let finalScore = null;
  let result = '';
  if (rawAverage !== null) {
    finalScore = Number(Math.max(0, rawAverage - penalty).toFixed(2));
    result = finalScore >= 50 ? 'ជាប់' : 'ធ្លាក់';
  }

  return {
    ...p,
    score1: s1,
    score2: s2,
    rawAverage,
    penalty,
    finalScore,
    result,
  };
}

/**
 * Recalculate ranks (`ចំណាត់ថ្នាក់`) per round, sorted descending by finalScore.
 * Ties receive the same rank (standard competition ranking: 1, 2, 2, 4).
 */
export function recalculateRanksByRound(projects = []) {
  const normalized = projects.map(recalculateProjectScoreFields);
  const rounds = new Set(normalized.map((p) => p.round || 'ជុំទី១'));

  const rankById = new Map();
  for (const round of rounds) {
    const scored = normalized
      .filter((p) => (p.round || 'ជុំទី១') === round && p.finalScore !== null)
      .sort((a, b) => b.finalScore - a.finalScore);

    let prevScore = null;
    let currentRank = 0;
    scored.forEach((proj, idx) => {
      if (prevScore === null || proj.finalScore < prevScore) {
        currentRank = idx + 1;
        prevScore = proj.finalScore;
      }
      rankById.set(proj.id, currentRank);
    });
  }

  return normalized.map((p) => ({
    ...p,
    rank: rankById.has(p.id) ? rankById.get(p.id) : null,
  }));
}

/**
 * Return scoring progress indicator: 0/2, 1/2, or 2/2.
 */
export function getScoringProgress(project) {
  const has1 = project.score1 !== null && project.score1 !== undefined && project.score1 !== '';
  const has2 = project.score2 !== null && project.score2 !== undefined && project.score2 !== '';
  const count = (has1 ? 1 : 0) + (has2 ? 1 : 0);
  return {
    scoredCount: count,
    totalEvaluators: 2,
    label: `${count}/2`,
    isComplete: count === 2,
  };
}

/**
 * Return projects visible in the Scoring Workspace for the logged-in user:
 * - Admin & Vice-Admin: all eligible/assigned projects (to monitor progress 0/2, 1/2, 2/2)
 * - Mentor/Evaluator: ONLY projects assigned to them as evaluator1Id or evaluator2Id
 *   (NEVER their own mentored projects)
 */
export function getScoringProjectsForUser(allProjects = [], user, round = '') {
  const ranked = recalculateRanksByRound(allProjects);
  const inRound = ranked.filter((p) => !round || p.round === round);

  if (canViewAllScoring(user)) {
    return inRound.filter(
      (p) => p.evaluator1Id || p.evaluator2Id || p.evalStatus === 'វាយតម្លៃបាន' || p.evalStatus === 'វាយតម្លៃដក២០ពិន្ទុ'
    );
  }

  return inRound.filter((p) => getUserEvaluatorSlot(user, p) !== null);
}

/**
 * Submit score (0-100) and optional comment for Evaluator 1 or Evaluator 2,
 * then recalculate average, -20 penalty, Pass/Fail, and round rankings.
 */
export async function submitProjectScore({ projectId, slot, score, comment = '' }, actor) {
  const allProjects = (await dbAdapter.getCollection('projects')).map(normalizeProjectRecord);
  const target = allProjects.find((p) => p.id === projectId);
  if (!target) throw new Error('រកមិនឃើញគម្រោងទេ។');

  // Strict conflict check: mentor can NEVER score their own mentored project
  if (target.mentorId && target.mentorId === actor.id) {
    throw new Error('គ្រូដឹកនាំមិនអាចដាក់ពិន្ទុគម្រោងដែលខ្លួនដឹកនាំបានទេ។');
  }

  const assignedSlot = getUserEvaluatorSlot(actor, target);
  const targetSlot = assignedSlot || (canManageCommittee(actor) ? Number(slot) : null);

  if (targetSlot !== 1 && targetSlot !== 2) {
    throw new Error('អ្នកមិនត្រូវបានចាត់តាំងជាគណៈកម្មការវាយតម្លៃសម្រាប់គម្រោងនេះទេ។');
  }

  const parsedScore = parseScore(score);
  if (parsedScore === null) {
    throw new Error('សូមបញ្ចូលពិន្ទុពី 0 ដល់ 100។');
  }

  if (targetSlot === 1) {
    target.score1 = parsedScore;
    target.comment1 = String(comment || '').trim();
  } else {
    target.score2 = parsedScore;
    target.comment2 = String(comment || '').trim();
  }
  target.updatedAt = new Date().toISOString();

  // Recalculate scores & ranks across all projects in the same round
  const updatedAll = recalculateRanksByRound(
    allProjects.map((p) => (p.id === target.id ? target : p))
  );
  const sameRoundDocs = updatedAll.filter((p) => p.round === target.round);

  await dbAdapter.saveCollectionBatch('projects', sameRoundDocs);
  // Layer 1: Clear local scoring draft once confirmed saved
  draftManager.clearDraft(`scoring_${target.id}_slot_${targetSlot}`);
  return updatedAll.find((p) => p.id === target.id);
}
