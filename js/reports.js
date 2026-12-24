/**
 * NGS Project Hub — Step 3: Summary Dashboard, Official Khmer PDF Print Layouts
 * & Multi-Sheet Excel (.xlsx) Export
 */

import {
  PROJECT_TYPES,
  canonicalProjectType,
  matchModuleFromType,
  EVAL_PENDING,
  EVAL_READY,
  EVAL_REJECTED,
  getCommitteeModule,
  getEvalTier,
  formatEvalStatus,
  isEligibleForEvaluation,
  normalizeKhmerNameKey,
} from './constants.js';
import {
  DEFAULT_SELF_EVAL_OBSERVERS,
  buildSupportSummaryGroups,
  computeEvaluatorWorkload,
  groupMentorsForSupport,
} from './evaluators.js';
import { recalculateProjectScoreFields, recalculateRanksByRound } from './scoring.js';
import { formatKhmerDate } from './khmer-date.js';

const REPORT_SETTINGS_KEY = 'ngs_hub_report_settings_v2';

const DEFAULT_KHMER_DATE = formatKhmerDate('2026-12-01');

export const DEFAULT_REPORT_SETTINGS = {
  campus: 'BT',
  round: 'ជុំទី១',
  projectType: '', // '' = all project types
  committee: 'general', // 'general' (វាយតម្លៃរួម) | 'self' (ស្វ័យវាយតម្លៃ) — used by Report 1 only; Reports 2-9 and Excel pass 'all'
  academicYear: '២០២៦-២០២៧',
  printDate: '2026-12-01',
  lunarDate: DEFAULT_KHMER_DATE.lunarDate,
  solarDate: DEFAULT_KHMER_DATE.solarDate,
  chairName: 'សុខ វិបុល',
  showLeftLogo: true,
  showRightLogo: true,
};

const CAMPUS_SCHOOL_NAMES = {
  BT: 'វិទ្យាល័យបឹងត្របែក',
  YK: 'វិទ្យាល័យព្រះយុគន្ធរ',
  SW: 'វិទ្យាល័យព្រះស៊ីសុវត្ថិ',
  ALL: 'សាលារៀនជំនាន់ថ្មី (គ្រប់សាខា)',
};

export function loadReportSettings() {
  try {
    const raw = localStorage.getItem(REPORT_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_REPORT_SETTINGS };
    // The committee toggle always starts on វាយតម្លៃរួម
    return { ...DEFAULT_REPORT_SETTINGS, ...JSON.parse(raw), committee: 'general' };
  } catch {
    return { ...DEFAULT_REPORT_SETTINGS };
  }
}

