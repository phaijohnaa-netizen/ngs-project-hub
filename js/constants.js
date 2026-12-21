/**
 * NGS Project Hub — Official School Data Constants
 * Campuses, 16 Subjects (KM -> EN -> 2-letter Code), 11 Project Types, Roles,
 * Rounds & Evaluation Statuses (Step 2)
 */

export const CAMPUSES = [
  { code: 'BT', nameKm: 'បឹងត្របែក (BT)', nameEn: 'Bak Touk' },
  { code: 'YK', nameKm: 'ព្រះយុគន្ធរ (YK)', nameEn: 'Preah Yukunthor' },
  { code: 'SW', nameKm: 'ព្រះស៊ីសុវត្ថិ (SW)', nameEn: 'Preah Sisowath' },
];

export const SUBJECTS = [
  { km: 'អក្សរសាស្រ្តខ្មែរ', en: 'Khmer literature', code: 'Kh' },
  { km: 'គណិតវិទ្យា', en: 'Mathematics', code: 'Ma' },
  { km: 'រូបវិទ្យា', en: 'Physics', code: 'Ph' },
  { km: 'គីមីវិទ្យា', en: 'Chemistry', code: 'Ch' },
  { km: 'ជីវវិទ្យា', en: 'Biology', code: 'Bi' },
  { km: 'ផែនដីវិទ្យា', en: 'Earth science', code: 'Ea' },
  { km: 'ភូមិវិទ្យា', en: 'Geography', code: 'Ge' },
  { km: 'ប្រវត្តិវិទ្យា', en: 'History of science', code: 'Hi' },
  { km: 'សីលធម៌', en: 'Morality', code: 'Mo' },
  { km: 'សេដ្ឋកិច្ច', en: 'Economy', code: 'Ec' },
  { km: 'ភាសាអង់គ្លេស', en: 'English', code: 'En' },
  { km: 'ភាសាបារាំង', en: 'French', code: 'Fr' },
  { km: 'អប់រំកាយ', en: 'Physical education', code: 'Pe' },
  { km: 'ព័ត៌មានវិទ្យា', en: 'Information technology', code: 'It' },
  { km: 'Bakery', en: 'Bakery', code: 'Ba' },
  { km: 'ផ្សេងៗ', en: 'Others', code: 'Ot' },
];

export const PROJECT_TYPES = [
  'ផលិតផល',
  'ពិសោធន៍',
  'ស្រាវជ្រាវ',
  'និយាយសាធារណៈ(ខ្មែរ)',
  'និយាយសាធារណៈ(អង់គ្លេស)',
  'តស៊ូមតិ(ខ្មែរ)',
  'តស៊ូមតិ(អង់គ្លេស)',
  'អ្នកនិពន្ធ',
  'អំណានអស្ចារ្យ(ខ្មែរ)',
  'អំណានអស្ចារ្យ(អង់គ្លេស)',
  'ដុតនំ',
];

export const ROLES = {
  system_admin: {
    key: 'system_admin',
    labelKm: 'អ្នកគ្រប់គ្រងប្រព័ន្ធ',
    labelEn: 'System Admin',
    badgeClass: 'badge-danger',
  },
  project_lead: {
    key: 'project_lead',
    labelKm: 'ប្រធានគម្រោង',
    labelEn: 'Project Lead',
    badgeClass: 'badge-primary',
  },
  vice_admin: {
    key: 'vice_admin',
    labelKm: 'អនុប្រធានគម្រោង',
    labelEn: 'Vice-Admin',
    badgeClass: 'badge-info',
  },
  mentor: {
    key: 'mentor',
    labelKm: 'គ្រូដឹកនាំ / គណៈកម្មការ',
    labelEn: 'Mentor',
    badgeClass: 'badge-success',
  },
};

export const PROJECT_TITLES = [
  'អនុប្រធានគម្រោង',
  'ប្រធានគម្រោង',
  'គ្រូដឹកនាំ / គណៈកម្មការ',
  'គណៈកម្មការវាយតម្លៃ',
  'គណៈកម្មការជួយគាំទ្រ',
];

