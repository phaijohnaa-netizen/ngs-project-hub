/**
 * NGS Project Hub — Official School Data Constants
 * Campuses, 16 Subjects (KM -> EN -> 2-letter Code), 15 Project Types, Roles,
 * Rounds & Evaluation Statuses (Step 2)
 */

export const CAMPUSES = [
  { code: 'BT', nameKm: 'បាក់ទូក (BT)', nameEn: 'Bak Touk' },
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
  'សិល្បៈ',
  'ក្លឹបព័ត៌មាន',
  'ក្លឹបនិទានរឿង',
  'ដុតនំ',
  'ផ្សេងៗ',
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

export const PROJECT_MODULES = [
  { key: 'ផលិតផល', labelKm: 'ផលិតផល', labelEn: 'Product', badgeClass: 'badge-primary' },
  { key: 'ស្រាវជ្រាវ', labelKm: 'ស្រាវជ្រាវ', labelEn: 'Research', badgeClass: 'badge-info' },
  { key: 'ពិសោធន៍', labelKm: 'ពិសោធន៍', labelEn: 'Experiment', badgeClass: 'badge-warning' },
];

export const PROJECT_MODULE_KEYS = PROJECT_MODULES.map((m) => m.key);

/**
 * Resolve one of the 3 standardized project modules (ផលិតផល / ស្រាវជ្រាវ / ពិសោធន៍).
 * Falls back to inferring from legacy projectType when module is unset.
 */
export function inferProjectModule(moduleVal, projectType = '') {
  const m = normalizeText(moduleVal);
  if (PROJECT_MODULE_KEYS.includes(m)) return m;

  const t = normalizeText(projectType);
  if (t === 'ពិសោធន៍' || t.includes('ពិសោធ')) return 'ពិសោធន៍';
  if (
    t === 'ស្រាវជ្រាវ' ||
    t.includes('ស្រាវជ្រាវ') ||
    t.includes('អ្នកនិពន្ធ') ||
    t.includes('និយាយសាធារណៈ') ||
    t.includes('តស៊ូមតិ') ||
    t.includes('អំណាន') ||
    t.includes('ក្លឹបព័ត៌មាន') ||
    t.includes('ក្លឹបនិទានរឿង')
  ) {
    return 'ស្រាវជ្រាវ';
  }
  return 'ផលិតផល';
}

export function getProjectModuleMeta(moduleKey) {
  const key = inferProjectModule(moduleKey);
  return PROJECT_MODULES.find((m) => m.key === key) || PROJECT_MODULES[0];
}

export const ROUNDS = ['ជុំទី១', 'ជុំទី២'];

export const EVAL_STATUSES = [
  'វាយតម្លៃបាន',
  'វាយតម្លៃដក២០ពិន្ទុ',
  'រង់ចាំពិនិត្យ',
  'មិនអាចវាយតម្លៃបាន',
];

export const ELIGIBLE_EVAL_STATUSES = [
  'វាយតម្លៃបាន',
  'វាយតម្លៃដក២០ពិន្ទុ',
];

export function isEligibleForEvaluation(evalStatus) {
  return ELIGIBLE_EVAL_STATUSES.includes(evalStatus);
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

  return (
    SUBJECTS.find(
      (s) => s.en.toLowerCase() === norm || s.code.toLowerCase() === norm
    ) || null
  );
}

export function getSubjectEn(kmName) {
  const found = getSubjectByKm(kmName);
  return found ? found.en : '';
}

export function getSubjectCode(kmName) {
  const found = getSubjectByKm(kmName);
  return found ? found.code : 'Ot';
}
