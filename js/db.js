/**
 * NGS Project Hub — Cloud Firestore & Local Cache Storage Adapter
 *
 * - Maps logical collections to Firestore collections:
 *     projects -> ngs_projects
 *     users    -> ngs_users
 *     settings -> ngs_settings
 *     support  -> ngs_support
 *     ngs_auth_links/{uid} maps a Firebase Auth account to an existing ngs_users profile
 * - Caches Firestore reads in memory + localStorage to stay well within Spark daily read limits.
 * - Supports one-click chunked writeBatch migration of localStorage data to Firestore (system_admin only).
 * - Uses a Secondary Firebase App instance to provision new Firebase Auth users without logging out system_admin.
 */

import {
  FIREBASE_CDN_BASE,
  firebaseConfig,
  hasRealFirebaseKey,
  isUsingDemoMode,
} from './firebase-config.js';
import { normalizeKhmerNameKey, normalizeText } from './constants.js';

export const SYSTEM_OWNER_EMAIL = 'phaijohnaa@gmail.com';

export const FIRESTORE_COLLECTIONS = {
  projects: 'ngs_projects',
  users: 'ngs_users',
  settings: 'ngs_settings',
  support: 'ngs_support',
  mentorReports: 'ngs_mentor_reports',
};

const AUTH_LINKS_COLLECTION = 'ngs_auth_links';

const STORAGE_KEYS = {
  users: 'ngs_hub_users_v2',
  projects: 'ngs_hub_projects_v2',
  settings: 'ngs_hub_settings_v2',
  support: 'ngs_hub_support_v2',
  mentorReports: 'ngs_hub_mentor_reports_v1',
};

// v2: v1 caches may hold records whose stored `id` field replaced the real document id
const CLOUD_CACHE_KEYS = {
  users: 'ngs_hub_cloud_cache_users_v2',
  projects: 'ngs_hub_cloud_cache_projects_v2',
  settings: 'ngs_hub_cloud_cache_settings_v2',
  support: 'ngs_hub_cloud_cache_support_v2',
  mentorReports: 'ngs_hub_cloud_cache_mentor_reports_v2',
};

// Drop the old browser caches (copies only; Firestore is not touched)
try {
  for (const key of Object.values(CLOUD_CACHE_KEYS)) localStorage.removeItem(key.replace(/_v2$/, '_v1'));
} catch {
  // no localStorage in this context
}

export const DEFAULT_DEMO_USERS = [
  {
    id: 'usr_sysadmin_01',
    email: 'phaijohnaa@gmail.com',
    passcode: 'admin123',
    nameKm: 'ផៃ ចន',
    nameEn: 'Phai John',
    gender: 'ប្រុស',
    phone: '012 888 999',
    subjectKm: 'គណិតវិទ្យា',
    campus: 'BT',
    role: 'system_admin',
    projectTitle: 'អនុប្រធានគម្រោង',
  },
  {
    id: 'usr_lead_01',
    email: 'lead@ngs.edu.kh',
    passcode: 'lead123',
    nameKm: 'សុខ វិបុល',
    nameEn: 'Sok Vibol',
    gender: 'ប្រុស',
    phone: '012 777 888',
    subjectKm: 'ព័ត៌មានវិទ្យា',
    campus: 'BT',
    role: 'project_lead',
    projectTitle: 'ប្រធានគម្រោង',
  },
  {
    id: 'usr_vice_01',
    email: 'vice@ngs.edu.kh',
    passcode: 'vice123',
    nameKm: 'ចាន់ សុភា',
    nameEn: 'Chan Sophea',
    gender: 'ស្រី',
    phone: '017 777 666',
    subjectKm: 'គណិតវិទ្យា',
    campus: 'BT',
    role: 'vice_admin',
    projectTitle: 'អនុប្រធានគម្រោង',
  },
  {
    id: 'usr_mentor_01',
    email: 'mentor@ngs.edu.kh',
    passcode: 'mentor123',
    nameKm: 'ហ៊ុន លីណា',
    nameEn: 'Hun Lina',
    gender: 'ស្រី',
    phone: '096 555 444',
    subjectKm: 'Bakery',
    campus: 'BT',
    role: 'mentor',
    projectTitle: 'គ្រូដឹកនាំ / គណៈកម្មការ',
  },
  {
    id: 'usr_mentor_02',
    email: 'samnang@ngs.edu.kh',
    passcode: 'mentor123',
    nameKm: 'គង់ សំណាង',
    nameEn: 'Kong Samnang',
    gender: 'ប្រុស',
    phone: '012 333 444',
    subjectKm: 'រូបវិទ្យា',
    campus: 'BT',
    role: 'mentor',
    projectTitle: 'គ្រូដឹកនាំ / គណៈកម្មការ',
  },
  {
    id: 'usr_mentor_03',
    email: 'dany@ngs.edu.kh',
    passcode: 'mentor123',
    nameKm: 'តាន់ ដានី',
    nameEn: 'Tan Dany',
    gender: 'ស្រី',
    phone: '015 222 888',
    subjectKm: 'គីមីវិទ្យា',
    campus: 'BT',
    role: 'mentor',
    projectTitle: 'គ្រូដឹកនាំ / គណៈកម្មការ',
  },
  {
    id: 'usr_mentor_04',
    email: 'ratha@ngs.edu.kh',
    passcode: 'mentor123',
    nameKm: 'ម៉ៅ រដ្ឋា',
    nameEn: 'Mao Ratha',
    gender: 'ប្រុស',
    phone: '011 456 789',
    subjectKm: 'ជីវវិទ្យា',
    campus: 'BT',
    role: 'mentor',
    projectTitle: 'គ្រូដឹកនាំ / គណៈកម្មការ',
  },
  {
    id: 'usr_mentor_05',
    email: 'bopha@ngs.edu.kh',
    passcode: 'mentor123',
    nameKm: 'លឹម បុប្ផា',
    nameEn: 'Lim Bopha',
    gender: 'ស្រី',
    phone: '092 654 321',
    subjectKm: 'ភាសាអង់គ្លេស',
    campus: 'BT',
    role: 'mentor',
    projectTitle: 'គ្រូដឹកនាំ / គណៈកម្មការ',
  },
  {
    id: 'usr_mentor_06',
    email: 'pisey@ngs.edu.kh',
    passcode: 'mentor123',
    nameKm: 'នុត ពិសី',
    nameEn: 'Nut Pisey',
    gender: 'ស្រី',
    phone: '089 112 233',
    subjectKm: 'អក្សរសាស្រ្តខ្មែរ',
    campus: 'BT',
    role: 'mentor',
    projectTitle: 'គ្រូដឹកនាំ / គណៈកម្មការ',
  },
];

const DEFAULT_DEMO_SETTINGS = {
  id: 'registration',
  isOpen: true,
  deadline: '',
  updatedAt: new Date().toISOString(),
  updatedBy: 'ផៃ ចន',
};

function makeDemoProject(p) {
  return {
    round: 'ជុំទី១',
    evalStatus: 'វាយតម្លៃបាន',
    evaluator1Id: '',
    evaluator1Name: '',
    evaluator2Id: '',
    evaluator2Name: '',
    score1: null,
    comment1: '',
    score2: null,
    comment2: '',
    rawAverage: null,
    penalty: p.evalStatus === 'វាយតម្លៃដក២០ពិន្ទុ' ? 20 : 0,
    finalScore: null,
    result: '',
    rank: null,
    reportLink: '',
    shortList: 'រង់ចាំពិនិត្យ',
    isComplete: true,
    updatedAt: new Date().toISOString(),
    ...p,
    studentCount: p.students.length,
  };
}

