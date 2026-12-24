/**
 * NGS Project Hub — Official School Excel (.xlsx) Importer (Admin Only)
 *
 * Handles the official `BT-ចុះឈ្មោះ` sheet layout:
 * - Row 9 (index 8): Headers (Columns A to AF)
 * - Row 10+ (index 9+): Project data rows
 * - Previews parsed projects, unique mentors (auto-creating missing accounts), and duplicate students.
 */

import { dbAdapter, generateId, isUsingDemoMode } from './firebase-config.js';
import { canImportExcel, canManageUsers } from './auth.js';
import {
  getSubjectByKm,
  getSubjectEn,
  canonicalProjectType,
  inferProjectModule,
  normalizeKhmerNameKey,
  normalizeText,
  toSafeUrl,
} from './constants.js';
import {
  detectDuplicateStudents,
  evaluateCompleteness,
  generateProjectCode,
  getInheritedSupport,
  normalizeCampusKey,
  normalizeRoundLabel,
  normalizeStudentKey,
} from './projects.js';

/**
 * Column indices (0-based, A=0 .. AF=31) verified against the official `BT-ចុះឈ្មោះ` sheet, header row 9:
 *  A(0): No
 *  B(1): Code
 *  C(2): Subject KM          D(3): Subject EN
 *  E(4): Mentor Name KM      F(5): Mentor Name EN
 *  G(6): Mentor Gender       (NO mentor phone column exists in the sheet)
 *  H(7): Topic KM            I(8): Topic EN
 *  J(9): Project Type
 *  K-N(10-13): Student 1 (nameKm, nameEn, gender, className)
 *  O-R(14-17): Student 2     S-V(18-21): Student 3     W-Z(22-25): Student 4
 *  AA(26): Student Count
 *  AB(27): Report Link
 *  AC(28): Short List
 */
const COL = {
  NO: 0,
  CODE: 1,
  SUBJECT_KM: 2,
  SUBJECT_EN: 3,
  MENTOR_KM: 4,
  MENTOR_EN: 5,
  MENTOR_GENDER: 6,
  TOPIC_KM: 7,
  TOPIC_EN: 8,
  PROJECT_TYPE: 9,
  STUDENTS_START: 10,
  STUDENT_COUNT: 26,
  REPORT_LINK: 27,
  SHORT_LIST: 28,
};

const HEADER_ROW_INDEX = 8;
const KM = 'ខ្មែរ';
const EN = 'អង់គ្លេស';

/**
 * Required header tokens per column (whitespace/newlines removed before matching).
 * Every token must appear in the header cell, otherwise the import is rejected.
 */
const EXPECTED_HEADERS = [
  [COL.NO, ['ល.រ'], 'ល.រ'],
  [COL.CODE, ['លេខកូដ'], 'លេខកូដសម្គាល់'],
  [COL.SUBJECT_KM, ['មុខវិជ្ជា', KM], 'មុខវិជ្ជា (ខ្មែរ)'],
  [COL.SUBJECT_EN, ['មុខវិជ្ជា', EN], 'មុខវិជ្ជា (អង់គ្លេស)'],
  [COL.MENTOR_KM, ['គ្រូដឹកនាំ', KM], 'ឈ្មោះគ្រូដឹកនាំ (ខ្មែរ)'],
  [COL.MENTOR_EN, ['គ្រូដឹកនាំ', EN], 'ឈ្មោះគ្រូដឹកនាំ (អង់គ្លេស)'],
  [COL.MENTOR_GENDER, ['ភេទ'], 'ភេទ (គ្រូដឹកនាំ)'],
  [COL.TOPIC_KM, ['ប្រធានបទ', KM], 'ប្រធានបទ (ខ្មែរ)'],
  [COL.TOPIC_EN, ['ប្រធានបទ', EN], 'ប្រធានបទ (អង់គ្លេស)'],
  [COL.PROJECT_TYPE, ['ប្រភេទ'], 'ប្រភេទប្រធានបទ'],
  ...['១', '២', '៣', '៤'].flatMap((n, i) => {
    const b = COL.STUDENTS_START + i * 4;
    return [
      [b, ['សិស្សទី' + n, KM], `ឈ្មោះសិស្សទី${n} (ខ្មែរ)`],
      [b + 1, ['សិស្សទី' + n, EN], `ឈ្មោះសិស្សទី${n} (អង់គ្លេស)`],
      [b + 2, ['ភេទ'], 'ភេទ'],
      [b + 3, ['ថ្នាក់'], 'ថ្នាក់ទី'],
    ];
  }),
  [COL.STUDENT_COUNT, ['ចំនួនសិស្ស'], 'ចំនួនសិស្ស'],
  [COL.REPORT_LINK, ['link'], 'Link របាយការណ៍'],
  [COL.SHORT_LIST, ['shortlist'], 'Short List'],
];

