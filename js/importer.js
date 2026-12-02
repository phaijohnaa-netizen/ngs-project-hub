/**
 * NGS Project Hub — Official School Excel (.xlsx) Importer (Admin Only)
 *
 * Handles the official `BT-ចុះឈ្មោះ` sheet layout:
 * - Row 9 (index 8): Headers (Columns A to AF)
 * - Row 10+ (index 9+): Project data rows
 * - Previews parsed projects, unique mentors (auto-creating missing accounts), and duplicate students.
 */

import { dbAdapter, generateId } from './firebase-config.js';
import { getSubjectByKm, getSubjectEn, normalizeKhmerNameKey, normalizeText } from './constants.js';
import {
  detectDuplicateStudents,
  evaluateCompleteness,
  generateProjectCode,
  normalizeStudentKey,
} from './projects.js';

/**
 * Standard column indices (0-based, A=0 .. AF=31) for official `BT-ចុះឈ្មោះ` sheet:
 *  A(0): No
 *  B(1): Code
 *  C(2): Subject KM
 *  D(3): Subject EN
 *  E(4): Mentor Name KM
 *  F(5): Mentor Name EN
 *  G(6): Mentor Gender
 *  H(7): Mentor Phone
 *  I(8): Topic KM
 *  J(9): Topic EN
 *  K(10): Project Type
 *  L-O(11-14): Student 1 (nameKm, nameEn, gender, className)
 *  P-S(15-18): Student 2 (nameKm, nameEn, gender, className)
 *  T-W(19-22): Student 3 (nameKm, nameEn, gender, className)
 *  X-AA(23-26): Student 4 (nameKm, nameEn, gender, className)
 *  AB(27): Student Count
 *  AC(28): Report Link
 *  AD(29): Short List
 *  AE(30): Status / Completeness
 *  AF(31): Remarks / Campus
 */
const COL = {
  NO: 0,
  CODE: 1,
  SUBJECT_KM: 2,
  SUBJECT_EN: 3,
  MENTOR_KM: 4,
  MENTOR_EN: 5,
  MENTOR_GENDER: 6,
  MENTOR_PHONE: 7,
  TOPIC_KM: 8,
  TOPIC_EN: 9,
  PROJECT_TYPE: 10,
  STUDENTS_START: 11,
  STUDENT_COUNT: 27,
  REPORT_LINK: 28,
  SHORT_LIST: 29,
};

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

/**
 * Parse an uploaded Excel File (ArrayBuffer) and return a full preview object.
 */
export async function parseOfficialExcel(arrayBuffer, selectedCampus = 'BT') {
  if (!window.XLSX) {
    throw new Error('មិនអាចផ្ទុកបណ្ណាល័យ SheetJS (XLSX) បានទេ។ សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត។');
  }

  const workbook = window.XLSX.read(arrayBuffer, { type: 'array' });
  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    throw new Error('ឯកសារ Excel មិនមាន Sheet ណាមួយទេ។');
  }

  const targetSheetName =
    sheetNames.find((n) => n.trim() === 'BT-ចុះឈ្មោះ') ||
    sheetNames.find((n) => n.includes('ចុះឈ្មោះ')) ||
    sheetNames[0];

  const sheet = workbook.Sheets[targetSheetName];
  const matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

  if (matrix.length < 10) {
    throw new Error(`Sheet "${targetSheetName}" មិនមានទិន្នន័យចាប់ពីជួរដេកទី ១០ ទេ។`);
  }

  const campus = selectedCampus || detectCampusFromSheetName(targetSheetName, 'BT');
  const existingProjects = await dbAdapter.getCollection('projects');
  const existingUsers = await dbAdapter.getCollection('users');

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
      mentorPhone: cellStr(row, COL.MENTOR_PHONE),
      topicKm,
      topicEn,
      projectType: cellStr(row, COL.PROJECT_TYPE),
      students,
      studentCount: students.length,
      reportLink: cellStr(row, COL.REPORT_LINK),
      shortList: cellStr(row, COL.SHORT_LIST) || 'រង់ចាំពិនិត្យ',
      existingProjectId: matchedExisting ? matchedExisting.id : null,
      duplicateCodeInFile,
    };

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
      const kmNormKey = normalizeKhmerNameKey(mentorNameKm);
      const enNormKey = normalizeKhmerNameKey(mentorNameEn);
      const existingUser = existingUsers.find(
        (u) =>
          (kmNormKey && normalizeKhmerNameKey(u.nameKm) === kmNormKey) ||
          (enNormKey && normalizeKhmerNameKey(u.nameEn) === enNormKey)
      );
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
 * Commit previewed rows into storage and auto-create missing mentor accounts.
 * Note: skipDuplicates defaults to false (soft warning only, allowing multi-club students).
 */