export const SHORTLIST_STATUSES = [
  'រង់ចាំពិនិត្យ',
  'ជាប់បញ្ជីខ្លី',
  'មិនជាប់',
];

const MODULE_BADGE_CLASSES = {
  ផលិតផល: 'badge-primary',
  ពិសោធន៍: 'badge-warning',
  ស្រាវជ្រាវ: 'badge-info',
  'និយាយសាធារណៈ(ខ្មែរ)': 'badge-success',
  'និយាយសាធារណៈ(អង់គ្លេស)': 'badge-success',
  'តស៊ូមតិ(ខ្មែរ)': 'badge-danger',
  'តស៊ូមតិ(អង់គ្លេស)': 'badge-danger',
  អ្នកនិពន្ធ: 'badge-gold',
  'អំណានអស្ចារ្យ(ខ្មែរ)': 'badge-info',
  'អំណានអស្ចារ្យ(អង់គ្លេស)': 'badge-info',
  ដុតនំ: 'badge-warning',
};

// A project's module is its official project type.
export const PROJECT_MODULES = PROJECT_TYPES.map((key) => ({ key, badgeClass: MODULE_BADGE_CLASSES[key] }));

export const PROJECT_MODULE_KEYS = PROJECT_TYPES;

/**
 * Comparison key for module / project-type text. Khmer typed in Excel can look identical but differ in
 * code points, so this drops all whitespace and invisible characters, and joins a vowel ោ typed as េ + ា.
 */
function moduleMatchKey(str) {
  return String(str || '')
    .normalize('NFC')
    .replace(/[\s\p{Cf}឴឵]/gu, '')
    .replace(/េា/g, 'ោ');
}

/**
 * Official project type matching the given text (ignoring spacing / Khmer typing variants), or ''.
 */
export function matchModuleFromType(projectType) {
  const t = moduleMatchKey(projectType);
  return PROJECT_TYPES.find((k) => moduleMatchKey(k) === t) || '';
}

/**
 * Canonical spelling for an official project type; unrecognized text is kept (cleaned), never remapped.
 */
export function canonicalProjectType(projectType) {
  return matchModuleFromType(projectType) || normalizeText(projectType);
}

/**
 * Resolve a project's module directly from projectType. The stored module is used only when
 * projectType is empty. Returns '' when neither is an official type.
 */
export function inferProjectModule(moduleVal, projectType = '') {
  return matchModuleFromType(normalizeText(projectType) ? projectType : moduleVal);
}

export function getProjectModuleMeta(moduleKey) {
  const key = matchModuleFromType(moduleKey);
  return PROJECT_MODULES.find((m) => m.key === key) || { key: '', badgeClass: 'badge-muted' };
}

// ==================== OFFICIAL SCORING RUBRICS (PART A & PART B) ====================
export const BOOK_REPORT_RUBRIC = [
  { id: 'book_01', no: 1, labelKm: 'ការរចនាក្របសៀវភៅ', max: 5 },
  { id: 'book_02', no: 2, labelKm: 'មូលន័យសង្ខេប ៥ចំណុច', max: 5 },
  { id: 'book_03', no: 3, labelKm: 'មាតិកា', max: 5 },
  { id: 'book_04', no: 4, labelKm: 'សាវតាស្រាវជ្រាវ', max: 5 },
  { id: 'book_05', no: 5, labelKm: 'គោលបំណងស្រាវជ្រាវ', max: 5 },
  { id: 'book_06', no: 6, labelKm: 'សំណួរស្រាវជ្រាវ', max: 5 },
  { id: 'book_07', no: 7, labelKm: 'សារៈប្រយោជន៍', max: 5 },
  { id: 'book_08', no: 8, labelKm: 'ផែនការសកម្មភាព និងថវិកា', max: 5 },
  { id: 'book_09', no: 9, labelKm: 'សំយោគឯកសារ', max: 5 },
  { id: 'book_10', no: 10, labelKm: 'គម្រោងផែនការស្រាវជ្រាវ', max: 5 },
  { id: 'book_11', no: 11, labelKm: 'សម្ភារៈ/ឧបករណ៍', max: 5 },
  { id: 'book_12', no: 12, labelKm: 'ដំណើរការ', max: 5 },
  { id: 'book_13', no: 13, labelKm: 'លទ្ធផល', max: 5 },
  { id: 'book_14', no: 14, labelKm: 'សន្និដ្ឋាន និងអនុសាសន៍', max: 5 },
  { id: 'book_15', no: 15, labelKm: 'ឯកសារយោង APA', max: 5 },
  { id: 'book_16', no: 16, labelKm: 'អក្ខរាវិរុទ្ធ', max: 5 },
  { id: 'book_17', no: 17, labelKm: 'របៀបរៀបរយ', max: 5 },
  { id: 'book_18', no: 18, labelKm: 'ទំហំអក្សរ', max: 5 },
  { id: 'book_19', no: 19, labelKm: 'ប្រភេទអក្សរ Siemreap & Muol Light', max: 5 },
  { id: 'book_20', no: 20, labelKm: 'ផ្សារភ្ជាប់ជីវិតប្រចាំថ្ងៃ', max: 5 },
];