/**
 * F1: verify the header row matches the layout this importer expects.
 * Returns a list of human-readable problems (empty array = OK).
 */
export function validateHeaderRow(headerRow) {
  const clean = (v) => String(v ?? '').replace(/[\s\u200b\u200c\u200d\ufeff]+/g, '').toLowerCase();
  const problems = [];
  for (const [idx, tokens, label] of EXPECTED_HEADERS) {
    const actual = clean(headerRow?.[idx]);
    if (!tokens.every((t) => actual.includes(clean(t)))) {
      problems.push(
        `ជួរឈរ ${columnLetter(idx)} ត្រូវតែជា "${label}" ប៉ុន្តែរកឃើញ "${normalizeText(String(headerRow?.[idx] ?? '')) || '(ទទេ)'}"`
      );
    }
  }
  return problems;
}

function columnLetter(idx) {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellStr(row, idx) {
  if (!row || idx >= row.length || row[idx] === null || row[idx] === undefined) return '';
  return normalizeText(String(row[idx]));
}

/**
 * Stable identity of an imported project: campus + code (case/space/zero-width insensitive).
 * Used to match rows against existing projects so re-importing updates instead of duplicating.
 */
function projectIdentityKey(campus, code) {
  const c = normalizeText(code).toLowerCase();
  if (!c) return '';
  return `${normalizeText(campus).toUpperCase()}__${c}`;
}

/**
 * Fallback identity for rows with NO code in Excel: campus + topic + mentor.
 */
function projectFingerprintKey(campus, topicKm, topicEn, mentorKm, mentorEn) {
  const topic = normalizeKhmerNameKey(topicKm || topicEn);
  const mentor = normalizeKhmerNameKey(mentorKm || mentorEn);
  if (!topic) return '';
  return `${normalizeText(campus).toUpperCase()}__${topic}__${mentor}`;
}

function buildExistingProjectIndexes(projects = []) {
  const byKey = new Map();
  const byFingerprint = new Map();
  for (const p of projects) {
    const k = projectIdentityKey(p.campus, p.code);
    if (k && !byKey.has(k)) byKey.set(k, p);
    const f = projectFingerprintKey(p.campus, p.topicKm, p.topicEn, p.mentorNameKm, p.mentorNameEn);
    if (f && !byFingerprint.has(f)) byFingerprint.set(f, p);
  }
  return { byKey, byFingerprint };
}

function detectCampusFromSheetName(sheetName, fallbackCampus = 'BT') {
  const upper = String(sheetName || '').toUpperCase();
  if (upper.startsWith('BT')) return 'BT';
  if (upper.startsWith('YK')) return 'YK';
  if (upper.startsWith('SW')) return 'SW';
  return fallbackCampus;
}

function slugifyEmail(nameEn, fallbackIndex) {
  const base = normalizeText(nameEn)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return `${base || `mentor${fallbackIndex}`}@ngs.edu.kh`;
}

const CANONICAL_REGISTRATION_SHEETS = ['BT-ចុះឈ្មោះ', 'YK-ចុះឈ្មោះ', 'SW-ចុះឈ្មោះ'];

/** Registration sheets of a workbook, best candidate first: exact canonical names, then other ចុះឈ្មោះ sheets (e.g. `BT- ចុះឈ្មោះ`). */
export function findRegistrationSheets(sheetNames) {
  const names = sheetNames || [];
  const exact = names.filter((n) => CANONICAL_REGISTRATION_SHEETS.includes(n));
  const trimmedCanonical = names.filter(
    (n) => !exact.includes(n) && CANONICAL_REGISTRATION_SHEETS.includes(n.trim())
  );
  const others = names.filter((n) => !exact.includes(n) && !trimmedCanonical.includes(n) && n.includes('ចុះឈ្មោះ'));
  return [...exact, ...trimmedCanonical, ...others];
}

/** Sheet names (best first) the Project Importer can offer; falls back to every sheet when none matches. */
export function listRegistrationSheets(arrayBuffer) {
  if (!window.XLSX) {
    throw new Error('មិនអាចផ្ទុកបណ្ណាល័យ SheetJS (XLSX) បានទេ។ សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត។');
  }
  const names = window.XLSX.read(arrayBuffer, { type: 'array', bookSheets: true }).SheetNames || [];
  const found = findRegistrationSheets(names);
  return found.length > 0 ? found : names;
}

/**
 * Parse an uploaded Excel File (ArrayBuffer) and return a full preview object.
 * `sheetName` (optional) forces a specific sheet; otherwise the best registration sheet is used.
 */
export async function parseOfficialExcel(arrayBuffer, selectedCampus = 'BT', sheetName = '') {
  if (!window.XLSX) {
    throw new Error('មិនអាចផ្ទុកបណ្ណាល័យ SheetJS (XLSX) បានទេ។ សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត។');
  }

  const workbook = window.XLSX.read(arrayBuffer, { type: 'array' });
  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    throw new Error('ឯកសារ Excel មិនមាន Sheet ណាមួយទេ។');
  }

  const targetSheetName =
    (sheetName && sheetNames.includes(sheetName) && sheetName) || findRegistrationSheets(sheetNames)[0] || sheetNames[0];

  const sheet = workbook.Sheets[targetSheetName];
  const matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

  if (matrix.length < 10) {
    throw new Error(`Sheet "${targetSheetName}" មិនមានទិន្នន័យចាប់ពីជួរដេកទី ១០ ទេ។`);
  }

  const headerProblems = validateHeaderRow(matrix[HEADER_ROW_INDEX]);
  if (headerProblems.length > 0) {
    throw new Error(
      `ទម្រង់ជួរក្បាលតារាង (ជួរទី ៩) មិនត្រឹមត្រូវ — ការនាំចូលត្រូវបានបញ្ឈប់ដើម្បីការពារទិន្នន័យរអិលជួរ៖\n` +
        headerProblems.slice(0, 8).join('\n') +
        (headerProblems.length > 8 ? `\n… និង ${headerProblems.length - 8} ផ្សេងទៀត` : '')
    );
  }

  const campus = selectedCampus || detectCampusFromSheetName(targetSheetName, 'BT');
  const existingProjects = await dbAdapter.getCollection('projects');
  // Fresh read, so accounts an admin has just created are recognised
  const existingUsers = await dbAdapter.getCollection('users', true);

  // matrix[0][0] is the first cell of the sheet range, which is needed to look up hyperlink cells
  const origin = window.XLSX.utils.decode_range(sheet['!ref']).s;

  const parsedRows = [];
  const mentorMap = new Map();
  const rollingProjects = [...existingProjects];
  const fileSeenStudents = new Map();
  const existingIndex = buildExistingProjectIndexes(existingProjects);
  const fileSeenCodeKeys = new Set();

  for (let r = 9; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every((v) => !normalizeText(v))) continue;

    const rawSubjectKm = cellStr(row, COL.SUBJECT_KM);
    const matchedSubject = getSubjectByKm(rawSubjectKm);
    const subjectKm = matchedSubject ? matchedSubject.km : rawSubjectKm;
    const subjectEn = cellStr(row, COL.SUBJECT_EN) || getSubjectEn(subjectKm);

    const mentorNameKm = cellStr(row, COL.MENTOR_KM);
    const mentorNameEn = cellStr(row, COL.MENTOR_EN);
    const topicKm = cellStr(row, COL.TOPIC_KM);
    const topicEn = cellStr(row, COL.TOPIC_EN);

    if (!mentorNameKm && !mentorNameEn && !topicKm && !topicEn) continue;

    const students = [];
    for (let s = 0; s < 4; s++) {
      const base = COL.STUDENTS_START + s * 4;
      const nameKm = cellStr(row, base);
      const nameEn = cellStr(row, base + 1);
      const gender = cellStr(row, base + 2) || 'ប្រុស';
      const className = cellStr(row, base + 3);
      if (nameKm || nameEn) {
        students.push({ nameKm, nameEn, gender, className });
      }
    }

    const rawCode = cellStr(row, COL.CODE);
    const reportUrl = extractCellUrl(
      sheet[window.XLSX.utils.encode_cell({ r: origin.r + r, c: origin.c + COL.REPORT_LINK })]
    );

    // Match an already-stored project (same campus + code; or, if Excel has no code, same campus + topic + mentor)
    const matchedExisting = rawCode
      ? existingIndex.byKey.get(projectIdentityKey(campus, rawCode)) || null
      : existingIndex.byFingerprint.get(
          projectFingerprintKey(campus, topicKm, topicEn, mentorNameKm, mentorNameEn)
        ) || null;

    const code =
      rawCode ||
      matchedExisting?.code ||
      generateProjectCode(subjectKm, mentorNameEn, rollingProjects);

    const codeKey = projectIdentityKey(campus, code);
    const duplicateCodeInFile = Boolean(codeKey && fileSeenCodeKeys.has(codeKey));
    if (codeKey) fileSeenCodeKeys.add(codeKey);

    const projectDraft = {
      rowNumber: r + 1,
      campus,
      code,
      subjectKm,
      subjectEn,
      mentorNameKm,
      mentorNameEn,
      mentorGender: cellStr(row, COL.MENTOR_GENDER) || 'ប្រុស',
      mentorPhone: '',
      topicKm,
      topicEn,
      projectType: canonicalProjectType(cellStr(row, COL.PROJECT_TYPE)),
      students,
      studentCount: students.length,
      reportLink: reportUrl || cellStr(row, COL.REPORT_LINK),
      reportUrl, // real http(s) URL only; the only value allowed to replace a stored link
      shortList: cellStr(row, COL.SHORT_LIST) || 'រង់ចាំពិនិត្យ',
      existingProjectId: matchedExisting ? matchedExisting.id : null,
      duplicateCodeInFile,
      // Cells that were empty, where the values above are only defaults
      blankCells: {
        // Which of the four student slots (0-3) have a name in Excel
        studentSlots: [0, 1, 2, 3].filter((s) => {
          const at = COL.STUDENTS_START + s * 4;
          return cellStr(row, at) || cellStr(row, at + 1);
        }),
        subjectEn: !cellStr(row, COL.SUBJECT_EN),
        mentorGender: !cellStr(row, COL.MENTOR_GENDER),
        shortList: !cellStr(row, COL.SHORT_LIST),
      },
    };
    projectDraft.blankCells.genders = projectDraft.blankCells.studentSlots.map(
      (s) => !cellStr(row, COL.STUDENTS_START + s * 4 + 2)
    );

    const { isComplete } = evaluateCompleteness(projectDraft);
    projectDraft.isComplete = isComplete;

    // Exclude the project this row will update, so its own students are not flagged as duplicates
    const dbConflicts = detectDuplicateStudents(
      students,
      campus,
      existingProjects,
      matchedExisting ? matchedExisting.id : null
    );

    const fileConflicts = [];
    for (const st of students) {
      const kmK = normalizeStudentKey(st.nameKm);
      const enK = normalizeStudentKey(st.nameEn);
      const hit = (kmK && fileSeenStudents.get(kmK)) || (enK && fileSeenStudents.get(enK));
      if (hit) {
        fileConflicts.push({
          enteredName: st.nameKm || st.nameEn,
          existingProjectCode: `${hit.code} (ក្នុង Excel ជួរទី ${hit.rowNumber})`,
          existingMentorName: hit.mentorName,
        });
      } else {
        if (kmK) fileSeenStudents.set(kmK, { code, rowNumber: r + 1, mentorName: mentorNameKm || mentorNameEn });
        if (enK) fileSeenStudents.set(enK, { code, rowNumber: r + 1, mentorName: mentorNameKm || mentorNameEn });
      }
    }

    projectDraft.duplicates = [...dbConflicts, ...fileConflicts];

    const mentorKey = normalizeKhmerNameKey(mentorNameKm || mentorNameEn);
    if (mentorKey && !mentorMap.has(mentorKey)) {
      const existingUser = findMentorAccount(existingUsers, mentorNameKm, mentorNameEn);
      mentorMap.set(mentorKey, {
        existingUserId: existingUser ? existingUser.id : null,
        isNew: !existingUser,
        nameKm: mentorNameKm || mentorNameEn,
        nameEn: mentorNameEn || mentorNameKm,
        gender: projectDraft.mentorGender,
        phone: projectDraft.mentorPhone,
        subjectKm,
        campus,
      });
    }

    rollingProjects.push(projectDraft);
    parsedRows.push(projectDraft);
  }

  const mentors = Array.from(mentorMap.values());
  const newMentorsCount = mentors.filter((m) => m.isNew).length;
  const duplicateRowsCount = parsedRows.filter((p) => p.duplicates.length > 0).length;
  const existingProjectsCount = parsedRows.filter((p) => p.existingProjectId && !p.duplicateCodeInFile).length;
  const duplicateCodeRowsCount = parsedRows.filter((p) => p.duplicateCodeInFile).length;

  return {
    sheetName: targetSheetName,
    campus,
    rows: parsedRows,
    mentors,
    stats: {
      totalProjects: parsedRows.length,
      uniqueMentors: mentors.length,
      newMentorsCount,
      duplicateRowsCount,
      existingProjectsCount, // rows that will UPDATE an existing project (same campus + code)
      duplicateCodeRowsCount, // rows repeating a campus + code already seen earlier in the file (skipped)
    },
  };
}