export async function commitExcelImport(preview, { skipDuplicates = false } = {}) {
  const existingUsers = await dbAdapter.getCollection('users');
  const existingEmails = new Set(existingUsers.map((u) => normalizeText(u.email).toLowerCase()));
  const mentorIdByKey = new Map();

  let createdMentors = 0;
  let seq = 1;
  for (const m of preview.mentors) {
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
      campus: row.campus,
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
      students: row.students,
      studentCount: row.studentCount,
      isComplete: row.isComplete,
      updatedAt: new Date().toISOString(),
    };

    if (match) {
      // UPDATE in place: keep id, round, module, evaluators, scores, evalStatus and any other stored fields.
      // Don't let an empty/default Excel cell wipe manually-set values.
      await dbAdapter.saveDoc('projects', {
        ...match,
        ...importFields,
        mentorId: mentorId || match.mentorId || '',
        reportLink: row.reportLink || match.reportLink || '',
        shortList:
          row.shortList && row.shortList !== 'រង់ចាំពិនិត្យ'
            ? row.shortList
            : match.shortList || row.shortList,
      });
      updatedProjects++;
      continue;
    }

    await dbAdapter.saveDoc('projects', {
      id: generateId('prj'),
      ...importFields,
      mentorId,
      reportLink: row.reportLink,
      shortList: row.shortList,
    });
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
  rows.push(['បញ្ជីចុះឈ្មោះគម្រោងសិស្ស — សាខាបាក់ទូក (BT)']);
  rows.push([]);
  rows.push([]);
  rows.push([]);
  rows.push([]);

  // Row 9 (index 8): Exact A–AF headers (32 columns)
  rows.push([
    'ល.រ', 'កូដគម្រោង', 'មុខវិជ្ជា (KM)', 'Subject (EN)',
    'គ្រូដឹកនាំ (KM)', 'Mentor (EN)', 'ភេទ', 'ទូរស័ព្ទ',
    'ប្រធានបទ (KM)', 'Topic (EN)', 'ប្រភេទគម្រោង',
    'សិស្ស១ (KM)', 'Student 1 (EN)', 'ភេទ', 'ថ្នាក់',
    'សិស្ស២ (KM)', 'Student 2 (EN)', 'ភេទ', 'ថ្នាក់',
    'សិស្ស៣ (KM)', 'Student 3 (EN)', 'ភេទ', 'ថ្នាក់',
    'សិស្ស៤ (KM)', 'Student 4 (EN)', 'ភេទ', 'ថ្នាក់',
    'ចំនួនសិស្ស', 'តំណភ្ជាប់របាយការណ៍', 'បញ្ជីខ្លី', 'ស្ថានភាព', 'ផ្សេងៗ',
  ]);

  // Row 10+: Sample Data Rows
  rows.push([
    1, 'Ph-KS-01', 'រូបវិទ្យា', 'Physics',
    'គង់ សំណាង', 'Kong Samnang', 'ប្រុស', '012 333 444',
    'ឧបករណ៍វាស់សំណើមដីដោយថាមពលពន្លឺព្រះអាទិត្យ', 'Solar Soil Moisture Meter', 'ពិសោធន៍',
    'សែម ពិសិដ្ឋ', 'Sem Piseth', 'ប្រុស', '11C',
    'នួន ស្រីនាង', 'Nuon Sreyneang', 'ស្រី', '11C',
    '', '', '', '',
    '', '', '', '',
    2, '', 'រង់ចាំពិនិត្យ', 'ពេញលេញ', 'BT',
  ]);

  rows.push([
    2, 'Ch-TD-01', 'គីមីវិទ្យា', 'Chemistry',
    'តាន់ ដានី', 'Tan Dany', 'ស្រី', '015 222 888',
    'សាប៊ូលាងដៃធម្មជាតិពីសំបកក្រូច', 'Natural Orange Peel Hand Soap', 'ផលិតផល',
    'ឈឹម រស្មី', 'Chhim Reaksmey', 'ស្រី', '10A',
    '', '', '', '',
    '', '', '', '',
    '', '', '', '',
    1, '', 'រង់ចាំពិនិត្យ', 'ពេញលេញ', 'BT',
  ]);

  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, 'BT-ចុះឈ្មោះ');
  window.XLSX.writeFile(wb, 'NGS_BT_Registration_Sample.xlsx');
}