export const VIDEO_PRESENTATION_RUBRIC = [
  { id: 'vid_01', no: 1, labelKm: 'រយៈពេល ៣-៥ នាទី', max: 10 },
  { id: 'vid_02', no: 2, labelKm: 'ការណែនាំក្រុម/គ្រូ/ប្រធានបទ', max: 10 },
  { id: 'vid_03', no: 3, labelKm: 'បច្ចេកទេសសំឡេង/រូបភាព/សហការ', max: 10 },
  { id: 'vid_04', no: 4, labelKm: 'ភាពទាក់ទាញ និងច្នៃប្រឌិត', max: 5 },
  { id: 'vid_05', no: 5, labelKm: 'បង្ហាញបញ្ហាស្រាវជ្រាវ', max: 10 },
  { id: 'vid_06', no: 6, labelKm: 'គោលបំណង', max: 10 },
  { id: 'vid_07', no: 7, labelKm: 'សំណួរស្រាវជ្រាវ', max: 10 },
  { id: 'vid_08', no: 8, labelKm: 'សារៈប្រយោជន៍', max: 10 },
  { id: 'vid_09', no: 9, labelKm: 'ឧបករណ៍ស្រាវជ្រាវ', max: 5 },
  { id: 'vid_10', no: 10, labelKm: 'ដំណើរការស្រាវជ្រាវជាក់ស្តែង', max: 5 },
  { id: 'vid_11', no: 11, labelKm: 'បកស្រាយលទ្ធផល/ផលិតផល/ពិសោធន៍ជាក់ស្តែង', max: 10 },
  { id: 'vid_12', no: 12, labelKm: 'សេចក្តីសន្និដ្ឋាន', max: 5 },
  { id: 'vid_13', no: 13, labelKm: 'អនុសាសន៍', max: 5 },
];

export const MODULE_RUBRIC_HINTS = {
  ផលិតផល: {
    title: 'ការណែនាំសម្រាប់ម៉ូឌុល ផលិតផល (Product)',
    hint: 'ផ្តោតលើភាពច្នៃប្រឌិត គុណភាពផលិតផលសម្រេច សុវត្ថិភាព ការធ្វើតេស្តប្រើប្រាស់ជាក់ស្តែង និងការផ្សារភ្ជាប់ជីវិតប្រចាំថ្ងៃ។',
  },
  ស្រាវជ្រាវ: {
    title: 'ការណែនាំសម្រាប់ម៉ូឌុល ស្រាវជ្រាវ (Research)',
    hint: 'ផ្តោតលើសាវតា សំណួរស្រាវជ្រាវ សំយោគឯកសារ វិធីសាស្រ្តប្រមូលទិន្នន័យ ការវិភាគលទ្ធផល និងឯកសារយោងតាមទម្រង់ APA។',
  },
  ពិសោធន៍: {
    title: 'ការណែនាំសម្រាប់ម៉ូឌុល ពិសោធន៍ (Experiment)',
    hint: 'ផ្តោតលើសម្មតិកម្ម ការគ្រប់គ្រងអថេរ សម្ភារៈ/ឧបករណ៍ ដំណើរការពិសោធន៍ជាក់ស្តែង ភាពត្រឹមត្រូវនៃទិន្នន័យ និងការបកស្រាយលទ្ធផលពិសោធន៍។',
  },
};