/**
 * A blank student cell keeps the stored value of the same student (matched by Khmer or English name).
 * A completely blank student slot keeps the stored student at that position.
 */
function mergeStudents(stored, incoming, blankGenders = [], filledSlots = []) {
  const list = Array.isArray(stored) ? stored : [];
  const matched = new Set();
  const merged = incoming.map((st, i) => {
    const km = normalizeStudentKey(st.nameKm);
    const en = normalizeStudentKey(st.nameEn);
    const old = list.find(
      (o) => o && ((km && normalizeStudentKey(o.nameKm) === km) || (en && normalizeStudentKey(o.nameEn) === en))
    );
    if (!old) return st;
    matched.add(old);
    return {
      nameKm: st.nameKm || old.nameKm || '',
      nameEn: st.nameEn || old.nameEn || '',
      gender: (blankGenders[i] && old.gender) || st.gender,
      className: st.className || old.className || '',
    };
  });
  list.forEach((old, i) => {
    if (i < 4 && !filledSlots.includes(i) && !matched.has(old) && (old?.nameKm || old?.nameEn)) {
      merged.splice(i, 0, old);
    }
  });
  return merged;
}

/**
 * The fields a re-import writes onto an existing project. An empty Excel cell never replaces a stored value.
 */
export function buildImportUpdate(stored, row, importFields) {
  const blank = row.blankCells || {};
  const update = Object.fromEntries(
    Object.entries(importFields).filter(([, v]) => v !== '' && !(Array.isArray(v) && v.length === 0))
  );

  if (update.students) {
    update.students = mergeStudents(stored.students, update.students, blank.genders, blank.studentSlots);
    update.studentCount = update.students.length;
  } else {
    delete update.studentCount;
  }
  if (!update.projectType) delete update.module;
  if (blank.mentorGender && stored.mentorGender) delete update.mentorGender;
  if (blank.subjectEn && stored.subjectEn && (update.subjectKm ?? stored.subjectKm) === stored.subjectKm) {
    delete update.subjectEn;
  }
  if (!(blank.shortList && stored.shortList)) update.shortList = row.shortList;
  update.isComplete = evaluateCompleteness({ ...stored, ...update }).isComplete;
  return update;
}

