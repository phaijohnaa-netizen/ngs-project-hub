/**
 * NGS Project Hub — Step 2: Scoring Workspace, -20 Penalty Rule,
 * Pass/Fail Threshold (>= 50), and Automatic Ranking
 */

import { dbAdapter, draftManager } from './firebase-config.js';
import { BOOK_REPORT_RUBRIC, EVAL_READY, getCommitteeModule, getEvalTier, VIDEO_PRESENTATION_RUBRIC } from './constants.js';
import { canManageCommittee, canScreenProject, canViewAllScoring, getUserEvaluatorSlot } from './auth.js';
import { applyEvaluationRules, normalizeProjectRecord } from './projects.js';
import { getSelfEvalRubric, getThreePartRubric } from './rubrics.js';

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
 * Compute Part A (Book/Report) and Part B (Video Presentation) totals from itemized rubric inputs
 * or quick category totals, plus the combined evaluator score (0..100).
 */
export function computeRubricTotals({ bookItems = {}, videoItems = {}, bookScore = '', videoScore = '' } = {}) {
  const sumItems = (rubricDef, valuesMap) => {
    let hasAny = false;
    let rawSum = 0;
    const sanitized = {};
    for (const item of rubricDef) {
      const raw = valuesMap?.[item.id];
      if (raw !== '' && raw !== null && raw !== undefined) {
        const num = Number(raw);
        if (!Number.isNaN(num)) {
          const clamped = Math.max(0, Math.min(item.max, num));
          sanitized[item.id] = Number(clamped.toFixed(2));
          rawSum += clamped;
          hasAny = true;
        }
      }
    }
    return {
      hasAny,
      rawSum: Number(rawSum.toFixed(2)),
      cappedTotal: hasAny ? Number(Math.min(100, rawSum).toFixed(2)) : null,
      sanitized,
    };
  };

  const bookRes = sumItems(BOOK_REPORT_RUBRIC, bookItems);
  const videoRes = sumItems(VIDEO_PRESENTATION_RUBRIC, videoItems);

  const quickBook = bookScore === '' || bookScore === null || bookScore === undefined ? null : Math.max(0, Math.min(100, Number(bookScore)));
  const quickVideo = videoScore === '' || videoScore === null || videoScore === undefined ? null : Math.max(0, Math.min(100, Number(videoScore)));

  const bookTotal = bookRes.hasAny ? bookRes.cappedTotal : (Number.isNaN(quickBook) ? null : quickBook);
  const videoTotal = videoRes.hasAny ? videoRes.cappedTotal : (Number.isNaN(quickVideo) ? null : quickVideo);

  let combinedScore = null;
  if (bookTotal !== null && videoTotal !== null) {
    combinedScore = Number(((bookTotal + videoTotal) / 2).toFixed(2));
  } else if (bookTotal !== null) {
    combinedScore = Number(bookTotal.toFixed(2));
  } else if (videoTotal !== null) {
    combinedScore = Number(videoTotal.toFixed(2));
  }

  return {
    bookTotal,
    videoTotal,
    bookRawSum: bookRes.rawSum,
    videoRawSum: videoRes.rawSum,
    bookItems: bookRes.sanitized,
    videoItems: videoRes.sanitized,
    usedBookItems: bookRes.hasAny,
    usedVideoItems: videoRes.hasAny,
    combinedScore,
  };
}

/**
 * Totals for the official 3-part rubric. Item values are clamped to 0..max; blanks are not answers.
 * combinedScore = (Part I + Part II + Part III) / 3, only once every question is answered.
 */
export function computeThreePartTotals(rubric, values = {}) {
  const items = {};
  const parts = rubric.parts.map((part) => {
    let sum = 0;
    let answered = 0;
    for (const item of part.items) {
      const raw = values?.[item.id];
      if (raw === '' || raw === null || raw === undefined || Number.isNaN(Number(raw))) continue;
      const clamped = Number(Math.max(0, Math.min(item.max, Number(raw))).toFixed(2));
      items[item.id] = clamped;
      sum += clamped;
      answered += 1;
    }
    return { key: part.key, total: Number(sum.toFixed(2)), answered, count: part.items.length };
  });
  const answered = parts.reduce((n, p) => n + p.answered, 0);
  const count = parts.reduce((n, p) => n + p.count, 0);
  const isComplete = answered === count;
  const combinedScore = isComplete
    ? Number((parts.reduce((n, p) => n + p.total, 0) / parts.length).toFixed(2))
    : null;
  return { type: rubric.type, items, parts, answered, count, isComplete, combinedScore };
}

/**
 * Compute rawAverage, finalScore (after penalty, clamped >= 0) and result.
 * See applyEvaluationRules for how the evaluation status affects the result.
 */
export function recalculateProjectScoreFields(rawProject) {
  return applyEvaluationRules(rawProject);
}