export function getModuleRubricHint(moduleKey) {
  return MODULE_RUBRIC_HINTS[moduleKey] || {
    title: `ការណែនាំសម្រាប់ម៉ូឌុល ${moduleKey || 'មិនទាន់កំណត់'}`,
    hint: 'វាយតម្លៃតាមលក្ខណៈវិនិច្ឆ័យសៀវភៅរបាយការណ៍ (Part A) និងវីដេអូបង្ហាញស្នាដៃ (Part B)។',
  };
}

export const ROUND_SCORING_GUIDANCE = {
  ជុំទី១: 'ជុំទី១៖ វាយតម្លៃសៀវភៅរបាយការណ៍ (Part A) និង/ឬ វីដេអូបង្ហាញស្នាដៃ (Part B) ដើម្បីជ្រើសរើសក្រុមជាប់បញ្ជីខ្លី (≥ 50 ពិន្ទុ)។',
  ជុំទី២: 'ជុំទី២៖ វាយតម្លៃផ្តាច់ព្រ័ត្រលើសៀវភៅរបាយការណ៍ពេញលេញ (Part A) និងវីដេអូ/បទបង្ហាញលទ្ធផលជាក់ស្តែង (Part B) ដើម្បីកំណត់ចំណាត់ថ្នាក់។',
};

export const ROUNDS = ['ជុំទី១', 'ជុំទី២'];

export const EVAL_READY = 'វាយតម្លៃបាន';
export const EVAL_PENDING = 'រង់ចាំពិនិត្យ';
export const EVAL_REJECTED = 'មិនអាចវាយតម្លៃបាន';
/** Old records stored the -20 penalty as a status; it is now EVAL_READY + penalty 20. */
export const LEGACY_EVAL_PENALTY_20 = 'វាយតម្លៃដក២០ពិន្ទុ';
export const QUICK_PENALTY = 20;

export const EVAL_STATUSES = [EVAL_READY, EVAL_PENDING, EVAL_REJECTED];

export function isEligibleForEvaluation(evalStatus) {
  return evalStatus === EVAL_READY || evalStatus === LEGACY_EVAL_PENALTY_20;
}

/**
 * Result tier shared by sorting and ranking:
 * 0 = វាយតម្លៃបាន (no penalty), 1 = វាយតម្លៃបាន with any penalty,
 * 2 = រង់ចាំពិនិត្យ / unknown status, 3 = មិនអាចវាយតម្លៃបាន.
 */
export function getEvalTier(project) {
  if (project?.evalStatus === EVAL_READY) return (Number(project.penalty) || 0) > 0 ? 1 : 0;
  if (project?.evalStatus === EVAL_REJECTED) return 3;
  return 2;
}

/** Status text for reports, with the penalty as a note. */
export function formatEvalStatus(project) {
  const penalty = Number(project?.penalty) || 0;
  if (!penalty) return project?.evalStatus || '';
  const note = penalty === QUICK_PENALTY ? 'ដក២០ពិន្ទុ' : `ដក ${penalty} ពិន្ទុ`;
  return `${project.evalStatus} (${note})`;
}

/** Return an openable http(s) URL for a stored report link, or '' if it is not one. */
export function toSafeUrl(value) {
  let s = normalizeText(value);
  if (!s || /\s/.test(s)) return '';
  if (/^[\w-]+(\.[\w-]+)+\//.test(s)) s = `https://${s}`;
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    return new URL(s).href;
  } catch {
    return '';
  }
}

/**
 * Normalize Khmer/Latin string for reliable matching (strips zero-width spaces & collapses whitespace).
 */