/** The stored account of a mentor named in the sheet (same Khmer or English name). */
function findMentorAccount(users, nameKm, nameEn) {
  const km = normalizeKhmerNameKey(nameKm);
  const en = normalizeKhmerNameKey(nameEn);
  return users.find(
    (u) => (km && normalizeKhmerNameKey(u.nameKm) === km) || (en && normalizeKhmerNameKey(u.nameEn) === en)
  );
}

/** Why this user may not import this preview ('' = allowed). Matches the Firestore rules. */
export function getImportPermissionProblem(preview, user) {
  if (!canImportExcel(user)) return 'អ្នកគ្មានសិទ្ធិនាំចូលទិន្នន័យ Excel ទេ។';
  const newNames = preview.mentors.filter((m) => m.isNew).map((m) => m.nameKm || m.nameEn);
  if (newNames.length === 0 || canManageUsers(user)) return '';
  const listed = newNames.slice(0, 10).join(', ') + (newNames.length > 10 ? ` … (+${newNames.length - 10})` : '');
  return `⛔ មិនអាចនាំចូលបានទេ៖ ឯកសារនេះមានគ្រូដឹកនាំ ${newNames.length} នាក់ ដែលមិនទាន់មានគណនី (${listed})។ មានតែអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) ទេដែលអាចបង្កើតគណនីបាន។ សូមឱ្យអ្នកគ្រប់គ្រងប្រព័ន្ធនាំចូល ឬបង្កើតគណនីទាំងនេះ រួចជ្រើសរើសឯកសារ Excel ម្តងទៀត។`;
}