/**
 * Recalculate ranks (`ចំណាត់ថ្នាក់`) per round and committee module ('general' / 'self', ranked independently)
 * among វាយតម្លៃបាន projects, sorted descending by finalScore.
 * Ties receive the same rank within the same tier (standard competition ranking: 1, 2, 2, 4).
 */
export function recalculateRanksByRound(projects = []) {
  const normalized = projects.map(recalculateProjectScoreFields);
  const groups = new Set(normalized.map((p) => `${p.round || 'ជុំទី១'}|${getCommitteeModule(p)}`));

  const rankById = new Map();
  for (const group of groups) {
    const scored = normalized
      .filter(
        (p) =>
          `${p.round || 'ជុំទី១'}|${getCommitteeModule(p)}` === group &&
          p.evalStatus === EVAL_READY &&
          p.finalScore !== null
      )
      .sort((a, b) => getEvalTier(a) - getEvalTier(b) || b.finalScore - a.finalScore);

    // Tier 0 is ranked first, tier 1 continues the numbering; ties only share a rank inside one tier
    let prevScore = null;
    let prevTier = null;
    let currentRank = 0;
    scored.forEach((proj, idx) => {
      const tier = getEvalTier(proj);
      if (tier !== prevTier || proj.finalScore < prevScore) {
        currentRank = idx + 1;
        prevScore = proj.finalScore;
        prevTier = tier;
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
 * Stage 2 (final scoring) projects for the logged-in user. Only projects that passed Stage 1 are listed:
 * normalized evalStatus === វាយតម្លៃបាន (normal and penalised; legacy "ដក២០ពិន្ទុ" is normalized to it).
 * - Admin, Chair & Vice-Chair: every such project
 * - Everyone else: ONLY projects assigned to them as evaluator1Id or evaluator2Id
 *   (NEVER their own mentored projects)
 */
export function getScoringProjectsForUser(allProjects = [], user, round = '') {
  const ranked = recalculateRanksByRound(allProjects);
  const inRound = ranked.filter((p) => (!round || p.round === round) && p.evalStatus === EVAL_READY);

  if (canViewAllScoring(user)) return inRound;

  return inRound.filter((p) => getUserEvaluatorSlot(user, p) !== null);
}

/**
 * Stage 1 (preliminary screening) projects for the logged-in user, any evalStatus:
 * the projects whose Support Committee member they are, or every project for a manager,
 * never one they mentor themselves (see canScreenProject).
 */
export function getScreeningProjectsForUser(allProjects = [], user, round = '') {
  return recalculateRanksByRound(allProjects).filter(
    (p) => (!round || p.round === round) && canScreenProject(user, p)
  );
}

/**
 * Counters of the Stage 1 summary bar. `prepared` = ready (normal + penalised) projects.
 * Tiers come from getEvalTier, so legacy and blank statuses follow the same rules as the reports.
 */
export function getScreeningSummary(projects = []) {
  const summary = { total: projects.length, ready: 0, penalized: 0, prepared: 0, pending: 0, rejected: 0 };
  for (const p of projects) {
    const tier = getEvalTier(normalizeProjectRecord(p));
    if (tier === 0) summary.ready++;
    else if (tier === 1) summary.penalized++;
    else if (tier === 2) summary.pending++;
    else summary.rejected++;
  }
  summary.prepared = summary.ready + summary.penalized;
  return summary;
}

/**
 * Submit score (0-100) and optional comment for Evaluator 1 or Evaluator 2,
 * then recalculate average, penalty, Pass/Fail, and round rankings.
 * Projects with a 3-part rubric take their score from evalForm; others use score / rubric.
 */
export async function submitProjectScore({ projectId, slot, score, comment = '', rubric = null, evalForm = null }, actor) {
  // Read the latest state of ONLY this project (never trust a stale list cache for a write)
  const freshDoc = await dbAdapter.getDocFresh('projects', projectId);
  if (!freshDoc) throw new Error('រកមិនឃើញគម្រោងទេ។');
  const target = normalizeProjectRecord(freshDoc);

  // Strict conflict check: mentor can NEVER score their own mentored project
  if (target.mentorId && target.mentorId === actor.id) {
    throw new Error('គ្រូដឹកនាំមិនអាចដាក់ពិន្ទុគម្រោងដែលខ្លួនដឹកនាំបានទេ។');
  }

  // Stage 2 gate: only a project that passed the preliminary screening can be scored
  // (a stale tab must not score a club the Support Committee has just moved out of វាយតម្លៃបាន)
  if (target.evalStatus !== EVAL_READY) {
    throw new Error('គម្រោងនេះមិនមានស្ថានភាព "វាយតម្លៃបាន" ទេ ដូច្នេះមិនអាចដាក់ពិន្ទុបានទេ។ សូមរង់ចាំការវាយតម្លៃបឋមរួចរាល់។');
  }

  // Self-Evaluation subjects have their own rubric; until it is added no score can be entered
  if (getCommitteeModule(target) === 'self' && !getSelfEvalRubric(target)) {
    throw new Error('មុខវិជ្ជានេះមានឧបករណ៍វាយតម្លៃផ្ទាល់ខ្លួន (គណៈកម្មការស្វ័យវាយតម្លៃ) ដែលមិនទាន់បានបញ្ចូលទេ។ មិនអាចដាក់ពិន្ទុបានទេ។');
  }

  const assignedSlot = getUserEvaluatorSlot(actor, target);
  const targetSlot = assignedSlot || (canManageCommittee(actor) ? Number(slot) : null);

  if (targetSlot !== 1 && targetSlot !== 2) {
    throw new Error('អ្នកមិនត្រូវបានចាត់តាំងជាគណៈកម្មការវាយតម្លៃសម្រាប់គម្រោងនេះទេ។');
  }

  const threePart = getThreePartRubric(target);
  const rubricCalc = !threePart && rubric ? computeRubricTotals(rubric) : null;
  let effectiveScore = score !== '' && score !== null && score !== undefined ? score : rubricCalc?.combinedScore;
  let cleanForm = null;

  if (threePart) {
    const calc3 = computeThreePartTotals(threePart, evalForm?.items);
    const formKey = `evalForm${targetSlot}`;
    cleanForm = { ...(target[formKey] || {}), interviewDate: String(evalForm?.interviewDate || '') };
    if (calc3.answered === 0) {
      // No rubric answers: keep an existing (older) score and update only comment / date
      effectiveScore = target[`score${targetSlot}`];
    } else if (!calc3.isComplete) {
      throw new Error(`សូមបំពេញពិន្ទុឱ្យគ្រប់ទាំង ${calc3.count} សំណួរ (បានបំពេញ ${calc3.answered}/${calc3.count})។`);
    } else {
      effectiveScore = calc3.combinedScore;
      const [part1, part2, part3] = calc3.parts;
      Object.assign(cleanForm, {
        type: calc3.type,
        items: calc3.items,
        part1Total: part1.total,
        part2Total: part2.total,
        part3Total: part3.total,
        total: calc3.combinedScore,
      });
    }
  }

  const parsedScore = parseScore(effectiveScore);
  if (parsedScore === null) {
    throw new Error(
      threePart
        ? 'សូមបំពេញពិន្ទុតាមសំណួរទាំងបីផ្នែក។'
        : 'សូមបញ្ចូលពិន្ទុពី 0 ដល់ 100 (ឬបំពេញពិន្ទុ Part A / Part B)។'
    );
  }

  const cleanRubric = rubricCalc
    ? {
        bookTotal: rubricCalc.bookTotal,
        videoTotal: rubricCalc.videoTotal,
        bookItems: rubricCalc.bookItems,
        videoItems: rubricCalc.videoItems,
        combinedScore: rubricCalc.combinedScore,
      }
    : null;

  if (targetSlot === 1) {
    target.score1 = parsedScore;
    target.comment1 = String(comment || '').trim();
    if (cleanRubric) target.rubric1 = cleanRubric;
    if (cleanForm) target.evalForm1 = cleanForm;
  } else {
    target.score2 = parsedScore;
    target.comment2 = String(comment || '').trim();
    if (cleanRubric) target.rubric2 = cleanRubric;
    if (cleanForm) target.evalForm2 = cleanForm;
  }
  target.updatedAt = new Date().toISOString();

  // Recompute this project's derived score fields only. Ranks are NOT stored:
  // they are computed on read via recalculateRanksByRound (see loadAllData / reports).
  const calc = recalculateProjectScoreFields(target);

  // Write ONLY the fields this submission changed on this single document.
  const fields = {
    rawAverage: calc.rawAverage,
    penalty: calc.penalty,
    finalScore: calc.finalScore,
    result: calc.result,
    updatedAt: target.updatedAt,
  };
  if (targetSlot === 1) {
    fields.score1 = calc.score1;
    fields.comment1 = target.comment1;
    if (cleanRubric) fields.rubric1 = cleanRubric;
    if (cleanForm) fields.evalForm1 = cleanForm;
  } else {
    fields.score2 = calc.score2;
    fields.comment2 = target.comment2;
    if (cleanRubric) fields.rubric2 = cleanRubric;
    if (cleanForm) fields.evalForm2 = cleanForm;
  }

  const saved = await dbAdapter.mergeDocFields('projects', target.id, fields);
  // Layer 1: Clear local scoring draft once confirmed saved
  draftManager.clearDraft(`scoring_${target.id}_slot_${targetSlot}`);
  return normalizeProjectRecord({ ...calc, ...saved });
}