export function normalizeText(str) {
  if (!str) return '';
  return String(str)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Khmer Name Normalizer:
 * - Strips zero-width spaces/joiners & honorific prefixes (លោកគ្រូ, អ្នកគ្រូ, លោក, អ្នកស្រី, កញ្ញា)
 * - Normalizes Khmer diacritic/subscript ordering so visual equivalents match identically
 *   (e.g., ស្រ៊ុន vs ស៊្រុន, សាស្ត្រ vs សាស្រ្ត, shifter + coeng ordering)
 * - Collapses spaces and lowercases for reliable mentor/student deduplication.
 */
export function normalizeKhmerName(str) {
  if (!str) return '';
  let s = String(str)
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^(លោកគ្រូ|អ្នកគ្រូ|លោកស្រី|អ្នកស្រី|លោក|កញ្ញា)\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Canonicalize Khmer shifter (\u17C9 ៉ / \u17CA ៊) + coeng (\u17D2 + consonant) order:
  // Always place coeng before shifter so ស៊្រុន (\u17CA\u17D2\u179A) === ស្រ៊ុន (\u17D2\u179A\u17CA)
  s = s.replace(/([\u17C9\u17CA])(\u17D2[\u1780-\u17A2])/g, '$2$1');

  // Canonicalize double-coeng order with ្រ (\u17D2\u179A) after other coengs (e.g. សាស្រ្ត -> សាស្ត្រ)
  s = s.replace(/(\u17D2\u179A)(\u17D2[\u1780-\u1799\u179B-\u17A2])/g, '$2$1');

  // Canonicalize ុ (\u17BB) vs shifter (\u17C9/\u17CA)
  s = s.replace(/(\u17BB)([\u17C9\u17CA])/g, '$2$1');

  return s.toLowerCase();
}

/**
 * Compact Khmer Name Key (no spaces) for fuzzy mentor matching across sheets/presets.
 */
export function normalizeKhmerNameKey(str) {
  return normalizeKhmerName(str).replace(/\s+/g, '');
}

/**
 * Find subject object by Khmer name (handles minor spelling/whitespace variants like សាស្ត្រ vs សាស្រ្ត).
 */
export function getSubjectByKm(kmName) {
  const norm = normalizeText(kmName).toLowerCase();
  if (!norm) return null;

  const exact = SUBJECTS.find((s) => normalizeText(s.km).toLowerCase() === norm);
  if (exact) return exact;

  if (norm.includes('អក្សរសាស')) return SUBJECTS[0];

  // Spelling variants: ជីវៈវិទ្យា, ព័ត៍មានវិទ្យា (marks ៈ ៌ ៍ ignored) and known aliases
  const key = subjectCompareKey(norm);
  const byKey = SUBJECTS.find((s) => subjectCompareKey(s.km) === key);
  if (byKey) return byKey;
  const aliasCode = Object.entries(SUBJECT_ALIASES).find(([a]) => subjectCompareKey(a) === key)?.[1];
  if (aliasCode) return SUBJECTS.find((s) => s.code === aliasCode) || null;

  return (
    SUBJECTS.find(
      (s) => s.en.toLowerCase() === norm || s.code.toLowerCase() === norm
    ) || null
  );
}

/** Comparison key for a subject name: no spaces/zero-width marks, no ៈ ៌ ៍ diacritics. */
function subjectCompareKey(str) {
  return normalizeText(str).toLowerCase().replace(/[\s\u17C8\u17CC\u17CD]/g, '');
}

/** Extra spellings that differ by more than a diacritic (compared via subjectCompareKey). */
const SUBJECT_ALIASES = {
  ប្រវិត្តវិទ្យា: 'Hi',
  ប្រវត្តិសាស្ត្រ: 'Hi',
  ភាសាខ្មែរ: 'Kh',
  'សីលធម៌-ពលរដ្ឋ': 'Mo',
  សីលធម៌ពលរដ្ឋ: 'Mo',
  សីលធម៍: 'Mo',
};

/** Canonical subject km for any spelling, or '' when the subject is unknown/empty. */
export function canonicalSubjectKm(kmName) {
  return getSubjectByKm(kmName)?.km || '';
}

/**
 * Subjects (by canonical subjectKm) that have their own Self-Evaluation committee and their own
 * rubric. They are detached from the General committee and the General rubric.
 */
export const SELF_EVAL_SUBJECTS = ['អក្សរសាស្រ្តខ្មែរ', 'ភាសាអង់គ្លេស', 'Bakery'];

/**
 * Project types that are Self-Evaluation by themselves (value = rubric key). Only unambiguous types:
 * ផលិតផល / ពិសោធន៍ / ស្រាវជ្រាវ and the speech / debate / reading / author types are shared with the
 * General committee, so they are never listed here.
 */
export const SELF_EVAL_PROJECT_TYPES = {
  ដុតនំ: 'bakery',
  Bakery: 'bakery',
};

const SELF_EVAL_TYPE_LOOKUP = new Map(
  Object.entries(SELF_EVAL_PROJECT_TYPES).map(([type, key]) => [moduleMatchKey(type).toLowerCase(), key])
);

/** Rubric key ('bakery', ...) when the project's projectType or module is a Self-Evaluation type, else ''. */
export function getSelfEvalTypeKey(project) {
  for (const text of [project?.projectType, project?.module]) {
    const key = SELF_EVAL_TYPE_LOOKUP.get(moduleMatchKey(text).toLowerCase());
    if (key) return key;
  }
  return '';
}

/** 'self' when the subject is a Self-Evaluation subject or the project type is a Self-Evaluation type, otherwise 'general'. */
export function getCommitteeModule(project) {
  if (SELF_EVAL_SUBJECTS.includes(canonicalSubjectKm(project?.subjectKm))) return 'self';
  return getSelfEvalTypeKey(project) ? 'self' : 'general';
}

/**
 * Related subjects (មុខវិជ្ជាដែលពាក់ព័ន្ធ) for strict evaluator assignment.
 * Built from 3 clusters (members are related to each other) plus bridge links.
 * Keys and values are canonical SUBJECTS[].km; a subject is never related to itself
 * here (own subject is Tier A).
 */
const SUBJECT_CLUSTERS = [
  // 1 STEM
  ['គណិតវិទ្យា', 'រូបវិទ្យា', 'ព័ត៌មានវិទ្យា'],
  // 2 Natural sciences
  ['ជីវវិទ្យា', 'គីមីវិទ្យា', 'ផែនដីវិទ្យា'],
  // 3 Languages, humanities & general
  [
    'អក្សរសាស្រ្តខ្មែរ', 'ភាសាអង់គ្លេស', 'ភាសាបារាំង', 'ប្រវត្តិវិទ្យា', 'សីលធម៌',
    'សេដ្ឋកិច្ច', 'ភូមិវិទ្យា', 'អប់រំកាយ', 'Bakery', 'ផ្សេងៗ',
  ],
];
const SUBJECT_BRIDGES = [['ភូមិវិទ្យា', 'ផែនដីវិទ្យា']];

export const RELATED_SUBJECTS = (() => {
  const map = Object.fromEntries(SUBJECTS.map((s) => [s.km, new Set()]));
  const link = (a, b) => {
    if (a !== b && map[a] && map[b]) {
      map[a].add(b);
      map[b].add(a);
    }
  };
  SUBJECT_CLUSTERS.forEach((group) => group.forEach((a) => group.forEach((b) => link(a, b))));
  SUBJECT_BRIDGES.forEach(([a, b]) => link(a, b));
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]]));
})();

/** 'own' | 'related' | 'unrelated' for an evaluator subject against a project subject. */
export function getSubjectRelation(projectSubjectKm, evaluatorSubjectKm) {
  const ps = canonicalSubjectKm(projectSubjectKm);
  const es = canonicalSubjectKm(evaluatorSubjectKm);
  if (!ps || !es) return 'unrelated';
  if (ps === es) return 'own';
  return (RELATED_SUBJECTS[ps] || []).includes(es) ? 'related' : 'unrelated';
}

export function getSubjectEn(kmName) {
  const found = getSubjectByKm(kmName);
  return found ? found.en : '';
}

export function getSubjectCode(kmName) {
  const found = getSubjectByKm(kmName);
  return found ? found.code : 'Ot';
}