/**
 * Commit previewed rows into storage and auto-create missing mentor accounts.
 * Note: skipDuplicates defaults to false (soft warning only, allowing multi-club students).
 */
export async function commitExcelImport(preview, { skipDuplicates = false, user } = {}) {
  // New project codes are checked against the server, so a half-done offline import is never started
  if (!isUsingDemoMode() && typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('ត្រូវការអ៊ីនធឺណិត ដើម្បីនាំចូល Excel។');
  }
  const existingUsers = await dbAdapter.getCollection('users', true);
  // An account may have been added since the preview: use it instead of creating a second one
  const mentors = preview.mentors.map((m) => {
    const found = m.isNew && findMentorAccount(existingUsers, m.nameKm, m.nameEn);
    return found ? { ...m, existingUserId: found.id, isNew: false } : m;
  });
  // Checked before the first write, so a blocked import leaves nothing half done
  const problem = getImportPermissionProblem({ ...preview, mentors }, user);
  if (problem) throw new Error(problem);
  const existingEmails = new Set(existingUsers.map((u) => normalizeText(u.email).toLowerCase()));
  const mentorIdByKey = new Map();

  let createdMentors = 0;
  let seq = 1;
  for (const m of mentors) {
    const key = normalizeKhmerNameKey(m.nameKm || m.nameEn);
    if (m.existingUserId) {
      mentorIdByKey.set(key, m.existingUserId);
      continue;
    }

    let email = slugifyEmail(m.nameEn, seq++);
    while (existingEmails.has(email)) {
      email = slugifyEmail(`${m.nameEn}.${seq++}`, seq);
    }
    existingEmails.add(email);

    const newUser = await dbAdapter.saveDoc('users', {
      id: generateId('usr'),
      email,
      passcode: 'ngs12345',
      nameKm: m.nameKm,
      nameEn: m.nameEn,
      gender: m.gender || 'ប្រុស',
      phone: m.phone || '',
      subjectKm: m.subjectKm || '',
      campus: m.campus || preview.campus,
      role: 'mentor',
      createdAt: new Date().toISOString(),
    });

    mentorIdByKey.set(key, newUser.id);
    createdMentors++;
  }

  let importedProjects = 0;
  let updatedProjects = 0;
  let skippedProjects = 0;
  let skippedDuplicateCodes = 0;

  // Re-read the latest stored projects so matching never relies on a stale cache
  const storedProjects = await dbAdapter.getCollection('projects', true);
  const existingIndex = buildExistingProjectIndexes(storedProjects);
  const seenKeysThisRun = new Set();
  // New projects (never existing ones) inherit the mentor's Support Committee; import is manager-only
  const supportDocs = await dbAdapter.getCollection('support').catch(() => []);

  for (const row of preview.rows) {
    if (skipDuplicates && row.duplicates.length > 0) {
      skippedProjects++;
      continue;
    }

    const key = projectIdentityKey(row.campus, row.code);
    if (key) {
      if (seenKeysThisRun.has(key)) {
        // Same campus + code repeated in the file: never write a second document for it
        skippedProjects++;
        skippedDuplicateCodes++;
        continue;
      }
      seenKeysThisRun.add(key);
    }

    const mentorKey = normalizeKhmerNameKey(row.mentorNameKm || row.mentorNameEn);
    const mentorId = mentorIdByKey.get(mentorKey) || '';

    const match =
      (key && existingIndex.byKey.get(key)) ||
      (row.existingProjectId && storedProjects.find((p) => p.id === row.existingProjectId)) ||
      null;

    const importFields = {
      campus: normalizeCampusKey(row.campus),
      code: row.code,
      subjectKm: row.subjectKm,
      subjectEn: row.subjectEn,
      mentorNameKm: row.mentorNameKm,
      mentorNameEn: row.mentorNameEn,
      mentorGender: row.mentorGender,
      mentorPhone: row.mentorPhone,
      topicKm: row.topicKm,
      topicEn: row.topicEn,
      projectType: row.projectType,
      module: inferProjectModule('', row.projectType),
      students: row.students,
      studentCount: row.studentCount,
      isComplete: row.isComplete,
      order: row.rowNumber, // Excel row number: preserves the sheet order in the Projects table
      updatedAt: new Date().toISOString(),
    };

    if (match) {
      // UPDATE in place, writing only Excel-owned fields: round, evaluators, scores, evalStatus and every
      // other stored field stay as they are, even if someone changes them while the import is running.
      // mentorId is replaced only when the row resolves to one, and reportLink only by a real http(s) URL
      // (bulk-imported folder links survive a re-import).
      await dbAdapter.mergeDocFields('projects', match.id, {
        ...buildImportUpdate(match, row, importFields),
        ...(mentorId ? { mentorId } : {}),
        ...(row.reportUrl ? { reportLink: row.reportUrl } : {}),
        round: normalizeRoundLabel(match.round),
      });
      updatedProjects++;
      continue;
    }

    const record = {
      id: generateId('prj'),
      createdAt: new Date().toISOString(),
      ...importFields,
      mentorId,
      round: 'ជុំទី១',
      reportLink: row.reportLink,
      shortList: row.shortList,
    };
    const inheritedSupport = getInheritedSupport(record, supportDocs);
    if (inheritedSupport) Object.assign(record, inheritedSupport);
    if (!record.code) {
      await dbAdapter.saveDoc('projects', record);
    } else if (!(await dbAdapter.createProject(record, { keepCode: true }))) {
      // Someone registered this code while the import was running
      skippedProjects++;
      skippedDuplicateCodes++;
      continue;
    }
    importedProjects++;
  }

  return {
    importedProjects,
    updatedProjects,
    skippedProjects,
    skippedDuplicateCodes,
    createdMentors,
  };
}