const DEFAULT_DEMO_PROJECTS = [
  makeDemoProject({
    id: 'prj_demo_01',
    campus: 'BT',
    code: 'Ba-HL-01',
    subjectKm: 'Bakery',
    subjectEn: 'Bakery',
    mentorId: 'usr_mentor_01',
    mentorNameKm: 'ហ៊ុន លីណា',
    mentorNameEn: 'Hun Lina',
    mentorGender: 'ស្រី',
    mentorPhone: '096 555 444',
    topicKm: 'ការផលិតនំប៉័ងសុខភាពពីម្សៅអង្ករសម្រូប',
    topicEn: 'Healthy Brown Rice Flour Bread Production',
    projectType: 'ដុតនំ',
    students: [
      { nameKm: 'លី សុខជា', nameEn: 'Ly Sokchea', gender: 'ស្រី', className: '11A' },
      { nameKm: 'កែវ ដារ៉ា', nameEn: 'Keo Dara', gender: 'ប្រុស', className: '11A' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
    evaluator1Id: 'usr_mentor_02',
    evaluator1Name: 'គង់ សំណាង',
    evaluator2Id: 'usr_mentor_03',
    evaluator2Name: 'តាន់ ដានី',
  }),
  makeDemoProject({
    id: 'prj_demo_02',
    campus: 'BT',
    code: 'Ba-HL-02',
    subjectKm: 'Bakery',
    subjectEn: 'Bakery',
    mentorId: 'usr_mentor_01',
    mentorNameKm: 'ហ៊ុន លីណា',
    mentorNameEn: 'Hun Lina',
    mentorGender: 'ស្រី',
    mentorPhone: '096 555 444',
    topicKm: 'នំឃុកឃីស្លឹកតើយធម្មជាតិគ្មានជាតិស្ករ',
    topicEn: 'Sugar-Free Natural Pandan Cookies',
    projectType: 'ដុតនំ',
    students: [
      { nameKm: 'សុខ ចន្ទ្រា', nameEn: 'Sok Chantrea', gender: 'ស្រី', className: '10B' },
    ],
    evalStatus: 'វាយតម្លៃដក២០ពិន្ទុ',
    evaluator1Id: 'usr_vice_01',
    evaluator1Name: 'ចាន់ សុភា',
    evaluator2Id: 'usr_mentor_04',
    evaluator2Name: 'ម៉ៅ រដ្ឋា',
  }),
  makeDemoProject({
    id: 'prj_demo_03',
    campus: 'BT',
    code: 'It-SV-01',
    subjectKm: 'ព័ត៌មានវិទ្យា',
    subjectEn: 'Information technology',
    mentorId: 'usr_lead_01',
    mentorNameKm: 'សុខ វិបុល',
    mentorNameEn: 'Sok Vibol',
    mentorGender: 'ប្រុស',
    mentorPhone: '012 777 888',
    topicKm: 'ប្រព័ន្ធស្រោចដំណាំស្វ័យប្រវត្តិប្រើ IoT',
    topicEn: 'Smart IoT Automated Plant Watering System',
    projectType: 'ផលិតផល',
    students: [
      { nameKm: 'ផាន់ មករា', nameEn: 'Phan Makara', gender: 'ប្រុស', className: '12B' },
      { nameKm: 'ហេង សុវណ្ណ', nameEn: 'Heng Sovann', gender: 'ប្រុស', className: '12B' },
    ],
    shortList: 'ជាប់បញ្ជីខ្លី',
    evalStatus: 'វាយតម្លៃបាន',
    evaluator1Id: 'usr_mentor_01',
    evaluator1Name: 'ហ៊ុន លីណា',
    evaluator2Id: 'usr_mentor_02',
    evaluator2Name: 'គង់ សំណាង',
  }),
  makeDemoProject({
    id: 'prj_demo_04',
    campus: 'BT',
    code: 'Ph-KS-01',
    subjectKm: 'រូបវិទ្យា',
    subjectEn: 'Physics',
    mentorId: 'usr_mentor_02',
    mentorNameKm: 'គង់ សំណាង',
    mentorNameEn: 'Kong Samnang',
    mentorGender: 'ប្រុស',
    mentorPhone: '012 333 444',
    topicKm: 'ឧបករណ៍វាស់សំណើមដីដោយថាមពលពន្លឺព្រះអាទិត្យ',
    topicEn: 'Solar Soil Moisture Meter',
    projectType: 'ពិសោធន៍',
    students: [
      { nameKm: 'សែម ពិសិដ្ឋ', nameEn: 'Sem Piseth', gender: 'ប្រុស', className: '11C' },
      { nameKm: 'នួន ស្រីនាង', nameEn: 'Nuon Sreyneang', gender: 'ស្រី', className: '11C' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
    evaluator1Id: 'usr_mentor_01',
    evaluator1Name: 'ហ៊ុន លីណា',
    evaluator2Id: 'usr_mentor_05',
    evaluator2Name: 'លឹម បុប្ផា',
  }),
  makeDemoProject({
    id: 'prj_demo_05',
    campus: 'BT',
    code: 'Ph-KS-02',
    subjectKm: 'រូបវិទ្យា',
    subjectEn: 'Physics',
    mentorId: 'usr_mentor_02',
    mentorNameKm: 'គង់ សំណាង',
    mentorNameEn: 'Kong Samnang',
    mentorGender: 'ប្រុស',
    mentorPhone: '012 333 444',
    topicKm: 'ម៉ាស៊ីនសម្ងួតកសិផលដោយកម្តៅព្រះអាទិត្យ',
    topicEn: 'Solar Thermal Agricultural Dryer',
    projectType: 'ផលិតផល',
    students: [
      { nameKm: 'វ៉ាន់ វិចិត្រ', nameEn: 'Vann Vichet', gender: 'ប្រុស', className: '11D' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
  }),
  makeDemoProject({
    id: 'prj_demo_06',
    campus: 'BT',
    code: 'Ch-TD-01',
    subjectKm: 'គីមីវិទ្យា',
    subjectEn: 'Chemistry',
    mentorId: 'usr_mentor_03',
    mentorNameKm: 'តាន់ ដានី',
    mentorNameEn: 'Tan Dany',
    mentorGender: 'ស្រី',
    mentorPhone: '015 222 888',
    topicKm: 'សាប៊ូលាងដៃធម្មជាតិពីសំបកក្រូច',
    topicEn: 'Natural Orange Peel Hand Soap',
    projectType: 'ផលិតផល',
    students: [
      { nameKm: 'ឈឹម រស្មី', nameEn: 'Chhim Reaksmey', gender: 'ស្រី', className: '10A' },
      { nameKm: 'អ៊ុក ដាវី', nameEn: 'Ouk Davy', gender: 'ស្រី', className: '10A' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
  }),
  makeDemoProject({
    id: 'prj_demo_07',
    campus: 'BT',
    code: 'Ch-TD-02',
    subjectKm: 'គីមីវិទ្យា',
    subjectEn: 'Chemistry',
    mentorId: 'usr_mentor_03',
    mentorNameKm: 'តាន់ ដានី',
    mentorNameEn: 'Tan Dany',
    mentorGender: 'ស្រី',
    mentorPhone: '015 222 888',
    topicKm: 'ការចម្រោះទឹកកខ្វក់ដោយធ្យូងសកម្មពីសំបកដូង',
    topicEn: 'Wastewater Filtration Using Coconut Shell Charcoal',
    projectType: 'ពិសោធន៍',
    students: [
      { nameKm: 'ជា សុខុម', nameEn: 'Chea Sokhom', gender: 'ប្រុស', className: '11B' },
    ],
    evalStatus: 'វាយតម្លៃដក២០ពិន្ទុ',
  }),
  makeDemoProject({
    id: 'prj_demo_08',
    campus: 'BT',
    code: 'Bi-MR-01',
    subjectKm: 'ជីវវិទ្យា',
    subjectEn: 'Biology',
    mentorId: 'usr_mentor_04',
    mentorNameKm: 'ម៉ៅ រដ្ឋា',
    mentorNameEn: 'Mao Ratha',
    mentorGender: 'ប្រុស',
    mentorPhone: '011 456 789',
    topicKm: 'ជីកំប៉ុសសរីរាង្គពីកាកសំណល់ផ្ទះបាយសាលារៀន',
    topicEn: 'Organic Compost from School Canteen Waste',
    projectType: 'ស្រាវជ្រាវ',
    students: [
      { nameKm: 'សាន ស្រីមុំ', nameEn: 'San Sreymom', gender: 'ស្រី', className: '10C' },
      { nameKm: 'គឹម ប៊ុនធឿន', nameEn: 'Kim Bunthoeun', gender: 'ប្រុស', className: '10C' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
  }),
  makeDemoProject({
    id: 'prj_demo_09',
    campus: 'BT',
    code: 'En-LB-01',
    subjectKm: 'ភាសាអង់គ្លេស',
    subjectEn: 'English',
    mentorId: 'usr_mentor_05',
    mentorNameKm: 'លឹម បុប្ផា',
    mentorNameEn: 'Lim Bopha',
    mentorGender: 'ស្រី',
    mentorPhone: '092 654 321',
    topicKm: 'ការនិយាយសាធារណៈអំពីបរិស្ថានបៃតង',
    topicEn: 'Public Speaking on Green Campus Sustainability',
    projectType: 'និយាយសាធារណៈ(អង់គ្លេស)',
    students: [
      { nameKm: 'ពេជ្រ ដានីកា', nameEn: 'Pich Danika', gender: 'ស្រី', className: '11E' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
  }),
  makeDemoProject({
    id: 'prj_demo_10',
    campus: 'BT',
    code: 'Kh-NP-01',
    subjectKm: 'អក្សរសាស្រ្តខ្មែរ',
    subjectEn: 'Khmer literature',
    mentorId: 'usr_mentor_06',
    mentorNameKm: 'នុត ពិសី',
    mentorNameEn: 'Nut Pisey',
    mentorGender: 'ស្រី',
    mentorPhone: '089 112 233',
    topicKm: 'ការប្រមូលចងក្រងរឿងនិទានប្រជាប្រិយខ្មែរឌីជីថល',
    topicEn: 'Digital Archive of Khmer Folktales',
    projectType: 'អ្នកនិពន្ធ',
    students: [
      { nameKm: 'យ៉ាន់ សុខា', nameEn: 'Yan Sokha', gender: 'ស្រី', className: '12A' },
      { nameKm: 'រស់ បញ្ញា', nameEn: 'Ros Panha', gender: 'ប្រុស', className: '12A' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
  }),
  makeDemoProject({
    id: 'prj_demo_11',
    campus: 'BT',
    code: 'Ma-PJ-01',
    subjectKm: 'គណិតវិទ្យា',
    subjectEn: 'Mathematics',
    mentorId: 'usr_sysadmin_01',
    mentorNameKm: 'ផៃ ចន',
    mentorNameEn: 'Phai John',
    mentorGender: 'ប្រុស',
    mentorPhone: '012 888 999',
    topicKm: 'គំរូស្ថិតិសម្រាប់ការវិភាគលទ្ធផលសិក្សាសិស្ស',
    topicEn: 'Statistical Modeling for Student Learning Analytics',
    projectType: 'ស្រាវជ្រាវ',
    students: [
      { nameKm: 'ឡុង វិសាល', nameEn: 'Long Visal', gender: 'ប្រុស', className: '12C' },
    ],
    evalStatus: 'វាយតម្លៃបាន',
  }),
  makeDemoProject({
    id: 'prj_demo_12',
    campus: 'BT',
    code: 'Bi-MR-02',
    subjectKm: 'ជីវវិទ្យា',
    subjectEn: 'Biology',
    mentorId: 'usr_mentor_04',
    mentorNameKm: 'ម៉ៅ រដ្ឋា',
    mentorNameEn: 'Mao Ratha',
    mentorGender: 'ប្រុស',
    mentorPhone: '011 456 789',
    topicKm: 'ការសិក្សាពីការដាំបន្លែអ៊ីដ្រូប៉ូនិកក្នុងថ្នាក់រៀន',
    topicEn: 'Classroom Hydroponic Vegetable Cultivation Study',
    projectType: 'ពិសោធន៍',
    students: [
      { nameKm: 'ទូច សុខន', nameEn: 'Touch Sokhon', gender: 'ប្រុស', className: '10D' },
    ],
    evalStatus: 'រង់ចាំពិនិត្យ',
  }),
];

const memoryCache = {
  users: null,
  projects: null,
  settings: null,
  support: null,
  mentorReports: null,
};

let firestoreCtx = null;
let secondaryAuthCtx = null;

/**
 * Initialize primary Firebase App, Auth, and Firestore lazily.
 * Can also be overridden in unit tests via dbAdapter._setTestFirebaseCtx().
 */
async function initFirebaseIfConfigured() {
  if (firestoreCtx) return firestoreCtx;
  if (!hasRealFirebaseKey()) return null;

  const [appMod, fsMod, authMod] = await Promise.all([
    import(`${FIREBASE_CDN_BASE}/firebase-app.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-firestore.js`),
    import(`${FIREBASE_CDN_BASE}/firebase-auth.js`),
  ]);

  const existing = appMod.getApps().find((a) => a.name === '[DEFAULT]');
  const app = existing || appMod.initializeApp(firebaseConfig);

  // Layer 1: Enable Firestore persistent local cache (IndexedDB offline queue + multi-tab sync)
  let db;
  let offlinePersistenceEnabled = false;
  try {
    if (typeof fsMod.initializeFirestore === 'function' && typeof fsMod.persistentLocalCache === 'function') {
      const tabManager =
        typeof fsMod.persistentMultipleTabManager === 'function'
          ? fsMod.persistentMultipleTabManager()
          : undefined;
      db = fsMod.initializeFirestore(app, {
        localCache: fsMod.persistentLocalCache(tabManager ? { tabManager } : {}),
      });
      offlinePersistenceEnabled = true;
    } else {
      db = fsMod.getFirestore(app);
    }
  } catch {
    db = fsMod.getFirestore(app);
    if (typeof fsMod.enableIndexedDbPersistence === 'function') {
      try {
        await fsMod.enableIndexedDbPersistence(db);
        offlinePersistenceEnabled = true;
      } catch {
        // Persistence already active in another tab or unsupported browser
      }
    }
  }

  const auth = authMod.getAuth(app);

  firestoreCtx = { app, db, auth, appMod, fsMod, authMod, offlinePersistenceEnabled };
  return firestoreCtx;
}

/**
 * Provision a new Firebase Auth account using a Secondary Firebase App instance
 * (`initializeApp(firebaseConfig, 'Secondary')`) so the logged-in system_admin
 * is NEVER signed out.
 */
export async function createAuthUserWithSecondaryApp(email, password) {
  if (isUsingDemoMode()) {
    return { provisionedInFirebaseAuth: false, reason: 'offline_mode' };
  }
  const ctx = await initFirebaseIfConfigured();
  if (!ctx) return { provisionedInFirebaseAuth: false, reason: 'no_firebase_key' };

  if (!secondaryAuthCtx) {
    const existingSec = ctx.appMod.getApps().find((a) => a.name === 'Secondary');
    const secApp = existingSec || ctx.appMod.initializeApp(firebaseConfig, 'Secondary');
    const secAuth = ctx.authMod.getAuth(secApp);
    secondaryAuthCtx = { secApp, secAuth };
  }

  const cred = await ctx.authMod.createUserWithEmailAndPassword(
    secondaryAuthCtx.secAuth,
    email,
    password
  );
  // Sign out the secondary app immediately to keep its auth state clean
  await ctx.authMod.signOut(secondaryAuthCtx.secAuth);
  return { provisionedInFirebaseAuth: true, uid: cred.user.uid };
}

function seedDemoStorageIfNeeded() {
  if (!localStorage.getItem(STORAGE_KEYS.users)) {
    localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(DEFAULT_DEMO_USERS));
  } else {
    // Ensure System Owner (ផៃ ចន) exists in existing v2 demo storage
    try {
      const existingUsers = JSON.parse(localStorage.getItem(STORAGE_KEYS.users) || '[]');
      const hasOwner = existingUsers.some(
        (u) => String(u.email || '').toLowerCase() === SYSTEM_OWNER_EMAIL
      );
      if (!hasOwner) {
        existingUsers.unshift(DEFAULT_DEMO_USERS[0]);
        localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(existingUsers));
      }
    } catch {
      // ignore
    }
  }
  if (!localStorage.getItem(STORAGE_KEYS.projects)) {
    localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify(DEFAULT_DEMO_PROJECTS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.settings)) {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(DEFAULT_DEMO_SETTINGS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.support)) {
    localStorage.setItem(STORAGE_KEYS.support, JSON.stringify([]));
  }
  if (!localStorage.getItem(STORAGE_KEYS.mentorReports)) {
    localStorage.setItem(STORAGE_KEYS.mentorReports, JSON.stringify([]));
  }
}

export function resetDemoStorage() {
  localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(DEFAULT_DEMO_USERS));
  localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify(DEFAULT_DEMO_PROJECTS));
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(DEFAULT_DEMO_SETTINGS));
  localStorage.setItem(STORAGE_KEYS.support, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.mentorReports, JSON.stringify([]));
  clearMemoryCache();
}

export function clearMemoryCache() {
  memoryCache.users = null;
  memoryCache.projects = null;
  memoryCache.settings = null;
  memoryCache.support = null;
  memoryCache.mentorReports = null;
}

/** On logout: drop cached cloud copies and unsaved drafts. Offline-mode data is the only copy, so it stays. */
export function clearSessionData() {
  try {
    const prefixes = [DRAFT_PREFIX, 'ngs_hub_cloud_cache_'];
    Object.keys(localStorage)
      .filter((key) => prefixes.some((p) => key.startsWith(p)))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // no localStorage in this context
  }
  clearMemoryCache();
}

const LOGOUT_STEP_TIMEOUT_MS = 4000;

/** True when the Firestore step finishes in time without an error. */
async function finishesInTime(promise) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), LOGOUT_STEP_TIMEOUT_MS);
  });
  const done = promise.then(() => true, () => false);
  const result = await Promise.race([done, timeout]);
  clearTimeout(timer);
  return result;
}

/** False while queued writes have not reached the server (offline): clearing the disk cache would lose them. */
export async function hasSyncedAllWrites() {
  if (!firestoreCtx) return true;
  return finishesInTime(firestoreCtx.fsMod.waitForPendingWrites(firestoreCtx.db));
}

/**
 * Delete Firestore's on-disk copy (IndexedDB) in this browser; nothing on the server changes.
 * False when it could not be removed (e.g. the app is still open in another tab). Reload the page afterwards.
 */
export async function clearFirestoreDiskCache() {
  if (!firestoreCtx?.offlinePersistenceEnabled) return true;
  const { db, fsMod } = firestoreCtx;
  firestoreCtx = null;
  return finishesInTime(fsMod.terminate(db).then(() => fsMod.clearIndexedDbPersistence(db)));
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Offline-mode write: this is the only copy, so a failed write must reach the user as a clear error. */
function writeLocalData(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error('Local storage write failed:', key, err);
    throw new Error('មិនអាចរក្សាទុកបានទេ ព្រោះទំហំផ្ទុកក្នុង Browser ពេញ ឬត្រូវបានបិទ។ ទិន្នន័យខ្លះប្រហែលបានរក្សាទុកហើយ — សូមទាញយក Backup រួចពិនិត្យឡើងវិញ។');
  }
}

function readCloudLocalCache(name) {
  try {
    const raw = localStorage.getItem(CLOUD_CACHE_KEYS[name]);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCloudLocalCache(name, data) {
  try {
    // A legacy stored passcode is never copied to the browser disk (the server record is not changed)
    const copy = name === 'users' ? data.map(({ passcode, ...user }) => user) : data;
    localStorage.setItem(CLOUD_CACHE_KEYS[name], JSON.stringify(copy));
  } catch (err) {
    // An outdated cache must not be served next time: drop it so the next load reads the server
    console.warn('Cloud cache not written:', name, err);
    try {
      localStorage.removeItem(CLOUD_CACHE_KEYS[name]);
    } catch {
      // storage unavailable
    }
  }
}

// M9: Firestore resolves a write only once the server has it, so offline the promise just waits
const WRITE_ACK_TIMEOUT_MS = 5000;
let queuedWrites = 0;
let syncListener = null;

/** Wait briefly for the server; a write still waiting is counted as queued and tracked until it is done. */
async function settleWrite(write, { collections = [], offlineShortcut = true } = {}) {
  const offline = offlineShortcut && typeof navigator !== 'undefined' && navigator.onLine === false;
  let timer;
  const queued = await Promise.race([
    write.then(() => false),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(true), offline ? 0 : WRITE_ACK_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  if (!queued) return;

  queuedWrites++;
  syncListener?.({ pending: queuedWrites });
  write.then(
    () => {
      queuedWrites--;
      syncListener?.({ pending: queuedWrites });
    },
    (error) => {
      // The server refused it: the cached copies show a change that was never stored
      queuedWrites--;
      for (const name of collections) {
        memoryCache[name] = null;
        try {
          localStorage.removeItem(CLOUD_CACHE_KEYS[name]);
        } catch {
          // storage unavailable
        }
      }
      syncListener?.({ pending: queuedWrites, error });
    }
  );
}

/**
 * Chunked Firestore writeBatch helper (chunks of 400 ops to stay safely under 500-op Firestore limit).
 */
async function commitChunkedBatch(ctx, operations = []) {
  const CHUNK_SIZE = 400;
  let batchesCommitted = 0;

  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = ctx.fsMod.writeBatch(ctx.db);
    for (const op of chunk) {
      batch.set(ctx.fsMod.doc(ctx.db, op.collectionName, op.docId), op.data, { merge: true });
    }
    await settleWrite(batch.commit(), {
      collections: Object.keys(FIRESTORE_COLLECTIONS).filter((n) => chunk.some((op) => op.collectionName === FIRESTORE_COLLECTIONS[n])),
    });
    batchesCommitted++;
  }
  return { totalDocs: operations.length, batchesCommitted };
}

// Disabled for data safety (audit C4): on a browser with no local data this uploads the demo
// records into production and overwrites the registration settings.
const CLOUD_MIGRATION_ENABLED = false;

// Disabled for data safety (audit C5): two people with the same name on one campus are treated as
// duplicates, and the deleted account's projects and committee slots are not moved.
const USER_DEDUPLICATION_ENABLED = false;

/**
 * One-click migration of all existing localStorage records (e.g. 263 imported projects,
 * user profiles, settings & support assignments) up to live Cloud Firestore via writeBatch.
 */
export async function migrateLocalDataToFirebase(actor) {
  if (!CLOUD_MIGRATION_ENABLED) {
    throw new Error('មុខងារបញ្ជូនទិន្នន័យ Local ឡើង Cloud ត្រូវបានបិទ ដើម្បីការពារទិន្នន័យ។');
  }
  if (!actor || actor.role !== 'system_admin') {
    throw new Error('មានតែអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) ប៉ុណ្ណោះដែលអាចបញ្ជូនទិន្នន័យឡើង Firebase បាន។');
  }
  const ctx = await initFirebaseIfConfigured();
  if (!ctx) {
    throw new Error('សូមបញ្ចូល Firebase apiKey ពិតប្រាកដនៅក្នុង js/firebase-config.js មុនពេលបញ្ជូនទិន្នន័យឡើង Cloud។');
  }

  seedDemoStorageIfNeeded();
  const localProjects = JSON.parse(localStorage.getItem(STORAGE_KEYS.projects) || '[]');
  const localUsers = JSON.parse(localStorage.getItem(STORAGE_KEYS.users) || '[]');
  const localSupport = JSON.parse(localStorage.getItem(STORAGE_KEYS.support) || '[]');
  const localSettings = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || 'null');

  const ops = [];

  for (const p of localProjects) {
    const id = p.id || generateId('prj');
    ops.push({ collectionName: FIRESTORE_COLLECTIONS.projects, docId: id, data: { ...p, id } });
  }
  for (const u of localUsers) {
    const id = u.id || generateId('usr');
    const cleanUser = { ...u, id };
    delete cleanUser.passcode; // Never upload plaintext demo passcodes to Firestore
    ops.push({ collectionName: FIRESTORE_COLLECTIONS.users, docId: id, data: cleanUser });
  }
  for (const s of localSupport) {
    const id = s.id || generateId('sup');
    ops.push({ collectionName: FIRESTORE_COLLECTIONS.support, docId: id, data: { ...s, id } });
  }
  if (localSettings) {
    ops.push({
      collectionName: FIRESTORE_COLLECTIONS.settings,
      docId: 'registration',
      data: { ...localSettings, id: 'registration' },
    });
  }

  const batchResult = await commitChunkedBatch(ctx, ops);
  clearMemoryCache();

  return {
    projectsCount: localProjects.length,
    usersCount: localUsers.length,
    supportCount: localSupport.length,
    settingsMigrated: Boolean(localSettings),
    ...batchResult,
  };
}

export const dbAdapter = {
  get isDemoMode() {
    return isUsingDemoMode();
  },

  _setTestFirebaseCtx(mockCtx) {
    firestoreCtx = mockCtx;
    secondaryAuthCtx = null;
  },

  /** Writes made here that the server has not confirmed yet. */
  get pendingWrites() {
    return queuedWrites;
  },

  onSyncChange(listener) {
    syncListener = listener;
  },

  /** Writes queued before the page was reloaded are still waiting in Firestore's disk queue. */
  async trackLeftoverWrites() {
    if (isUsingDemoMode()) return;
    const ctx = await initFirebaseIfConfigured();
    if (!ctx?.fsMod.waitForPendingWrites) return;
    await settleWrite(ctx.fsMod.waitForPendingWrites(ctx.db), { offlineShortcut: false });
  },

  /**
   * M11: create a project whose code no other project of the campus has. With `keepCode` a taken code
   * returns null; otherwise the next free number is used. Cloud mode needs a connection: the new document
   * id is built from campus + code and claimed in a transaction, so two people cannot both get it.
   */
  async createProject(record, { keepCode = false } = {}) {
    const campusKey = (c) => normalizeText(c).toUpperCase();
    const codeKey = (c) => normalizeText(c).toUpperCase();
    const campus = campusKey(record.campus);
    const [, prefix = '', digits = ''] = String(record.code).match(/^(.*?)(\d*)$/) || [];
    const codeAt = (step) =>
      step === 0 ? record.code : `${prefix}${String((Number(digits) || 0) + step).padStart(2, '0')}`;

    if (isUsingDemoMode()) {
      const list = await this.getCollection('projects', true);
      const taken = new Set(list.filter((p) => campusKey(p.campus) === campus).map((p) => codeKey(p.code)));
      let step = 0;
      while (taken.has(codeKey(codeAt(step)))) {
        if (keepCode) return null;
        step++;
      }
      return this.saveDoc('projects', { ...record, code: codeAt(step) });
    }

    for (let step = 0; step < 200; step++) {
      const code = codeAt(step);
      // Projects saved before this rule have random ids, so the code is also looked up on the server
      if (await this.isProjectCodeTaken(campus, code)) {
        if (keepCode) return null;
        continue;
      }
      const ctx = await initFirebaseIfConfigured();
      const baseId = `prj_code_${campus}_${encodeURIComponent(codeKey(code))}`;
      for (let n = 1; n <= 20; n++) {
        const id = n === 1 ? baseId : `${baseId}__${n}`;
        // A deleted project can leave mentor reports under its id; a new project must not inherit them
        const reports = await ctx.fsMod.getDocsFromServer(
          ctx.fsMod.query(
            ctx.fsMod.collection(ctx.db, FIRESTORE_COLLECTIONS.mentorReports),
            ctx.fsMod.where('projectId', '==', id)
          )
        );
        if (reports.docs.length > 0) continue;

        const data = { ...record, id, code };
        const ref = ctx.fsMod.doc(ctx.db, FIRESTORE_COLLECTIONS.projects, id);
        const holder = await ctx.fsMod.runTransaction(ctx.db, async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists()) return snap.data();
          tx.set(ref, data);
          return null;
        }).catch(async (err) => {
          // The rules may answer "denied" instead of retrying when the id was taken a moment ago
          const snap = err.code === 'permission-denied' ? await ctx.fsMod.getDoc(ref) : null;
          if (snap?.exists()) return snap.data();
          throw err;
        });
        if (!holder) {
          if (memoryCache.projects) {
            memoryCache.projects.push(data);
            writeCloudLocalCache('projects', memoryCache.projects);
          }
          return structuredClone(data);
        }
        // Someone else just took this code; an id whose project was renamed since is simply skipped
        if (campusKey(holder.campus) === campus && codeKey(holder.code) === codeKey(code)) break;
      }
      if (keepCode) return null;
    }
    throw new Error('មិនអាចបង្កើតកូដគម្រោងដែលមិនជាន់គ្នាបានទេ។ សូមផ្ទុកទំព័រឡើងវិញ រួចព្យាយាមម្តងទៀត។');
  },

  /** Read from the server: does another project of this campus use the code? */
  async isProjectCodeTaken(campus, code, excludeId = null) {
    const key = (v) => normalizeText(v).toUpperCase();
    let projects;
    if (isUsingDemoMode()) {
      projects = await this.getCollection('projects', true);
    } else {
      const ctx = await initFirebaseIfConfigured();
      const snap = await ctx.fsMod.getDocsFromServer(
        ctx.fsMod.query(
          ctx.fsMod.collection(ctx.db, FIRESTORE_COLLECTIONS.projects),
          ctx.fsMod.where('code', '==', code)
        )
      );
      projects = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    }
    return projects.some(
      (p) => p.id !== excludeId && key(p.campus) === key(campus) && key(p.code) === key(code)
    );
  },

  async getFirebaseAuth() {
    if (isUsingDemoMode()) return null;
    const ctx = await initFirebaseIfConfigured();
    return ctx ? { auth: ctx.auth, authMod: ctx.authMod } : null;
  },

  /** Cloud only: query profiles by email (the only users query rules allow before an account is linked). */
  async findUsersByEmail(email) {
    const ctx = await initFirebaseIfConfigured();
    const snap = await ctx.fsMod.getDocs(
      ctx.fsMod.query(
        ctx.fsMod.collection(ctx.db, FIRESTORE_COLLECTIONS.users),
        ctx.fsMod.where('email', '==', email)
      )
    );
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  },

  /** Cloud only: point ngs_auth_links/{uid} at an existing profile; skips the write when already correct. */
  async ensureAuthLink(uid, userId, email) {
    const ctx = await initFirebaseIfConfigured();
    const ref = ctx.fsMod.doc(ctx.db, AUTH_LINKS_COLLECTION, uid);
    const snap = await ctx.fsMod.getDoc(ref);
    if (snap.exists() && snap.data().userId === userId && snap.data().email === email) return;
    await ctx.fsMod.setDoc(ref, { userId, email, linkedAt: new Date().toISOString() });
  },

  async getCollection(name, forceRefresh = false) {
    if (!forceRefresh && memoryCache[name]) {
      return structuredClone(memoryCache[name]);
    }

    if (isUsingDemoMode()) {
      seedDemoStorageIfNeeded();
      const data = JSON.parse(localStorage.getItem(STORAGE_KEYS[name]) || '[]');
      memoryCache[name] = data;
      return structuredClone(data);
    }

    if (!forceRefresh) {
      const cached = readCloudLocalCache(name);
      if (Array.isArray(cached)) {
        memoryCache[name] = cached;
        return structuredClone(cached);
      }
    }

    const ctx = await initFirebaseIfConfigured();
    const fsColName = FIRESTORE_COLLECTIONS[name] || name;
    const snap = await ctx.fsMod.getDocs(ctx.fsMod.collection(ctx.db, fsColName));
    const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    memoryCache[name] = items;
    writeCloudLocalCache(name, items);
    return structuredClone(items);
  },

  async saveDoc(collectionName, docData) {
    const record = { ...docData, id: docData.id || generateId(collectionName.slice(0, 3)) };

    if (isUsingDemoMode()) {
      const list = await this.getCollection(collectionName);
      const idx = list.findIndex((item) => item.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      writeLocalData(STORAGE_KEYS[collectionName], list);
      memoryCache[collectionName] = list;
      return structuredClone(record);
    }

    const ctx = await initFirebaseIfConfigured();
    const fsColName = FIRESTORE_COLLECTIONS[collectionName] || collectionName;
    const cleanRecord = { ...record };
    if (collectionName === 'users') delete cleanRecord.passcode;

    await settleWrite(
      ctx.fsMod.setDoc(ctx.fsMod.doc(ctx.db, fsColName, cleanRecord.id), cleanRecord, { merge: true }),
      { collections: [collectionName] }
    );
    if (memoryCache[collectionName]) {
      const idx = memoryCache[collectionName].findIndex((i) => i.id === cleanRecord.id);
      if (idx >= 0) memoryCache[collectionName][idx] = cleanRecord;
      else memoryCache[collectionName].push(cleanRecord);
      writeCloudLocalCache(collectionName, memoryCache[collectionName]);
    }
    return structuredClone(cleanRecord);
  },

  /**
   * Read ONE document with the latest server state (Cloud: single getDoc read, bypassing caches).
   * Returns null when the document does not exist.
   */
  async getDocFresh(collectionName, docId) {
    if (isUsingDemoMode()) {
      const list = await this.getCollection(collectionName);
      const found = list.find((i) => i.id === docId);
      return found ? structuredClone(found) : null;
    }

    const ctx = await initFirebaseIfConfigured();
    const fsColName = FIRESTORE_COLLECTIONS[collectionName] || collectionName;
    const snap = await ctx.fsMod.getDoc(ctx.fsMod.doc(ctx.db, fsColName, docId));
    if (!snap.exists()) return null;
    const record = { ...snap.data(), id: snap.id };

    if (memoryCache[collectionName]) {
      const idx = memoryCache[collectionName].findIndex((i) => i.id === record.id);
      if (idx >= 0) memoryCache[collectionName][idx] = record;
      else memoryCache[collectionName].push(record);
      writeCloudLocalCache(collectionName, memoryCache[collectionName]);
    }
    return structuredClone(record);
  },

  /**
   * Merge ONLY the given fields into ONE existing document (single write; other fields are untouched).
   */
  async mergeDocFields(collectionName, docId, fields) {
    if (isUsingDemoMode()) {
      const list = await this.getCollection(collectionName);
      const idx = list.findIndex((i) => i.id === docId);
      if (idx < 0) throw new Error('រកមិនឃើញឯកសារទេ។');
      list[idx] = { ...list[idx], ...fields, id: docId };
      writeLocalData(STORAGE_KEYS[collectionName], list);
      memoryCache[collectionName] = list;
      return structuredClone(list[idx]);
    }

    const ctx = await initFirebaseIfConfigured();
    const fsColName = FIRESTORE_COLLECTIONS[collectionName] || collectionName;
    const cleanFields = { ...fields };
    delete cleanFields.id;
    if (collectionName === 'users') delete cleanFields.passcode;

    await settleWrite(ctx.fsMod.setDoc(ctx.fsMod.doc(ctx.db, fsColName, docId), cleanFields, { merge: true }), {
      collections: [collectionName],
    });

    let merged = { id: docId, ...cleanFields };
    if (memoryCache[collectionName]) {
      const idx = memoryCache[collectionName].findIndex((i) => i.id === docId);
      if (idx >= 0) {
        memoryCache[collectionName][idx] = { ...memoryCache[collectionName][idx], ...cleanFields };
        merged = memoryCache[collectionName][idx];
      } else {
        memoryCache[collectionName].push(merged);
      }
      writeCloudLocalCache(collectionName, memoryCache[collectionName]);
    }
    return structuredClone(merged);
  },

  async saveCollectionBatch(collectionName, docsArray) {
    if (isUsingDemoMode()) {
      const list = await this.getCollection(collectionName);
      const byId = new Map(list.map((i) => [i.id, i]));
      for (const d of docsArray) {
        const rec = { ...d, id: d.id || generateId(collectionName.slice(0, 3)) };
        byId.set(rec.id, rec);
      }
      const nextList = Array.from(byId.values());
      writeLocalData(STORAGE_KEYS[collectionName], nextList);
      memoryCache[collectionName] = nextList;
      return structuredClone(nextList);
    }

    const ctx = await initFirebaseIfConfigured();
    const fsColName = FIRESTORE_COLLECTIONS[collectionName] || collectionName;
    const ops = docsArray.map((d) => {
      const rec = { ...d, id: d.id || generateId(collectionName.slice(0, 3)) };
      if (collectionName === 'users') delete rec.passcode;
      return { collectionName: fsColName, docId: rec.id, data: rec };
    });
    await commitChunkedBatch(ctx, ops);
    return this.getCollection(collectionName, true);
  },

  /**
   * Merge ONLY the given fields into several existing documents. Each patch is { id, ...changedFields };
   * every other stored field is left as it is.
   */
  async mergeCollectionBatch(collectionName, patches) {
    if (!isUsingDemoMode()) return this.saveCollectionBatch(collectionName, patches); // Cloud writes already merge

    const list = await this.getCollection(collectionName);
    const byId = new Map(patches.map((p) => [p.id, p]));
    const next = list.map((item) => (byId.has(item.id) ? { ...item, ...byId.get(item.id) } : item));
    writeLocalData(STORAGE_KEYS[collectionName], next);
    memoryCache[collectionName] = next;
    return structuredClone(next);
  },

  async deleteDoc(collectionName, docId) {
    if (isUsingDemoMode()) {
      const list = await this.getCollection(collectionName);
      const filtered = list.filter((item) => item.id !== docId);
      writeLocalData(STORAGE_KEYS[collectionName], filtered);
      memoryCache[collectionName] = filtered;
      return true;
    }

    const ctx = await initFirebaseIfConfigured();
    const fsColName = FIRESTORE_COLLECTIONS[collectionName] || collectionName;
    await settleWrite(ctx.fsMod.deleteDoc(ctx.fsMod.doc(ctx.db, fsColName, docId)), { collections: [collectionName] });
    if (memoryCache[collectionName]) {
      memoryCache[collectionName] = memoryCache[collectionName].filter((i) => i.id !== docId);
      writeCloudLocalCache(collectionName, memoryCache[collectionName]);
    }
    return true;
  },

  /**
   * Read a whole collection from the server itself. Unlike getCollection, this fails when offline instead
   * of answering from a cached copy, so a backup is never silently old or partial.
   */
  async getCollectionFromServer(name) {
    if (isUsingDemoMode()) return this.getCollection(name, true);
    const ctx = await initFirebaseIfConfigured();
    const snap = await ctx.fsMod.getDocsFromServer(ctx.fsMod.collection(ctx.db, FIRESTORE_COLLECTIONS[name] || name));
    const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    memoryCache[name] = items;
    writeCloudLocalCache(name, items);
    return structuredClone(items);
  },

  async getSettingsFromServer() {
    if (isUsingDemoMode()) return this.getSettings(true);
    const ctx = await initFirebaseIfConfigured();
    const snap = await ctx.fsMod.getDocFromServer(ctx.fsMod.doc(ctx.db, FIRESTORE_COLLECTIONS.settings, 'registration'));
    return snap.exists() ? { ...snap.data(), id: snap.id } : { ...DEFAULT_DEMO_SETTINGS };
  },

  async getSettings(forceRefresh = false) {
    if (!forceRefresh && memoryCache.settings) {
      return structuredClone(memoryCache.settings);
    }

    if (isUsingDemoMode()) {
      seedDemoStorageIfNeeded();
      const data = JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || 'null') || { ...DEFAULT_DEMO_SETTINGS };
      memoryCache.settings = data;
      return structuredClone(data);
    }

    if (!forceRefresh) {
      const cached = readCloudLocalCache('settings');
      if (cached) {
        memoryCache.settings = cached;
        return structuredClone(cached);
      }
    }

    const ctx = await initFirebaseIfConfigured();
    const snap = await ctx.fsMod.getDoc(ctx.fsMod.doc(ctx.db, FIRESTORE_COLLECTIONS.settings, 'registration'));
    const data = snap.exists() ? { ...snap.data(), id: snap.id } : { ...DEFAULT_DEMO_SETTINGS };
    memoryCache.settings = data;
    writeCloudLocalCache('settings', data);
    return structuredClone(data);
  },

  async saveSettings(settingsData) {
    const record = {
      ...DEFAULT_DEMO_SETTINGS,
      ...settingsData,
      id: 'registration',
      updatedAt: new Date().toISOString(),
    };

    if (isUsingDemoMode()) {
      writeLocalData(STORAGE_KEYS.settings, record);
      memoryCache.settings = record;
      return structuredClone(record);
    }

    const ctx = await initFirebaseIfConfigured();
    await settleWrite(
      ctx.fsMod.setDoc(ctx.fsMod.doc(ctx.db, FIRESTORE_COLLECTIONS.settings, 'registration'), record, { merge: true }),
      { collections: ['settings'] }
    );
    memoryCache.settings = record;
    writeCloudLocalCache('settings', record);
    return structuredClone(record);
  },

  /**
   * Evaluator pools of the two committees (ngs_settings/committee_pools).
   * Shape: { general: { evaluatorIds }, self: { evaluatorIds, observers: [{ role, name }] } }.
   * Returns null when nothing has been saved yet.
   */
  async getCommitteePools() {
    if (isUsingDemoMode()) {
      return JSON.parse(localStorage.getItem('ngs_hub_committee_pools_v1') || 'null');
    }
    const ctx = await initFirebaseIfConfigured();
    const snap = await ctx.fsMod.getDoc(ctx.fsMod.doc(ctx.db, FIRESTORE_COLLECTIONS.settings, 'committee_pools'));
    return snap.exists() ? { ...snap.data() } : null;
  },

  async saveCommitteePools(pools) {
    const record = { ...pools, id: 'committee_pools', updatedAt: new Date().toISOString() };
    if (isUsingDemoMode()) {
      writeLocalData('ngs_hub_committee_pools_v1', record);
      return structuredClone(record);
    }
    const ctx = await initFirebaseIfConfigured();
    await settleWrite(
      ctx.fsMod.setDoc(ctx.fsMod.doc(ctx.db, FIRESTORE_COLLECTIONS.settings, 'committee_pools'), record, { merge: true }),
      { collections: ['settings'] }
    );
    return structuredClone(record);
  },

  async refreshAll() {
    clearMemoryCache();
    // Mentor reports carry photos: only drop the copy, so the report page reads them again when opened
    if (!isUsingDemoMode()) localStorage.removeItem(CLOUD_CACHE_KEYS.mentorReports);
    const [users, projects, settings, support] = await Promise.all([
      this.getCollection('users', true),
      this.getCollection('projects', true),
      this.getSettings(true),
      this.getCollection('support', true),
    ]);
    return { users, projects, settings, support };
  },
};

// ==================== LAYER 1: LOCAL DRAFT AUTO-SAVE MANAGER ====================
const DRAFT_PREFIX = 'ngs_hub_draft_v1_';

let draftOwnerId = '';

const draftStorageKey = (key) => `${DRAFT_PREFIX}${draftOwnerId ? `u_${draftOwnerId}__` : ''}${key}`;

function readDraft(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export const draftManager = {
  /** Drafts are kept per signed-in user. */
  setOwner(userId) {
    draftOwnerId = userId || '';
  },

  /** Returns null when the draft could not be stored. */
  saveDraft(key, data) {
    if (!key) return null;
    const envelope = {
      key,
      userId: draftOwnerId,
      data,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(draftStorageKey(key), JSON.stringify(envelope));
    } catch (err) {
      console.warn('Draft not saved:', key, err);
      return null;
    }
    return envelope;
  },

  /** Falls back to a draft saved before drafts were per user (it records no owner). */
  loadDraft(key) {
    if (!key) return null;
    return readDraft(draftStorageKey(key)) || readDraft(`${DRAFT_PREFIX}${key}`);
  },

  clearDraft(key) {
    if (!key) return;
    try {
      localStorage.removeItem(draftStorageKey(key));
      localStorage.removeItem(`${DRAFT_PREFIX}${key}`);
    } catch {
      // ignore
    }
  },

  hasDraft(key) {
    return this.loadDraft(key) !== null;
  },
};

// ==================== LAYER 3: FULL SYSTEM BACKUP & RESTORE (JSON) ====================
export async function buildFullBackupSnapshot(actor) {
  if (!actor || (actor.role !== 'system_admin' && actor.role !== 'project_lead')) {
    throw new Error('មានតែអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) ឬប្រធានគម្រោង (project_lead) ប៉ុណ្ណោះដែលអាចទាញយក Backup បាន។');
  }

  let projects, users, support, mentorReports, settings;
  try {
    [projects, users, support, mentorReports, settings] = await Promise.all([
      dbAdapter.getCollectionFromServer('projects'),
      dbAdapter.getCollectionFromServer('users'),
      dbAdapter.getCollectionFromServer('support'),
      dbAdapter.getCollectionFromServer('mentorReports'),
      dbAdapter.getSettingsFromServer(),
    ]);
  } catch (err) {
    throw new Error(`មិនអាចអានទិន្នន័យចុងក្រោយពី Server បានទេ ដូច្នេះ Backup មិនត្រូវបានបង្កើតទេ (${err.code || err.message})។`);
  }

  // Dedicated evaluation snapshot extracted from assigned/scored projects
  const evaluations = projects
    .filter(
      (p) =>
        p.evaluator1Id ||
        p.evaluator2Id ||
        p.score1 !== null && p.score1 !== undefined ||
        p.score2 !== null && p.score2 !== undefined
    )
    .map((p) => ({
      projectId: p.id,
      code: p.code || '',
      round: p.round || 'ជុំទី១',
      evalStatus: p.evalStatus || '',
      evaluator1Id: p.evaluator1Id || '',
      evaluator1Name: p.evaluator1Name || '',
      evaluator2Id: p.evaluator2Id || '',
      evaluator2Name: p.evaluator2Name || '',
      score1: p.score1 ?? null,
      comment1: p.comment1 || '',
      score2: p.score2 ?? null,
      comment2: p.comment2 || '',
      rawAverage: p.rawAverage ?? null,
      penalty: p.penalty ?? 0,
      finalScore: p.finalScore ?? null,
      result: p.result || '',
      rank: p.rank ?? null,
    }));

  const safeUsers = users.map((u) => {
    const copy = { ...u };
    if (!isUsingDemoMode()) delete copy.passcode;
    return copy;
  });

  return {
    schemaVersion: '1.0',
    app: 'NGS Project Hub',
    exportedAt: new Date().toISOString(),
    exportedBy: actor.nameKm || actor.nameEn || actor.email || 'admin',
    storageMode: isUsingDemoMode() ? 'local_offline' : 'firebase_cloud',
    collections: {
      ngs_projects: projects,
      ngs_users: safeUsers,
      ngs_evaluations: evaluations,
      ngs_support: support,
      ngs_mentor_reports: mentorReports,
      ngs_settings: settings,
    },
  };
}

export async function exportFullBackupJson(actor, label = 'Backup') {
  const snapshot = await buildFullBackupSnapshot(actor);
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const filename = `NGS_Project_Hub_${label}_${stamp}.json`;

  const jsonText = JSON.stringify(snapshot, null, 2);
  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    filename,
    snapshot,
    counts: {
      projects: snapshot.collections.ngs_projects.length,
      users: snapshot.collections.ngs_users.length,
      evaluations: snapshot.collections.ngs_evaluations.length,
      support: snapshot.collections.ngs_support.length,
      mentorReports: snapshot.collections.ngs_mentor_reports.length,
    },
  };
}

/**
 * Gate for every delete: download a full backup, then ask the user to confirm the file is there.
 * Throws (so nothing is deleted) if the backup fails or is not confirmed.
 */
export async function requireFullBackup(actor, confirmSaved) {
  const { filename } = await exportFullBackupJson(actor);
  if (!confirmSaved || !(await confirmSaved(filename))) {
    throw new Error('បានបោះបង់ការលុប — គ្មានទិន្នន័យណាត្រូវបានលុបទេ។');
  }
}

export function parseBackupJson(jsonInput) {
  let raw;
  try {
    raw = typeof jsonInput === 'string' ? JSON.parse(jsonInput) : jsonInput;
  } catch {
    throw new Error('ឯកសារ JSON មិនត្រឹមត្រូវទេ (Invalid JSON format)។');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('ទម្រង់ឯកសារ Backup មិនត្រឹមត្រូវទេ។');
  }

  const col = raw.collections && typeof raw.collections === 'object' ? raw.collections : raw;
  const ngs_projects = Array.isArray(col.ngs_projects) ? col.ngs_projects : [];
  const ngs_users = Array.isArray(col.ngs_users) ? col.ngs_users : [];
  const ngs_evaluations = Array.isArray(col.ngs_evaluations) ? col.ngs_evaluations : [];
  const ngs_support = Array.isArray(col.ngs_support) ? col.ngs_support : [];
  const ngs_mentor_reports = Array.isArray(col.ngs_mentor_reports) ? col.ngs_mentor_reports : []; // absent in older files
  const ngs_settings = col.ngs_settings && typeof col.ngs_settings === 'object' ? col.ngs_settings : null;

  if (
    ngs_projects.length === 0 &&
    ngs_users.length === 0 &&
    ngs_evaluations.length === 0 &&
    ngs_support.length === 0 &&
    ngs_mentor_reports.length === 0 &&
    !ngs_settings
  ) {
    throw new Error('មិនមានទិន្នន័យ NGS Project Hub នៅក្នុងឯកសារ Backup នេះទេ។');
  }

  return {
    valid: true,
    schemaVersion: raw.schemaVersion || '1.0',
    exportedAt: raw.exportedAt || '',
    exportedBy: raw.exportedBy || '',
    collections: {
      ngs_projects,
      ngs_users,
      ngs_evaluations,
      ngs_support,
      ngs_mentor_reports,
      ngs_settings,
    },
    counts: {
      projects: ngs_projects.length,
      users: ngs_users.length,
      evaluations: ngs_evaluations.length,
      support: ngs_support.length,
      mentorReports: ngs_mentor_reports.length,
      hasSettings: Boolean(ngs_settings),
    },
  };
}

/** JSON text with sorted keys, so the same value always compares equal. */
function stableJson(value) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v
  );
}

const recordStamp = (record) => String(record?.updatedAt || record?.createdAt || '');

/**
 * What a restore would do to the current data. Writes nothing.
 * `replacesRecords`: offline mode replaces whole records; Cloud mode merges fields into them.
 */
export function compareBackupWithCurrent(backup, current, { exportedAt = '', replacesRecords = false } = {}) {
  const result = { overwritten: 0, newer: 0, newerLabels: [], recreated: 0, keptOnlyCurrent: 0, settingsChange: false };
  let latestCurrent = '';

  for (const name of ['ngs_projects', 'ngs_users', 'ngs_support', 'ngs_mentor_reports']) {
    const now = new Map((current[name] || []).map((r) => [r.id, r]));
    const incoming = backup[name] || [];
    for (const r of now.values()) {
      if (recordStamp(r) > latestCurrent) latestCurrent = recordStamp(r);
    }
    for (const record of incoming) {
      const old = now.get(record.id);
      if (!old) {
        result.recreated++;
        continue;
      }
      const keys = Object.keys(replacesRecords ? { ...old, ...record } : record);
      if (keys.every((k) => stableJson(record[k]) === stableJson(old[k]))) continue;
      result.overwritten++;
      if (recordStamp(old) > recordStamp(record)) {
        result.newer++;
        result.newerLabels.push(old.code || old.nameKm || old.nameEn || old.id);
      }
    }
    const ids = new Set(incoming.map((r) => r.id));
    result.keptOnlyCurrent += [...now.keys()].filter((id) => !ids.has(id)).length;
  }

  const settings = backup.ngs_settings;
  if (settings) {
    const now = current.ngs_settings || {};
    result.settingsChange = Object.keys(settings).some(
      (k) => k !== 'id' && k !== 'updatedAt' && stableJson(settings[k]) !== stableJson(now[k])
    );
    if (recordStamp(now) > latestCurrent) latestCurrent = recordStamp(now);
  }

  result.fileIsOlder = !exportedAt || latestCurrent > exportedAt;
  return result;
}

/**
 * Restore a backup file. Before anything is written, the current data is downloaded as a PreRestore
 * file and `confirmRestore({ filename, comparison })` must return true. Returns null when it does not.
 */
export async function restoreFullBackupJson(parsedBackup, actor, { confirmRestore } = {}) {
  if (!actor || actor.role !== 'system_admin') {
    throw new Error('មានតែអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) ប៉ុណ្ណោះដែលអាចស្តារទិន្នន័យពី Backup បាន។');
  }

  const parsed = parsedBackup?.valid ? parsedBackup : parseBackupJson(parsedBackup);
  const { ngs_projects, ngs_users, ngs_evaluations, ngs_support, ngs_settings } = parsed.collections;
  const mentorReports = parsed.collections.ngs_mentor_reports || [];

  // Merge any standalone evaluation records back into matching projects by projectId
  const evalByProjectId = new Map(
    ngs_evaluations.filter((ev) => ev && ev.projectId).map((ev) => [ev.projectId, ev])
  );
  let evaluationsMerged = 0;
  const mergedProjects = ngs_projects.map((p) => {
    const ev = evalByProjectId.get(p.id);
    if (!ev) return p;
    evaluationsMerged++;
    return {
      ...p,
      evaluator1Id: p.evaluator1Id || ev.evaluator1Id || '',
      evaluator1Name: p.evaluator1Name || ev.evaluator1Name || '',
      evaluator2Id: p.evaluator2Id || ev.evaluator2Id || '',
      evaluator2Name: p.evaluator2Name || ev.evaluator2Name || '',
      score1: p.score1 ?? ev.score1 ?? null,
      comment1: p.comment1 || ev.comment1 || '',
      score2: p.score2 ?? ev.score2 ?? null,
      comment2: p.comment2 || ev.comment2 || '',
      rawAverage: p.rawAverage ?? ev.rawAverage ?? null,
      penalty: p.penalty ?? ev.penalty ?? 0,
      finalScore: p.finalScore ?? ev.finalScore ?? null,
      result: p.result || ev.result || '',
      rank: p.rank ?? ev.rank ?? null,
    };
  });

  // Throws (so nothing is written) if the current data cannot be read from the server
  const { filename, snapshot } = await exportFullBackupJson(actor, 'PreRestore');
  const comparison = compareBackupWithCurrent(
    { ...parsed.collections, ngs_projects: mergedProjects, ngs_mentor_reports: mentorReports },
    snapshot.collections,
    { exportedAt: parsed.exportedAt, replacesRecords: isUsingDemoMode() }
  );
  if (!confirmRestore || !(await confirmRestore({ filename, comparison }))) return null;

  if (mergedProjects.length > 0) {
    await dbAdapter.saveCollectionBatch('projects', mergedProjects);
  }
  if (ngs_users.length > 0) {
    await dbAdapter.saveCollectionBatch('users', ngs_users);
  }
  if (ngs_support.length > 0) {
    await dbAdapter.saveCollectionBatch('support', ngs_support);
  }
  // One at a time: reports carry photos, so a large batch would exceed Firestore's request size limit
  for (const report of mentorReports) {
    await dbAdapter.saveDoc('mentorReports', report);
  }
  if (ngs_settings) {
    await dbAdapter.saveSettings(ngs_settings);
  }

  clearMemoryCache();

  return {
    projectsRestored: mergedProjects.length,
    usersRestored: ngs_users.length,
    evaluationsMerged,
    supportRestored: ngs_support.length,
    mentorReportsRestored: mentorReports.length,
    settingsRestored: Boolean(ngs_settings),
  };
}

// ==================== USER DEDUPLICATION (SYSTEM ADMIN ONLY) ====================
const ROLE_PRIORITY = {
  system_admin: 400,
  project_lead: 300,
  vice_admin: 200,
  mentor: 100,
};

function scoreUserRecordPriority(u) {
  let score = ROLE_PRIORITY[u.role] || 50;
  const email = String(u.email || '').trim().toLowerCase();
  if (email === SYSTEM_OWNER_EMAIL) score += 1000;
  if (email && !email.startsWith('support.') && !email.startsWith('auto.')) score += 25;
  const subj = normalizeText(u.subjectKm);
  if (subj && subj !== 'ផ្សេងៗ' && subj !== '-') score += 15;
  if (normalizeText(u.nameEn)) score += 5;
  if (normalizeText(u.phone)) score += 5;
  if (normalizeText(u.projectTitle)) score += 5;
  return score;
}

/**
 * Pure planner that detects duplicate users by normalized (nameKm/name + campus) OR email,
 * selects the highest-priority primary record (preserving admin/lead/vice roles & real metadata),
 * and lists redundant duplicate IDs to remove.
 */
export function planUserDeduplication(users = []) {
  const n = users.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byNameCampus = new Map();
  const byEmail = new Map();

  users.forEach((u, idx) => {
    const nameKey = normalizeKhmerNameKey(u.nameKm || u.name || u.nameEn || '');
    const campusKey = normalizeText(u.campus || '').toUpperCase();
    if (nameKey) {
      const composite = `${nameKey}::${campusKey}`;
      if (byNameCampus.has(composite)) union(byNameCampus.get(composite), idx);
      else byNameCampus.set(composite, idx);
    }
    const emailKey = String(u.email || '').trim().toLowerCase();
    if (emailKey) {
      if (byEmail.has(emailKey)) union(byEmail.get(emailKey), idx);
      else byEmail.set(emailKey, idx);
    }
  });

  const groups = new Map();
  users.forEach((u, idx) => {
    const root = find(idx);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(u);
  });

  const toKeep = [];
  const toUpdatePrimary = [];
  const toDelete = [];
  const groupsWithDuplicates = [];

  for (const members of groups.values()) {
    if (members.length === 1) {
      toKeep.push(members[0]);
      continue;
    }

    const sorted = [...members].sort((a, b) => {
      const diff = scoreUserRecordPriority(b) - scoreUserRecordPriority(a);
      if (diff !== 0) return diff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    const primary = { ...sorted[0] };
    const dups = sorted.slice(1);
    let primaryChanged = false;

    for (const d of dups) {
      const dEmail = String(d.email || '').trim();
      const pEmail = String(primary.email || '').trim();
      if ((!pEmail || pEmail.startsWith('support.')) && dEmail && !dEmail.startsWith('support.')) {
        primary.email = dEmail;
        primaryChanged = true;
      }
      const pSubj = normalizeText(primary.subjectKm);
      const dSubj = normalizeText(d.subjectKm);
      if ((!pSubj || pSubj === 'ផ្សេងៗ') && dSubj && dSubj !== 'ផ្សេងៗ') {
        primary.subjectKm = dSubj;
        primaryChanged = true;
      }
      if (!normalizeText(primary.phone) && normalizeText(d.phone)) {
        primary.phone = d.phone;
        primaryChanged = true;
      }
      if (!normalizeText(primary.nameEn) && normalizeText(d.nameEn)) {
        primary.nameEn = d.nameEn;
        primaryChanged = true;
      }
      if (!normalizeText(primary.projectTitle) && normalizeText(d.projectTitle)) {
        primary.projectTitle = d.projectTitle;
        primaryChanged = true;
      }
      toDelete.push(d);
    }

    toKeep.push(primary);
    if (primaryChanged) toUpdatePrimary.push(primary);
    groupsWithDuplicates.push({ primary, duplicates: dups });
  }

  return {
    groupsWithDuplicates,
    toKeep,
    toUpdatePrimary,
    toDelete,
    removedCount: toDelete.length,
  };
}

/**
 * Remove redundant duplicate user records from Firestore & local cache (system_admin only).
 */
export async function deduplicateUsersInDb(actor) {
  if (!USER_DEDUPLICATION_ENABLED) {
    throw new Error('មុខងារសម្អាតគណនីជាន់គ្នាត្រូវបានបិទ ដើម្បីការពារទិន្នន័យ។');
  }
  if (!actor || actor.role !== 'system_admin') {
    throw new Error('មានតែអ្នកគ្រប់គ្រងប្រព័ន្ធ (system_admin) ប៉ុណ្ណោះដែលអាចសម្អាតគណនីជាន់គ្នាបាន។');
  }

  const users = await dbAdapter.getCollection('users', true);
  const plan = planUserDeduplication(users);

  if (plan.removedCount === 0) {
    return {
      removedCount: 0,
      updatedPrimaryCount: 0,
      remainingCount: users.length,
      removedNames: [],
    };
  }

  for (const primary of plan.toUpdatePrimary) {
    await dbAdapter.saveDoc('users', primary);
  }
  for (const dup of plan.toDelete) {
    await dbAdapter.deleteDoc('users', dup.id);
  }

  clearMemoryCache();
  return {
    removedCount: plan.removedCount,
    updatedPrimaryCount: plan.toUpdatePrimary.length,
    remainingCount: plan.toKeep.length,
    removedNames: plan.toDelete.map((d) => d.nameKm || d.name || d.email || d.id),
  };
}