/** The settings still apply for this session when they cannot be stored; onError reports that. */
export function saveReportSettings(settings, onError) {
  const merged = { ...DEFAULT_REPORT_SETTINGS, ...settings };
  try {
    localStorage.setItem(REPORT_SETTINGS_KEY, JSON.stringify(merged));
  } catch (err) {
    console.warn('Report settings not saved:', err);
    onError?.(err);
  }
  return merged;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Filter projects by committee ('general' / 'self', or 'all' = both combined), campus (BT/YK/SW/ALL), round and project
 * type, then rank within that selection so every report starts at rank 1. An empty or unknown project
 * type means all.
 */
export function getFilteredReportProjects(allProjects = [], settings = DEFAULT_REPORT_SETTINGS) {
  const type = matchModuleFromType(settings.projectType);
  const committee = settings.committee === 'all' ? 'all' : settings.committee === 'self' ? 'self' : 'general';
  const selected = allProjects.map(recalculateProjectScoreFields).filter((p) => {
    if (committee !== 'all' && getCommitteeModule(p) !== committee) return false;
    if (settings.campus && settings.campus !== 'ALL' && p.campus !== settings.campus) return false;
    if (settings.round && p.round !== settings.round) return false;
    if (type && matchModuleFromType(p.projectType) !== type) return false;
    return true;
  });
  return recalculateRanksByRound(selected);
}

/** Result order (Report 4 within each type, Excel sheet 1 overall): tiers from getEvalTier (វាយតម្លៃបាន, ដកពិន្ទុ, រង់ចាំពិនិត្យ, មិនអាចវាយតម្លៃបាន); tiers 0-1 by final score high to low, unscored last. */
export function compareResultRows(a, b) {
  const groupA = getEvalTier(a);
  const groupB = getEvalTier(b);
  if (groupA !== groupB) return groupA - groupB;
  if (groupA <= 1) {
    if (a.finalScore === null && b.finalScore !== null) return 1;
    if (b.finalScore === null && a.finalScore !== null) return -1;
    const diff = (b.finalScore ?? 0) - (a.finalScore ?? 0);
    if (diff !== 0) return diff;
  }
  return (a.code || '').localeCompare(b.code || '');
}

/** Evaluation / result counts for a set of projects. */
function tallyResults(projects = []) {
  const count = (test) => projects.filter(test).length;
  const total = projects.length;
  const passed = count((p) => p.result === 'ជាប់');
  const failed = count((p) => p.result === 'ធ្លាក់'); // includes មិនអាចវាយតម្លៃបាន
  const rejected = count((p) => p.evalStatus === EVAL_REJECTED);
  const failedEvaluated = count((p) => p.evalStatus === EVAL_READY && p.result === 'ធ្លាក់');
  return {
    total,
    evaluated: count((p) => p.evalStatus === EVAL_READY),
    rejected,
    passed,
    failed,
    failedEvaluated,
    undecided: total - passed - failed,
    passPercent: total > 0 ? Math.round((passed / total) * 100) : 0, // ជាប់ / ចំនួនសរុប
  };
}

function groupProjectsBy(projects, keyOf) {
  const groups = new Map();
  for (const p of projects) {
    const key = keyOf(p);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  return Array.from(groups.values());
}

/** One row per mentor and subject, ordered by mentor name. */
export function buildMentorEvaluationRows(projects = []) {
  const mentorName = (p) => p.mentorNameKm || p.mentorNameEn || '-';
  return groupProjectsBy(
    projects,
    (p) => `${p.mentorId || normalizeKhmerNameKey(mentorName(p))}__${p.subjectKm || 'ផ្សេងៗ'}`
  )
    .map((list) => ({
      mentorName: mentorName(list[0]),
      subjectKm: list[0].subjectKm || 'ផ្សេងៗ',
      ...tallyResults(list),
    }))
    .sort((a, b) => a.mentorName.localeCompare(b.mentorName) || a.subjectKm.localeCompare(b.subjectKm));
}

/** One row per subject, largest first (same order as Report 3). */
export function buildSubjectResultRows(projects = []) {
  return groupProjectsBy(projects, (p) => p.subjectKm || 'ផ្សេងៗ')
    .map((list) => ({ subjectKm: list[0].subjectKm || 'ផ្សេងៗ', ...tallyResults(list) }))
    .sort((a, b) => b.total - a.total || a.subjectKm.localeCompare(b.subjectKm));
}

/** Projects grouped by project type: official types in their listed order, then other text, then unset. */
export function buildProjectTypeGroups(projects = []) {
  const unset = 'មិនទាន់កំណត់';
  const typeOf = (p) => canonicalProjectType(p.projectType) || unset;
  const orderOf = (type) => {
    if (type === unset) return PROJECT_TYPES.length + 1;
    const i = PROJECT_TYPES.indexOf(type);
    return i === -1 ? PROJECT_TYPES.length : i;
  };
  return groupProjectsBy(projects, typeOf)
    .map((list) => ({
      projectType: typeOf(list[0]),
      projects: [...list].sort((a, b) => (a.code || '').localeCompare(b.code || '')),
    }))
    .sort((a, b) => orderOf(a.projectType) - orderOf(b.projectType) || a.projectType.localeCompare(b.projectType));
}

/** Report 4 groups: project types in dropdown order, status order inside each, ranked per type (and round). */
export function buildTypeRankedResultGroups(projects = []) {
  return buildProjectTypeGroups(projects).map((g) => ({
    projectType: g.projectType,
    projects: recalculateRanksByRound(g.projects).sort(compareResultRows),
  }));
}

function sortByCode(projects = []) {
  return [...projects].sort((a, b) => (a.code || '').localeCompare(b.code || ''));
}

/** Committee of a project: compact label for Report 4, full label for Excel. */
function committeeLabel(p, compact = false) {
  const self = getCommitteeModule(p) === 'self';
  if (compact) return self ? 'ស្វ័យ' : 'រួម';
  return self ? 'ស្វ័យវាយតម្លៃ' : 'វាយតម្លៃរួម';
}

/** Result column text used by Reports 4 and 9. */
function resultLabel(p) {
  return p.result || (p.evalStatus === EVAL_PENDING ? EVAL_PENDING : '-');
}

/** Report 8 outcome rows as [label, count]. */
function buildOutcomeRows(totals) {
  return [
    ['ជាប់', totals.passed],
    ['ធ្លាក់មិនវាយតម្លៃ', totals.rejected],
    ['ធ្លាក់វាយតម្លៃបាន', totals.failedEvaluated],
    // Shown only when needed, so the rows always add up to the total
    ...(totals.undecided ? [['មិនទាន់មានលទ្ធផល', totals.undecided]] : []),
  ];
}

/** Report 8 opening sentence. */
function buildReport8Intro(totalCount, settings) {
  const schoolName = CAMPUS_SCHOOL_NAMES[settings.campus] || CAMPUS_SCHOOL_NAMES.BT;
  return {
    before: `${schoolName} បានរៀបចំការវាយតម្លៃការងារគម្រោងសម្រាប់${settings.round || 'ជុំទី១'} ឆ្នាំសិក្សា ${settings.academicYear || '២០២៦-២០២៧'} ដោយមានការងារគម្រោងសរុបចំនួន `,
    count: totalCount,
    after: ' គម្រោង។',
  };
}

const REPORT_TITLES = {
  report4: 'បញ្ជីលទ្ធផល និងចំណាត់ថ្នាក់សរុបការងារគម្រោង',
  report5: 'លទ្ធផលវាយតម្លៃការងារគម្រោង (គ្រូដឹកនាំ)',
  report6: 'បញ្ជីការងារគម្រោងត្រូវបានពិនិត្យ វាយតម្លៃ',
  report7: 'លទ្ធផលវាយតម្លៃការងារគម្រោងតាមមុខវិជ្ជា',
  report8: 'របាយការណ៍ស្តីពីការវាយតម្លៃការងារគម្រោង',
  report9: 'លទ្ធផលសរុបតាមប្រភេទប្រធានបទ',
};

/**
 * Compute consistent aggregate statistics used across all official reports & Excel export.
 */
export function computeReportAggregates(allProjects = [], users = [], supportAssignments = [], settings = DEFAULT_REPORT_SETTINGS) {
  const projects = getFilteredReportProjects(allProjects, settings);
  const eligibleProjects = projects.filter((p) => isEligibleForEvaluation(p.evalStatus));
  const workload = computeEvaluatorWorkload(projects, users, settings.round);

  const mentorRows = groupMentorsForSupport(projects, supportAssignments, settings.round);
  const supportGroups = buildSupportSummaryGroups(mentorRows);
  const supportGrandTotal = supportGroups.reduce((sum, g) => sum + g.totalClubs, 0);

  // Breakdown by Subject
  const subjectMap = new Map();
  for (const p of projects) {
    const key = p.subjectKm || 'ផ្សេងៗ';
    subjectMap.set(key, (subjectMap.get(key) || 0) + 1);
  }
  const bySubject = Array.from(subjectMap.entries())
    .map(([subjectKm, count]) => ({ subjectKm, count }))
    .sort((a, b) => b.count - a.count || a.subjectKm.localeCompare(b.subjectKm));

  // Breakdown by Project Type
  const typeMap = new Map();
  for (const p of projects) {
    const key = p.projectType || 'មិនទាន់កំណត់';
    typeMap.set(key, (typeMap.get(key) || 0) + 1);
  }
  const byProjectType = Array.from(typeMap.entries())
    .map(([projectType, count]) => ({ projectType, count }))
    .sort((a, b) => b.count - a.count || a.projectType.localeCompare(b.projectType));

  // Results & Ranking, grouped by evaluation status
  const sortedResults = [...projects].sort(compareResultRows);

  const scoredCount = projects.filter((p) => p.finalScore !== null).length;
  const passedCount = projects.filter((p) => p.result === 'ជាប់').length;
  const failedCount = projects.filter((p) => p.result === 'ធ្លាក់').length;
  const decidedCount = passedCount + failedCount; // includes automatic fails
  const passRate = decidedCount > 0 ? Number(((passedCount / decidedCount) * 100).toFixed(1)) : 0;

  return {
    projects,
    eligibleProjects,
    workload,
    mentorRows,
    supportGroups,
    supportGrandTotal,
    bySubject,
    byProjectType,
    sortedResults,
    mentorEvaluationRows: buildMentorEvaluationRows(projects),
    subjectResultRows: buildSubjectResultRows(projects),
    resultTotals: tallyResults(projects),
    summary: {
      totalClubs: projects.length,
      eligibleClubs: eligibleProjects.length,
      scoredCount,
      passedCount,
      failedCount,
      passRate,
    },
  };
}

// ==================== OFFICIAL HEADER & SIGNATURE FOOTER ====================
function renderOfficialHeader(reportTitle, settings) {
  const type = matchModuleFromType(settings.projectType);
  const schoolName = CAMPUS_SCHOOL_NAMES[settings.campus] || CAMPUS_SCHOOL_NAMES.BT;
  const leftLogoHtml = settings.showLeftLogo
    ? `<img src="BT_Logo.jpeg" alt="School Logo" class="report-header-logo" onerror="this.style.display='none'" />`
    : '';
  const rightLogoHtml = settings.showRightLogo
    ? `<img src="NGS_Logo.jpeg" alt="NGS Logo" class="report-header-logo" onerror="this.style.display='none'" />`
    : '';

  return `
    <div class="official-doc-header">
      <div class="official-kingdom">
        <div class="official-moul kingdom-title">ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div class="official-moul motto-title">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
        <div class="motto-ornament">❖ ❖ ❖</div>
      </div>

      <div class="official-org-row">
        <div class="official-org-left">
          ${leftLogoHtml}
          <div class="official-org-text">
            <div>មន្ទីរអប់រំ យុវជន និងកីឡា</div>
            <div><strong>${escapeHtml(schoolName)}</strong></div>
            <div>សាលារៀនជំនាន់ថ្មី (NGS)</div>
          </div>
        </div>
        <div class="official-org-right">
          ${rightLogoHtml}
        </div>
      </div>

      <div class="official-report-title-block">
        <div class="official-moul report-main-title">${escapeHtml(reportTitle)}${settings.committee === 'self' ? ' (ស្វ័យវាយតម្លៃ)' : ''}</div>
        <div class="report-sub-meta">
          ${escapeHtml(settings.round || 'ជុំទី១')} • ឆ្នាំសិក្សា ${escapeHtml(settings.academicYear || '២០២៦-២០២៧')}${type ? ` • ប្រភេទគម្រោង៖ ${escapeHtml(type)}` : ''}
        </div>
      </div>
    </div>
  `;
}

/** Non-scoring observers of the Self-Evaluation committee, shown under the signatures of its reports. */
function renderSelfEvalObservers(settings) {
  const observers = Array.isArray(settings.selfObservers) ? settings.selfObservers : DEFAULT_SELF_EVAL_OBSERVERS;
  if (!observers.length) return '';
  return `
      <div class="official-observers">
        ${observers
          .map(
            (o) => `
        <div class="sig-col">
          <div class="sig-role"><strong>${escapeHtml(o.role)}</strong></div>
          <div class="sig-space"></div>
          <div class="sig-name">${escapeHtml(o.name)}</div>
        </div>`
          )
          .join('')}
      </div>`;
}

function renderOfficialFooter(settings) {
  return `
    <div class="official-doc-footer">
      <div class="sig-col sig-left">
        <div class="sig-line">បានឃើញ និងឯកភាព</div>
        <div class="sig-role"><strong>ជ.គណៈគ្រប់គ្រងសាលារៀនជំនាន់ថ្មី</strong></div>
        <div class="sig-space"></div>
      </div>
      <div class="sig-col sig-right">
        <div class="sig-date">${escapeHtml(settings.lunarDate || '')}</div>
        <div class="sig-date">${escapeHtml(settings.solarDate || '')}</div>
        <div class="sig-role"><strong>ប្រធានគណៈកម្មការវាយតម្លៃក្លឹប</strong></div>
        <div class="sig-space"></div>
        <div class="sig-name">${escapeHtml(settings.chairName || '')}</div>
      </div>
      ${settings.committee === 'self' ? renderSelfEvalObservers(settings) : ''}
    </div>
  `;
}

// ==================== REPORT PAGINATION (REPORTS 2 AND 9) ====================
// Safari/WebKit neither repeats <thead> nor keeps rows or row groups whole when it splits a
// table, so these reports are cut into one complete table per A4 page before printing.
// Heights are the usable page height; they leave spare room for browser print margins.
const mmToPx = (mm) => (mm * 96) / 25.4;

/** Report 9: a type header row stays with the row that follows it. */
function report9Units(table) {
  const units = [];
  let pending = [];
  Array.from(table.tBodies)
    .flatMap((body) => Array.from(body.rows))
    .forEach((row) => {
      pending.push(row);
      if (row.classList.contains('type-group-row')) return;
      units.push(pending);
      pending = [];
    });
  if (pending.length) units.push(pending);
  return units;
}

const PAGINATED_REPORTS = [
  {
    name: 'report9',
    pageHeight: mmToPx(178), // A4 landscape
    unitsOf: report9Units,
    fill: (pageTable, rows) => pageTable.appendChild(document.createElement('tbody')).append(...rows),
  },
  {
    name: 'report2',
    pageHeight: mmToPx(265), // A4 portrait
    // A whole <tbody> is one unit, so a committee's rowspan cells never split
    unitsOf: (table) => Array.from(table.tBodies, (body) => [body]),
    fill: (pageTable, bodies) => pageTable.append(...bodies),
  },
];

export function paginateReport(container) {
  const config = PAGINATED_REPORTS.find((c) => container?.querySelector(`.${c.name}-paper`));
  if (!config) return;
  const paper = container.querySelector(`.${config.name}-paper`);
  const table = paper.querySelector(`.${config.name}-table`);
  if (!table) return;

  // Measure off screen, so heights are real even while the reports view is hidden
  const parent = paper.parentNode;
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute; left:-10000px; top:0; visibility:hidden;';
  document.body.appendChild(host);
  host.appendChild(paper);

  const heightOf = (el) => el.getBoundingClientRect().height;
  const colgroup = table.querySelector('colgroup');
  const thead = table.tHead;
  const footer = paper.querySelector('.official-doc-footer');
  const headerHeight = table.getBoundingClientRect().top - paper.getBoundingClientRect().top;
  const theadHeight = heightOf(thead);
  const footerHeight = footer ? heightOf(footer) + parseFloat(getComputedStyle(footer).marginTop) : 0;

  // A unit never splits across pages
  const units = config.unitsOf(table);
  const unitHeights = units.map((nodes) => nodes.reduce((sum, node) => sum + heightOf(node), 0));

  const pages = [[]];
  let used = headerHeight + theadHeight;
  units.forEach((nodes, i) => {
    // The last unit travels with the signature footer, so the footer never sits alone
    const needed = unitHeights[i] + (i === units.length - 1 ? footerHeight : 0);
    if (pages[pages.length - 1].length && used + needed > config.pageHeight) {
      pages.push([]);
      used = theadHeight;
    }
    pages[pages.length - 1].push(...nodes);
    used += unitHeights[i];
  });

  const header = paper.querySelector('.official-doc-header');
  const sheets = pages.map((nodes, i) => {
    const sheet = document.createElement('div');
    sheet.className = `${config.name}-sheet`;
    const pageTable = table.cloneNode(false);
    pageTable.append(colgroup.cloneNode(true), thead.cloneNode(true));
    config.fill(pageTable, nodes);
    if (i === 0 && header) sheet.appendChild(header);
    sheet.appendChild(pageTable);
    if (i === pages.length - 1 && footer) sheet.appendChild(footer);
    return sheet;
  });
  paper.replaceChildren(...sheets);
  paper.classList.add('is-paged');

  parent.appendChild(paper);
  host.remove();
}

// ==================== OFFICIAL PRINTABLE TEMPLATES ====================
export function getTemplateOrientation(templateId) {
  return ['report1', 'report4', 'report5', 'report6', 'report9'].includes(templateId) ? 'landscape' : 'portrait';
}

// ==================== PRINT-ONLY PROJECT STATUS FILTER (Reports 3-9) ====================
// Never used by the Excel export, which always contains every project.
const STATUS_FILTERS = {
  normal: { tier: 0, label: 'គម្រោងវាយតម្លៃបាន' },
  penalized: { tier: 1, label: 'គម្រោងដក ២០ ពិន្ទុ' },
  pending: { tier: 2, label: 'រង់ចាំពិនិត្យ' },
  not_evaluable: { tier: 3, label: 'គម្រោងមិនអាចវាយតម្លៃបាន' },
};

function readStatusFilter(settings) {
  const value = settings?.statusFilter ?? (typeof document !== 'undefined' ? document.getElementById('rep-status-filter')?.value : '');
  return Object.hasOwn(STATUS_FILTERS, value) ? value : 'all';
}

/** Keep one status tier. Ranks were already set on the full committee list, so they are kept as they are. */
function filterByStatus(projects, filter) {
  return projects.filter((p) => getEvalTier(p) === STATUS_FILTERS[filter].tier);
}

/** Re-derive the counts shown on Reports 3-9 for a filtered project list. */
function applyStatusFilterToAggregates(agg, filter) {
  const projects = filterByStatus(agg.projects, filter);
  const countBy = (keyOf) => {
    const map = new Map();
    for (const p of projects) map.set(keyOf(p), (map.get(keyOf(p)) || 0) + 1);
    return map;
  };
  const bySubject = Array.from(countBy((p) => p.subjectKm || 'ផ្សេងៗ').entries())
    .map(([subjectKm, count]) => ({ subjectKm, count }))
    .sort((a, b) => b.count - a.count || a.subjectKm.localeCompare(b.subjectKm));
  const byProjectType = Array.from(countBy((p) => p.projectType || 'មិនទាន់កំណត់').entries())
    .map(([projectType, count]) => ({ projectType, count }))
    .sort((a, b) => b.count - a.count || a.projectType.localeCompare(b.projectType));
  const passedCount = projects.filter((p) => p.result === 'ជាប់').length;
  const failedCount = projects.filter((p) => p.result === 'ធ្លាក់').length;
  const decidedCount = passedCount + failedCount;
  return {
    ...agg,
    projects,
    bySubject,
    byProjectType,
    mentorEvaluationRows: buildMentorEvaluationRows(projects),
    subjectResultRows: buildSubjectResultRows(projects),
    resultTotals: tallyResults(projects),
    summary: {
      ...agg.summary,
      totalClubs: projects.length,
      scoredCount: projects.filter((p) => p.finalScore !== null).length,
      passedCount,
      failedCount,
      passRate: decidedCount > 0 ? Number(((passedCount / decidedCount) * 100).toFixed(1)) : 0,
    },
  };
}

// The dropdown has no listener in app.js: a change on it re-fires the existing listener of another report setting input, which re-renders the preview.
if (typeof document !== 'undefined') {
  document.addEventListener('change', (e) => {
    if (e.target?.id === 'rep-status-filter') {
      document.getElementById('rep-year')?.dispatchEvent(new Event('change'));
    }
  });
}

export function renderOfficialReportHtml(templateId, allProjects, users, supportAssignments, settings) {
  // The committee choice belongs to Report 1 only; Reports 2-9 combine General + Self-Evaluation
  // (so neither the "(ស្វ័យវាយតម្លៃ)" title suffix nor the Self observers footer appear there).
  if (templateId !== 'report1') settings = { ...settings, committee: 'all' };
  const fullAgg = computeReportAggregates(allProjects, users, supportAssignments, settings);
  const statusFilter = ['report1', 'report2'].includes(templateId) ? 'all' : readStatusFilter(settings);
  const agg = statusFilter === 'all' ? fullAgg : applyStatusFilterToAggregates(fullAgg, statusFilter);
  const orientation = getTemplateOrientation(templateId);

  let bodyHtml = '';
  let title = '';

  if (templateId === 'report1') {
    title = 'បញ្ជីគណៈកម្មការវាយតម្លៃការងារគម្រោង';
    const rows = agg.eligibleProjects
      .map(
        (p, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td class="text-center"><strong>${escapeHtml(p.code)}</strong></td>
          <td>${escapeHtml(p.subjectKm)}</td>
          <td>${escapeHtml(p.mentorNameKm || p.mentorNameEn)}</td>
          <td>${escapeHtml(p.topicKm || p.topicEn || '-')}</td>
          <td class="text-center">${escapeHtml(formatEvalStatus(p))}</td>
          <td>${escapeHtml(p.evaluator1Name || '-')}</td>
          <td>${escapeHtml(p.evaluator2Name || '-')}</td>
        </tr>`
      )
      .join('');

    const workloadRows = agg.workload
      .map(
        (w, i) => `
        <tr>
          <td class="text-center">${i + 1}</td>
          <td>${escapeHtml(w.nameKm)}</td>
          <td class="text-center"><strong>${w.totalClubs}</strong></td>
        </tr>`
      )
      .join('');

    bodyHtml = `
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:5%;">ល.រ</th>
            <th style="width:11%;">លេខកូដសម្គាល់</th>
            <th style="width:11%;">មុខវិជ្ជា</th>
            <th style="width:12%;">ឈ្មោះគ្រូដឹកនាំ</th>
            <th>ប្រធានបទ</th>
            <th style="width:11%;">ការងារគម្រោង</th>
            <th style="width:13%;">គណៈកម្មការវាយតម្លៃទី១</th>
            <th style="width:13%;">គណៈកម្មការវាយតម្លៃទី២</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="8" class="text-center">មិនមានគម្រោងអាចវាយតម្លៃបានទេ</td></tr>'}
        </tbody>
      </table>

      <div class="official-subtable-wrap">
        <div class="official-subtable-title">សេចក្តីសង្ខេបបន្ទុកការងារគណៈកម្មការវាយតម្លៃ</div>
        <table class="official-table official-table-compact">
          <thead>
            <tr>
              <th style="width:10%;">ល.រ</th>
              <th>ឈ្មោះគណៈកម្មការ</th>
              <th style="width:22%;">ចំនួនក្លឹប</th>
            </tr>
          </thead>
          <tbody>
            ${workloadRows || '<tr><td colspan="3" class="text-center">មិនទាន់មានការចាត់តាំង</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  } else if (templateId === 'report2') {
    title = 'បញ្ជីគណៈកម្មការជួយគាំទ្រការងារគម្រោង';
    let rowNum = 1;
    const groupBodies = agg.supportGroups
      .map(
        (g) => `
        <tbody class="support-group">
          ${g.mentors
            .map(
              (m, i) => `
              <tr>
                <td class="text-center col-center">${rowNum++}</td>
                <td>${escapeHtml(m.mentorNameKm)}</td>
                <td>${escapeHtml(m.subjectKm)}</td>
                <td class="text-center col-center">${m.clubCount}</td>
                ${i === 0 ? `<td rowspan="${g.mentors.length}" class="text-center col-center group-cell"><strong>${g.totalClubs}</strong></td>` : ''}
                ${i === 0 ? `<td rowspan="${g.mentors.length}" class="text-center col-center group-cell support-committee-col"><strong>${escapeHtml(g.supportCommitteeName)}</strong></td>` : ''}
              </tr>`
            )
            .join('')}
        </tbody>`
      )
      .join('');

    bodyHtml = `
      <table class="official-table official-table-support report2-table">
        <colgroup>
          <col style="width:7%;" />
          <col style="width:24%;" />
          <col style="width:21%;" />
          <col style="width:9%;" />
          <col style="width:9%;" />
          <col style="width:30%;" />
        </colgroup>
        <thead>
          <tr>
            <th>ល.រ</th>
            <th>ឈ្មោះគ្រូដឹកនាំ</th>
            <th>មុខវិជ្ជា</th>
            <th>ចំនួន</th>
            <th>សរុប</th>
            <th>គណៈកម្មការជួយគាំទ្រ</th>
          </tr>
        </thead>
        ${groupBodies || '<tbody><tr><td colspan="6" class="text-center">មិនមានទិន្នន័យ</td></tr></tbody>'}
        <tbody class="grand-total-tbody">
          <tr class="grand-total-row">
            <td colspan="3" class="text-right"><strong>សរុបរួម</strong></td>
            <td class="text-center col-center"><strong>${agg.supportGrandTotal}</strong></td>
            <td class="text-center col-center"><strong>${agg.supportGrandTotal}</strong></td>
            <td class="text-center col-center"></td>
          </tr>
        </tbody>
      </table>
    `;
  } else if (templateId === 'report3') {
    title = 'ស្ថិតិការងារគម្រោងតាមមុខវិជ្ជា';
    const rows = agg.bySubject
      .map(
        (s, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${escapeHtml(s.subjectKm)}</td>
          <td class="text-center"><strong>${s.count}</strong></td>
        </tr>`
      )
      .join('');

    bodyHtml = `
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:10%;">ល.រ</th>
            <th>ប្រភេទការងារគម្រោង(មុខវិជ្ជា)</th>
            <th style="width:22%;">ចំនួនក្លឹប</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="3" class="text-center">មិនមានទិន្នន័យ</td></tr>'}
          <tr class="grand-total-row">
            <td colspan="2" class="text-right"><strong>សរុប</strong></td>
            <td class="text-center"><strong>${agg.summary.totalClubs}</strong></td>
          </tr>
        </tbody>
      </table>
    `;
  } else if (templateId === 'report5') {
    title = REPORT_TITLES.report5;
    const countCells = (t) => [t.total, t.evaluated, t.rejected, t.passed, t.failed, `${t.passPercent}%`]
      .map((v) => `<td class="text-center"><strong>${v}</strong></td>`)
      .join('');
    const rows = agg.mentorEvaluationRows
      .map(
        (m, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${escapeHtml(m.mentorName)}</td>
          <td>${escapeHtml(m.subjectKm)}</td>
          ${countCells(m)}
        </tr>`
      )
      .join('');

    bodyHtml = `
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:6%;">ល.រ</th>
            <th>ឈ្មោះគ្រូដឹកនាំ</th>
            <th style="width:17%;">មុខវិជ្ជា</th>
            <th style="width:9%;">ចំនួនសរុប</th>
            <th style="width:10%;">វាយតម្លៃបាន</th>
            <th style="width:12%;">មិនវាយតម្លៃបាន</th>
            <th style="width:8%;">ជាប់</th>
            <th style="width:8%;">ធ្លាក់</th>
            <th style="width:10%;">ភាគរយជាប់</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="9" class="text-center">មិនមានទិន្នន័យ</td></tr>'}
          <tr class="grand-total-row">
            <td colspan="3" class="text-right"><strong>សរុប</strong></td>
            ${countCells(agg.resultTotals)}
          </tr>
        </tbody>
      </table>
    `;
  } else if (templateId === 'report6') {
    title = REPORT_TITLES.report6;
    const rows = sortByCode(agg.projects)
      .map(
        (p, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td class="text-center"><strong>${escapeHtml(p.code)}</strong></td>
          <td>${escapeHtml(p.subjectKm)}</td>
          <td>${escapeHtml(p.mentorNameKm || p.mentorNameEn)}</td>
          <td class="text-center">${escapeHtml(p.mentorGender || '-')}</td>
          <td>${escapeHtml(p.topicKm || p.topicEn || '-')}</td>
          <td class="text-center">${escapeHtml(formatEvalStatus(p) || EVAL_PENDING)}</td>
        </tr>`
      )
      .join('');

    bodyHtml = `
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:5%;">ល.រ</th>
            <th style="width:12%;">លេខកូដសម្គាល់</th>
            <th style="width:13%;">មុខវិជ្ជា</th>
            <th style="width:15%;">ឈ្មោះគ្រូដឹកនាំ</th>
            <th style="width:6%;">ភេទ</th>
            <th>ប្រធានបទ</th>
            <th style="width:17%;">ការងារគម្រោង</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="7" class="text-center">មិនមានទិន្នន័យ</td></tr>'}
        </tbody>
      </table>
    `;
  } else if (templateId === 'report7') {
    title = REPORT_TITLES.report7;
    const totals = agg.resultTotals;
    const countCells = (t) => [t.total, t.passed, t.failed, `${t.passPercent}%`]
      .map((v) => `<td class="text-center"><strong>${v}</strong></td>`)
      .join('');
    const rows = agg.subjectResultRows
      .map(
        (s, idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${escapeHtml(s.subjectKm)}</td>
          ${countCells(s)}
        </tr>`
      )
      .join('');

    bodyHtml = `
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:8%;">ល.រ</th>
            <th>ប្រភេទការងារគម្រោង(មុខវិជ្ជា)</th>
            <th style="width:14%;">ចំនួនសរុប</th>
            <th style="width:11%;">ជាប់</th>
            <th style="width:11%;">ធ្លាក់</th>
            <th style="width:15%;">ភាគរយជាប់</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="6" class="text-center">មិនមានទិន្នន័យ</td></tr>'}
          <tr class="grand-total-row">
            <td colspan="2" class="text-right"><strong>សរុប</strong></td>
            ${countCells(totals)}
          </tr>
        </tbody>
      </table>

      <div class="report-summary-box">
        <div class="report-summary-metrics">
          <span>ជាប់៖ <strong class="text-success">${totals.passed}</strong></span>
          <span>ធ្លាក់ មិនវាយតម្លៃ៖ <strong class="text-danger">${totals.rejected}</strong></span>
          <span>ធ្លាក់ វាយតម្លៃបាន៖ <strong class="text-danger">${totals.failedEvaluated}</strong></span>
          ${totals.undecided ? `<span>មិនទាន់មានលទ្ធផល៖ <strong>${totals.undecided}</strong></span>` : ''}
        </div>
      </div>
    `;
  } else if (templateId === 'report8') {
    title = REPORT_TITLES.report8;
    const totals = agg.resultTotals;
    const intro = buildReport8Intro(totals.total, settings);
    const subjectItems = agg.bySubject
      .map((s) => `<li>${escapeHtml(s.subjectKm)} ចំនួន <strong>${s.count}</strong> គម្រោង</li>`)
      .join('');
    const rows = buildOutcomeRows(totals)
      .map(
        ([label, count], idx) => `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td>${label}</td>
          <td class="text-center"><strong>${count}</strong></td>
          <td></td>
        </tr>`
      )
      .join('');

    bodyHtml = `
      <div class="report-narrative">
        <p>${escapeHtml(intro.before)}<strong>${intro.count}</strong>${intro.after}</p>
        ${subjectItems ? `
        <p>ការងារគម្រោងបែងចែកតាមមុខវិជ្ជាចំនួន <strong>${agg.bySubject.length}</strong> ដូចខាងក្រោម៖</p>
        <ul class="report-narrative-list">${subjectItems}</ul>` : ''}
        <p>លទ្ធផលនៃការវាយតម្លៃត្រូវបានសង្ខេបក្នុងតារាងខាងក្រោម៖</p>
      </div>

      <table class="official-table">
        <thead>
          <tr>
            <th style="width:10%;">ល.រ</th>
            <th>លទ្ធផល</th>
            <th style="width:18%;">ចំនួន</th>
            <th style="width:28%;">ផ្សេងៗ</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
          <tr class="grand-total-row">
            <td colspan="2" class="text-right"><strong>សរុប</strong></td>
            <td class="text-center"><strong>${totals.total}</strong></td>
            <td></td>
          </tr>
        </tbody>
      </table>
    `;
  } else if (templateId === 'report9') {
    title = REPORT_TITLES.report9;
    let rowNum = 1;
    const renderRow = (p, projectType) => `
              <tr>
                <td class="text-center">${rowNum++}</td>
                <td class="text-center"><strong>${escapeHtml(p.code)}</strong></td>
                <td>${escapeHtml(p.subjectKm)}</td>
                <td>${escapeHtml(p.mentorNameKm || p.mentorNameEn)}</td>
                <td>${escapeHtml(p.topicKm || p.topicEn || '-')}</td>
                <td>${escapeHtml(projectType)}</td>
                <td class="text-center"><strong>${p.finalScore !== null ? p.finalScore : '-'}</strong></td>
                <td class="text-center"><strong>${escapeHtml(resultLabel(p))}</strong></td>
              </tr>`;
    const groupBodies = buildProjectTypeGroups(agg.projects)
      .map((g) => {
        return `
        <tbody>
          <tr class="type-group-row">
            <td colspan="8">ប្រភេទប្រធានបទ៖ ${escapeHtml(g.projectType)} (${g.projects.length} គម្រោង)</td>
          </tr>${g.projects.map((p) => renderRow(p, g.projectType)).join('')}
        </tbody>`;
      })
      .join('');

    bodyHtml = `
      <table class="official-table official-table-dense report9-table">
        <colgroup>
          <col style="width:4.5%;" />
          <col style="width:10%;" />
          <col style="width:10.5%;" />
          <col style="width:12.5%;" />
          <col />
          <col style="width:15.5%;" />
          <col style="width:8%;" />
          <col style="width:8.5%;" />
        </colgroup>
        <thead>
          <tr>
            <th>ល.រ</th>
            <th>លេខកូដ</th>
            <th>មុខវិជ្ជា</th>
            <th>ឈ្មោះគ្រូដឹកនាំ</th>
            <th>ប្រធានបទ</th>
            <th>ប្រភេទ</th>
            <th>ពិន្ទុវាយតម្លៃ</th>
            <th>លទ្ធផល</th>
          </tr>
        </thead>
        ${groupBodies || '<tbody><tr><td colspan="8" class="text-center">មិនមានទិន្នន័យ</td></tr></tbody>'}
      </table>
    `;
  } else {
    title = REPORT_TITLES.report4;
    let rowNum = 1;
    const groupBodies = buildTypeRankedResultGroups(fullAgg.projects)
      .map((g) => (statusFilter === 'all' ? g : { ...g, projects: filterByStatus(g.projects, statusFilter) }))
      .filter((g) => statusFilter === 'all' || g.projects.length)
      .map(
        (g) => `
        <tbody>
          <tr class="type-group-row">
            <td colspan="14">ប្រភេទប្រធានបទ៖ ${escapeHtml(g.projectType)} (${g.projects.length} គម្រោង)</td>
          </tr>
          ${g.projects
            .map(
              (p) => `
        <tr>
          <td class="text-center">${rowNum++}</td>
          <td class="text-center"><strong>${escapeHtml(p.code)}</strong></td>
          <td>${escapeHtml(p.subjectKm)}</td>
          <td>${escapeHtml(p.mentorNameKm || p.mentorNameEn)}</td>
          <td>${escapeHtml(p.topicKm || p.topicEn || '-')}</td>
          <td>${escapeHtml(p.projectType || '-')}</td>
          <td class="text-center">${p.students?.length || 0}</td>
          <td class="text-center">${p.score1 !== null ? p.score1 : '-'}</td>
          <td class="text-center">${p.score2 !== null ? p.score2 : '-'}</td>
          <td class="text-center">${p.penalty ? `-${p.penalty}` : '0'}</td>
          <td class="text-center"><strong>${p.finalScore !== null ? p.finalScore : '-'}</strong></td>
          <td class="text-center"><strong>${escapeHtml(resultLabel(p))}</strong></td>
          <td class="text-center"><strong>${p.rank !== null ? p.rank : '-'}</strong></td>
          <td class="text-center">${committeeLabel(p, true)}</td>
        </tr>`
            )
            .join('')}
        </tbody>`
      )
      .join('');

    const typeBreakdownHtml = agg.byProjectType
      .map((t) => `<span class="report-type-pill">${escapeHtml(t.projectType)}: <strong>${t.count}</strong></span>`)
      .join('');

    bodyHtml = `
      <table class="official-table official-table-dense">
        <thead>
          <tr>
            <th style="width:4%;">ល.រ</th>
            <th style="width:8%;">លេខកូដ</th>
            <th style="width:9%;">មុខវិជ្ជា</th>
            <th style="width:10%;">គ្រូដឹកនាំ</th>
            <th>ប្រធានបទ</th>
            <th style="width:8%;">ប្រភេទ</th>
            <th style="width:5%;">សិស្ស</th>
            <th style="width:6%;">ពិន្ទុទី១</th>
            <th style="width:6%;">ពិន្ទុទី២</th>
            <th style="width:6%;">ដកពិន្ទុ</th>
            <th style="width:6%;">ពិន្ទុសរុប</th>
            <th style="width:6%;">លទ្ធផល</th>
            <th style="width:7%;">ចំណាត់ថ្នាក់</th>
            <th style="width:5%;">គ.ក</th>
          </tr>
        </thead>
        ${groupBodies || '<tbody><tr><td colspan="14" class="text-center">មិនមានទិន្នន័យ</td></tr></tbody>'}
      </table>
      <div class="small text-muted" style="margin-top:4px;">គ.ក = គណៈកម្មការ៖ រួម = វាយតម្លៃរួម, ស្វ័យ = ស្វ័យវាយតម្លៃ (ចំណាត់ថ្នាក់ដាច់ដោយឡែកពីគ្នាតាមគណៈកម្មការ)</div>

      <div class="report-summary-box">
        <div class="report-summary-metrics">
          <span>ក្លឹបសរុប៖ <strong>${agg.summary.totalClubs}</strong></span>
          <span>បានវាយតម្លៃ៖ <strong>${agg.summary.scoredCount}</strong></span>
          <span>ជាប់ (≥50)៖ <strong class="text-success">${agg.summary.passedCount}</strong></span>
          <span>ធ្លាក់៖ <strong class="text-danger">${agg.summary.failedCount}</strong></span>
          <span>អត្រាជាប់៖ <strong>${agg.summary.passRate}%</strong></span>
        </div>
        <div class="report-type-breakdown">
          <strong>បែងចែកតាមប្រភេទគម្រោង៖</strong> ${typeBreakdownHtml || '-'}
        </div>
      </div>
    `;
  }

  const filterTitle = statusFilter === 'all' ? '' : ` – ${STATUS_FILTERS[statusFilter].label}`;
  const emptyNotice = statusFilter !== 'all' && !agg.projects.length
    ? '<div class="text-center" style="padding:12px 0;"><strong>មិនមានគម្រោងក្នុងប្រភេទស្ថានភាពនេះទេ</strong></div>'
    : '';

  return `
    <div class="official-paper paper-${orientation}${['report2', 'report9'].includes(templateId) ? ` ${templateId}-paper` : ''}">
      ${renderOfficialHeader(title + filterTitle, settings)}
      ${emptyNotice}
      ${bodyHtml}
      ${renderOfficialFooter(settings)}
    </div>
  `;
}

// ==================== MULTI-SHEET EXCEL EXPORT (.xlsx) ====================
const mergeRow = (r, width) => ({ s: { r, c: 0 }, e: { r, c: width - 1 } });
const typeGroupLabel = (g) => `ប្រភេទប្រធានបទ៖ ${g.projectType} (${g.projects.length} គម្រោង)`;
const percentCell = (percent) => ({ t: 'n', v: percent / 100, z: '0%' });

/** Append one report sheet: title and selection rows, then the body. Full-width rows are merged. */
function appendReportSheet(wb, { name, title, settings, widths, body }) {
  const type = matchModuleFromType(settings.projectType);
  const rows = [
    [title],
    [[
      CAMPUS_SCHOOL_NAMES[settings.campus] || CAMPUS_SCHOOL_NAMES.BT,
      settings.round || 'ជុំទី១',
      `ឆ្នាំសិក្សា ${settings.academicYear || '២០២៦-២០២៧'}`,
      `ប្រភេទគម្រោង៖ ${type || 'ទាំងអស់'}`,
    ].join(' • ')],
    [],
    ...body,
  ];
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((wch) => ({ wch }));
  ws['!merges'] = rows.flatMap((row, r) => (row.length === 1 ? [mergeRow(r, widths.length)] : []));
  window.XLSX.utils.book_append_sheet(wb, ws, name);
}

/** Totals row whose label spans the leading columns. */
function appendTotalRow(body, labelSpan, values) {
  return [...body, ['សរុប', ...Array(labelSpan - 1).fill(''), ...values]];
}

/** Sheets for Reports 5–9, built from the same aggregates as the printed reports. */
function appendResultReportSheets(wb, agg, settings) {
  const totals = agg.resultTotals;
  const mentorCounts = (t) => [t.total, t.evaluated, t.rejected, t.passed, t.failed, percentCell(t.passPercent)];
  const subjectCounts = (t) => [t.total, t.passed, t.failed, percentCell(t.passPercent)];

  appendReportSheet(wb, {
    name: '៥. លទ្ធផលតាមគ្រូដឹកនាំ',
    title: REPORT_TITLES.report5,
    settings,
    widths: [6, 22, 20, 12, 14, 18, 8, 8, 12],
    body: appendTotalRow([
      ['ល.រ', 'ឈ្មោះគ្រូដឹកនាំ', 'មុខវិជ្ជា', 'ចំនួនសរុប', 'វាយតម្លៃបាន', 'មិនវាយតម្លៃបាន', 'ជាប់', 'ធ្លាក់', 'ភាគរយជាប់'],
      ...agg.mentorEvaluationRows.map((m, i) => [i + 1, m.mentorName, m.subjectKm, ...mentorCounts(m)]),
    ], 3, mentorCounts(totals)),
  });

  appendReportSheet(wb, {
    name: '៦. បញ្ជីពិនិត្យ វាយតម្លៃ',
    title: REPORT_TITLES.report6,
    settings,
    widths: [6, 14, 18, 20, 6, 40, 22],
    body: [
      ['ល.រ', 'លេខកូដសម្គាល់', 'មុខវិជ្ជា', 'ឈ្មោះគ្រូដឹកនាំ', 'ភេទ', 'ប្រធានបទ', 'ការងារគម្រោង'],
      ...sortByCode(agg.projects).map((p, i) => [
        i + 1, p.code, p.subjectKm, p.mentorNameKm || p.mentorNameEn, p.mentorGender || '-',
        p.topicKm || p.topicEn || '-', formatEvalStatus(p) || EVAL_PENDING,
      ]),
    ],
  });

  appendReportSheet(wb, {
    name: '៧. លទ្ធផលតាមមុខវិជ្ជា',
    title: REPORT_TITLES.report7,
    settings,
    widths: [26, 34, 12, 8, 8, 12],
    body: [
      ...appendTotalRow([
        ['ល.រ', 'ប្រភេទការងារគម្រោង(មុខវិជ្ជា)', 'ចំនួនសរុប', 'ជាប់', 'ធ្លាក់', 'ភាគរយជាប់'],
        ...agg.subjectResultRows.map((s, i) => [i + 1, s.subjectKm, ...subjectCounts(s)]),
      ], 2, subjectCounts(totals)),
      [],
      ['ជាប់', totals.passed],
      ['ធ្លាក់ មិនវាយតម្លៃ', totals.rejected],
      ['ធ្លាក់ វាយតម្លៃបាន', totals.failedEvaluated],
      ...(totals.undecided ? [['មិនទាន់មានលទ្ធផល', totals.undecided]] : []),
    ],
  });

  const intro = buildReport8Intro(totals.total, settings);
  appendReportSheet(wb, {
    name: '៨. របាយការណ៍វាយតម្លៃ',
    title: REPORT_TITLES.report8,
    settings,
    widths: [8, 34, 12, 28],
    body: [
      [`${intro.before}${intro.count}${intro.after}`],
      ...(agg.bySubject.length ? [
        [`ការងារគម្រោងបែងចែកតាមមុខវិជ្ជាចំនួន ${agg.bySubject.length} ដូចខាងក្រោម៖`],
        ...agg.bySubject.map((s) => [`• ${s.subjectKm} ចំនួន ${s.count} គម្រោង`]),
      ] : []),
      ['លទ្ធផលនៃការវាយតម្លៃត្រូវបានសង្ខេបក្នុងតារាងខាងក្រោម៖'],
      [],
      ...appendTotalRow([
        ['ល.រ', 'លទ្ធផល', 'ចំនួន', 'ផ្សេងៗ'],
        ...buildOutcomeRows(totals).map(([label, count], i) => [i + 1, label, count, '']),
      ], 2, [totals.total, '']),
    ],
  });

  let rowNum = 1;
  appendReportSheet(wb, {
    name: '៩. លទ្ធផលតាមប្រភេទប្រធានបទ',
    title: REPORT_TITLES.report9,
    settings,
    widths: [6, 14, 18, 20, 40, 24, 14, 14],
    body: [
      ['ល.រ', 'លេខកូដ', 'មុខវិជ្ជា', 'ឈ្មោះគ្រូដឹកនាំ', 'ប្រធានបទ', 'ប្រភេទ', 'ពិន្ទុវាយតម្លៃ', 'លទ្ធផល'],
      ...buildProjectTypeGroups(agg.projects).flatMap((g) => [
        [typeGroupLabel(g)],
        ...g.projects.map((p) => [
          rowNum++, p.code, p.subjectKm, p.mentorNameKm || p.mentorNameEn,
          p.topicKm || p.topicEn || '-', g.projectType, p.finalScore ?? '-', resultLabel(p),
        ]),
      ]),
    ],
  });
}

/** Report 4 sheet: grouped by project type, 4-tier order, ranks independent per type (and committee). */
function appendResultsSheet(wb, projects, name, observers = null) {
  const header = [
    'ល.រ', 'លេខកូដ', 'សាខា', 'ជុំ', 'គណៈកម្មការ', 'មុខវិជ្ជា (KM)', 'Subject (EN)',
    'គ្រូដឹកនាំ (KM)', 'Mentor (EN)', 'ប្រធានបទ (KM)', 'Topic (EN)',
    'ប្រភេទគម្រោង', 'សិស្សចូលរួម', 'ចំនួនសិស្ស', 'ការងារគម្រោង',
    'គ.ក ទី១', 'ពិន្ទុទី១', 'គ.ក ទី២', 'ពិន្ទុទី២',
    'មធ្យមភាគ', 'ដកពិន្ទុ', 'ពិន្ទុសរុប', 'លទ្ធផល', 'ចំណាត់ថ្នាក់', 'Link របាយការណ៍',
  ];
  const rows = [header];
  const merges = [];
  let idx = 1;
  for (const g of buildTypeRankedResultGroups(projects)) {
    merges.push(mergeRow(rows.length, header.length));
    rows.push([typeGroupLabel(g)]);
    for (const p of g.projects) {
      rows.push([
        idx++, p.code, p.campus, p.round, committeeLabel(p), p.subjectKm, p.subjectEn,
        p.mentorNameKm, p.mentorNameEn, p.topicKm, p.topicEn,
        p.projectType,
        (p.students || []).map((s) => `${s.nameKm || s.nameEn} (${s.className || '-'})`).join('; '),
        p.students?.length || 0,
        formatEvalStatus(p),
        p.evaluator1Name || '', p.score1 ?? '',
        p.evaluator2Name || '', p.score2 ?? '',
        p.rawAverage ?? '', p.penalty || 0, p.finalScore ?? '',
        p.result || '', p.rank ?? '', p.reportLink || '',
      ]);
    }
  }
  if (observers?.length) {
    rows.push([]);
    rows.push(['អ្នកសង្កេតការណ៍ (មិនដាក់ពិន្ទុ)']);
    for (const o of observers) rows.push(['', o.role, o.name]);
  }
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 5 }, { wch: 12 }, { wch: 7 }, { wch: 8 }, { wch: 14 }, { wch: 18 }, { wch: 18 },
    { wch: 18 }, { wch: 16 }, { wch: 32 }, { wch: 28 },
    { wch: 16 }, { wch: 32 }, { wch: 9 }, { wch: 18 },
    { wch: 16 }, { wch: 9 }, { wch: 16 }, { wch: 9 },
    { wch: 10 }, { wch: 9 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 28 },
  ];
  window.XLSX.utils.book_append_sheet(wb, ws, name);
}

/**
 * Build the 9-sheet workbook object (pure helper so it can be unit-tested in Node & downloaded in browser).
 */
export function buildMultiSheetWorkbook(allProjects, users, supportAssignments, settings) {
  if (!window.XLSX) {
    throw new Error('មិនអាចផ្ទុកបណ្ណាល័យ SheetJS (XLSX) បានទេ។');
  }

  // Sheets 1-9 combine General + Self-Evaluation (a គណៈកម្មការ column tells them apart), whatever the preview toggle shows
  settings = { ...settings, committee: 'all' };
  const agg = computeReportAggregates(allProjects, users, supportAssignments, settings);
  const wb = window.XLSX.utils.book_new();
  const projectType = matchModuleFromType(settings.projectType);

  // Sheet 1: បញ្ជីចុះឈ្មោះ និងលទ្ធផល (Report 4: grouped by project type, ranked within each type)
  appendResultsSheet(wb, agg.projects, 'បញ្ជីចុះឈ្មោះ និងលទ្ធផល');

  // Sheet 2: គណៈកម្មការវាយតម្លៃ
  const s2Rows = [
    ['ល.រ', 'លេខកូដសម្គាល់', 'មុខវិជ្ជា', 'ឈ្មោះគ្រូដឹកនាំ', 'ប្រធានបទ', 'ការងារគម្រោង', 'គណៈកម្មការវាយតម្លៃទី១', 'គណៈកម្មការវាយតម្លៃទី២', 'គណៈកម្មការ'],
    ...agg.eligibleProjects.map((p, idx) => [
      idx + 1, p.code, p.subjectKm, p.mentorNameKm, p.topicKm || p.topicEn,
      formatEvalStatus(p), p.evaluator1Name || '', p.evaluator2Name || '', committeeLabel(p),
    ]),
    [],
    ['សេចក្តីសង្ខេបបន្ទុកការងារគណៈកម្មការវាយតម្លៃ'],
    ['ល.រ', 'ឈ្មោះគណៈកម្មការ', 'មុខវិជ្ជា', 'គ.ក ទី១', 'គ.ក ទី២', 'ចំនួនក្លឹបសរុប'],
    ...agg.workload.map((w, idx) => [
      idx + 1, w.nameKm, w.subjectKm, w.eval1Count, w.eval2Count, w.totalClubs,
    ]),
  ];
  const ws2 = window.XLSX.utils.aoa_to_sheet(s2Rows);
  ws2['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 34 }, { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 16 }];
  window.XLSX.utils.book_append_sheet(wb, ws2, 'គណៈកម្មការវាយតម្លៃ');

  // Sheet 3: គណៈកម្មការជួយគាំទ្រ
  let s3Idx = 1;
  const s3Rows = [
    ['ល.រ', 'ឈ្មោះគ្រូដឹកនាំ', 'មុខវិជ្ជា', 'ចំនួន', 'សរុប', 'គណៈកម្មការជួយគាំទ្រ'],
  ];
  for (const g of agg.supportGroups) {
    g.mentors.forEach((m, i) => {
      s3Rows.push([
        s3Idx++, m.mentorNameKm, m.subjectKm, m.clubCount,
        i === 0 ? g.totalClubs : '',
        i === 0 ? g.supportCommitteeName : '',
      ]);
    });
  }
  s3Rows.push(['', '', 'សរុបរួម', agg.supportGrandTotal, agg.supportGrandTotal, '']);
  const ws3 = window.XLSX.utils.aoa_to_sheet(s3Rows);
  ws3['!cols'] = [{ wch: 6 }, { wch: 22 }, { wch: 20 }, { wch: 10 }, { wch: 10 }, { wch: 24 }];
  window.XLSX.utils.book_append_sheet(wb, ws3, 'គណៈកម្មការជួយគាំទ្រ');

  // Sheet 4: ស្ថិតិសរុប
  const s4Rows = [
    ['ស្ថិតិសរុបការងារគម្រោង — NGS Project Hub'],
    ['សាខា', settings.campus, 'ជុំ', settings.round, 'ឆ្នាំសិក្សា', settings.academicYear, 'ប្រភេទគម្រោង', projectType || 'ទាំងអស់'],
    ['ក្លឹបសរុប', agg.summary.totalClubs, 'ជាប់', agg.summary.passedCount, 'ធ្លាក់', agg.summary.failedCount, 'អត្រាជាប់ (%)', agg.summary.passRate],
    [],
    ['១. ស្ថិតិតាមមុខវិជ្ជា'],
    ['ល.រ', 'មុខវិជ្ជា', 'ចំនួនក្លឹប'],
    ...agg.bySubject.map((s, i) => [i + 1, s.subjectKm, s.count]),
    ['', 'សរុប', agg.summary.totalClubs],
    [],
    ['២. ស្ថិតិតាមប្រភេទគម្រោង'],
    ['ល.រ', 'ប្រភេទគម្រោង', 'ចំនួនក្លឹប'],
    ...agg.byProjectType.map((t, i) => [i + 1, t.projectType, t.count]),
    ['', 'សរុប', agg.summary.totalClubs],
    [],
    ['៣. ស្ថិតិតាមគ្រូដឹកនាំ'],
    ['ល.រ', 'ឈ្មោះគ្រូដឹកនាំ', 'មុខវិជ្ជា', 'ចំនួនក្លឹប'],
    ...agg.mentorRows.map((m, i) => [i + 1, m.mentorNameKm, m.subjectKm, m.clubCount]),
    ['', '', 'សរុប', agg.supportGrandTotal],
  ];
  const ws4 = window.XLSX.utils.aoa_to_sheet(s4Rows);
  ws4['!cols'] = [{ wch: 8 }, { wch: 26 }, { wch: 20 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 12 }];
  window.XLSX.utils.book_append_sheet(wb, ws4, 'ស្ថិតិសរុប');

  appendResultReportSheets(wb, agg, settings);

  // Self-Evaluation projects also keep their own breakdown sheet (same filters, independent ranks)
  const selfProjects = getFilteredReportProjects(allProjects, { ...settings, committee: 'self' });
  if (selfProjects.length) {
    const observers = Array.isArray(settings.selfObservers) ? settings.selfObservers : DEFAULT_SELF_EVAL_OBSERVERS;
    appendResultsSheet(wb, selfProjects, 'ស្វ័យវាយតម្លៃ', observers);
  }

  const safeCampus = settings.campus || 'ALL';
  const safeRound = (settings.round || 'ជុំទី១').replace(/\s+/g, '');
  const typeSuffix = projectType ? `_${projectType}` : '';
  const filename = `NGS_Project_Hub_${safeCampus}_${safeRound}${typeSuffix}.xlsx`;

  return { workbook: wb, filename };
}

export function exportFullExcelWorkbook(allProjects, users, supportAssignments, settings) {
  const { workbook, filename } = buildMultiSheetWorkbook(allProjects, users, supportAssignments, settings);
  window.XLSX.writeFile(workbook, filename);
  return filename;
}

// ==================== PHASE 2: MONTHLY MENTOR REPORT AUTO-FILL & A4 PDF ====================
const KHMER_MONTHS = [
  'មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា',
  'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ',
];

function toKhmerDigitsStr(val) {
  const map = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  return String(val ?? '').replace(/\d/g, (d) => map[Number(d)]);
}

export function getSchoolNameByCampus(campus) {
  return CAMPUS_SCHOOL_NAMES[campus] || CAMPUS_SCHOOL_NAMES.BT;
}

export function formatKhmerMonthLabel(monthYm = '') {
  const match = String(monthYm).match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthYm || 'ប្រចាំខែ';
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = KHMER_MONTHS[monthIdx] || match[2];
  return `ខែ${monthName} ឆ្នាំ${toKhmerDigitsStr(year)}`;
}

export function createDefaultMentorReport(project, monthYm = '') {
  const now = new Date();
  const defaultYm =
    monthYm || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    id: project ? `mr_${project.id}_${defaultYm}` : '',
    projectId: project?.id || '',
    campus: project?.campus || 'BT',
    month: defaultYm,
    academicYear: DEFAULT_REPORT_SETTINGS.academicYear,
    weeks: [1, 2, 3, 4].map((n) => ({
      weekNo: n,
      dateRange: '',
      progress: '',
      activities: '',
      photos: [],
    })),
    notes: '',
    updatedAt: '',
  };
}

/**
 * Render an official A4 Portrait Khmer Monthly Mentor Report HTML
 * with campus-aware school header (BT -> វិទ្យាល័យបឹងត្របែក, YK -> វិទ្យាល័យព្រះយុគន្ធរ),
 * auto-filled project & student roster, and 4-week progress table.
 */
export function renderMonthlyMentorReportHtml(project, reportData, reportSettings = DEFAULT_REPORT_SETTINGS) {
  if (!project) {
    return `<div class="official-paper paper-portrait"><p class="text-center" style="padding:40px;">សូមជ្រើសរើសគម្រោងដើម្បីបង្ហាញរបាយការណ៍គ្រូដឹកនាំប្រចាំខែ។</p></div>`;
  }

  const campus = project.campus || reportData?.campus || 'BT';
  const schoolName = getSchoolNameByCampus(campus);
  const academicYear = reportData?.academicYear || reportSettings?.academicYear || DEFAULT_REPORT_SETTINGS.academicYear;
  const monthLabel = formatKhmerMonthLabel(reportData?.month || '');
  const todayKh = formatKhmerDate(reportSettings?.printDate || new Date().toISOString().slice(0, 10));
  const lunarDate = reportSettings?.lunarDate || todayKh.lunarDate;
  const solarDate = reportSettings?.solarDate || todayKh.solarDate;

  const leftLogoHtml = reportSettings?.showLeftLogo !== false
    ? `<img src="BT_Logo.jpeg" alt="School Logo" class="report-header-logo" onerror="this.style.display='none'" />`
    : '';
  const rightLogoHtml = reportSettings?.showRightLogo !== false
    ? `<img src="NGS_Logo.jpeg" alt="NGS Logo" class="report-header-logo" onerror="this.style.display='none'" />`
    : '';

  const weeks = Array.isArray(reportData?.weeks) && reportData.weeks.length === 4
    ? reportData.weeks
    : createDefaultMentorReport(project, reportData?.month).weeks;

  const studentRows = (project.students || [])
    .map(
      (s, i) => `
      <tr>
        <td class="text-center">${toKhmerDigitsStr(i + 1)}</td>
        <td>${escapeHtml(s.nameKm || '-')}</td>
        <td>${escapeHtml(s.nameEn || '-')}</td>
        <td class="text-center">${escapeHtml(s.gender || '-')}</td>
        <td class="text-center">${escapeHtml(s.className || '-')}</td>
      </tr>`
    )
    .join('');

  const safePhotoUrl = (u) =>
    typeof u === 'string' && /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/\S+)$/.test(u);
  const photosHtml = (w) => {
    const list = (Array.isArray(w.photos) ? w.photos : []).filter(safePhotoUrl).slice(0, 3);
    return list.length
      ? `<div class="mr-report-photos">${list.map((u) => `<img src="${escapeHtml(u)}" alt="" referrerpolicy="no-referrer" />`).join('')}</div>`
      : '';
  };

  const weekRows = weeks
    .map(
      (w, idx) => `
      <tr>
        <td class="text-center"><strong>សប្តាហ៍ទី${toKhmerDigitsStr(w.weekNo || idx + 1)}</strong></td>
        <td class="text-center">${escapeHtml(w.dateRange || '-')}</td>
        <td style="white-space:pre-line;">${escapeHtml(w.progress || '')}</td>
        <td><div style="white-space:pre-line;">${escapeHtml(w.activities || '')}</div>${photosHtml(w)}</td>
      </tr>`
    )
    .join('');

  const notesBlock = reportData?.notes
    ? `<div class="report-summary-box" style="margin-top:10px;">
         <strong>បញ្ហាប្រឈម និងផែនការបន្ទាប់៖</strong>
         <div style="white-space:pre-line;margin-top:4px;">${escapeHtml(reportData.notes)}</div>
       </div>`
    : '';

  return `
    <div class="official-paper paper-portrait">
      <div class="official-doc-header">
        <div class="official-kingdom">
          <div class="official-moul kingdom-title">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div class="official-moul motto-title">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          <div class="motto-ornament">❖ ❖ ❖</div>
        </div>

        <div class="official-org-row">
          <div class="official-org-left">
            ${leftLogoHtml}
            <div class="official-org-text">
              <div>មន្ទីរអប់រំ យុវជន និងកីឡា</div>
              <div><strong>${escapeHtml(schoolName)}</strong></div>
              <div>សាលារៀនជំនាន់ថ្មី (NGS)</div>
            </div>
          </div>
          <div class="official-org-right">
            ${rightLogoHtml}
          </div>
        </div>

        <div class="official-report-title-block">
          <div class="official-moul report-main-title">របាយការណ៍វឌ្ឍនភាពការងារគម្រោងប្រចាំខែ</div>
          <div class="report-sub-meta">
            ${escapeHtml(monthLabel)} • ${escapeHtml(project.round || 'ជុំទី១')} • ឆ្នាំសិក្សា ${escapeHtml(academicYear)}
          </div>
        </div>
      </div>

      <table class="official-table" style="margin-bottom:10px;">
        <tbody>
          <tr>
            <th style="width:18%;text-align:left;">លេខកូដគម្រោង</th>
            <td style="width:32%;"><strong>${escapeHtml(project.code || '-')}</strong></td>
            <th style="width:18%;text-align:left;">មុខវិជ្ជា</th>
            <td style="width:32%;">${escapeHtml(project.subjectKm || '-')}</td>
          </tr>
          <tr>
            <th style="text-align:left;">គ្រូដឹកនាំគម្រោង</th>
            <td><strong>${escapeHtml(project.mentorNameKm || project.mentorNameEn || '-')}</strong></td>
            <th style="text-align:left;">ម៉ូឌុល / ប្រភេទ</th>
            <td>${escapeHtml(project.projectType || project.module || '-')}</td>
          </tr>
          <tr>
            <th style="text-align:left;">ប្រធានបទគម្រោង</th>
            <td colspan="3">
              <strong>${escapeHtml(project.topicKm || '-')}</strong>
              ${project.topicEn ? `<div style="font-size:11.5px;color:#334155;">${escapeHtml(project.topicEn)}</div>` : ''}
            </td>
          </tr>
        </tbody>
      </table>

      <div class="official-subtable-title" style="margin-top:8px;">១. បញ្ជីឈ្មោះសិស្សចូលរួម (${toKhmerDigitsStr(project.students?.length || 0)} នាក់)</div>
      <table class="official-table" style="margin-bottom:12px;">
        <thead>
          <tr>
            <th style="width:8%;">ល.រ</th>
            <th style="width:32%;">ឈ្មោះសិស្ស (ខ្មែរ)</th>
            <th style="width:32%;">ឈ្មោះជាអក្សរឡាតាំង (EN)</th>
            <th style="width:12%;">ភេទ</th>
            <th style="width:16%;">ថ្នាក់</th>
          </tr>
        </thead>
        <tbody>
          ${studentRows || '<tr><td colspan="5" class="text-center">មិនទាន់មានឈ្មោះសិស្ស</td></tr>'}
        </tbody>
      </table>

      <div class="official-subtable-title">២. តារាងវឌ្ឍនភាពការងារប្រចាំសប្តាហ៍ (${escapeHtml(monthLabel)})</div>
      <table class="official-table">
        <thead>
          <tr>
            <th style="width:14%;">សប្តាហ៍</th>
            <th style="width:18%;">កាលបរិច្ឆេទ</th>
            <th style="width:38%;">វឌ្ឍនភាពការងារគម្រោង</th>
            <th style="width:30%;">សកម្មភាព/រូបភាព</th>
          </tr>
        </thead>
        <tbody>
          ${weekRows}
        </tbody>
      </table>

      ${notesBlock}

      <div class="official-doc-footer">
        <div class="sig-col sig-left">
          <div class="sig-line">បានឃើញ និងឯកភាព</div>
          <div class="sig-role"><strong>ជ.គណៈគ្រប់គ្រងសាលារៀនជំនាន់ថ្មី</strong></div>
          <div class="sig-space"></div>
        </div>
        <div class="sig-col sig-right">
          <div class="sig-date">${escapeHtml(lunarDate)}</div>
          <div class="sig-date">${escapeHtml(solarDate)}</div>
          <div class="sig-role"><strong>គ្រូដឹកនាំគម្រោង</strong></div>
          <div class="sig-space"></div>
          <div class="sig-name">${escapeHtml(project.mentorNameKm || project.mentorNameEn || '')}</div>
        </div>
      </div>
    </div>
  `;
}