/**
 * Generate and download a sample `BT-ចុះឈ្មោះ` .xlsx file (Row 9 headers, Row 10+ data, A–AF)
 * so Admins can test the Official Excel Importer immediately.
 */
export function downloadSampleExcelTemplate() {
  if (!window.XLSX) {
    throw new Error('មិនអាចផ្ទុកបណ្ណាល័យ SheetJS បានទេ។');
  }

  const rows = [];
  rows.push(['ព្រះរាជាណាចក្រកម្ពុជា']);
  rows.push(['ជាតិ សាសនា ព្រះមហាក្សត្រ']);
  rows.push(['សាលារៀនជំនាន់ថ្មី (New Generation School)']);
  rows.push(['បញ្ជីចុះឈ្មោះគម្រោងសិស្ស — សាខាបឹងត្របែក (BT)']);
  rows.push([]);
  rows.push([]);
  rows.push([]);
  rows.push([]);

  // Row 9 (index 8): headers matching the official sheet layout (validated by validateHeaderRow)
  rows.push([
    'ល.រ', 'លេខកូដសម្គាល់', 'មុខវិជ្ជា (ជាភាសាខ្មែរ)', 'មុខវិជ្ជា (ជាភាសាអង់គ្លេស)',
    'ឈ្មោះគ្រូដឹកនាំ (ជាភាសាខ្មែរ)', 'ឈ្មោះគ្រូដឹកនាំ (ភាសាអង់គ្លេស)', 'ភេទ (គ្រូដឹកនាំ)',
    'ប្រធានបទ (ជាភាសាខ្មែរ)', 'ប្រធានបទ (ជាអង់គ្លេស)', 'ប្រភេទប្រធានបទ',
    ...['១', '២', '៣', '៤'].flatMap((n) => [
      `ឈ្មោះសិស្សទី${n} (ជាភាសាខ្មែរ)`, `ឈ្មោះសិស្សទី${n} (ជាភាសាអង់គ្លេស)`, 'ភេទ', 'ថ្នាក់ទី',
    ]),
    'ចំនួនសិស្ស ក្នុងក្រុម', 'Link របាយការណ៍', 'Short List',
  ]);

  // Row 10+: Sample Data Rows
  rows.push([
    1, 'Ph-KS-01', 'រូបវិទ្យា', 'Physics',
    'គង់ សំណាង', 'Kong Samnang', 'ប្រុស',
    'ឧបករណ៍វាស់សំណើមដីដោយថាមពលពន្លឺព្រះអាទិត្យ', 'Solar Soil Moisture Meter', 'ពិសោធន៍',
    'សែម ពិសិដ្ឋ', 'Sem Piseth', 'ប្រុស', '11C',
    'នួន ស្រីនាង', 'Nuon Sreyneang', 'ស្រី', '11C',
    '', '', '', '',
    '', '', '', '',
    2, '', 'រង់ចាំពិនិត្យ',
  ]);

  rows.push([
    2, 'Ch-TD-01', 'គីមីវិទ្យា', 'Chemistry',
    'តាន់ ដានី', 'Tan Dany', 'ស្រី',
    'សាប៊ូលាងដៃធម្មជាតិពីសំបកក្រូច', 'Natural Orange Peel Hand Soap', 'ផលិតផល',
    'ឈឹម រស្មី', 'Chhim Reaksmey', 'ស្រី', '10A',
    '', '', '', '',
    '', '', '', '',
    '', '', '', '',
    1, '', 'រង់ចាំពិនិត្យ',
  ]);

  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, 'BT-ចុះឈ្មោះ');
  window.XLSX.writeFile(wb, 'NGS_BT_Registration_Sample.xlsx');
}

// ==================== BULK FOLDER-LINK IMPORT ====================
// Sheet layout: `ល.រ` | `ឈ្មោះ Folder` (project code) | `តំណភ្ជាប់ (Link)` (hyperlinked cell)

const FOLDER_HEADER_SCAN_ROWS = 15;
const FOLDER_WRITE_CHUNK = 20;

function findFolderLinkColumns(sheet) {
  if (!sheet?.['!ref']) return null;
  const range = window.XLSX.utils.decode_range(sheet['!ref']);
  const lastHeaderRow = Math.min(range.e.r, range.s.r + FOLDER_HEADER_SCAN_ROWS - 1);
  for (let r = range.s.r; r <= lastHeaderRow; r++) {
    let codeCol = -1;
    let linkCol = -1;
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[window.XLSX.utils.encode_cell({ r, c })];
      const text = normalizeText(String(cell?.v ?? '')).replace(/\s+/g, '').toLowerCase();
      if (text.includes('ឈ្មោះfolder')) codeCol = c;
      else if (text.includes('តំណភ្ជាប់') || text.includes('link')) linkCol = c;
    }
    if (codeCol >= 0 && linkCol >= 0) return { headerRow: r, lastRow: range.e.r, codeCol, linkCol };
  }
  return null;
}

/** Real hyperlink target first; the cell text only when it is itself an http(s) URL. */
function extractCellUrl(cell) {
  for (const candidate of [cell?.l?.Target, cell?.l?.location, cell?.v]) {
    const raw = normalizeText(String(candidate ?? ''));
    if (/^https?:\/\//i.test(raw)) {
      const url = toSafeUrl(raw);
      if (url) return url;
    }
  }
  return '';
}

/**
 * Parse a folder-link workbook into rows of { rowNumber, code, url } ('' url = no usable link).
 */
export function parseFolderLinkExcel(arrayBuffer) {
  if (!window.XLSX) {
    throw new Error('មិនអាចផ្ទុកបណ្ណាល័យ SheetJS (XLSX) បានទេ។ សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត។');
  }
  const workbook = window.XLSX.read(arrayBuffer, { type: 'array' });
  for (const sheetName of workbook.SheetNames || []) {
    const sheet = workbook.Sheets[sheetName];
    const cols = findFolderLinkColumns(sheet);
    if (!cols) continue;

    const rows = [];
    for (let r = cols.headerRow + 1; r <= cols.lastRow; r++) {
      const codeCell = sheet[window.XLSX.utils.encode_cell({ r, c: cols.codeCol })];
      const code = normalizeText(String(codeCell?.v ?? ''));
      if (!code) continue;
      const linkCell = sheet[window.XLSX.utils.encode_cell({ r, c: cols.linkCol })];
      // The hyperlink may sit on the link cell or on the code cell itself
      rows.push({ rowNumber: r + 1, code, url: extractCellUrl(linkCell) || extractCellUrl(codeCell) });
    }
    if (rows.length === 0) throw new Error(`Sheet "${sheetName}" មិនមានទិន្នន័យក្រោមជួរក្បាលតារាងទេ។`);
    return { sheetName, rows };
  }
  throw new Error('រកមិនឃើញជួរក្បាលតារាង "ឈ្មោះ Folder" និង "តំណភ្ជាប់ (Link)" ក្នុងឯកសារ Excel ទេ។');
}

/**
 * Match parsed rows to the project codes of ONE campus + round (exact first, then case-insensitive).
 * Codes that are ambiguous (repeated in the file with different links, or shared by several
 * projects) are never written.
 */
export function planFolderLinkImport(rows, projects, campus, round) {
  const campusKey = normalizeCampusKey(campus);
  const roundKey = normalizeRoundLabel(round);
  const inScope = projects.filter(
    (p) => normalizeCampusKey(p.campus) === campusKey && normalizeRoundLabel(p.round) === roundKey
  );
  const exact = new Map();
  const folded = new Map();
  const addTo = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);
  for (const p of inScope) {
    const code = normalizeText(p.code);
    if (!code) continue;
    addTo(exact, code, p);
    addTo(folded, code.toLowerCase(), p);
  }

  const byProjectId = new Map();
  const unmatched = [];
  const noLink = [];
  const ambiguous = [];
  for (const row of rows) {
    const hits = exact.get(row.code) || folded.get(row.code.toLowerCase()) || [];
    if (hits.length === 0) unmatched.push(row);
    else if (hits.length > 1) ambiguous.push(row);
    else if (!row.url) noLink.push(row);
    else {
      const project = hits[0];
      const entry = byProjectId.get(project.id);
      if (!entry) byProjectId.set(project.id, { project, row, urls: new Set([row.url]) });
      else entry.urls.add(row.url);
    }
  }

  const updates = [];
  let unchanged = 0;
  let replaced = 0;
  for (const { project, row, urls } of byProjectId.values()) {
    if (urls.size > 1) {
      ambiguous.push(row);
      continue;
    }
    const current = normalizeText(project.reportLink);
    if (current === row.url) {
      unchanged++;
      continue;
    }
    if (current) replaced++;
    updates.push({ projectId: project.id, code: project.code, url: row.url, previousUrl: current });
  }

  return {
    campus,
    round,
    updates,
    unmatched,
    noLink,
    ambiguous,
    stats: {
      totalRows: rows.length,
      scopeProjects: inScope.length,
      matched: updates.length + unchanged,
      toUpdate: updates.length,
      unchanged,
      replaced,
      unmatched: unmatched.length,
      noLink: noLink.length,
      ambiguous: ambiguous.length,
    },
  };
}

/** Parse the file and build the preview against freshly read projects. Writes nothing. */
export async function previewFolderLinkImport(arrayBuffer, campus, round, user) {
  if (!canImportExcel(user)) throw new Error('អ្នកគ្មានសិទ្ធិនាំចូលតំណភ្ជាប់ Folder ទេ។');
  const { sheetName, rows } = parseFolderLinkExcel(arrayBuffer);
  const projects = await dbAdapter.getCollection('projects', true);
  return { sheetName, rows, ...planFolderLinkImport(rows, projects, campus, round) };
}

/**
 * Save the previewed links. Merges ONLY reportLink + updatedAt into each project.
 */
export async function commitFolderLinkImport(preview, user) {
  if (!canImportExcel(user)) throw new Error('អ្នកគ្មានសិទ្ធិនាំចូលតំណភ្ជាប់ Folder ទេ។');
  // Re-plan on the latest data, so a project deleted since the preview is not re-created by the merge
  const projects = await dbAdapter.getCollection('projects', true);
  const { updates } = planFolderLinkImport(preview.rows, projects, preview.campus, preview.round);

  // Offline mode rewrites one localStorage array per save, so it must write one at a time
  const chunkSize = isUsingDemoMode() ? 1 : FOLDER_WRITE_CHUNK;
  let saved = 0;
  const failed = [];
  for (let i = 0; i < updates.length; i += chunkSize) {
    const chunk = updates.slice(i, i + chunkSize);
    const results = await Promise.allSettled(
      chunk.map((u) =>
        dbAdapter.mergeDocFields('projects', u.projectId, {
          reportLink: u.url,
          updatedAt: new Date().toISOString(),
        })
      )
    );
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled') saved++;
      else failed.push({ code: chunk[idx].code, message: res.reason?.message || String(res.reason) });
    });
  }
  return { saved, failed };
}

