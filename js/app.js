/**
 * NGS Project Hub — Main Application Controller
 * Step 1 (Auth, RBAC, Projects, Lock System, Excel Import) +
 * Step 2 (Evaluator Auto-Assign, Support Committee, Scoring Workspace)
 */

import {
  BOOK_REPORT_RUBRIC,
  CAMPUSES,
  EVAL_PENDING,
  EVAL_READY,
  EVAL_REJECTED,
  EVAL_STATUSES,
  PROJECT_MODULE_KEYS,
  PROJECT_TYPES,
  QUICK_PENALTY,
  ROLES,
  ROUND_SCORING_GUIDANCE,
  SHORTLIST_STATUSES,
  SUBJECTS,
  VIDEO_PRESENTATION_RUBRIC,
  canonicalSubjectKm,
  getCommitteeModule,
  getModuleRubricHint,
  getProjectModuleMeta,
  getSubjectEn,
  inferProjectModule,
  isEligibleForEvaluation,
  matchModuleFromType,
  normalizeText,
  toSafeUrl,
} from './constants.js';
import {
  areaLineChart,
  columnChart,
  donutChart,
  initTooltips,
  replayCounts,
  setCount,
  toKhmerNumerals as toKhmerDigits,
} from './ui-effects.js';
import {
  dbAdapter,
  draftManager,
  exportFullBackupJson,
  isUsingDemoMode,
  parseBackupJson,
  resetDemoStorage,
  restoreFullBackupJson,
  setOfflineModeForced,
} from './firebase-config.js';
import {
  canAddProject,
  canBulkManageProjects,
  canDeleteProject,
  canEditEvalStatus,
  canEditProject,
  canEditSettings,
  canImportExcel,
  canManageCommittee,
  canManageProjects,
  canManageSystem,
  canManageUsers,
  canResetData,
  canScoreProject,
  canScreenProject,
  canViewAllScoring,
  canViewSettings,
  canSaveMentorReport,
  canViewUsers,
  changeOwnPassword,
  deleteUser,
  formatUserRoleTitleBadge,
  getCurrentUser,
  getUserEvaluatorSlot,
  isAdmin,
  isSupportForProject,
  isMentor,
  isRegistrationLocked,
  listUsers,
  login,
  loginOfflineDemo,
  loginWithGoogle,
  logout,
  resetUserPassword,
  saveUser,
  toSafePhotoUrl,
  updateOwnProfilePhoto,
  MAX_PHOTO_DATA_URL_LENGTH,
} from './auth.js';
import {
  RESET_CONFIRM_PHRASE,
  SUPPORT_NOTE_MAX,
  bulkApproveCompleteProjects,
  bulkUpdateSelectedProjects,
  computeProjectModuleRoundSummary,
  deleteProject,
  evaluateCompleteness,
  executeDataCleanup,
  generateProjectCode,
  listProjectsForUser,
  normalizeProjectRecord,
  previewDataCleanup,
  saveProject,
  stableStringify,
  submitPreliminaryScreening,
  updateProjectEvalStatus,
  updateProjectEvaluation,
  updateProjectReportLink,
} from './projects.js';
import {
  commitExcelImport,
  getImportPermissionProblem,
  commitFolderLinkImport,
  downloadSampleExcelTemplate,
  listRegistrationSheets,
  parseOfficialExcel,
  previewFolderLinkImport,
} from './importer.js';
import {
  applyBTSupportCommitteePreset,
  assignSupportCommittee,
  autoBalanceSupportCommittee,
  buildSupportSummaryGroups,
  computeEvaluatorWorkload,
  deduplicateUsersPool,
  getAllowedEvaluatorsForSlot,
  groupMentorsForSupport,
  isOwnSupportProject,
  loadCommitteePools,
  manualSwapEvaluator,
  runAutoAssignEvaluators,
  saveCommitteePool,
} from './evaluators.js';
import {
  computeRubricTotals,
  computeThreePartTotals,
  getScoringProgress,
  getScoringProjectsForUser,
  getScreeningProjectsForUser,
  getScreeningSummary,
  recalculateProjectScoreFields,
  recalculateRanksByRound,
  submitProjectScore,
} from './scoring.js';
import { getSelfEvalRubric, getThreePartRubric } from './rubrics.js';
import {
  createDefaultMentorReport,
  exportFullExcelWorkbook,
  getTemplateOrientation,
  loadReportSettings,
  renderMonthlyMentorReportHtml,
  paginateReport,
  renderOfficialReportHtml,
  saveReportSettings,
} from './reports.js';
import { formatKhmerDate, getTodayIsoDate } from './khmer-date.js';

// ==================== APP STATE ====================
const state = {
  user: null,
  users: [],
  projects: [], // visible projects for current user in Step 1 Projects view
  allProjects: [], // full list (normalized + ranked)
  supportAssignments: [],
  mentorReports: [],
  mentorReportsLoaded: false,
  settings: null,
  activeView: 'dashboard',
  dashCampus: '',
  dashRound: '',
  committeeTab: 'evaluators',
  activeReportTemplate: 'report1',
  reportSettings: loadReportSettings(),
  selectedProjectIds: new Set(),
  selectedEvaluatorIds: new Set(),
  selectedSelfEvaluatorIds: new Set(),
  committeePools: null,
  poolsInitialized: false,
  assignWarnings: [],
  selfAssignWarnings: [],
  selectedSupportIds: new Set(),
  importPreview: null,
  importBuffer: null,
  folderLinkPreview: null,
  folderLinkBuffer: null,
  // 3-Layer Zero Data-Loss & Backup state
  dirtyKeys: new Set(),
  pendingRestoreBackup: null,
  importInFlight: false,
  activeProjectDraftKey: null,
  activeProjectOriginal: null,
  activeProjectFormBase: null, // form values as first shown; only later changes are saved
  activeScoringBase: '',
  activeScoringDraftKey: null,
  activeMentorReportDraftKey: null,
  projectDraftTimer: null,
  scoringDraftTimer: null,
  mentorReportDraftTimer: null,
};

const VIEW_TITLES = {
  dashboard: '🏠 ទំព័រដើម (Dashboard)',
  projects: 'បញ្ជីគម្រោង (Projects)',
  users: 'គ្រប់គ្រងគណនីគ្រូដឹកនាំ (Users)',
  settings: 'ការកំណត់បើក / បិទការចុះឈ្មោះ (Lock System)',
  importer: 'នាំចូលទិន្នន័យ Excel (Official Importer)',
  committee: 'ចាត់តាំងគណៈកម្មការវាយតម្លៃ និងគាំទ្រ (Committee)',
  scoring: 'វាយតម្លៃ និងដាក់ពិន្ទុគម្រោង (Scoring Workspace)',
  'mentor-report': 'របាយការណ៍គ្រូដឹកនាំប្រចាំខែ (Monthly Mentor Report)',
  reports: 'បោះពុម្ពរបាយការណ៍ផ្លូវការ PDF & Export Excel',
};

// ==================== HELPERS ====================
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info', duration = 3800) {
  // M9: never announce "saved to Cloud" while the server has not confirmed it
  if (type === 'success' && dbAdapter.pendingWrites > 0) {
    message = `${message.replace(' លើ Cloud', '')} — 🕓 មិនទាន់ដល់ Cloud (រង់ចាំ Sync)`;
    type = 'warning';
  }
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), duration);
}

function storeReportSettings(settings) {
  return saveReportSettings(settings, () =>
    showToast('មិនអាចរក្សាទុកការកំណត់របាយការណ៍ក្នុង Browser បានទេ (ទំហំផ្ទុកពេញ) — ការកំណត់ប្រើបានតែពេលនេះ។', 'warning')
  );
}

function formatSyncTime(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return toKhmerDigits(d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
}

function setCloudSyncStatus(mode = 'saved', customText = '') {
  const el = $('cloud-sync-status');
  if (!el) return;
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const demo = isUsingDemoMode();
  const stamp = formatSyncTime();

  el.classList.remove('badge-sync-ok', 'badge-sync-saving', 'badge-sync-warn', 'badge-sync-offline');

  if (dbAdapter.pendingWrites > 0 && ['saved', 'offline', 'idle'].includes(mode)) {
    el.classList.add('badge-sync-warn');
    el.textContent = '🕓 រក្សាទុកក្នុងម៉ាស៊ីន — មិនទាន់ដល់ Cloud';
    return;
  }
  if (!online || mode === 'offline') {
    el.classList.add('badge-sync-offline');
    el.textContent = customText || '📡 គ្មានអ៊ីនធឺណិត (Offline Queue)';
    return;
  }
  if (mode === 'saving') {
    el.classList.add('badge-sync-saving');
    el.textContent = customText || '⏳ កំពុងរក្សាទុក...';
    return;
  }
  if (mode === 'unsaved') {
    el.classList.add('badge-sync-warn');
    el.textContent = customText || '🟠 មានការកែប្រែមិនទាន់រក្សាទុក';
    return;
  }
  if (mode === 'error') {
    el.classList.add('badge-sync-offline');
    el.textContent = customText || '❌ រក្សាទុកបរាជ័យ';
    return;
  }
  el.classList.add('badge-sync-ok');
  if (mode === 'idle') {
    el.textContent = '✅ រួចរាល់'; // nothing was written, so do not claim a save
    return;
  }
  el.textContent =
    customText ||
    (demo
      ? `✅ បានរក្សាទុកក្នុង Local រួចរាល់ (${stamp})`
      : `✅ បានរក្សាទុកលើ Cloud រួចរាល់ (${stamp})`);
}

// Dirty state is tracked per form/view key ('project' | 'scoring' | 'mentorReport'),
// so closing one modal never clears unsaved-change protection of another form.
function hasAnyUnsavedChanges() {
  return state.dirtyKeys.size > 0;
}

function markUnsavedChanges(dirty, key = 'general') {
  if (dirty) {
    state.dirtyKeys.add(key);
    setCloudSyncStatus('unsaved');
  } else {
    state.dirtyKeys.delete(key);
  }
}

function renderDraftStatusBanner(elId, message, styleClass = 'draft-saved', onDiscard = null) {
  const el = $(elId);
  if (!el) return;
  if (!message) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.className = `draft-status-bar ${styleClass}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>${
    onDiscard ? '<button type="button" class="btn btn-outline btn-sm discard-draft-btn">លុបព្រាង (Discard)</button>' : ''
  }`;
  if (onDiscard) {
    el.querySelector('.discard-draft-btn')?.addEventListener('click', onDiscard);
  }
}

function renderDraftFailedBanner(elId) {
  renderDraftStatusBanner(
    elId,
    '⚠️ មិនអាចរក្សាទុកព្រាងស្វ័យប្រវត្តិបានទេ (ទំហំផ្ទុកក្នុង Browser ពេញ ឬត្រូវបានបិទ) — សូមចុច "រក្សាទុក (Save)" មុនបិទ',
    'draft-recovered'
  );
}

/** Status badge after something was cancelled or discarded. */
function showIdleSyncStatus() {
  setCloudSyncStatus(hasAnyUnsavedChanges() ? 'unsaved' : 'idle');
}

const modalSnapshots = new Map();

function snapshotModalFields(id) {
  return JSON.stringify(
    Array.from($(id)?.querySelectorAll('input, select, textarea') || [], (el) =>
      el.type === 'checkbox' ? el.checked : el.value
    )
  );
}

function hasUnsavedModalEdits(id) {
  if (id === 'project-modal') return state.dirtyKeys.has('project');
  if (id === 'scoring-modal') return state.dirtyKeys.has('scoring');
  if (id === 'user-modal' || id === 'drive-link-modal') return modalSnapshots.get(id) !== snapshotModalFields(id);
  if (id === 'user-settings-modal') {
    return Boolean(
      pendingPhoto ||
        ['settings-current-password', 'settings-new-password', 'settings-confirm-password'].some((f) => $(f).value)
    );
  }
  return false;
}

function openModal(id) {
  $(id)?.classList.remove('hidden');
  modalSnapshots.set(id, snapshotModalFields(id));
}

function closeModal(id) {
  $(id)?.classList.add('hidden');
  // Never leave typed passwords behind in the closed modal
  if (id === 'user-settings-modal') resetPasswordForm();
  if (id === 'project-modal' || id === 'scoring-modal') {
    clearTimeout(state.projectDraftTimer);
    clearTimeout(state.scoringDraftTimer);
    state.dirtyKeys.delete(id === 'project-modal' ? 'project' : 'scoring');
    showIdleSyncStatus();
  }
}

/** For accidental closes (backdrop click, Escape): ask first when edits would be lost. */
function requestCloseModal(id) {
  if (hasUnsavedModalEdits(id) && !confirm('មានការកែប្រែមិនទាន់រក្សាទុក។ បិទផ្ទាំងនេះដោយមិនរក្សាទុកមែនទេ?')) return;
  closeModal(id);
}

function formatDateTime(iso) {
  if (!iso) return 'មិនមានកំណត់';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return toKhmerDigits(d.toLocaleString('km-KH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }));
}

function getEvalStatusBadgeClass(status) {
  if (status === 'វាយតម្លៃបាន') return 'badge-success';
  if (status === 'មិនអាចវាយតម្លៃបាន') return 'badge-danger';
  return 'badge-muted';
}

function renderPenaltyBadge(project) {
  return project.penalty ? `<span class="badge badge-danger">-${toKhmerDigits(project.penalty)} ពិន្ទុ</span>` : '';
}

function renderDriveLink(project, label = '📁 បើក Folder', className = 'btn btn-outline btn-sm') {
  const url = toSafeUrl(project.reportLink);
  return url
    ? `<a class="${className}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="របាយការណ៍ & វីដេអូ">${label}</a>`
    : '';
}

// ==================== POPULATE STATIC DROPDOWNS ====================
function populateDropdowns() {
  const campusOpts = CAMPUSES.map((c) => `<option value="${c.code}">${escapeHtml(c.nameKm)}</option>`).join('');
  $('filter-campus').innerHTML = `<option value="">សាខាទាំងអស់ (Campus)</option>${campusOpts}`;
  $('user-filter-campus').innerHTML = `<option value="">សាខាទាំងអស់</option>${campusOpts}`;
  $('proj-campus').innerHTML = campusOpts;
  $('usr-campus').innerHTML = campusOpts;
  $('import-campus').innerHTML = campusOpts;
  $('folder-link-campus').innerHTML = campusOpts;

  const subjectOpts = SUBJECTS.map(
    (s) => `<option value="${escapeHtml(s.km)}">${escapeHtml(s.km)} (${escapeHtml(s.code)})</option>`
  ).join('');
  $('filter-subject').innerHTML = `<option value="">មុខវិជ្ជាទាំងអស់ (Subject)</option>${subjectOpts}`;
  $('proj-subject-km').innerHTML = `<option value="">-- ជ្រើសរើសមុខវិជ្ជា --</option>${subjectOpts}`;
  $('usr-subject').innerHTML = `<option value="">-- ជ្រើសរើសមុខវិជ្ជា --</option>${subjectOpts}`;

  const typeOpts = PROJECT_TYPES.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
  $('filter-type').innerHTML = `<option value="">ប្រភេទគម្រោងទាំងអស់</option>${typeOpts}`;
  $('proj-type').innerHTML = `<option value="">-- ជ្រើសរើសប្រភេទគម្រោង --</option>${typeOpts}`;
  $('rep-project-type').innerHTML = `<option value="">ទាំងអស់</option>${typeOpts}`;

  $('filter-module').innerHTML = `<option value="">ម៉ូឌុលទាំងអស់ (Module)</option>${typeOpts}`;
  $('proj-module').innerHTML = `<option value="">-- ជ្រើសរើសម៉ូឌុល --</option>${typeOpts}`;

  $('proj-shortlist').innerHTML = SHORTLIST_STATUSES.map(
    (s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`
  ).join('');

  $('proj-eval-status').innerHTML = EVAL_STATUSES.map(
    (s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`
  ).join('');
}

/** Asked after the automatic backup download, before anything is deleted. */
function confirmBackupSaved(filename) {
  return confirm(`បានទាញយក Backup៖ ${filename}\nសូមពិនិត្យថាឯកសារនេះមាននៅក្នុង Downloads។\nចុច OK ដើម្បីលុប ឬ Cancel ដើម្បីបោះបង់។`);
}

/** Asked after the automatic pre-restore backup, before anything is written. */
function confirmRestoreAfterBackup({ filename, comparison: c }) {
  const lines = [`បានទាញយក Backup ទិន្នន័យបច្ចុប្បន្ន៖ ${filename}`, 'សូមពិនិត្យថាឯកសារនេះមាននៅក្នុង Downloads។', ''];
  if (c.fileIsOlder) lines.push('⚠️ ព្រមាន៖ ឯកសារ Backup នេះចាស់ជាងទិន្នន័យបច្ចុប្បន្ន (ឬគ្មានកាលបរិច្ឆេទ)។');
  if (c.newer) {
    const more = c.newerLabels.length > 5 ? ' …' : '';
    lines.push(`⚠️ កំណត់ត្រាថ្មីជាង ${c.newer} នឹងត្រូវសរសេរជាន់ដោយទិន្នន័យចាស់៖ ${c.newerLabels.slice(0, 5).join(', ')}${more}`);
  }
  lines.push(
    `• កំណត់ត្រាដែលនឹងត្រូវកែប្រែ៖ ${c.overwritten}`,
    `• កំណត់ត្រាដែលបច្ចុប្បន្នគ្មាន ហើយនឹងត្រូវបន្ថែម (អាចជាកំណត់ត្រាដែលបានលុប)៖ ${c.recreated}`,
    `• កំណត់ត្រាដែលគ្មានក្នុង Backup (រក្សាទុកដដែល)៖ ${c.keptOnlyCurrent}`
  );
  if (c.settingsChange) lines.push('• ការកំណត់ប្រព័ន្ធនឹងត្រូវផ្លាស់ប្តូរ');
  lines.push('', 'ចុច OK ដើម្បីស្តារ ឬ Cancel ដើម្បីបោះបង់។');
  const ok = confirm(lines.join('\n'));
  if (ok) setCloudSyncStatus('saving');
  return ok;
}

// ==================== AUTH & SHELL INIT ====================
function updateModeBadges() {
  const demo = isUsingDemoMode();
  const label = demo ? 'Local Offline Mode (localStorage)' : 'Firebase Cloud (ngs-project-hub)';
  $('login-mode-badge').textContent = label;
  $('storage-mode-pill').textContent = demo ? 'Local Offline Mode' : 'Firebase Live';
  $('reset-demo-btn')?.classList.toggle('hidden', !demo || !canManageSystem(state.user));
  setCloudSyncStatus(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved',
    demo ? '✅ Local Offline រួចរាល់' : '✅ បានរក្សាទុកលើ Cloud រួចរាល់'
  );
}

function syncBackupRestoreVisibility(user = state.user) {
  const canBackup = Boolean(user && (user.role === 'system_admin' || user.role === 'project_lead'));
  const canRestore = Boolean(user && user.role === 'system_admin');

  const backupCard = $('backup-restore-card');
  if (backupCard) {
    backupCard.classList.toggle('hidden', !canBackup);
    backupCard.style.display = canBackup ? 'block' : 'none';
  }

  const restoreSection = $('restore-json-section');
  if (restoreSection) {
    restoreSection.classList.toggle('hidden', !canRestore);
    restoreSection.style.display = canRestore ? 'inline-flex' : 'none';
  }
}

async function enterApp(user) {
  state.user = user;
  draftManager.setOwner(user.id);
  state.mentorReportsLoaded = false;
  dbAdapter.trackLeftoverWrites().catch((err) => console.warn('Pending writes check failed:', err));
  $('login-screen').classList.add('hidden');
  $('app-shell').classList.remove('hidden');

  renderAvatar($('sidebar-user-avatar'), user);
  $('sidebar-user-name').textContent = user.nameKm || user.nameEn;
  $('sidebar-user-role').textContent = formatUserRoleTitleBadge(user);

  // Role-based sidebar visibility
  $('nav-users').classList.toggle('hidden', !canViewUsers(user));
  $('nav-settings').classList.toggle('hidden', !canViewSettings(user));
  $('nav-importer').classList.toggle('hidden', !canImportExcel(user));
  $('nav-committee').classList.toggle('hidden', !canManageCommittee(user));
  $('nav-scoring').classList.remove('hidden'); // All roles can access Scoring Workspace (scoped by role)
  $('nav-reports').classList.toggle('hidden', !canManageCommittee(user));

  syncBackupRestoreVisibility(user);
  updateModeBadges();
  state.dashCampus = '';
  state.dashRound = '';
  scoringStageChosen = false; // the first Scoring view of this login picks the stage that fits the user's role
  scoringModule = 'general';
  await loadAllData(false);
  switchView('dashboard');
}

async function loadAllData(forceRefresh = false) {
  try {
    if (forceRefresh) {
      await dbAdapter.refreshAll();
    }
    const [settings, rawAllProjects, visibleProjects, users, supportAssignments] = await Promise.all([
      dbAdapter.getSettings(false),
      dbAdapter.getCollection('projects', false),
      listProjectsForUser(state.user, false),
      canViewUsers(state.user) ? listUsers(false) : Promise.resolve([]),
      canManageCommittee(state.user) ? dbAdapter.getCollection('support', false) : Promise.resolve([]),
    ]);

    state.settings = settings;
    state.allProjects = recalculateRanksByRound(rawAllProjects.map(normalizeProjectRecord));
    state.projects = visibleProjects.map(normalizeProjectRecord);
    state.users = users;
    state.supportAssignments = supportAssignments;
    // M10: reports carry photos, so they are loaded when the report page is opened
    if (forceRefresh) {
      state.mentorReportsLoaded = false;
      if (state.activeView === 'mentor-report') await ensureMentorReports();
    }

    // Default evaluator & support pools to all users on first load
    if (state.users.length > 0 && !state.poolsInitialized && canManageCommittee(state.user)) {
      // Saved pools (ngs_settings/committee_pools) win; with none saved the General pool starts as everyone
      try {
        state.committeePools = await loadCommitteePools();
      } catch (err) {
        console.error('Could not load committee pools:', err);
        state.committeePools = null;
      }
      const userIds = new Set(state.users.map((u) => u.id));
      const saved = state.committeePools;
      (saved?.general.evaluatorIds || []).filter((id) => userIds.has(id)).forEach((id) => state.selectedEvaluatorIds.add(id));
      (saved?.self.evaluatorIds || []).filter((id) => userIds.has(id)).forEach((id) => state.selectedSelfEvaluatorIds.add(id));
      if (!saved?.general.evaluatorIds.length) state.users.forEach((u) => state.selectedEvaluatorIds.add(u.id));
      state.poolsInitialized = Boolean(saved);
    }
    if (state.users.length > 0 && state.selectedSupportIds.size === 0) {
      state.users.slice(0, 3).forEach((u) => state.selectedSupportIds.add(u.id));
    }

    renderLockBanner();
    renderDashboardView();
    renderProjectsView();
    if (canViewUsers(state.user)) renderUsersView();
    if (canViewSettings(state.user)) renderSettingsView();
    if (canManageCommittee(state.user)) {
      renderCommitteeView();
      if (state.activeView === 'reports') renderReportsView();
    }
    renderScoringView();

    if (forceRefresh) {
      showToast('បានធ្វើបច្ចុប្បន្នភាពទិន្នន័យរួចរាល់!', 'success');
    }
  } catch (err) {
    console.error('loadAllData failed:', err);
    showToast(err.message || 'មានបញ្ហាក្នុងការទាញទិន្នន័យ', 'danger');
  }
}

// ==================== NAVIGATION & COLLAPSIBLE SIDEBAR ====================
const SIDEBAR_PREF_KEY = 'ngs_hub_sidebar_collapsed_v1';

function saveSidebarPref(collapsed) {
  try {
    localStorage.setItem(SIDEBAR_PREF_KEY, String(collapsed));
  } catch {
    // only a display preference
  }
}
const MOBILE_BREAKPOINT = 900;

function isMobileViewport() {
  return window.innerWidth <= MOBILE_BREAKPOINT;
}

function applyDesktopSidebarPreference() {
  const collapsed = localStorage.getItem(SIDEBAR_PREF_KEY) === 'true';
  $('app-shell').classList.toggle('sidebar-collapsed', collapsed);
  updateSidebarAria();
}

function updateSidebarAria() {
  const toggleBtn = $('open-sidebar-btn');
  if (!toggleBtn) return;
  const isOpen = isMobileViewport()
    ? $('sidebar').classList.contains('open')
    : !$('app-shell').classList.contains('sidebar-collapsed');
  toggleBtn.setAttribute('aria-expanded', String(isOpen));
}

function openMobileSidebar() {
  $('sidebar').classList.add('open');
  $('sidebar-backdrop').classList.add('visible');
  updateSidebarAria();
}

function closeMobileSidebar() {
  $('sidebar').classList.remove('open');
  $('sidebar-backdrop').classList.remove('visible');
  updateSidebarAria();
}

function toggleSidebar() {
  if (isMobileViewport()) {
    const isOpen = $('sidebar').classList.contains('open');
    if (isOpen) closeMobileSidebar();
    else openMobileSidebar();
  } else {
    const shell = $('app-shell');
    const nextCollapsed = !shell.classList.contains('sidebar-collapsed');
    shell.classList.toggle('sidebar-collapsed', nextCollapsed);
    saveSidebarPref(nextCollapsed);
    updateSidebarAria();
  }
}

function collapseSidebar() {
  if (isMobileViewport()) {
    closeMobileSidebar();
  } else {
    $('app-shell').classList.add('sidebar-collapsed');
    saveSidebarPref(true);
    updateSidebarAria();
  }
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.view-section').forEach((sec) => sec.classList.add('hidden'));
  $(`view-${viewName}`)?.classList.remove('hidden');

  document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  $('page-title').textContent = VIEW_TITLES[viewName] || 'NGS Project Hub';
  if (viewName === 'dashboard') renderDashboardView();
  if (viewName === 'users') renderUsersView();
  if (viewName === 'settings') {
    renderSettingsView();
    syncBackupRestoreVisibility(state.user);
  }
  if (viewName === 'committee' && canManageCommittee(state.user)) renderCommitteeView();
  if (viewName === 'scoring') renderScoringView();
  if (viewName === 'mentor-report') renderMentorReportView();
  if (viewName === 'reports' && canManageCommittee(state.user)) renderReportsView();

  if (isMobileViewport()) {
    closeMobileSidebar();
  }
  replayCounts($(`view-${viewName}`));
}

// ==================== LOCK BANNER & ENFORCEMENT ====================
function renderLockBanner() {
  const locked = isRegistrationLocked(state.settings);
  const lockBanner = $('lock-banner');
  const openBar = $('open-deadline-bar');

  if (locked) {
    lockBanner.classList.remove('hidden');
    openBar.classList.add('hidden');
    const reason = !state.settings?.isOpen
      ? ' — ប្រធានគម្រោងបានបិទការចុះឈ្មោះបណ្តោះអាសន្ន។'
      : ` — ផុតកំណត់ថ្ងៃទី ${formatDateTime(state.settings.deadline)}។`;
    const roleHint = isMentor(state.user) ? ' (គ្រូដឹកនាំអាចមើលបានតែប៉ុណ្ណោះ - Read-Only)' : ' (Admin នៅតែអាចកែប្រែបាន)';
    $('lock-banner-detail').textContent = `${reason}${roleHint}`;
  } else {
    lockBanner.classList.add('hidden');
    if (state.settings?.deadline) {
      openBar.classList.remove('hidden');
      $('open-deadline-detail').textContent = ` — ផុតកំណត់ថ្ងៃទី ${formatDateTime(state.settings.deadline)}`;
    } else {
      openBar.classList.add('hidden');
    }
  }

  const addBtn = $('add-project-btn');
  const allowed = canAddProject(state.user, state.settings);
  addBtn.classList.toggle('hidden', !allowed);
  addBtn.disabled = !allowed;

  const canBulk = canBulkManageProjects(state.user);
  $('bulk-approve-eval-btn').classList.toggle('hidden', !canEditEvalStatus(state.user));
  $('open-cleanup-modal-btn')?.classList.toggle('hidden', !canResetData(state.user));
  $('th-select-all')?.classList.toggle('hidden', !canBulk);
  if (!canBulk) {
    state.selectedProjectIds.clear();
    $('projects-bulk-bar')?.classList.add('hidden');
  }
}

// ==================== VIEW 0: HOME DASHBOARD ====================
function getDashboardProjects() {
  return state.projects.filter((p) => {
    if (state.dashCampus && p.campus !== state.dashCampus) return false;
    if (state.dashRound && (p.round || 'ជុំទី១') !== state.dashRound) return false;
    return true;
  });
}

/** Jump to Projects with only the given filters applied (all other filters cleared). */
function openProjectsFiltered({ module = '', completeness = '' } = {}) {
  $('filter-search').value = '';
  $('filter-round').value = state.dashRound;
  $('filter-campus').value = state.dashCampus;
  $('filter-subject').value = '';
  $('filter-type').value = '';
  $('filter-module').value = module;
  $('filter-completeness').value = completeness;
  switchView('projects');
  renderProjectsView();
}

function renderDashProgress(label, done, total, hint = '') {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return `<div class="dash-progress">
    <div class="dash-progress-head">
      <span>${escapeHtml(label)}</span>
      <strong>${toKhmerDigits(done)} / ${toKhmerDigits(total)} (${toKhmerDigits(pct)}%)</strong>
    </div>
    <div class="dash-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" data-tip="${escapeHtml(label)}៖ ${toKhmerDigits(done)} / ${toKhmerDigits(total)} (${toKhmerDigits(pct)}%)"><span style="width:${pct}%"></span></div>
    ${hint ? `<div class="small text-muted">${escapeHtml(hint)}</div>` : ''}
  </div>`;
}

function renderDashboardView() {
  if (!state.user || !$('view-dashboard')) return;
  const user = state.user;
  $('dash-user-name').textContent = user.nameKm || user.nameEn || '-';
  $('dash-user-role').textContent = formatUserRoleTitleBadge(user);

  const campusSel = $('dash-campus');
  if (campusSel && !campusSel.options.length) {
    campusSel.innerHTML = `<option value="">សាខាទាំងអស់ (Campus)</option>${CAMPUSES.map((c) => `<option value="${c.code}">${escapeHtml(c.nameKm)}</option>`).join('')}`;
  }
  campusSel.value = state.dashCampus;
  $('dash-round').value = state.dashRound;

  const list = getDashboardProjects();
  const total = list.length;
  const students = list.reduce((sum, p) => sum + (p.students?.length || 0), 0);
  const complete = list.filter((p) => p.isComplete).length;
  const scored = list.filter((p) => getScoringProgress(p).isComplete).length;
  const evalPct = total > 0 ? Math.round((scored / total) * 100) : 0;

  setCount($('dash-kpi-projects'), total);
  setCount($('dash-kpi-students'), students);
  setCount($('dash-kpi-eval'), [scored, total, evalPct], (s, t, p) => `${s} / ${t} (${p}%)`);
  setCount($('dash-kpi-complete'), complete);
  setCount($('dash-kpi-incomplete'), total - complete);
  renderDashboardCharts(list, complete);

  // Quick actions (role-aware)
  const isManager = canManageProjects(user);
  const actions = [];
  if (isManager) {
    actions.push({ view: 'projects', icon: '📋', label: 'បញ្ជីគម្រោង', desc: 'មើល និងគ្រប់គ្រងគម្រោងទាំងអស់' });
    if (canManageCommittee(user)) actions.push({ view: 'committee', icon: '⚖️', label: 'ចាត់តាំងគណៈកម្មការ', desc: 'គណៈកម្មការវាយតម្លៃ និងគាំទ្រ' });
    actions.push({ view: 'scoring', icon: '📝', label: 'វាយតម្លៃគម្រោង', desc: 'ដាក់ពិន្ទុ និងមើលចំណាត់ថ្នាក់' });
    if (canManageCommittee(user)) actions.push({ view: 'reports', icon: '🖨️', label: 'បោះពុម្ពរបាយការណ៍ PDF & Excel', desc: 'របាយការណ៍ផ្លូវការ ១–៩' });
    if (canImportExcel(user)) actions.push({ view: 'importer', icon: '📥', label: 'នាំចូល Excel (Import)', desc: 'នាំចូលគម្រោង និងតំណ Folder' });
  } else {
    actions.push({ view: 'projects', icon: '📋', label: 'គម្រោងរបស់ខ្ញុំ', desc: 'គម្រោងដែលខ្ញុំជាគ្រូដឹកនាំ' });
    actions.push({ view: 'scoring', icon: '📝', label: 'វាយតម្លៃគម្រោង', desc: 'គម្រោងដែលបានចាត់តាំងឱ្យខ្ញុំវាយតម្លៃ' });
    actions.push({ view: 'mentor-report', icon: '📄', label: 'របាយការណ៍គ្រូដឹកនាំ', desc: 'របាយការណ៍ប្រចាំខែ' });
  }
  $('dash-quick-actions').innerHTML = actions
    .map((a) => `<button type="button" class="dash-quick-card" data-dash-go="${a.view}">
      <span class="dash-quick-icon">${a.icon}</span>
      <span class="dash-quick-text"><strong>${escapeHtml(a.label)}</strong><small>${escapeHtml(a.desc)}</small></span>
    </button>`)
    .join('');

  // Module breakdown
  const byModule = computeProjectModuleRoundSummary(list).byModule;
  const keys = byModule[''] ? [...PROJECT_MODULE_KEYS, ''] : PROJECT_MODULE_KEYS;
  const maxCount = Math.max(1, ...keys.map((k) => byModule[k] || 0));
  $('dash-modules').innerHTML = keys
    .map((k) => {
      const n = byModule[k] || 0;
      return `<button type="button" class="dash-module-row" data-dash-module="${escapeHtml(k)}" data-tip="${escapeHtml(k || 'មិនទាន់កំណត់')}៖ ${toKhmerDigits(n)} គម្រោង">
        <span class="badge ${getProjectModuleMeta(k).badgeClass} dash-module-name">${escapeHtml(k || 'មិនទាន់កំណត់')}</span>
        <span class="dash-bar dash-bar-thin"><span style="width:${Math.round((n / maxCount) * 100)}%"></span></span>
        <strong class="dash-module-count">${toKhmerDigits(n)}</strong>
      </button>`;
    })
    .join('');

  // System readiness
  const withLink = list.filter((p) => /^https?/i.test(String(p.reportLink || '').trim())).length;
  const committeeReady = list.filter((p) => p.evaluator1Id && p.evaluator2Id).length;
  const eligible = list.filter((p) => isEligibleForEvaluation(p.evalStatus));
  const eligibleScored = eligible.filter((p) => getScoringProgress(p).isComplete).length;
  $('dash-readiness').innerHTML =
    renderDashProgress('គម្រោងមានតំណភ្ជាប់ Google Drive', withLink, total) +
    renderDashProgress('គម្រោងបានចាត់តាំងគណៈកម្មការវាយតម្លៃគ្រប់ ២ នាក់', committeeReady, total) +
    renderDashProgress('គម្រោងបានដាក់ពិន្ទុរួចរាល់', eligibleScored, eligible.length, 'រាប់តែគម្រោងដែលអាចវាយតម្លៃបាន');
}

function renderDashboardCharts(list, complete) {
  $('dash-chart-complete').innerHTML = donutChart(
    [
      { label: 'ពេញលេញ', value: complete, color: '#2f5bd3', colorEnd: '#5b8cff', attr: 'data-dash-complete="complete"' },
      { label: 'មិនទាន់ពេញលេញ', value: list.length - complete, color: '#ea580c', colorEnd: '#fb923c', attr: 'data-dash-complete="incomplete"' },
    ],
    { unit: 'គម្រោង', centerLabel: 'ពេញលេញ' }
  );

  const bySubject = new Map();
  list.forEach((p) => {
    const key = p.subjectKm || 'មិនទាន់កំណត់';
    bySubject.set(key, (bySubject.get(key) || 0) + 1);
  });
  const subjectOrder = SUBJECTS.map((s) => s.km);
  const rank = (km) => (subjectOrder.includes(km) ? subjectOrder.indexOf(km) : subjectOrder.length);
  $('dash-chart-subjects').innerHTML = columnChart(
    [...bySubject].sort(([a], [b]) => rank(a) - rank(b)).map(([label, value]) => ({ label, value })),
    { unit: 'គម្រោង' }
  );

  // Managers only: mentors must not see scores for the projects they mentor
  const showScores = canViewAllScoring(state.user);
  $('dash-score-card').classList.toggle('hidden', !showScores);
  if (!showScores) {
    $('dash-chart-scores').innerHTML = '';
    return;
  }
  const buckets = Array.from({ length: 10 }, (_, i) => ({
    label: `${toKhmerDigits(i * 10)}-${toKhmerDigits(i === 9 ? 100 : i * 10 + 9)}`,
    value: 0,
  }));
  list.forEach((p) => {
    if (!isEligibleForEvaluation(p.evalStatus) || p.finalScore === null || p.finalScore === undefined) return;
    buckets[Math.min(9, Math.max(0, Math.floor(p.finalScore / 10)))].value += 1;
  });
  $('dash-chart-scores').innerHTML = areaLineChart(buckets, { unit: 'គម្រោង', tipLabel: 'ពិន្ទុ' });
}

function bindDashboardEvents() {
  $('dash-campus').addEventListener('change', (e) => { state.dashCampus = e.target.value; renderDashboardView(); });
  $('dash-round').addEventListener('change', (e) => { state.dashRound = e.target.value; renderDashboardView(); });
  $('view-dashboard').addEventListener('click', (e) => {
    const go = e.target.closest('[data-dash-go]');
    if (go) {
      if (go.dataset.dashGo === 'projects') openProjectsFiltered();
      else switchView(go.dataset.dashGo);
      return;
    }
    const mod = e.target.closest('[data-dash-module]');
    if (mod) return openProjectsFiltered({ module: mod.dataset.dashModule });
    const comp = e.target.closest('[data-dash-complete]');
    if (comp) openProjectsFiltered({ completeness: comp.dataset.dashComplete });
  });
  const brand = $('topbar-brand');
  const goHome = () => { if (state.user) switchView('dashboard'); };
  brand.addEventListener('click', goHome);
  brand.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); }
  });
}

// ==================== VIEW 1: PROJECTS ====================
function getFilteredProjects() {
  const q = $('filter-search').value.trim().toLowerCase();
  const round = $('filter-round').value;
  const mod = $('filter-module')?.value || '';
  const campus = $('filter-campus').value;
  const subject = $('filter-subject').value;
  const type = $('filter-type').value;
  const comp = $('filter-completeness').value;

  return state.projects.filter((p) => {
    if (round && p.round !== round) return false;
    if (mod && p.module !== mod) return false;
    if (campus && p.campus !== campus) return false;
    if (subject && p.subjectKm !== subject) return false;
    if (type && p.projectType !== type) return false;
    if (comp === 'complete' && !p.isComplete) return false;
    if (comp === 'incomplete' && p.isComplete) return false;

    if (q) {
      const studentNames = (p.students || []).map((s) => `${s.nameKm} ${s.nameEn}`).join(' ');
      const haystack = `${p.code} ${p.topicKm} ${p.topicEn} ${p.mentorNameKm} ${p.mentorNameEn} ${p.subjectKm} ${studentNames}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function updateProjectsBulkBar() {
  const canBulk = canBulkManageProjects(state.user);
  const bar = $('projects-bulk-bar');
  if (!bar) return;
  if (!canBulk || state.selectedProjectIds.size === 0) {
    bar.classList.add('hidden');
  } else {
    bar.classList.remove('hidden');
    $('bulk-selected-count').textContent = `បានជ្រើសរើស៖ ${toKhmerDigits(state.selectedProjectIds.size)} គម្រោង`;
  }
  const visibleList = getFilteredProjects();
  const selectAllCb = $('projects-select-all');
  if (selectAllCb) {
    selectAllCb.checked = visibleList.length > 0 && visibleList.every((p) => state.selectedProjectIds.has(p.id));
  }
}

function renderProjectsView() {
  const list = getFilteredProjects();
  const completeCount = list.filter((p) => p.isComplete).length;
  const totalStudents = list.reduce((sum, p) => sum + (p.students?.length || 0), 0);
  const canBulk = canBulkManageProjects(state.user);

  // Drop stale selected IDs that no longer exist
  const validIds = new Set(state.projects.map((p) => p.id));
  for (const id of Array.from(state.selectedProjectIds)) {
    if (!validIds.has(id)) state.selectedProjectIds.delete(id);
  }

  setCount($('stat-total-projects'), list.length);
  setCount($('stat-complete-projects'), completeCount);
  setCount($('stat-incomplete-projects'), list.length - completeCount);
  setCount($('stat-total-students'), totalStudents);
  const modRound = computeProjectModuleRoundSummary(list);
  if ($('stat-modules')) {
    // '' counts projects whose type is empty or not official; shown only when present.
    const keys = modRound.byModule[''] ? [...PROJECT_MODULE_KEYS, ''] : PROJECT_MODULE_KEYS;
    $('stat-modules').innerHTML = keys
      .map((k) => `<span class="badge ${getProjectModuleMeta(k).badgeClass}">${escapeHtml(k || 'មិនទាន់កំណត់')}៖ <span class="muol-num">${toKhmerDigits(modRound.byModule[k] || 0)}</span></span>`)
      .join('');
  }
  if ($('stat-round-1')) $('stat-round-1').innerHTML = `ជុំទី១៖ <span class="muol-num">${toKhmerDigits(modRound.byRound['ជុំទី១'] || 0)}</span>`;
  if ($('stat-round-2')) $('stat-round-2').innerHTML = `ជុំទី២៖ <span class="muol-num">${toKhmerDigits(modRound.byRound['ជុំទី២'] || 0)}</span>`;
  $('th-select-all')?.classList.toggle('hidden', !canBulk);

  const tbody = $('projects-tbody');
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${canBulk ? 11 : 10}" class="empty-cell">មិនមានគម្រោងត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ។</td></tr>`;
    updateProjectsBulkBar();
    return;
  }

  const allowEvalStatusEdit = canEditEvalStatus(state.user);

  tbody.innerHTML = list
    .map((p) => {
      const canEdit = canEditProject(state.user, p, state.settings);
      const canDel = canDeleteProject(state.user, p, state.settings);
      const studentPreview = (p.students || [])
        .map((s) => escapeHtml(s.nameKm || s.nameEn))
        .slice(0, 2)
        .join(', ');
      const extraCount = (p.students?.length || 0) > 2 ? ` +${toKhmerDigits(p.students.length - 2)}` : '';

      const compBadge = p.isComplete
        ? `<span class="badge badge-success">ពេញលេញ</span>`
        : `<span class="badge badge-warning">មិនទាន់ពេញលេញ</span>`;

      const evalControl = allowEvalStatusEdit
        ? `<select class="input-control inline-select proj-eval-status-select" data-id="${escapeHtml(p.id)}">
            ${EVAL_STATUSES.map(
              (st) => `<option value="${escapeHtml(st)}" ${p.evalStatus === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
            ).join('')}
          </select>
          <button type="button" class="btn btn-sm ${p.penalty === QUICK_PENALTY ? 'btn-danger' : 'btn-outline'}" data-action="toggle-penalty" data-id="${escapeHtml(p.id)}" aria-pressed="${p.penalty === QUICK_PENALTY}" title="បើក / បិទ ការដក ២០ ពិន្ទុ">ដក២០ពិន្ទុ</button>
          ${p.penalty && p.penalty !== QUICK_PENALTY ? renderPenaltyBadge(p) : ''}`
        : `<span class="badge ${getEvalStatusBadgeClass(p.evalStatus)}">${escapeHtml(p.evalStatus)}</span>${renderPenaltyBadge(p)}`;

      const driveLink = renderDriveLink(p);
      const driveCell = driveLink
        ? `<div class="action-btns">${driveLink}${canEdit ? `<button type="button" class="btn btn-ghost btn-sm" data-action="edit-drive-link" data-id="${escapeHtml(p.id)}" title="កែតំណភ្ជាប់">✏️</button>` : ''}</div>`
        : canEdit
        ? `<button type="button" class="btn btn-outline btn-sm" data-action="edit-drive-link" data-id="${escapeHtml(p.id)}">+ ដាក់តំណភ្ជាប់</button>`
        : '<span class="text-muted small">មិនទាន់មានតំណភ្ជាប់</span>';

      const selectCell = canBulk
        ? `<td style="text-align:center;"><input type="checkbox" class="proj-row-checkbox" data-id="${escapeHtml(p.id)}" ${state.selectedProjectIds.has(p.id) ? 'checked' : ''} /></td>`
        : '';

      return `
        <tr>
          ${selectCell}
          <td><span class="code-chip">${escapeHtml(p.code)}</span></td>
          <td>
            <span class="badge badge-info">${escapeHtml(p.campus)}</span>
            <div class="topic-en">${escapeHtml(p.round || 'ជុំទី១')}</div>
          </td>
          <td>
            <div>${escapeHtml(p.subjectKm)}</div>
            <div class="topic-en">${escapeHtml(p.subjectEn)}</div>
          </td>
          <td>
            <div class="topic-km">${escapeHtml(p.topicKm || '-')}</div>
            <div class="topic-en">${escapeHtml(p.topicEn || '')}</div>
          </td>
          <td>
            <span class="badge ${getProjectModuleMeta(p.module).badgeClass}">${escapeHtml(p.module || p.projectType || '-')}</span>
          </td>
          <td>
            <div>${escapeHtml(p.mentorNameKm || '-')}</div>
            <div class="topic-en">${escapeHtml(p.mentorNameEn || '')}</div>
          </td>
          <td>
            <strong>${toKhmerDigits(p.students?.length || 0)} នាក់</strong>
            <div class="topic-en">${studentPreview}${extraCount}</div>
          </td>
          <td style="white-space:nowrap;">${driveCell}</td>
          <td>
            <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-start;">
              ${evalControl}
              ${compBadge}
            </div>
          </td>
          <td>
            <div class="action-btns">
              <button class="btn btn-ghost btn-sm" data-action="view-project" data-id="${escapeHtml(p.id)}" title="មើលលម្អិត">👁</button>
              ${canEdit ? `<button class="btn btn-ghost btn-sm" data-action="edit-project" data-id="${escapeHtml(p.id)}" title="កែប្រែ">✏️</button>` : ''}
              ${canDel ? `<button class="btn btn-ghost btn-sm text-danger" data-action="delete-project" data-id="${escapeHtml(p.id)}" title="លុប">🗑</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
  updateProjectsBulkBar();
}

// ==================== PROJECT FORM MODAL ====================
let openRequestId = 0; // only the newest click opens a form

/** Read one project from the server before an edit form opens, so it never starts from an old copy. */
async function openWithLatestProject(id, open) {
  const requestId = ++openRequestId;
  try {
    const doc = await dbAdapter.getDocFresh('projects', id);
    if (!doc) throw new Error('រកមិនឃើញគម្រោងទេ។ សូមចុច Refresh។');
    if (requestId !== openRequestId) return;
    const rank = state.allProjects.find((p) => p.id === id)?.rank ?? null;
    open({ ...recalculateProjectScoreFields(doc), rank });
  } catch (err) {
    showToast(err.message || 'មិនអាចទាញទិន្នន័យគម្រោងបានទេ', 'danger');
  }
}

function createStudentRowHtml(student = {}, idx = 0) {
  return `
    <div class="student-row-card" data-student-row>
      <div class="student-row-top">
        <span>សិស្សទី ${idx + 1}</span>
        ${idx > 0 ? `<button type="button" class="btn btn-ghost btn-sm text-danger remove-student-btn">លុប</button>` : ''}
      </div>
      <div class="form-grid-4">
        <input type="text" class="input-control st-name-km" placeholder="ឈ្មោះសិស្ស (ខ្មែរ)" value="${escapeHtml(student.nameKm || '')}" />
        <input type="text" class="input-control st-name-en" placeholder="Student Name (EN)" value="${escapeHtml(student.nameEn || '')}" />
        <select class="input-control st-gender">
          <option value="ប្រុស" ${student.gender === 'ប្រុស' ? 'selected' : ''}>ប្រុស</option>
          <option value="ស្រី" ${student.gender === 'ស្រី' ? 'selected' : ''}>ស្រី</option>
        </select>
        <input type="text" class="input-control st-class" placeholder="ថ្នាក់ (ឧ. 11A)" value="${escapeHtml(student.className || '')}" />
      </div>
    </div>
  `;
}

function collectStudentsFromForm() {
  const rows = document.querySelectorAll('#students-container [data-student-row]');
  return Array.from(rows).map((row) => ({
    nameKm: row.querySelector('.st-name-km').value.trim(),
    nameEn: row.querySelector('.st-name-en').value.trim(),
    gender: row.querySelector('.st-gender').value,
    className: row.querySelector('.st-class').value.trim(),
  }));
}

function refreshStudentRowLabelsAndPreview() {
  const rows = document.querySelectorAll('#students-container [data-student-row]');
  rows.forEach((row, i) => {
    const label = row.querySelector('.student-row-top span');
    if (label) label.textContent = `សិស្សទី ${toKhmerDigits(i + 1)}`;
  });
  $('add-student-row-btn').disabled = rows.length >= 4;

  const students = collectStudentsFromForm();
  const filledCount = students.filter((s) => s.nameKm || s.nameEn).length;
  $('proj-student-count-label').textContent = `${toKhmerDigits(filledCount)} នាក់`;

  const draft = {
    subjectKm: $('proj-subject-km').value,
    topicKm: $('proj-topic-km').value,
    topicEn: $('proj-topic-en').value,
    projectType: $('proj-type').value,
    students,
  };
  const { isComplete, missingFields } = evaluateCompleteness(draft);
  const bar = $('proj-completeness-preview');
  if (isComplete) {
    bar.className = 'completeness-bar badge-success';
    bar.textContent = '✓ ព័ត៌មានគម្រោងពេញលេញ (Complete)';
  } else {
    bar.className = 'completeness-bar badge-warning';
    bar.textContent = `⚠ មិនទាន់ពេញលេញ — នៅខ្វះ៖ ${missingFields.join(', ')}`;
  }
}

function refreshAutoCode() {
  const subjectKm = $('proj-subject-km').value;
  const mentorNameEn = $('proj-mentor-en').value;
  const projId = $('proj-id').value || null;
  if (!subjectKm) return;
  $('proj-code').value = generateProjectCode(subjectKm, mentorNameEn, state.allProjects, projId);
}

function collectProjectFormDraft() {
  return {
    campus: $('proj-campus').value,
    round: $('proj-round').value,
    module: $('proj-module')?.value || '',
    evalStatus: $('proj-eval-status').value,
    code: $('proj-code').value,
    subjectKm: $('proj-subject-km').value,
    subjectEn: $('proj-subject-en').value,
    mentorId: $('proj-mentor-select')?.value || '',
    mentorNameKm: $('proj-mentor-km').value,
    mentorNameEn: $('proj-mentor-en').value,
    mentorGender: $('proj-mentor-gender').value,
    mentorPhone: $('proj-mentor-phone').value,
    topicKm: $('proj-topic-km').value,
    topicEn: $('proj-topic-en').value,
    projectType: $('proj-type').value,
    reportLink: $('proj-report-link').value,
    shortList: $('proj-shortlist').value,
    students: collectStudentsFromForm(),
  };
}

function applyProjectFormValues(source) {
  if (!source) return;
  if (source.campus) $('proj-campus').value = source.campus;
  if (source.round) $('proj-round').value = source.round;
  if ($('proj-module')) $('proj-module').value = inferProjectModule(source.module, source.projectType);
  if (source.subjectKm !== undefined) $('proj-subject-km').value = source.subjectKm;
  $('proj-subject-en').value = source.subjectEn || getSubjectEn($('proj-subject-km').value);
  if (source.projectType !== undefined) $('proj-type').value = matchModuleFromType(source.projectType);
  if (source.shortList) $('proj-shortlist').value = source.shortList;
  if (source.evalStatus) $('proj-eval-status').value = source.evalStatus;
  if (source.mentorId && $('proj-mentor-select')) $('proj-mentor-select').value = source.mentorId;
  if (source.mentorNameKm !== undefined) $('proj-mentor-km').value = source.mentorNameKm;
  if (source.mentorNameEn !== undefined) $('proj-mentor-en').value = source.mentorNameEn;
  if (source.mentorGender) $('proj-mentor-gender').value = source.mentorGender;
  if (source.mentorPhone !== undefined) $('proj-mentor-phone').value = source.mentorPhone;
  if (source.topicKm !== undefined) $('proj-topic-km').value = source.topicKm;
  if (source.topicEn !== undefined) $('proj-topic-en').value = source.topicEn;
  if (source.reportLink !== undefined) $('proj-report-link').value = source.reportLink;
  if (source.code) $('proj-code').value = source.code;
  const students = source.students?.length ? source.students : [{}];
  $('students-container').innerHTML = students.map((st, idx) => createStudentRowHtml(st, idx)).join('');
  refreshStudentRowLabelsAndPreview();
}

/**
 * What a saved draft should put back into the form: only the fields the user had edited, on top of the
 * latest values. Returns null when there is nothing to restore, false when an old draft is out of date.
 */
function draftValuesToRestore(envelope, project, formBase) {
  const { __base: draftBase, ...draft } = envelope.data;
  if (!project) return draft;
  if (!draftBase) {
    // Drafts saved before this version hold the whole form, so trust them only if nothing changed since
    return String(envelope.updatedAt) > String(project.updatedAt || '') ? draft : false;
  }
  const edited = Object.entries(draft).filter(
    ([key, value]) => stableStringify(value) !== stableStringify(draftBase[key])
  );
  return edited.length ? { ...formBase, ...Object.fromEntries(edited) } : null;
}

function scheduleProjectDraftSave() {
  if (!state.activeProjectDraftKey) return;
  markUnsavedChanges(true, 'project');
  clearTimeout(state.projectDraftTimer);
  state.projectDraftTimer = setTimeout(() => {
    const saved = draftManager.saveDraft(state.activeProjectDraftKey, {
      ...collectProjectFormDraft(),
      __base: state.activeProjectFormBase,
    });
    if (saved) {
      renderDraftStatusBanner(
        'project-draft-status',
        `💾 បានរក្សាទុកព្រាងស្វ័យប្រវត្តិក្នុងម៉ាស៊ីន (Auto-Draft ${formatSyncTime(saved.updatedAt)})`,
        'draft-saved'
      );
    } else {
      renderDraftFailedBanner('project-draft-status');
    }
  }, 1000);
}

function openProjectModal(project = null, skipDraftCheck = false) {
  const isEdit = Boolean(project);
  state.activeProjectOriginal = project;
  state.activeProjectDraftKey = isEdit ? `project_${project.id}` : 'project_new';
  clearTimeout(state.projectDraftTimer);
  state.dirtyKeys.delete('project');
  renderDraftStatusBanner('project-draft-status', '');

  $('project-modal-title').textContent = isEdit ? `កែប្រែគម្រោង (${project.code})` : 'ចុះឈ្មោះគម្រោងថ្មី';
  $('project-form').reset();
  $('proj-id').value = project?.id || '';

  const mentorWrap = $('admin-mentor-select-wrap');
  if (canManageProjects(state.user)) {
    mentorWrap.classList.remove('hidden');
    const mentorOpts = state.users
      .map(
        (u) =>
          `<option value="${escapeHtml(u.id)}">${escapeHtml(u.nameKm)} (${escapeHtml(u.nameEn)}) — ${escapeHtml(u.campus)}</option>`
      )
      .join('');
    $('proj-mentor-select').innerHTML = `<option value="">-- ជ្រើសរើសដើម្បីបំពេញស្វ័យប្រវត្តិ --</option>${mentorOpts}`;
    $('proj-mentor-select').value = project?.mentorId || '';
  } else {
    mentorWrap.classList.add('hidden');
  }

  $('proj-campus').value = project?.campus || state.user.campus || 'BT';
  $('proj-round').value = project?.round || 'ជុំទី១';
  if ($('proj-module')) $('proj-module').value = inferProjectModule(project?.module, project?.projectType);
  $('proj-subject-km').value = project?.subjectKm || (isMentor(state.user) ? state.user.subjectKm || '' : '');
  $('proj-subject-en').value = project?.subjectEn || getSubjectEn($('proj-subject-km').value);
  $('proj-type').value = matchModuleFromType(project?.projectType);
  $('proj-shortlist').value = project?.shortList || 'រង់ចាំពិនិត្យ';
  $('proj-shortlist').disabled = !isAdmin(state.user);
  $('proj-eval-status').value = project?.evalStatus || 'រង់ចាំពិនិត្យ';
  $('proj-eval-status').disabled = !canEditEvalStatus(state.user);

  if (project) {
    $('proj-mentor-km').value = project.mentorNameKm || '';
    $('proj-mentor-en').value = project.mentorNameEn || '';
    $('proj-mentor-gender').value = project.mentorGender || 'ប្រុស';
    $('proj-mentor-phone').value = project.mentorPhone || '';
  } else if (isMentor(state.user)) {
    $('proj-mentor-km').value = state.user.nameKm || '';
    $('proj-mentor-en').value = state.user.nameEn || '';
    $('proj-mentor-gender').value = state.user.gender || 'ប្រុស';
    $('proj-mentor-phone').value = state.user.phone || '';
  }

  $('proj-topic-km').value = project?.topicKm || '';
  $('proj-topic-en').value = project?.topicEn || '';
  $('proj-report-link').value = project?.reportLink || '';

  if (project?.code) {
    $('proj-code').value = project.code;
  } else {
    refreshAutoCode();
  }

  const students = project?.students?.length ? project.students : [{}];
  $('students-container').innerHTML = students.map((st, idx) => createStudentRowHtml(st, idx)).join('');
  refreshStudentRowLabelsAndPreview();
  state.activeProjectFormBase = isEdit ? collectProjectFormDraft() : null;

  // Layer 1: Automatic Draft Recovery if browser closed unexpectedly
  if (!skipDraftCheck) {
    const existingDraft = draftManager.loadDraft(state.activeProjectDraftKey);
    const restored = existingDraft?.data
      ? draftValuesToRestore(existingDraft, project, state.activeProjectFormBase)
      : null;
    if (restored === false) {
      renderDraftStatusBanner(
        'project-draft-status',
        'ℹ️ មិនបានស្តារព្រាងចាស់ទេ ព្រោះគម្រោងនេះត្រូវបានកែប្រែបន្ទាប់ពីព្រាងនោះ។',
        'draft-saved'
      );
    } else if (restored) {
      applyProjectFormValues(restored);
      markUnsavedChanges(true, 'project');
      renderDraftStatusBanner(
        'project-draft-status',
        `♻️ បានស្តារទិន្នន័យព្រាង (Draft) ស្វ័យប្រវត្តិពីម៉ោង ${formatSyncTime(existingDraft.updatedAt)} — សូមចុច "រក្សាទុកទិន្នន័យ (Save)" ដើម្បីរក្សាទុកលើ Cloud`,
        'draft-recovered',
        () => {
          draftManager.clearDraft(state.activeProjectDraftKey);
          openProjectModal(state.activeProjectOriginal, true);
          showIdleSyncStatus();
          showToast('បានលុបទិន្នន័យព្រាងរួចរាល់!', 'info');
        }
      );
    }
  }

  openModal('project-modal');
}

function openProjectDetailModal(project) {
  $('detail-modal-title').textContent = `គម្រោង ${project.code} — ${project.campus} (${project.round || 'ជុំទី១'})`;
  const studentsRows = (project.students || [])
    .map(
      (s, i) => `
      <tr>
        <td>${toKhmerDigits(i + 1)}</td>
        <td>${escapeHtml(s.nameKm)}</td>
        <td>${escapeHtml(s.nameEn)}</td>
        <td>${escapeHtml(s.gender)}</td>
        <td>${escapeHtml(s.className)}</td>
      </tr>`
    )
    .join('');

  $('project-detail-body').innerHTML = `
    <div class="detail-grid">
      <div class="detail-item"><div class="detail-label">កូដគម្រោង / សាខា / ជុំ</div><div class="detail-value">${escapeHtml(project.code)} (${escapeHtml(project.campus)}) • ${escapeHtml(project.round || 'ជុំទី១')}</div></div>
      <div class="detail-item"><div class="detail-label">មុខវិជ្ជា</div><div class="detail-value">${escapeHtml(project.subjectKm)} — ${escapeHtml(project.subjectEn)}</div></div>
      <div class="detail-item"><div class="detail-label">ប្រធានបទ (ខ្មែរ)</div><div class="detail-value">${escapeHtml(project.topicKm || '-')}</div></div>
      <div class="detail-item"><div class="detail-label">Project Topic (EN)</div><div class="detail-value">${escapeHtml(project.topicEn || '-')}</div></div>
      <div class="detail-item"><div class="detail-label">ប្រភេទគម្រោង</div><div class="detail-value">${escapeHtml(project.projectType || '-')}</div></div>
      <div class="detail-item"><div class="detail-label">គ្រូដឹកនាំ</div><div class="detail-value">${escapeHtml(project.mentorNameKm)} (${escapeHtml(project.mentorNameEn)}) • ${escapeHtml(project.mentorPhone || '-')}</div></div>
      <div class="detail-item"><div class="detail-label">ការងារគម្រោង / ស្ថានភាព</div><div class="detail-value">${escapeHtml(project.evalStatus)} ${renderPenaltyBadge(project)} • ${project.isComplete ? 'ពេញលេញ' : 'មិនទាន់ពេញលេញ'}</div></div>
      <div class="detail-item"><div class="detail-label">តំណភ្ជាប់របាយការណ៍</div><div class="detail-value">${renderDriveLink(project, '📁 បើក Folder', '') || 'មិនទាន់មាន'}</div></div>
    </div>
    <h4 style="margin-bottom:8px;">បញ្ជីសិស្សចូលរួម (${toKhmerDigits(project.students?.length || 0)} នាក់)</h4>
    <div class="table-responsive">
      <table class="data-table">
        <thead><tr><th>#</th><th>ឈ្មោះ (ខ្មែរ)</th><th>Name (EN)</th><th>ភេទ</th><th>ថ្នាក់</th></tr></thead>
        <tbody>${studentsRows || '<tr><td colspan="5" class="empty-cell">គ្មានសិស្ស</td></tr>'}</tbody>
      </table>
    </div>
  `;
  openModal('project-detail-modal');
}

function openDriveLinkModal(project) {
  $('drive-link-modal-title').textContent = `តំណភ្ជាប់ Drive — ${project.code}`;
  $('drive-link-proj-id').value = project.id;
  $('drive-link-input').value = project.reportLink || '';
  openModal('drive-link-modal');
  $('drive-link-input').focus();
}

function showDuplicateModal(conflicts) {
  $('duplicate-list').innerHTML = conflicts
    .map(
      (c) => `
      <div class="duplicate-item">
        <div><strong>សិស្សទី ${c.studentIndex}: ${escapeHtml(c.enteredName)}</strong></div>
        <div>មានឈ្មោះរួចហើយក្នុងគម្រោង <strong>${escapeHtml(c.existingProjectCode)}</strong> — ${escapeHtml(c.existingProjectTopic)}</div>
        <div class="small text-muted">គ្រូដឹកនាំ៖ ${escapeHtml(c.existingMentorName)}</div>
      </div>`
    )
    .join('');
  openModal('duplicate-modal');
}

// ==================== VIEW 2: USERS MANAGEMENT ====================
function renderUsersView() {
  const q = $('user-filter-search').value.trim().toLowerCase();
  const role = $('user-filter-role').value;
  const campus = $('user-filter-campus').value;
  const canEdit = canManageUsers(state.user);

  $('add-user-btn').classList.toggle('hidden', !canEdit);

  const filtered = state.users.filter((u) => {
    if (role && u.role !== role) return false;
    if (campus && u.campus !== campus) return false;
    if (q) {
      const hay = `${u.nameKm} ${u.nameEn} ${u.email} ${u.phone} ${u.subjectKm}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = $('users-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">មិនមានគណនីទេ។</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((u) => {
      const roleMeta = ROLES[u.role] || ROLES.mentor;
      const titleHtml = u.projectTitle ? `<div class="topic-en">${escapeHtml(u.projectTitle)}</div>` : '';
      const canDeleteTarget = canEdit && u.id !== state.user.id && u.role !== 'system_admin';
      return `
        <tr>
          <td>
            <div class="topic-km">${escapeHtml(u.nameKm)}</div>
            <div class="topic-en">${escapeHtml(u.nameEn)}</div>
          </td>
          <td>${escapeHtml(u.gender || '-')}</td>
          <td>${escapeHtml(u.email)}</td>
          <td>${escapeHtml(u.phone || '-')}</td>
          <td>${escapeHtml(u.subjectKm || '-')}</td>
          <td><span class="badge badge-info">${escapeHtml(u.campus || '-')}</span></td>
          <td>
            <span class="badge ${roleMeta.badgeClass}">${escapeHtml(roleMeta.labelKm)}</span>
            ${titleHtml}
          </td>
          <td>
            ${
              canEdit
                ? `<div class="action-btns">
                    <button class="btn btn-ghost btn-sm" data-action="edit-user" data-id="${escapeHtml(u.id)}" title="កែប្រែ">✏️</button>
                    ${isUsingDemoMode() ? `<button class="btn btn-ghost btn-sm" data-action="reset-pass" data-id="${escapeHtml(u.id)}" title="កំណត់ពាក្យសម្ងាត់ឡើងវិញ">🔑</button>` : ''}
                    ${canDeleteTarget ? `<button class="btn btn-ghost btn-sm text-danger" data-action="delete-user" data-id="${escapeHtml(u.id)}" title="លុប">🗑</button>` : ''}
                  </div>`
                : '<span class="text-muted small">Read-Only</span>'
            }
          </td>
        </tr>
      `;
    })
    .join('');
}

function openUserModal(user = null) {
  $('user-modal-title').textContent = user ? 'កែប្រែគណនីអ្នកប្រើប្រាស់' : 'បន្ថែមគណនីថ្មី';
  $('user-form').reset();
  $('usr-id').value = user?.id || '';
  $('usr-name-km').value = user?.nameKm || '';
  $('usr-name-en').value = user?.nameEn || '';
  $('usr-email').value = user?.email || '';
  $('usr-password').value = '';
  // Cloud Mode: an existing account's password cannot be changed from here
  const passwordLocked = Boolean(user) && !isUsingDemoMode();
  $('usr-password').disabled = passwordLocked;
  $('usr-password').classList.toggle('hidden', passwordLocked);
  $('usr-password-cloud-note').classList.toggle('hidden', !passwordLocked);
  $('usr-gender').value = user?.gender || 'ប្រុស';
  $('usr-phone').value = user?.phone || '';
  $('usr-campus').value = user?.campus || 'BT';
  $('usr-subject').value = user?.subjectKm || '';
  $('usr-role').value = user?.role || 'mentor';
  if ($('usr-project-title')) $('usr-project-title').value = user?.projectTitle || '';
  openModal('user-modal');
}

// ==================== VIEW 3: SETTINGS & LOCK ====================
function renderSettingsView() {
  const editable = canEditSettings(state.user);
  const isSysAdmin = canManageSystem(state.user);
  const s = state.settings || { isOpen: true, deadline: '' };

  $('setting-is-open').checked = Boolean(s.isOpen);
  $('setting-is-open').disabled = !editable;
  $('setting-deadline').value = s.deadline || '';
  $('setting-deadline').disabled = !editable;
  $('settings-actions').classList.toggle('hidden', !editable);
  $('reset-demo-btn')?.classList.toggle('hidden', !isUsingDemoMode() || !isSysAdmin);

  // Layer 3: Backup (system_admin & project_lead) and Restore (system_admin only)
  syncBackupRestoreVisibility(state.user);

  updateSettingsStatusPreview();
}

function updateSettingsStatusPreview() {
  const tempSettings = {
    isOpen: $('setting-is-open').checked,
    deadline: $('setting-deadline').value,
  };
  const locked = isRegistrationLocked(tempSettings);
  const box = $('setting-status-preview');
  if (locked) {
    box.className = 'setting-status-preview badge-danger';
    box.textContent = '🔒 ស្ថានភាពបច្ចុប្បន្ន៖ ការចុះឈ្មោះត្រូវបានបិទ (គ្រូដឹកនាំមិនអាចបន្ថែម ឬកែប្រែគម្រោងបានទេ)';
  } else {
    box.className = 'setting-status-preview badge-success';
    box.textContent = '🔓 ស្ថានភាពបច្ចុប្បន្ន៖ ការចុះឈ្មោះកំពុងបើក (គ្រូដឹកនាំអាចចុះឈ្មោះ និងកែប្រែគម្រោងបាន)';
  }
}

// ==================== VIEW 4: EXCEL IMPORTER ====================
function renderImportPreview(preview) {
  state.importPreview = preview;
  $('import-preview-area').classList.remove('hidden');
  setCount($('imp-stat-projects'), preview.stats.totalProjects);
  setCount($('imp-stat-mentors'), [preview.stats.uniqueMentors, preview.stats.newMentorsCount], (all, added) => `${all} (+${added} ថ្មី)`);
  setCount($('imp-stat-duplicates'), preview.stats.duplicateRowsCount);
  $('imp-stat-sheet').textContent = preview.sheetName;

  const problem = getImportPermissionProblem(preview, state.user);
  $('import-permission-warning').textContent = problem;
  $('import-permission-warning').classList.toggle('hidden', !problem);
  $('confirm-import-btn').disabled = Boolean(problem) || state.importInFlight;

  const warnBox = $('import-duplicate-warning');
  if (preview.stats.duplicateRowsCount > 0) {
    warnBox.classList.remove('hidden');
    warnBox.textContent = `⚠️ រកឃើញ ${toKhmerDigits(preview.stats.duplicateRowsCount)} គម្រោងដែលមានឈ្មោះសិស្សស្ទួន។ អ្នកអាចធីក "រំលងជួរដែលមានសិស្សស្ទួន" ដើម្បីនាំចូលតែគម្រោងដែលគ្មានបញ្ហា។`;
  } else {
    warnBox.classList.add('hidden');
  }

  $('import-preview-tbody').innerHTML = preview.rows
    .map((r, i) => {
      const dupHtml =
        r.duplicates.length > 0
          ? `<span class="badge badge-danger">សិស្សស្ទួន (${r.duplicates.map((d) => escapeHtml(d.enteredName)).join(', ')})</span>`
          : r.isComplete
          ? `<span class="badge badge-success">រួចរាល់</span>`
          : `<span class="badge badge-warning">មិនទាន់ពេញលេញ</span>`;

      return `
        <tr>
          <td>${toKhmerDigits(i + 1)}</td>
          <td><span class="code-chip">${escapeHtml(r.code)}</span></td>
          <td>${escapeHtml(r.subjectKm)}</td>
          <td>${escapeHtml(r.mentorNameKm || r.mentorNameEn)}</td>
          <td>${escapeHtml(r.topicKm || r.topicEn || '-')}</td>
          <td>${toKhmerDigits(r.studentCount)} នាក់</td>
          <td>${dupHtml}</td>
        </tr>
      `;
    })
    .join('');
}

function resetFolderLinkImport() {
  state.folderLinkPreview = null;
  state.folderLinkBuffer = null;
  $('folder-link-file-input').value = '';
  $('folder-link-preview-area').classList.add('hidden');
}

function renderFolderLinkPreview(preview) {
  state.folderLinkPreview = preview;
  const s = preview.stats;
  $('folder-link-preview-area').classList.remove('hidden');
  setCount($('folder-link-stat-matched'), s.matched);
  setCount($('folder-link-stat-unmatched'), s.unmatched);
  setCount($('folder-link-stat-update'), s.toUpdate);
  $('folder-link-summary').textContent =
    `សាខា ${preview.campus} • ${preview.round} • Sheet "${preview.sheetName}"៖ រកឃើញត្រូវគ្នា: ${s.matched} គម្រោង, មិនត្រូវគ្នា: ${s.unmatched}` +
    ` (ជួរក្នុង Excel ${toKhmerDigits(s.totalRows)} • គម្រោងក្នុងជុំនេះ ${toKhmerDigits(s.scopeProjects)} • មានតំណភ្ជាប់ដូចគ្នារួចហើយ ${toKhmerDigits(s.unchanged)} • ជំនួសតំណភ្ជាប់ចាស់ ${toKhmerDigits(s.replaced)})`;

  const listCodes = (rows) =>
    rows.slice(0, 10).map((r) => r.code).join(', ') + (rows.length > 10 ? ` … (+${rows.length - 10})` : '');
  const warnings = [
    s.scopeProjects === 0
      ? `មិនមានគម្រោងសម្រាប់សាខា ${preview.campus} • ${preview.round} ទេ។ សូម Import ឯកសារ Excel គម្រោងមេ (Projects) សម្រាប់សាខា និងជុំនេះជាមុនសិន មុននឹង Import តំណភ្ជាប់ Folder។`
      : '',
    preview.unmatched.length && s.scopeProjects > 0 ? `មិនត្រូវគ្នា៖ ${listCodes(preview.unmatched)}` : '',
    preview.noLink.length ? `គ្មានតំណភ្ជាប់ http(s) (រំលង ${s.noLink})៖ ${listCodes(preview.noLink)}` : '',
    preview.ambiguous.length ? `លេខកូដស្ទួន មិនអាចកំណត់បាន (រំលង ${s.ambiguous})៖ ${listCodes(preview.ambiguous)}` : '',
  ].filter(Boolean);
  const warnBox = $('folder-link-warning');
  warnBox.classList.toggle('hidden', warnings.length === 0);
  warnBox.innerHTML = warnings.map((w) => `<div>⚠️ ${escapeHtml(w)}</div>`).join('');
  $('folder-link-confirm-btn').disabled = s.toUpdate === 0;
}

function bindFolderLinkImportEvents() {
  $('folder-link-pick-btn').addEventListener('click', () => {
    resetFolderLinkImport();
    $('folder-link-file-input').click();
  });

  $('folder-link-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const preview = await previewFolderLinkImport(
        buf,
        $('folder-link-campus').value,
        $('folder-link-round').value,
        state.user
      );
      state.folderLinkBuffer = buf;
      renderFolderLinkPreview(preview);
    } catch (err) {
      resetFolderLinkImport();
      showToast(err.message, 'danger');
    }
  });

  // A preview belongs to one campus + round
  $('folder-link-campus').addEventListener('change', resetFolderLinkImport);
  $('folder-link-round').addEventListener('change', resetFolderLinkImport);
  $('folder-link-cancel-btn').addEventListener('click', resetFolderLinkImport);

  $('folder-link-confirm-btn').addEventListener('click', async () => {
    const preview = state.folderLinkPreview;
    if (!preview) return;
    if (!confirm(`រក្សាទុកតំណភ្ជាប់ Folder សម្រាប់ ${preview.stats.toUpdate} គម្រោង (${preview.campus} • ${preview.round})?`)) return;
    $('folder-link-confirm-btn').disabled = true;
    setCloudSyncStatus('saving');
    try {
      const res = await commitFolderLinkImport(preview, state.user);
      resetFolderLinkImport();
      await loadAllData(true);
      if (res.failed.length) {
        setCloudSyncStatus('error');
        showToast(`រក្សាទុកបាន ${res.saved}, បរាជ័យ ${res.failed.length} (${res.failed[0].code}៖ ${res.failed[0].message})`, 'danger');
      } else {
        setCloudSyncStatus('saved');
        showToast(`បានរក្សាទុកតំណភ្ជាប់ Folder ចំនួន ${res.saved} គម្រោង!`, 'success');
      }
    } catch (err) {
      setCloudSyncStatus('error');
      $('folder-link-confirm-btn').disabled = false;
      showToast(err.message, 'danger');
    }
  });
}

// ==================== VIEW 5: COMMITTEE ASSIGNMENT (STEP 2) ====================
function renderCommitteeView() {
  const round = $('committee-round').value || 'ជុំទី១';
  $('committee-tab-evaluators').classList.toggle('hidden', state.committeeTab !== 'evaluators');
  $('committee-tab-self').classList.toggle('hidden', state.committeeTab !== 'self');
  $('committee-tab-support').classList.toggle('hidden', state.committeeTab !== 'support');
  document.querySelectorAll('.subtab-btn[data-committee-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.committeeTab === state.committeeTab);
  });

  renderEvaluatorCommitteeTab(round, 'general');
  renderEvaluatorCommitteeTab(round, 'self');
  renderSupportCommitteeTab(round);
}

function renderEvaluatorCommitteeTab(round, module = 'general') {
  const pfx = module === 'self' ? 'self-' : '';
  const selectedIds = module === 'self' ? state.selectedSelfEvaluatorIds : state.selectedEvaluatorIds;
  const campus = $('committee-campus')?.value || '';
  const poolUsers = deduplicateUsersPool(state.users, campus);
  const roundProjects = state.allProjects.filter(
    (p) => p.round === round && getCommitteeModule(p) === module && (!campus || p.campus === campus)
  );
  const eligibleProjects = roundProjects.filter((p) => isEligibleForEvaluation(p.evalStatus));
  const visibleSelectedCount = poolUsers.filter((u) => selectedIds.has(u.id)).length;

  $(`${pfx}eval-pool-count`).textContent = `គណៈកម្មការ៖ ${toKhmerDigits(visibleSelectedCount)} / ${toKhmerDigits(poolUsers.length)} នាក់`;
  $(`${pfx}eval-eligible-count`).textContent = `គម្រោងអាចវាយតម្លៃបាន៖ ${toKhmerDigits(eligibleProjects.length)}`;

  // Deduplicated Evaluator Pool checkboxes (filtered by Campus if selected)
  $(`${pfx}evaluator-pool-grid`).innerHTML = poolUsers
    .map(
      (u) => `
      <label class="pool-chip">
        <input type="checkbox" class="eval-pool-checkbox" value="${escapeHtml(u.id)}" ${selectedIds.has(u.id) ? 'checked' : ''} />
        <div>
          <strong>${escapeHtml(u.nameKm)}</strong>
          <span class="pool-chip-meta">${escapeHtml(u.campus || '-')} • ${escapeHtml(u.subjectKm || '-')} • ${escapeHtml(ROLES[u.role]?.labelKm || u.role)}</span>
        </div>
      </label>`
    )
    .join('');

  // Official 8-Column Assignment Table
  const tbody = $(`${pfx}committee-projects-tbody`);
  if (roundProjects.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">មិនមានគម្រោងនៅក្នុង ${escapeHtml(round)} ទេ។</td></tr>`;
  } else {
    tbody.innerHTML = roundProjects
      .map((p, idx) => {
        const eligible = isEligibleForEvaluation(p.evalStatus);
        const allowed1 = getAllowedEvaluatorsForSlot(p, 1, poolUsers, module);
        const allowed2 = getAllowedEvaluatorsForSlot(p, 2, poolUsers, module);

        const buildEvalSelect = (slot, currentId, allowedList) => {
          if (!eligible) return `<span class="text-muted small">មិនទាន់អនុម័ត</span>`;
          const opt = (ev) =>
            `<option value="${escapeHtml(ev.id)}" data-relation="${ev.relation}" ${currentId === ev.id ? 'selected' : ''}>${escapeHtml(ev.nameKm)} (${escapeHtml(ev.subjectKm || '-')})</option>`;
          const matched = allowedList.filter((ev) => ev.relation !== 'unrelated');
          const unrelated = allowedList.filter((ev) => ev.relation === 'unrelated');
          return `
            <select class="input-control inline-select manual-eval-select" data-id="${escapeHtml(p.id)}" data-slot="${slot}">
              <option value="">-- ជ្រើសរើស គ.ក ទី${slot === 1 ? '១' : '២'} --</option>
              ${matched.length ? `<optgroup label="មុខវិជ្ជាខ្លួនឯង និងមុខវិជ្ជាពាក់ព័ន្ធ">${matched.map(opt).join('')}</optgroup>` : ''}
              ${unrelated.length ? `<optgroup label="មុខវិជ្ជាផ្សេង (ជ្រើសរើសដោយដៃ / Override)">${unrelated.map(opt).join('')}</optgroup>` : ''}
            </select>`;
        };

        return `
          <tr>
            <td>${toKhmerDigits(idx + 1)}</td>
            <td><span class="code-chip">${escapeHtml(p.code)}</span></td>
            <td>${escapeHtml(p.subjectKm)}</td>
            <td>${escapeHtml(p.mentorNameKm)}</td>
            <td>
              <div class="topic-km">${escapeHtml(p.topicKm || '-')}</div>
              <div class="topic-en">${escapeHtml(p.topicEn || '')}</div>
            </td>
            <td>
              <select class="input-control inline-select committee-eval-status-select" data-id="${escapeHtml(p.id)}">
                ${EVAL_STATUSES.map(
                  (st) => `<option value="${escapeHtml(st)}" ${p.evalStatus === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
                ).join('')}
              </select>
              ${renderPenaltyBadge(p)}
            </td>
            <td>${buildEvalSelect(1, p.evaluator1Id, allowed1)}</td>
            <td>${buildEvalSelect(2, p.evaluator2Id, allowed2)}</td>
          </tr>
        `;
      })
      .join('');
  }

  const warnBox = $(`${pfx}assign-warnings`);
  if (warnBox) {
    const warns = (module === 'self' ? state.selfAssignWarnings : state.assignWarnings) || [];
    warnBox.hidden = warns.length === 0;
    warnBox.innerHTML = warns.length
      ? `<strong>⚠️ ${toKhmerDigits(warns.length)} គម្រោងមិនទាន់គ្រប់គណៈកម្មការ (គ្មានគណៈកម្មការមុខវិជ្ជាដូចគ្នា ឬពាក់ព័ន្ធគ្រប់គ្រាន់)</strong><ul style="margin:6px 0 0 18px">${warns
          .map((w) => `<li>${escapeHtml(w.message)}</li>`)
          .join('')}</ul>`
      : '';
  }

  // Workload Summary Panel
  const workload = computeEvaluatorWorkload(roundProjects, poolUsers, round);
  const wTbody = $(`${pfx}workload-summary-tbody`);
  if (workload.length === 0) {
    wTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">មិនទាន់មានការចាត់តាំងគណៈកម្មការវាយតម្លៃទេ។ សូមចុច "⚡ ចាត់តាំងស្វ័យប្រវត្តិ"។</td></tr>`;
  } else {
    wTbody.innerHTML = workload
      .map(
        (w, i) => `
        <tr>
          <td>${toKhmerDigits(i + 1)}</td>
          <td><strong>${escapeHtml(w.nameKm)}</strong> <span class="topic-en">${escapeHtml(w.nameEn)}</span></td>
          <td>${escapeHtml(w.subjectKm)}</td>
          <td>${toKhmerDigits(w.eval1Count)}</td>
          <td>${toKhmerDigits(w.eval2Count)}</td>
          <td><span class="badge badge-primary">${toKhmerDigits(w.totalClubs)} ក្លឹប</span></td>
        </tr>`
      )
      .join('');
  }

  if (module === 'self') {
    const observers = state.committeePools?.self?.observers || [];
    $('self-observers-list').innerHTML = observers.length
      ? observers.map((o) => `<span class="badge badge-info" style="margin-right:6px;">${escapeHtml(o.role)}៖ ${escapeHtml(o.name)}</span>`).join('')
      : '<span class="text-muted">មិនទាន់មាន</span>';
  }
}

function renderSupportCommitteeTab(round) {
  const campus = $('committee-campus')?.value || '';
  const poolUsers = deduplicateUsersPool(state.users, campus);
  const campusProjects = campus ? state.allProjects.filter((p) => p.campus === campus) : state.allProjects;

  // Deduplicated Support Committee pool checkboxes
  $('support-pool-grid').innerHTML = poolUsers
    .map(
      (u) => `
      <label class="pool-chip">
        <input type="checkbox" class="support-pool-checkbox" value="${escapeHtml(u.id)}" ${state.selectedSupportIds.has(u.id) ? 'checked' : ''} />
        <div>
          <strong>${escapeHtml(u.nameKm)}</strong>
          <span class="pool-chip-meta">${escapeHtml(u.campus || '-')} • ${escapeHtml(u.subjectKm || '-')}</span>
        </div>
      </label>`
    )
    .join('');

  const mentorRows = groupMentorsForSupport(campusProjects, state.supportAssignments, round);

  // Mentor assignment table
  const assignTbody = $('support-assign-tbody');
  if (mentorRows.length === 0) {
    assignTbody.innerHTML = `<tr><td colspan="5" class="empty-cell">មិនមានគ្រូដឹកនាំក្នុង ${escapeHtml(round)} ទេ។</td></tr>`;
  } else {
    assignTbody.innerHTML = mentorRows
      .map(
        (m, idx) => `
        <tr>
          <td>${toKhmerDigits(idx + 1)}</td>
          <td><strong>${escapeHtml(m.mentorNameKm)}</strong></td>
          <td>${escapeHtml(m.subjectKm)}</td>
          <td><span class="badge badge-info">${toKhmerDigits(m.clubCount)} ក្លឹប</span></td>
          <td>
            <select class="input-control inline-select support-member-select" data-mentor-id="${escapeHtml(m.mentorId)}">
              <option value="">-- ជ្រើសរើសគណៈកម្មការជួយគាំទ្រ --</option>
              ${poolUsers
                .filter((u) => !isOwnSupportProject(m, u))
                .map(
                  (u) =>
                    `<option value="${escapeHtml(u.id)}" ${m.supportCommitteeId === u.id ? 'selected' : ''}>${escapeHtml(u.nameKm)} (${escapeHtml(u.subjectKm || '-')})</option>`
                )
                .join('')}
            </select>
          </td>
        </tr>`
      )
      .join('');
  }

  // Official 6-column grouped summary table
  const groups = buildSupportSummaryGroups(mentorRows);
  const sumTbody = $('support-summary-tbody');
  if (groups.length === 0) {
    sumTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">មិនទាន់មានទិន្នន័យសង្ខេបទេ។</td></tr>`;
  } else {
    let rowIdx = 1;
    sumTbody.innerHTML = groups
      .map((g) =>
        g.mentors
          .map(
            (m, i) => `
            <tr>
              <td>${toKhmerDigits(rowIdx++)}</td>
              <td>${escapeHtml(m.mentorNameKm)}</td>
              <td>${escapeHtml(m.subjectKm)}</td>
              <td style="text-align:center;">${toKhmerDigits(m.clubCount)}</td>
              ${i === 0 ? `<td rowspan="${g.mentors.length}" class="group-total-cell">${toKhmerDigits(g.totalClubs)}</td>` : ''}
              ${i === 0 ? `<td rowspan="${g.mentors.length}" class="group-support-cell">${escapeHtml(g.supportCommitteeName)}</td>` : ''}
            </tr>`
          )
          .join('')
      )
      .join('');
  }
}

// ==================== VIEW 6: SCORING WORKSPACE (STEP 2) ====================
// Stage 1 (screen): the Support Committee member of each club (and managers) screens the report link and
//   video, then sets the status / penalty / note. Stage 2 (final): the assigned evaluators score only the
//   clubs that are វាយតម្លៃបាន, one committee (General / Self-Evaluation) at a time.
let scoringStage = 'screen';
let scoringModule = 'general';
let scoringStageChosen = false; // the default stage is picked once per login, then the user's tab wins

function getScoringRoles(user) {
  return {
    isManager: canViewAllScoring(user),
    isSupport: state.allProjects.some((p) => isSupportForProject(user, p)),
    isEvaluator: state.allProjects.some((p) => getUserEvaluatorSlot(user, p) !== null),
  };
}

/** Support-only → Stage 1; evaluator-only → Stage 2; managers / both → Stage 1 unless it is empty and Stage 2 is not. */
function chooseDefaultScoringStage(roles, screenCount, finalCount) {
  if (roles.isSupport && !roles.isEvaluator && !roles.isManager) return 'screen';
  if (roles.isEvaluator && !roles.isSupport && !roles.isManager) return 'final';
  return screenCount === 0 && finalCount > 0 ? 'final' : 'screen';
}

function renderScoringBanner(roles, round) {
  const banner = $('scoring-role-banner');
  const r = escapeHtml(round);
  if (roles.isManager) {
    banner.innerHTML = `<strong>👁 ទិដ្ឋភាពអ្នកគ្រប់គ្រង៖</strong> <strong>១. វាយតម្លៃបឋម</strong> — កំណត់ស្ថានភាពគម្រោងទាំងអស់ (លើកលែងគម្រោងដែលអ្នកដឹកនាំខ្លួនឯង) • <strong>២. វាយតម្លៃគម្រោង</strong> — តាមដានពិន្ទុ និងចំណាត់ថ្នាក់នៃគម្រោង "វាយតម្លៃបាន" ក្នុង <strong>${r}</strong>។`;
  } else if (roles.isSupport && roles.isEvaluator) {
    banner.innerHTML = `<strong>🧭 អ្នកមានតួនាទីពីរ៖</strong> <strong>គណៈកម្មការជួយគាំទ្រ</strong> (វាយតម្លៃបឋម) និង <strong>គណៈកម្មការវាយតម្លៃ ទី១/ទី២</strong> (ដាក់ពិន្ទុ)។ គម្រោងដែលអ្នកដឹកនាំខ្លួនឯងមិនបង្ហាញឡើយ។`;
  } else if (roles.isSupport) {
    banner.innerHTML = `<strong>🤝 គណៈកម្មការជួយគាំទ្រ៖</strong> ពិនិត្យតំណភ្ជាប់របាយការណ៍ និងវីដេអូនៃក្លឹបរបស់គ្រូដឹកនាំដែលចាត់តាំងឱ្យអ្នក រួចកំណត់ស្ថានភាព៖ វាយតម្លៃបាន • ដក ២០ ពិន្ទុ • រង់ចាំពិនិត្យ • មិនអាចវាយតម្លៃបាន។`;
  } else if (roles.isEvaluator) {
    banner.innerHTML = `<strong>📝 គម្រោងដែលអ្នកត្រូវវាយតម្លៃ៖</strong> បង្ហាញតែគម្រោង "វាយតម្លៃបាន" ដែលអ្នកត្រូវបានចាត់តាំងជា <strong>គណៈកម្មការវាយតម្លៃទី១</strong> ឬ <strong>ទី២</strong> ប៉ុណ្ណោះ (មិនបង្ហាញគម្រោងដែលអ្នកដឹកនាំឡើយ)។`;
  } else {
    banner.innerHTML = `<strong>ℹ️ មិនទាន់មានគម្រោងចាត់តាំងឱ្យអ្នកទេ៖</strong> ប្រធាន ឬអនុប្រធានមិនទាន់ចាត់តាំងអ្នកជាគណៈកម្មការជួយគាំទ្រ ឬគណៈកម្មការវាយតម្លៃនៃគម្រោងណាមួយទេ។`;
  }
}

function renderScoringView() {
  if (!state.user) return;
  const round = $('scoring-round').value || 'ជុំទី១';
  const roles = getScoringRoles(state.user);
  const screenAll = getScreeningProjectsForUser(state.allProjects, state.user, round);
  const finalAll = getScoringProjectsForUser(state.allProjects, state.user, round);

  if (!scoringStageChosen) {
    scoringStage = chooseDefaultScoringStage(roles, screenAll.length, finalAll.length);
    scoringStageChosen = true;
  }

  $('scoring-stage-btn-screen').textContent = `១. វាយតម្លៃបឋម (${toKhmerDigits(screenAll.length)})`;
  $('scoring-stage-btn-final').textContent = `២. វាយតម្លៃគម្រោង (${toKhmerDigits(finalAll.length)})`;
  $('scoring-stage-btn-screen').classList.toggle('active', scoringStage === 'screen');
  $('scoring-stage-btn-final').classList.toggle('active', scoringStage === 'final');
  renderScoringBanner(roles, round);

  const isScreen = scoringStage === 'screen';
  ['screening-summary', 'screening-card', 'scoring-status'].forEach((id) => $(id).classList.toggle('hidden', !isScreen));
  ['final-summary', 'final-card', 'scoring-sub-filter', 'scoring-module-tabs'].forEach((id) =>
    $(id).classList.toggle('hidden', isScreen)
  );
  const jump = $('scoring-jump-final-btn');
  jump.textContent = `ទៅផ្នែកវាយតម្លៃគម្រោង (${toKhmerDigits(finalAll.length)}) →`;
  jump.classList.toggle('hidden', !isScreen || !(roles.isManager || roles.isEvaluator));

  const q = $('scoring-search').value.trim().toLowerCase();
  if (isScreen) renderScreeningStage(screenAll, round, q);
  else renderFinalStage(finalAll, round, q);
}

function getScreeningNextHint(p) {
  if (p.evalStatus === EVAL_READY) return p.penalty ? 'ត្រៀមវាយតម្លៃ (ដកពិន្ទុ)' : 'ត្រៀមវាយតម្លៃ';
  return '';
}

// ----- Stage 1: preliminary screening -----
function renderScreeningStage(list, round, q) {
  const summary = getScreeningSummary(list);
  setCount($('screen-stat-total'), summary.total);
  setCount($('screen-stat-ready'), summary.ready);
  setCount($('screen-stat-penalized'), summary.penalized);
  setCount($('screen-stat-prepared'), [summary.prepared, summary.total], (a, b) => `${a} / ${b}`);
  setCount($('screen-stat-pending'), summary.pending);
  setCount($('screen-stat-rejected'), summary.rejected);

  const statusFilter = $('scoring-status').value;
  const visible = list.filter((p) => {
    if (statusFilter && p.evalStatus !== statusFilter) return false;
    if (!q) return true;
    const hay = `${p.code} ${p.topicKm} ${p.topicEn} ${p.subjectKm} ${p.mentorNameKm} ${p.mentorNameEn}`.toLowerCase();
    return hay.includes(q);
  });

  const tbody = $('screening-tbody');
  if (visible.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">${
      list.length === 0
        ? `មិនទាន់មានគម្រោងត្រូវវាយតម្លៃបឋមក្នុង ${escapeHtml(round)} ទេ។ ប្រធាន ឬអនុប្រធានត្រូវចាត់តាំងគណៈកម្មការជួយគាំទ្រឱ្យគ្រូដឹកនាំជាមុនសិន។`
        : 'គ្មានគម្រោងត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ។'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = visible
    .map((p) => {
      const isSelf = getCommitteeModule(p) === 'self';
      const note = p.supportNote || '';
      const notePreview = note.length > 80 ? `${note.slice(0, 80)}…` : note;
      return `
        <tr data-open-screening="${escapeHtml(p.id)}" style="cursor:pointer;" title="ចុចដើម្បីវាយតម្លៃបឋម">
          <td>
            <span class="code-chip">${escapeHtml(p.code)}</span>
            <div>${isSelf ? '<span class="badge badge-warning">ស្វ័យវាយតម្លៃ</span>' : '<span class="badge badge-muted">វាយតម្លៃរួម</span>'}</div>
          </td>
          <td>${escapeHtml(p.subjectKm)}</td>
          <td>
            <div class="topic-km">${escapeHtml(p.topicKm || '-')}</div>
            <div class="topic-en">${escapeHtml(p.topicEn || '')}</div>
            ${renderDriveLink(p) || '<span class="text-muted small">មិនទាន់មានតំណភ្ជាប់</span>'}
          </td>
          <td>${escapeHtml(p.mentorNameKm || p.mentorNameEn || '-')}</td>
          <td><span class="badge ${getEvalStatusBadgeClass(p.evalStatus)}">${escapeHtml(p.evalStatus)}</span> ${renderPenaltyBadge(p)}
            <div class="topic-en">${escapeHtml(getScreeningNextHint(p))}</div></td>
          <td>${note ? `<span class="small">${escapeHtml(notePreview)}</span>` : '<span class="text-muted">-</span>'}</td>
          <td><button type="button" class="btn btn-primary btn-sm" data-action="open-screening" data-id="${escapeHtml(p.id)}">វាយតម្លៃបឋម</button></td>
        </tr>`;
    })
    .join('');
}

// ----- Stage 2: final scoring -----
function renderFinalStage(finalAll, round, q) {
  const generalCount = finalAll.filter((p) => getCommitteeModule(p) === 'general').length;
  const selfCount = finalAll.length - generalCount;
  $('scoring-module-btn-general').textContent = `វាយតម្លៃរួម (${toKhmerDigits(generalCount)})`;
  $('scoring-module-btn-self').textContent = `ស្វ័យវាយតម្លៃ (${toKhmerDigits(selfCount)})`;
  $('scoring-module-btn-general').classList.toggle('active', scoringModule === 'general');
  $('scoring-module-btn-self').classList.toggle('active', scoringModule === 'self');

  // The two committees never share a list, a counter or a filter
  const matched = finalAll
    .filter((p) => getCommitteeModule(p) === scoringModule)
    .filter((p) => {
      if (!q) return true;
      const hay = `${p.code} ${p.topicKm} ${p.topicEn} ${p.subjectKm} ${p.evaluator1Name} ${p.evaluator2Name}`.toLowerCase();
      return hay.includes(q);
    });
  const subFilter = $('scoring-sub-filter').value;
  const visible = matched.filter((p) => {
    if (subFilter === 'normal') return !p.penalty;
    if (subFilter === 'penalized') return p.penalty > 0;
    return true;
  });

  const doneCount = visible.filter((p) => getScoringProgress(p).isComplete).length;
  setCount($('score-stat-total'), visible.length);
  setCount($('score-stat-done'), doneCount);
  setCount($('score-stat-pass'), visible.filter((p) => p.result === 'ជាប់').length);
  setCount($('score-stat-fail'), visible.filter((p) => p.result === 'ធ្លាក់').length);

  const tbody = $('scoring-tbody');
  if (visible.length === 0) {
    const moduleLabel = scoringModule === 'self' ? 'ស្វ័យវាយតម្លៃ' : 'វាយតម្លៃរួម';
    tbody.innerHTML = `<tr><td colspan="11" class="empty-cell">${
      finalAll.length === 0
        ? `មិនទាន់មានគម្រោងដែលបានអនុម័តពីការវាយតម្លៃបឋម ("វាយតម្លៃបាន") សម្រាប់អ្នកក្នុង ${escapeHtml(round)} ទេ។`
        : `មិនទាន់មានគម្រោង "វាយតម្លៃបាន" ក្នុងគណៈកម្មការ${moduleLabel} ត្រូវនឹងលក្ខខណ្ឌនេះទេ។`
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = visible
    .map((p) => {
      const prog = getScoringProgress(p);
      const progClass = prog.scoredCount === 2 ? 'badge-success' : prog.scoredCount === 1 ? 'badge-warning' : 'badge-muted';
      const userSlot = getUserEvaluatorSlot(state.user, p);
      const allowedScore = canScoreProject(state.user, p);

      const rankHtml =
        p.rank !== null
          ? `<span class="rank-badge ${p.rank <= 3 ? 'rank-top' : ''}">#${toKhmerDigits(p.rank)}</span>`
          : '<span class="text-muted">-</span>';

      const statusHtml = `<span class="badge ${getEvalStatusBadgeClass(p.evalStatus)}">${escapeHtml(p.evalStatus)}</span> ${renderPenaltyBadge(p)}`;

      const scoreAvgHtml =
        p.finalScore !== null
          ? `<div><strong>${toKhmerDigits(p.finalScore)}</strong> <span class="topic-en">(មធ្យម ${toKhmerDigits(p.rawAverage)}${p.penalty ? ` - ${toKhmerDigits(p.penalty)}` : ''})</span></div>`
          : '<span class="text-muted">-</span>';

      const resultHtml =
        p.result === 'ជាប់'
          ? `<span class="badge badge-success">ជាប់</span>`
          : p.result === 'ធ្លាក់'
          ? `<span class="badge badge-danger">ធ្លាក់</span>`
          : '<span class="text-muted">រង់ចាំ</span>';

      const slotBadge = userSlot ? `<div class="topic-en">អ្នកជា គ.ក ទី${userSlot === 1 ? '១' : '២'}</div>` : '';

      return `
        <tr${allowedScore ? ` data-open-scoring="${escapeHtml(p.id)}" style="cursor:pointer;" title="ចុចដើម្បីដាក់ពិន្ទុ"` : ''}>
          <td>${rankHtml}</td>
          <td>
            <span class="code-chip">${escapeHtml(p.code)}</span>
            <div>${getCommitteeModule(p) === 'self' ? '<span class="badge badge-warning">ស្វ័យវាយតម្លៃ</span>' : '<span class="badge badge-muted">វាយតម្លៃរួម</span>'}</div>
          </td>
          <td>${escapeHtml(p.subjectKm)}</td>
          <td>
            <div class="topic-km">${escapeHtml(p.topicKm || '-')}</div>
            <div class="topic-en">${escapeHtml(p.topicEn || '')}</div>
            ${renderDriveLink(p)}
          </td>
          <td>${statusHtml}</td>
          <td><span class="badge ${progClass}">${toKhmerDigits(prog.label)}</span></td>
          <td>
            <div><strong>${p.score1 !== null ? toKhmerDigits(p.score1) : '-'}</strong></div>
            <div class="topic-en">${escapeHtml(p.evaluator1Name || 'មិនទាន់ចាត់តាំង')}</div>
          </td>
          <td>
            <div><strong>${p.score2 !== null ? toKhmerDigits(p.score2) : '-'}</strong></div>
            <div class="topic-en">${escapeHtml(p.evaluator2Name || 'មិនទាន់ចាត់តាំង')}</div>
          </td>
          <td>${scoreAvgHtml}</td>
          <td>${resultHtml}</td>
          <td>
            ${
              allowedScore
                ? `<button class="btn btn-primary btn-sm" data-action="open-scoring" data-id="${escapeHtml(p.id)}">ដាក់ពិន្ទុ</button>${slotBadge}`
                : `<span class="text-muted small">គ្រូដឹកនាំខ្លួនឯង</span>`
            }
          </td>
        </tr>
      `;
    })
    .join('');
}

// ----- Stage 1 modal -----
let activeScreeningProject = null;
let screeningPenalty = 0;

function isScreeningPenaltyLocked(project) {
  // A custom penalty (not 0 / 20) belongs to the manager who set it
  return !canManageProjects(state.user) && project.penalty !== 0 && project.penalty !== QUICK_PENALTY;
}

function renderScreeningPenaltyControls() {
  const project = activeScreeningProject;
  const isManager = canManageProjects(state.user);
  const locked = isScreeningPenaltyLocked(project);
  const btn = $('screen-penalty-btn');
  const input = $('screen-penalty-input');
  btn.classList.toggle('hidden', isManager);
  input.classList.toggle('hidden', !isManager);
  input.value = screeningPenalty;
  btn.disabled = locked;
  btn.className = `btn ${screeningPenalty === QUICK_PENALTY ? 'btn-danger' : 'btn-outline'}`;
  btn.setAttribute('aria-pressed', String(screeningPenalty === QUICK_PENALTY));
  const note = $('screen-penalty-note');
  const messages = [];
  if (locked) messages.push(`ពិន្ទុដក ${toKhmerDigits(project.penalty)} ត្រូវបានកំណត់ដោយប្រធាន/អនុប្រធាន — អ្នកមិនអាចកែបានទេ (ស្ថានភាព និងកំណត់ចំណាំនៅតែកែបាន)។`);
  else if (screeningPenalty > 0) messages.push(`⚠️ ប្រព័ន្ធនឹងដក ${toKhmerDigits(screeningPenalty)} ពិន្ទុចេញពីមធ្យមភាគ។`);
  note.textContent = messages.join(' ');
  note.classList.toggle('hidden', messages.length === 0);
}

function updateScreeningNoteCounter() {
  const len = $('screen-note').value.length;
  $('screen-note-counter').textContent = `${toKhmerDigits(len)} / ${toKhmerDigits(SUPPORT_NOTE_MAX)}`;
}

function openScreeningModal(project) {
  if (!canScreenProject(state.user, project)) {
    showToast('អ្នកមិនមានសិទ្ធិវាយតម្លៃបឋមគម្រោងនេះទេ។', 'danger');
    return;
  }
  activeScreeningProject = project;
  screeningPenalty = project.penalty || 0;
  const isSelf = getCommitteeModule(project) === 'self';

  $('screening-modal-title').textContent = `វាយតម្លៃបឋមគម្រោង ${project.code} (${project.round || 'ជុំទី១'})`;
  $('screen-proj-id').value = project.id;
  $('screen-project-summary').innerHTML = `
    <div class="detail-item"><div class="detail-label">កូដ / គណៈកម្មការ</div><div class="detail-value">${escapeHtml(project.code)} • ${
      isSelf ? '<span class="badge badge-warning">ស្វ័យវាយតម្លៃ</span>' : '<span class="badge badge-muted">វាយតម្លៃរួម</span>'
    }</div></div>
    <div class="detail-item"><div class="detail-label">មុខវិជ្ជា / គ្រូដឹកនាំ</div><div class="detail-value">${escapeHtml(project.subjectKm)} • ${escapeHtml(project.mentorNameKm || project.mentorNameEn || '-')}</div></div>
    <div class="detail-item"><div class="detail-label">ប្រធានបទ</div><div class="detail-value">${escapeHtml(project.topicKm || project.topicEn || '-')}</div></div>
    <div class="detail-item"><div class="detail-label">ពិន្ទុដែលមានស្រាប់</div><div class="detail-value">${
      project.score1 !== null || project.score2 !== null
        ? `គ.ក ១៖ ${project.score1 ?? '-'} • គ.ក ២៖ ${project.score2 ?? '-'} (មិនត្រូវបានប៉ះពាល់)`
        : 'មិនទាន់មាន'
    }</div></div>`;
  $('screen-drive-bar').innerHTML = `<strong>របាយការណ៍ និងវីដេអូ:</strong> ${
    renderDriveLink(project, '📁 បើក Folder', 'btn btn-primary btn-sm') || '<span class="text-muted">មិនទាន់មានតំណភ្ជាប់</span>'
  }`;
  $('screen-eval-status').value = project.evalStatus;
  $('screen-note').value = project.supportNote || '';
  updateScreeningNoteCounter();
  renderScreeningPenaltyControls();
  openModal('screening-modal');
}

async function saveScreening() {
  const project = activeScreeningProject;
  if (!project) return;
  const saveBtn = $('screen-save-btn');
  saveBtn.disabled = true;
  try {
    const isManager = canManageProjects(state.user);
    const penaltyValue = isManager ? $('screen-penalty-input').value : screeningPenalty;
    await submitPreliminaryScreening(
      project.id,
      {
        evalStatus: $('screen-eval-status').value,
        // A locked custom penalty is sent as it is, so only status and note change
        penalty: isScreeningPenaltyLocked(project) ? project.penalty : penaltyValue,
        supportNote: $('screen-note').value,
      },
      state.user
    );
    closeModal('screening-modal');
    activeScreeningProject = null;
    await loadAllData(false);
    showToast(`បានរក្សាទុកការវាយតម្លៃបឋមគម្រោង ${project.code}!`, 'success');
  } catch (err) {
    showToast(err.message, 'danger');
  } finally {
    saveBtn.disabled = false;
  }
}

let activeScoringProject = null;
let activeSelfEvalPending = false; // Self-Evaluation subject whose own rubric has not been added yet
let activeThreePart = null; // 3-part rubric of the open project, or null for direct score entry

function updateScoringLivePreview() {
  if (!activeScoringProject) return;
  const slot = Number($('score-slot-select').value);
  const rawVal = $('score-input-value').value;
  const num = rawVal === '' ? null : Number(rawVal);

  const draft = {
    ...activeScoringProject,
    score1: slot === 1 ? (Number.isNaN(num) ? null : num) : activeScoringProject.score1,
    score2: slot === 2 ? (Number.isNaN(num) ? null : num) : activeScoringProject.score2,
  };
  const calc = recalculateProjectScoreFields(draft);
  const box = $('score-live-preview');

  if (activeThreePart) {
    const form = computeThreePartTotals(activeThreePart, collectEvalFormPayload().items);
    if (form.answered > 0 && !form.isComplete) {
      box.className = 'completeness-bar badge-info';
      box.textContent = `បានបំពេញ ${toKhmerDigits(form.answered)}/${toKhmerDigits(form.count)} សំណួរ — សូមបំពេញឱ្យគ្រប់ដើម្បីគណនាពិន្ទុសរុប និងរក្សាទុក។`;
      return;
    }
  }

  if (calc.finalScore === null) {
    box.className = 'completeness-bar badge-info';
    box.textContent = 'បញ្ចូលពិន្ទុ (0–100) ដើម្បីមើលការគណនាពិន្ទុចុងក្រោយ និងលទ្ធផល ជាប់ / ធ្លាក់។';
    return;
  }

  const penaltyText = calc.penalty > 0 ? ` − ${calc.penalty} (ដកពិន្ទុ)` : '';
  if (calc.evalStatus === EVAL_REJECTED) {
    box.className = 'completeness-bar badge-danger';
    box.textContent = `${EVAL_REJECTED} → លទ្ធផល៖ ធ្លាក់ (ស្វ័យប្រវត្តិ គ្មានចំណាត់ថ្នាក់)`;
    return;
  }
  box.className = `completeness-bar ${calc.result === 'ជាប់' ? 'badge-success' : calc.result ? 'badge-danger' : 'badge-info'}`;
  box.textContent = `ការគណនាស្វ័យប្រវត្តិ៖ មធ្យមភាគ ${toKhmerDigits(calc.rawAverage)}${toKhmerDigits(penaltyText)} = ពិន្ទុចុងក្រោយ ${toKhmerDigits(calc.finalScore)} → លទ្ធផល៖ ${calc.result || EVAL_PENDING}`;
}

function renderScoringEvaluationPanel() {
  const { evalStatus, penalty } = activeScoringProject;
  const editable = canEditEvalStatus(state.user);

  $('score-eval-status').value = evalStatus;
  $('score-eval-status').disabled = !editable;
  $('score-penalty-input').value = penalty || 0;
  $('score-penalty-input').disabled = !editable;
  const quickBtn = $('score-penalty-20-btn');
  quickBtn.disabled = !editable;
  quickBtn.className = `btn ${penalty === QUICK_PENALTY ? 'btn-danger' : 'btn-outline'}`;
  quickBtn.setAttribute('aria-pressed', String(penalty === QUICK_PENALTY));

  const alert = $('score-penalty-alert');
  const messages = [];
  if (evalStatus === EVAL_REJECTED) messages.push(`⚠️ គម្រោងនេះ${EVAL_REJECTED} — លទ្ធផលគឺ ធ្លាក់ ដោយស្វ័យប្រវត្តិ។`);
  if (penalty) messages.push(`⚠️ ប្រព័ន្ធនឹងដក ${penalty} ពិន្ទុចេញពីមធ្យមភាគ។`);
  alert.textContent = messages.join(' ');
  alert.classList.toggle('hidden', messages.length === 0);
}

async function saveScoringEvaluation(updates) {
  if (!activeScoringProject) return;
  const projectId = activeScoringProject.id;
  try {
    const saved = await updateProjectEvaluation(projectId, updates, state.user);
    await loadAllData(false);
    if (activeScoringProject?.id === projectId) {
      const refreshed = state.allProjects.find((p) => p.id === projectId);
      activeScoringProject = refreshed || { ...activeScoringProject, evalStatus: saved.evalStatus, penalty: saved.penalty };
    }
    showToast('បានរក្សាទុកស្ថានភាពវាយតម្លៃ!', 'success');
  } catch (err) {
    showToast(err.message, 'danger');
  }
  if (activeScoringProject?.id === projectId) {
    renderScoringEvaluationPanel();
    updateScoringLivePreview();
  }
}

function renderRubricItems(containerId, rubricDef, valuesMap = {}, partKey = 'book') {
  const container = $(containerId);
  if (!container) return;
  container.innerHTML = rubricDef
    .map((item) => {
      const val = valuesMap?.[item.id] ?? '';
      return `
        <div class="rubric-item-row">
          <label for="rub_${item.id}"><strong>${item.no}.</strong> ${escapeHtml(item.labelKm)} <span class="text-muted">(/${item.max})</span></label>
          <input type="number" id="rub_${item.id}" class="input-control rubric-item-input" data-rubric-part="${partKey}" data-rubric-id="${item.id}" min="0" max="${item.max}" step="0.5" value="${escapeHtml(val)}" placeholder="0-${item.max}" />
        </div>`;
    })
    .join('');
}

function collectScoringRubricPayload() {
  const bookItems = {};
  const videoItems = {};
  document.querySelectorAll('#scoring-form .rubric-item-input').forEach((inp) => {
    if (inp.value === '') return;
    const part = inp.dataset.rubricPart;
    const id = inp.dataset.rubricId;
    if (part === 'book') bookItems[id] = Number(inp.value);
    else if (part === 'video') videoItems[id] = Number(inp.value);
  });
  return {
    bookItems,
    videoItems,
    bookScore: $('score-book-total')?.value ?? '',
    videoScore: $('score-video-total')?.value ?? '',
  };
}

function syncRubricTotalsToInputs(source = 'items') {
  const payload = collectScoringRubricPayload();
  const calc = computeRubricTotals(payload);

  if (source === 'items') {
    if (calc.usedBookItems && $('score-book-total')) $('score-book-total').value = calc.bookTotal;
    if (calc.usedVideoItems && $('score-video-total')) $('score-video-total').value = calc.videoTotal;
  }

  if ($('rubric-book-badge')) {
    $('rubric-book-badge').textContent = toKhmerDigits(`${calc.bookTotal ?? 0} / 100`);
  }
  if ($('rubric-video-badge')) {
    $('rubric-video-badge').textContent = toKhmerDigits(`${calc.videoTotal ?? 0} / 100`);
  }

  if ((source === 'items' || source === 'category') && calc.combinedScore !== null) {
    $('score-input-value').value = calc.combinedScore;
  }
  updateScoringLivePreview();
  return calc;
}

function renderThreePartRubric(rubric, values = {}) {
  $('rubric-3part').innerHTML = rubric.parts
    .map((part) => {
      const max = part.items[0].max;
      return `
        <details class="rubric-accordion" open>
          <summary class="rubric-summary">
            <span class="rubric-part-title">${escapeHtml(part.titleKm)} (${toKhmerDigits(part.items.length)} សំណួរ × ${toKhmerDigits(max)} = ${toKhmerDigits(part.items.length * max)} ពិន្ទុ)</span>
            <span id="eval3-badge-${part.key}" class="badge badge-primary"></span>
          </summary>
          <div class="rubric-grid rubric-grid-single">${part.items
            .map(
              (item) => `
            <div class="rubric-item-row">
              <label for="eval3_${item.id}"><strong>${item.no}.</strong> ${escapeHtml(item.labelKm)} <span class="text-muted">(0–${item.max})</span></label>
              <input type="number" id="eval3_${item.id}" class="input-control rubric-item-input eval3-input" data-eval-id="${item.id}" min="0" max="${item.max}" step="0.5" value="${escapeHtml(values?.[item.id] ?? '')}" />
            </div>`
            )
            .join('')}
          </div>
        </details>`;
    })
    .join('');
}

function collectEvalFormPayload() {
  const items = {};
  document.querySelectorAll('#rubric-3part .eval3-input').forEach((inp) => {
    if (inp.value !== '') items[inp.dataset.evalId] = Number(inp.value);
  });
  return { items, interviewDate: $('score-interview-date').value };
}

function syncThreePartTotals() {
  const calc = computeThreePartTotals(activeThreePart, collectEvalFormPayload().items);
  for (const part of calc.parts) {
    $(`eval3-badge-${part.key}`).textContent = toKhmerDigits(`${part.total} / 100 • ${part.answered}/${part.count}`);
  }
  const slot = Number($('score-slot-select').value);
  const savedScore = activeScoringProject[`score${slot}`] ?? '';
  $('score-input-value').value = calc.answered === 0 ? savedScore : (calc.combinedScore ?? '');
  updateScoringLivePreview();
}

/** Show either the 3-part rubric (read-only total) or the direct score entry fields. */
function applyScoringFormMode() {
  const isThreePart = Boolean(activeThreePart);
  const pending = activeSelfEvalPending;
  const submitBtn = document.querySelector('#scoring-form button[type="submit"]');
  if (submitBtn) submitBtn.disabled = pending;
  ['score-input-value', 'score-comment-input'].forEach((id) => $(id)?.closest('.form-group')?.classList.toggle('hidden', pending));
  if (pending) {
    document.querySelectorAll('#scoring-form .direct-score-only, #scoring-form .three-part-only').forEach((el) => el.classList.add('hidden'));
    $('rubric-3part').innerHTML = '';
    return;
  }
  document.querySelectorAll('#scoring-form .direct-score-only').forEach((el) => el.classList.toggle('hidden', isThreePart));
  document.querySelectorAll('#scoring-form .three-part-only').forEach((el) => el.classList.toggle('hidden', !isThreePart));
  const total = $('score-input-value');
  total.readOnly = isThreePart;
  total.step = isThreePart ? 'any' : '0.5';
  total.placeholder = isThreePart ? 'គណនាស្វ័យប្រវត្តិ' : 'ឧ. 87.5';
  $('score-total-label').textContent = isThreePart ? 'ពិន្ទុសរុប = (I + II + III) ÷ 3' : 'ពិន្ទុសរុប (0 – 100) *';
  if (!isThreePart) $('rubric-3part').innerHTML = '';
}

function scheduleScoringDraftSave() {
  if (!state.activeScoringDraftKey) return;
  markUnsavedChanges(true, 'scoring');
  clearTimeout(state.scoringDraftTimer);
  state.scoringDraftTimer = setTimeout(() => {
    const saved = draftManager.saveDraft(state.activeScoringDraftKey, {
      base: state.activeScoringBase,
      score: $('score-input-value').value,
      comment: $('score-comment-input').value,
      ...(activeThreePart ? { evalForm: collectEvalFormPayload() } : { rubric: collectScoringRubricPayload() }),
    });
    if (saved) {
      renderDraftStatusBanner(
        'scoring-draft-status',
        `💾 បានរក្សាទុកព្រាងពិន្ទុស្វ័យប្រវត្តិ (Auto-Draft ${formatSyncTime(saved.updatedAt)})`,
        'draft-saved'
      );
    } else {
      renderDraftFailedBanner('scoring-draft-status');
    }
  }, 1000);
}

function openScoringModal(project) {
  // Stage 2 gate: the single door to numeric scoring, so no entry point can score a club that is not វាយតម្លៃបាន
  if (project.evalStatus !== EVAL_READY) {
    showToast(`គម្រោង ${project.code} មានស្ថានភាព "${project.evalStatus}" ដូច្នេះមិនអាចដាក់ពិន្ទុបានទេ។ សូមរង់ចាំការវាយតម្លៃបឋម។`, 'warning');
    return;
  }
  activeScoringProject = project;
  clearTimeout(state.scoringDraftTimer);
  state.dirtyKeys.delete('scoring');
  renderDraftStatusBanner('scoring-draft-status', '');

  $('scoring-modal-title').textContent = `ដាក់ពិន្ទុគម្រោង ${project.code} (${project.round || 'ជុំទី១'})`;
  $('score-proj-id').value = project.id;

  $('scoring-drive-bar').innerHTML = `<strong>របាយការណ៍ និងវីដេអូ:</strong> ${
    renderDriveLink(project, '📁 បើក Folder', 'btn btn-primary btn-sm') || '<span class="text-muted">មិនទាន់មានតំណភ្ជាប់</span>'
  }`;
  renderScoringEvaluationPanel();

  // Module & Round specific rubric guidance hint
  const modKey = inferProjectModule(project.module, project.projectType);
  const modHint = getModuleRubricHint(modKey);
  activeThreePart = getThreePartRubric(project);
  activeSelfEvalPending = getCommitteeModule(project) === 'self' && !getSelfEvalRubric(project);
  const roundHint = activeThreePart ? '' : ROUND_SCORING_GUIDANCE[project.round || 'ជុំទី១'] || '';
  applyScoringFormMode();
  if (activeSelfEvalPending && $('scoring-module-hint')) {
    const saved = [project.score1, project.score2]
      .map((v, i) => (v !== null && v !== undefined && v !== '' ? `គ.ក ទី${i + 1}៖ ${v}` : ''))
      .filter(Boolean)
      .join(' • ');
    $('scoring-module-hint').innerHTML = `
      <div><strong>⏳ ឧបករណ៍វាយតម្លៃមុខវិជ្ជា "${escapeHtml(canonicalSubjectKm(project.subjectKm))}" (គណៈកម្មការស្វ័យវាយតម្លៃ)</strong></div>
      <div style="margin-top:3px;">ឧបករណ៍វាយតម្លៃនេះមិនទាន់ត្រូវបានបញ្ចូលទេ។ សូមរង់ចាំការបញ្ចូលលក្ខណៈវិនិច្ឆ័យផ្លូវការ មុនពេលដាក់ពិន្ទុ។ មិនប្រើឧបករណ៍វាយតម្លៃទូទៅទេ។</div>
      ${saved ? `<div class="small text-muted" style="margin-top:2px;">ពិន្ទុដែលបានរក្សាទុករួច (នៅដដែល)៖ ${escapeHtml(saved)}</div>` : ''}`;
  } else if ($('scoring-module-hint')) {
    $('scoring-module-hint').innerHTML = `
      <div><strong>${escapeHtml(modHint.title)}</strong> • <span class="badge ${getProjectModuleMeta(modKey).badgeClass}">${escapeHtml(modKey || project.projectType || '-')}</span> <span class="badge badge-info">${escapeHtml(project.round || 'ជុំទី១')}</span></div>
      <div style="margin-top:3px;">${escapeHtml(modHint.hint)}</div>
      ${roundHint ? `<div class="small text-muted" style="margin-top:2px;">${escapeHtml(roundHint)}</div>` : ''}
    `;
  }

  $('scoring-project-summary').innerHTML = `
    <div class="detail-item"><div class="detail-label">កូដគម្រោង / មុខវិជ្ជា</div><div class="detail-value">${escapeHtml(project.code)} • ${escapeHtml(project.subjectKm)}</div></div>
    <div class="detail-item"><div class="detail-label">ប្រធានបទ (ខ្មែរ)</div><div class="detail-value">${escapeHtml(project.topicKm || '-')}</div></div>
    <div class="detail-item"><div class="detail-label">Project Topic (EN)</div><div class="detail-value">${escapeHtml(project.topicEn || '-')}</div></div>
  `;

  $('scoring-students-list').innerHTML = (project.students || []).length
    ? project.students
        .map(
          (s, i) =>
            `<span class="badge badge-info">${i + 1}. ${escapeHtml(s.nameKm || s.nameEn)} (${escapeHtml(s.className || '-')})</span>`
        )
        .join('')
    : '<span class="text-muted">គ្មានឈ្មោះសិស្ស</span>';

  const userSlot = getUserEvaluatorSlot(state.user, project);
  const slotSelect = $('score-slot-select');

  if (userSlot) {
    slotSelect.value = String(userSlot);
    slotSelect.disabled = true;
  } else {
    slotSelect.disabled = false;
    slotSelect.value = project.score1 === null ? '1' : '2';
  }

  const syncSlotInputs = (skipDraft = false) => {
    const s = Number(slotSelect.value);
    state.activeScoringDraftKey = `scoring_${project.id}_slot_${s}`;
    renderDraftStatusBanner('scoring-draft-status', '');

    const savedRubric = s === 1 ? project.rubric1 : project.rubric2;
    let scoreVal = s === 1 ? (project.score1 ?? '') : (project.score2 ?? '');
    let commentVal = s === 1 ? (project.comment1 || '') : (project.comment2 || '');
    let bookScoreVal = savedRubric?.bookTotal ?? '';
    let videoScoreVal = savedRubric?.videoTotal ?? '';
    let bookItems = savedRubric?.bookItems || {};
    let videoItems = savedRubric?.videoItems || {};
    const savedForm = s === 1 ? project.evalForm1 : project.evalForm2;
    let formItems = savedForm?.items || {};
    let interviewDate = savedForm?.interviewDate || '';

    // What is saved on the server for this slot; a draft belongs to exactly one such state
    state.activeScoringBase = stableStringify([scoreVal, commentVal, savedRubric ?? null, savedForm ?? null]);

    if (!skipDraft) {
      let existingDraft = draftManager.loadDraft(state.activeScoringDraftKey);
      const outdated = existingDraft?.data && (existingDraft.data.base !== undefined
        ? existingDraft.data.base !== state.activeScoringBase
        : String(existingDraft.updatedAt) <= String(project.updatedAt || ''));
      if (outdated) {
        existingDraft = null;
        renderDraftStatusBanner(
          'scoring-draft-status',
          'ℹ️ មិនបានស្តារព្រាងពិន្ទុចាស់ទេ ព្រោះពិន្ទុត្រូវបានកែប្រែបន្ទាប់ពីព្រាងនោះ។',
          'draft-saved'
        );
      }
      if (existingDraft?.data) {
        if (existingDraft.data.score !== undefined) scoreVal = existingDraft.data.score;
        if (existingDraft.data.comment !== undefined) commentVal = existingDraft.data.comment;
        if (existingDraft.data.rubric) {
          bookScoreVal = existingDraft.data.rubric.bookScore ?? bookScoreVal;
          videoScoreVal = existingDraft.data.rubric.videoScore ?? videoScoreVal;
          bookItems = existingDraft.data.rubric.bookItems || bookItems;
          videoItems = existingDraft.data.rubric.videoItems || videoItems;
        }
        if (existingDraft.data.evalForm) {
          formItems = existingDraft.data.evalForm.items || formItems;
          interviewDate = existingDraft.data.evalForm.interviewDate ?? interviewDate;
        }
        markUnsavedChanges(true, 'scoring');
        renderDraftStatusBanner(
          'scoring-draft-status',
          `♻️ បានស្តារព្រាងពិន្ទុស្វ័យប្រវត្តិពីម៉ោង ${formatSyncTime(existingDraft.updatedAt)} — សូមចុច "រក្សាទុកទិន្នន័យ (Save)"`,
          'draft-recovered',
          () => {
            draftManager.clearDraft(state.activeScoringDraftKey);
            state.dirtyKeys.delete('scoring');
            syncSlotInputs(true);
            showIdleSyncStatus();
            showToast('បានលុបព្រាងពិន្ទុរួចរាល់!', 'info');
          }
        );
      }
    }

    $('score-input-value').value = scoreVal;
    $('score-comment-input').value = commentVal;
    if ($('score-book-total')) $('score-book-total').value = bookScoreVal;
    if ($('score-video-total')) $('score-video-total').value = videoScoreVal;
    renderRubricItems('rubric-book-list', BOOK_REPORT_RUBRIC, bookItems, 'book');
    renderRubricItems('rubric-video-list', VIDEO_PRESENTATION_RUBRIC, videoItems, 'video');
    $('score-interview-date').value = interviewDate;
    if (activeThreePart) {
      renderThreePartRubric(activeThreePart, formItems);
      syncThreePartTotals();
    } else {
      syncRubricTotalsToInputs('init');
    }
  };

  slotSelect.onchange = () => syncSlotInputs(false);
  syncSlotInputs(false);
  openModal('scoring-modal');
}

// ==================== EVENT LISTENERS ====================
function bindEvents() {
  // Show/Hide Password toggle on Login Screen
  $('toggle-login-password-btn')?.addEventListener('click', () => {
    const input = $('login-password');
    const btn = $('toggle-login-password-btn');
    if (!input || !btn) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? '🙈' : '👁';
    btn.setAttribute('aria-pressed', String(show));
  });

  // Demo logins are a development shortcut; the live site never shows them
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    $('demo-accounts-box')?.classList.remove('hidden');
  } else {
    $('demo-accounts-box')?.remove();
    // A leftover offline flag would mislabel the live login screen; stored offline data is untouched
    if (!getCurrentUser()) setOfflineModeForced(false);
  }

  // Login form (Firebase Auth in Cloud Mode, or Local Offline Mode) & fallback button
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('login-error');
    errBox.classList.add('hidden');
    try {
      setOfflineModeForced(false);
      const user = await login($('login-email').value, $('login-password').value);
      await enterApp(user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  $('google-login-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const errBox = $('login-error');
    errBox.classList.add('hidden');
    btn.disabled = true;
    try {
      setOfflineModeForced(false);
      const user = await loginWithGoogle();
      await enterApp(user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  $('offline-mode-btn')?.addEventListener('click', async () => {
    const errBox = $('login-error');
    errBox.classList.add('hidden');
    try {
      const user = await loginOfflineDemo('phaijohnaa@gmail.com', 'admin123');
      await enterApp(user);
      showToast('បានចូលប្រើក្នុង Local Offline Mode (ផៃ ចន)', 'info');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });

  document.querySelectorAll('.demo-pill').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const errBox = $('login-error');
      errBox.classList.add('hidden');
      try {
        const user = await loginOfflineDemo(btn.dataset.email, btn.dataset.pass);
        await enterApp(user);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  });

  $('logout-btn').addEventListener('click', async () => {
    if (hasAnyUnsavedChanges() && !confirm('មានទិន្នន័យមិនទាន់រក្សាទុក។ ការចាកចេញនឹងលុបព្រាងទាំងនេះ។ បន្តចាកចេញ?')) return;
    // Stop pending auto-saves so they cannot rewrite a draft after it is cleared
    clearTimeout(state.projectDraftTimer);
    clearTimeout(state.scoringDraftTimer);
    clearTimeout(state.mentorReportDraftTimer);
    state.dirtyKeys.clear();
    const { diskCacheCleared } = await logout();
    if (!diskCacheCleared) {
      alert('បានចាកចេញហើយ ប៉ុន្តែទិន្នន័យខ្លះនៅសល់ក្នុង Browser នេះ (ការកែប្រែមិនទាន់ផ្ញើទៅ Cloud ឬកម្មវិធីនៅបើកក្នុង Tab ផ្សេង)។ បើជាម៉ាស៊ីនរួម សូមបិទ Tab ផ្សេង ភ្ជាប់អ៊ីនធឺណិត រួចចូល និងចាកចេញម្តងទៀត។');
    }
    // A reload also drops the previous user's data held in memory and on screen
    location.reload();
  });

  bindDashboardEvents();
  initTooltips();

  // Sidebar navigation, desktop collapse & mobile drawer
  document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('open-sidebar-btn').addEventListener('click', toggleSidebar);
  $('close-sidebar-btn').addEventListener('click', collapseSidebar);
  $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);
  window.addEventListener('resize', () => {
    if (!isMobileViewport()) closeMobileSidebar();
    updateSidebarAria();
  });

  // Manual Refresh button
  $('refresh-data-btn').addEventListener('click', () => loadAllData(true));

  // Project filters (including module & Round 1/2 filters)
  ['filter-search', 'filter-round', 'filter-module', 'filter-campus', 'filter-subject', 'filter-type', 'filter-completeness'].forEach((id) => {
    $(id)?.addEventListener('input', renderProjectsView);
    $(id)?.addEventListener('change', renderProjectsView);
  });

  $('proj-type')?.addEventListener('change', () => {
    if ($('proj-module')) $('proj-module').value = inferProjectModule('', $('proj-type').value);
  });
  // Module and project type are the same list, so keep both selects in step.
  $('proj-module')?.addEventListener('change', () => {
    $('proj-type').value = $('proj-module').value;
  });

  $('add-project-btn').addEventListener('click', () => openProjectModal(null));

  // Bulk approve complete projects (Projects view + Committee view)
  const handleBulkApprove = async (roundVal) => {
    try {
      const count = await bulkApproveCompleteProjects(roundVal, state.user);
      await loadAllData(false);
      showToast(
        count > 0
          ? `បានអនុម័តគម្រោងពេញលេញចំនួន ${count} ទៅជា "វាយតម្លៃបាន"`
          : 'គ្មានគម្រោងពេញលេញដែលកំពុងរង់ចាំពិនិត្យទេ។',
        count > 0 ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };
  $('bulk-approve-eval-btn').addEventListener('click', () => handleBulkApprove($('filter-round').value));
  $('committee-bulk-approve-btn').addEventListener('click', () => handleBulkApprove($('committee-round').value));

  // Inline evalStatus change in Projects table
  $('projects-tbody').addEventListener('change', async (e) => {
    const sel = e.target.closest('.proj-eval-status-select');
    if (!sel) return;
    try {
      await updateProjectEvalStatus(sel.dataset.id, sel.value, state.user);
      await loadAllData(false);
      showToast(`បានកែប្រែស្ថានភាពទៅជា "${sel.value}"`, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  // Project table actions
  $('projects-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    const proj = state.projects.find((p) => p.id === id);
    if (!proj) return;

    if (action === 'view-project') openProjectDetailModal(proj);
    if (action === 'edit-drive-link') openWithLatestProject(proj.id, openDriveLinkModal);
    if (action === 'toggle-penalty') {
      const penalty = proj.penalty === QUICK_PENALTY ? 0 : QUICK_PENALTY;
      try {
        await updateProjectEvaluation(proj.id, { penalty }, state.user);
        await loadAllData(false);
        showToast(penalty ? `បានដក ២០ ពិន្ទុ (${proj.code})` : `បានលុបការដកពិន្ទុ (${proj.code})`, 'success');
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
    if (action === 'edit-project') openWithLatestProject(proj.id, (latest) => openProjectModal(latest));
    if (action === 'delete-project') {
      if (!confirm(`តើអ្នកពិតជាចង់លុបគម្រោង ${proj.code} មែនទេ?`)) return;
      try {
        await deleteProject(proj.id, state.user, state.settings, { confirmBackup: confirmBackupSaved });
        await loadAllData(false);
        showToast(`បានលុបគម្រោង ${proj.code}`, 'success');
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
  });

  $('drive-link-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setCloudSyncStatus('saving');
    try {
      await updateProjectReportLink($('drive-link-proj-id').value, $('drive-link-input').value, state.user, state.settings);
      closeModal('drive-link-modal');
      await loadAllData(false);
      setCloudSyncStatus('saved');
      showToast('បានរក្សាទុកតំណភ្ជាប់ Drive!', 'success');
    } catch (err) {
      setCloudSyncStatus('error');
      showToast(err.message, 'danger');
    }
  });

  // Project form live behaviors
  $('proj-subject-km').addEventListener('change', () => {
    $('proj-subject-en').value = getSubjectEn($('proj-subject-km').value);
    if (!$('proj-id').value) refreshAutoCode();
    refreshStudentRowLabelsAndPreview();
  });

  $('proj-mentor-en').addEventListener('input', () => {
    if (!$('proj-id').value) refreshAutoCode();
  });

  $('regen-code-btn').addEventListener('click', refreshAutoCode);

  $('proj-mentor-select').addEventListener('change', (e) => {
    const u = state.users.find((x) => x.id === e.target.value);
    if (!u) return;
    $('proj-mentor-km').value = u.nameKm || '';
    $('proj-mentor-en').value = u.nameEn || '';
    $('proj-mentor-gender').value = u.gender || 'ប្រុស';
    $('proj-mentor-phone').value = u.phone || '';
    if (u.campus) $('proj-campus').value = u.campus;
    if (u.subjectKm && !$('proj-subject-km').value) {
      $('proj-subject-km').value = u.subjectKm;
      $('proj-subject-en').value = getSubjectEn(u.subjectKm);
    }
    if (!$('proj-id').value) refreshAutoCode();
  });

  $('add-student-row-btn').addEventListener('click', () => {
    const container = $('students-container');
    const count = container.querySelectorAll('[data-student-row]').length;
    if (count >= 4) return;
    container.insertAdjacentHTML('beforeend', createStudentRowHtml({}, count));
    refreshStudentRowLabelsAndPreview();
  });

  $('students-container').addEventListener('click', (e) => {
    if (e.target.classList.contains('remove-student-btn')) {
      e.target.closest('[data-student-row]')?.remove();
      refreshStudentRowLabelsAndPreview();
      scheduleProjectDraftSave();
    }
  });

  $('project-form').addEventListener('input', () => {
    refreshStudentRowLabelsAndPreview();
    scheduleProjectDraftSave();
  });
  $('project-form').addEventListener('change', scheduleProjectDraftSave);

  let savingProject = false;
  $('project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (savingProject) return; // a second click while saving would register the project twice
    savingProject = true;
    setCloudSyncStatus('saving');
    try {
      const payload = {
        id: $('proj-id').value || null,
        campus: $('proj-campus').value,
        round: $('proj-round').value,
        module: $('proj-module')?.value || inferProjectModule('', $('proj-type').value),
        evalStatus: $('proj-eval-status').value,
        code: $('proj-code').value,
        subjectKm: $('proj-subject-km').value,
        subjectEn: $('proj-subject-en').value,
        // Only send a mentorId when a mentor was explicitly chosen from the (visible) mentor selector.
        // Otherwise leave empty so saveProject preserves the existing project's mentorId.
        mentorId: $('admin-mentor-select-wrap').classList.contains('hidden')
          ? ''
          : $('proj-mentor-select').value || '',
        mentorNameKm: $('proj-mentor-km').value,
        mentorNameEn: $('proj-mentor-en').value,
        mentorGender: $('proj-mentor-gender').value,
        mentorPhone: $('proj-mentor-phone').value,
        topicKm: $('proj-topic-km').value,
        topicEn: $('proj-topic-en').value,
        projectType: $('proj-type').value,
        reportLink: $('proj-report-link').value,
        shortList: $('proj-shortlist').value,
        students: collectStudentsFromForm(),
      };

      const saved = await saveProject(payload, state.user, state.settings, { base: state.activeProjectFormBase });
      clearTimeout(state.projectDraftTimer);
      if (state.activeProjectDraftKey) draftManager.clearDraft(state.activeProjectDraftKey);
      state.dirtyKeys.delete('project');
      closeModal('project-modal');
      await loadAllData(false);
      setCloudSyncStatus('saved');
      showToast(`បានរក្សាទុកគម្រោង ${saved.code} រួចរាល់!`, 'success');
    } catch (err) {
      setCloudSyncStatus('error');
      if (err.code === 'DUPLICATE_STUDENTS') {
        showDuplicateModal(err.conflicts);
      } else {
        showToast(err.message, 'danger');
      }
    } finally {
      savingProject = false;
    }
  });

  // Users view filters & actions
  ['user-filter-search', 'user-filter-role', 'user-filter-campus'].forEach((id) => {
    $(id).addEventListener('input', renderUsersView);
    $(id).addEventListener('change', renderUsersView);
  });

  $('add-user-btn').addEventListener('click', () => openUserModal(null));

  $('users-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    const target = state.users.find((u) => u.id === id);
    if (!target) return;

    if (action === 'edit-user') openUserModal(target);
    if (action === 'reset-pass') {
      const nextPass = prompt(`បញ្ចូលពាក្យសម្ងាត់ថ្មីសម្រាប់ ${target.nameKm}:`, 'ngs12345');
      if (!nextPass) return;
      try {
        await resetUserPassword(target.id, nextPass, state.user);
        await loadAllData(false);
        showToast(`បានកំណត់ពាក្យសម្ងាត់ថ្មីសម្រាប់ ${target.nameKm}`, 'success');
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
    if (action === 'delete-user') {
      if (!confirm(`តើអ្នកពិតជាចង់លុបគណនី ${target.nameKm} មែនទេ?`)) return;
      try {
        await deleteUser(target.id, state.user, { confirmBackup: confirmBackupSaved });
        await loadAllData(false);
        showToast(`បានលុបគណនី ${target.nameKm}`, 'success');
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
  });

  $('user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setCloudSyncStatus('saving');
    try {
      const saved = await saveUser(
        {
          id: $('usr-id').value || null,
          nameKm: $('usr-name-km').value,
          nameEn: $('usr-name-en').value,
          email: $('usr-email').value,
          password: $('usr-password').value,
          gender: $('usr-gender').value,
          phone: $('usr-phone').value,
          campus: $('usr-campus').value,
          subjectKm: $('usr-subject').value,
          role: $('usr-role').value,
          projectTitle: $('usr-project-title')?.value || '',
        },
        state.user
      );
      closeModal('user-modal');
      await loadAllData(false);
      setCloudSyncStatus('saved');
      showToast(
        saved.authProvisioned
          ? 'បានរក្សាទុកគណនី និងបង្កើត Firebase Auth រួចរាល់!'
          : 'បានរក្សាទុកគណនីរួចរាល់!',
        'success'
      );
    } catch (err) {
      setCloudSyncStatus('error');
      showToast(err.message, 'danger');
    }
  });

  // Settings view
  $('setting-is-open').addEventListener('change', updateSettingsStatusPreview);
  $('setting-deadline').addEventListener('change', updateSettingsStatusPreview);

  $('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canEditSettings(state.user)) return;
    setCloudSyncStatus('saving');
    try {
      await dbAdapter.saveSettings({
        isOpen: $('setting-is-open').checked,
        deadline: $('setting-deadline').value,
        updatedBy: state.user.nameKm || state.user.nameEn,
      });
      await loadAllData(false);
      setCloudSyncStatus('saved');
      showToast('បានរក្សាទុកការកំណត់ការចុះឈ្មោះរួចរាល់!', 'success');
    } catch (err) {
      setCloudSyncStatus('error');
      showToast(err.message, 'danger');
    }
  });

  // Layer 3: Full System Backup & Restore (JSON)
  $('full-backup-json-btn')?.addEventListener('click', async () => {
    if (!canEditSettings(state.user)) return;
    try {
      const res = await exportFullBackupJson(state.user);
      showToast(
        `បានទាញយក ${res.filename} (${res.counts.projects} គម្រោង, ${res.counts.users} គណនី, ${res.counts.evaluations} ការវាយតម្លៃ, ${res.counts.mentorReports} របាយការណ៍ប្រចាំខែ)`,
        'success'
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  $('trigger-restore-json-btn')?.addEventListener('click', () => {
    if (!canManageSystem(state.user)) return;
    $('restore-backup-file')?.click();
  });

  $('restore-backup-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      state.pendingRestoreBackup = parsed;
      $('restore-preview-details').innerHTML = `
        <div><strong>ឯកសារ៖</strong> ${escapeHtml(file.name)} ${parsed.exportedAt ? `(${escapeHtml(formatDateTime(parsed.exportedAt))})` : ''}</div>
        <div style="margin-top:4px;">
          នឹងស្តារ/បញ្ចូលទិន្នន័យ៖
          <strong>${parsed.counts.projects}</strong> គម្រោង •
          <strong>${parsed.counts.users}</strong> គណនី •
          <strong>${parsed.counts.evaluations}</strong> ការវាយតម្លៃ •
          <strong>${parsed.counts.support}</strong> គណៈកម្មការជួយគាំទ្រ •
          <strong>${parsed.counts.mentorReports}</strong> របាយការណ៍ប្រចាំខែ
          ${parsed.counts.hasSettings ? '• <strong>ការកំណត់ប្រព័ន្ធ</strong>' : ''}
        </div>
      `;
      $('restore-preview-box').classList.remove('hidden');
    } catch (err) {
      state.pendingRestoreBackup = null;
      $('restore-preview-box')?.classList.add('hidden');
      showToast(err.message, 'danger');
    } finally {
      e.target.value = '';
    }
  });

  $('cancel-restore-json-btn')?.addEventListener('click', () => {
    state.pendingRestoreBackup = null;
    $('restore-preview-box')?.classList.add('hidden');
  });

  $('confirm-restore-json-btn')?.addEventListener('click', async () => {
    if (!canManageSystem(state.user) || !state.pendingRestoreBackup) return;
    const c = state.pendingRestoreBackup.counts;
    if (
      !confirm(
        `តើអ្នកពិតជាចង់ស្តារទិន្នន័យពី Backup (${c.projects} គម្រោង, ${c.users} គណនី, ${c.support} គាំទ្រ, ${c.mentorReports} របាយការណ៍ប្រចាំខែ) មែនទេ?`
      )
    ) {
      return;
    }
    const restoreBtn = $('confirm-restore-json-btn');
    restoreBtn.disabled = true;
    try {
      const res = await restoreFullBackupJson(state.pendingRestoreBackup, state.user, {
        confirmRestore: confirmRestoreAfterBackup,
      });
      if (!res) {
        showToast('បានបោះបង់ការស្តារ — គ្មានទិន្នន័យណាត្រូវបានកែប្រែទេ។', 'info');
        return;
      }
      state.pendingRestoreBackup = null;
      $('restore-preview-box')?.classList.add('hidden');
      await loadAllData(true);
      setCloudSyncStatus('saved');
      showToast(
        `ស្តារទិន្នន័យជោគជ័យ៖ ${res.projectsRestored} គម្រោង, ${res.usersRestored} គណនី, ${res.supportRestored} គាំទ្រ, ${res.mentorReportsRestored} របាយការណ៍ប្រចាំខែ!`,
        'success'
      );
    } catch (err) {
      setCloudSyncStatus('error');
      showToast(err.message, 'danger');
    } finally {
      restoreBtn.disabled = false;
    }
  });

  $('reset-demo-btn').addEventListener('click', async () => {
    if (!confirm('កំណត់ទិន្នន័យ Local Demo Mode ឡើងវិញទាំងអស់?')) return;
    resetDemoStorage();
    state.selectedEvaluatorIds.clear();
    state.selectedSelfEvaluatorIds.clear();
    state.poolsInitialized = false;
    state.selectedSupportIds.clear();
    await loadAllData(true);
    showToast('បានកំណត់ទិន្នន័យ Demo ឡើងវិញ!', 'success');
  });

  // Excel Importer view
  $('download-sample-xlsx-btn').addEventListener('click', () => {
    try {
      downloadSampleExcelTemplate();
      showToast('បានទាញយកគំរូ Excel (BT-ចុះឈ្មោះ)!', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  $('excel-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      state.importBuffer = buf;
      const sheets = listRegistrationSheets(buf);
      $('import-sheet').innerHTML = sheets.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
      $('import-sheet-group').classList.toggle('hidden', sheets.length < 2);
      await runProjectImportPreview();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  async function runProjectImportPreview() {
    if (!state.importBuffer) return;
    const preview = await parseOfficialExcel(state.importBuffer, $('import-campus').value, $('import-sheet').value);
    renderImportPreview(preview);
    showToast(`បានអានគម្រោងចំនួន ${preview.stats.totalProjects} ពី Sheet "${preview.sheetName}"`, 'info');
  }

  $('import-sheet').addEventListener('change', async () => {
    try {
      await runProjectImportPreview();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  $('cancel-import-btn').addEventListener('click', () => {
    state.importPreview = null;
    state.importBuffer = null;
    $('import-sheet-group').classList.add('hidden');
    $('excel-file-input').value = '';
    $('import-preview-area').classList.add('hidden');
  });

  // While an import is being written, it cannot be submitted again, cancelled or replaced
  const setImportBusy = (busy) => {
    state.importInFlight = busy;
    ['confirm-import-btn', 'cancel-import-btn', 'excel-file-input', 'import-sheet', 'import-campus'].forEach((id) => {
      $(id).disabled = busy;
    });
  };

  $('confirm-import-btn').addEventListener('click', async () => {
    if (!state.importPreview || state.importInFlight) return;
    setImportBusy(true);
    try {
      const skipDuplicates = $('import-skip-duplicates').checked;
      const res = await commitExcelImport(state.importPreview, { skipDuplicates, user: state.user });
      state.importPreview = null;
      state.importBuffer = null;
      $('import-sheet-group').classList.add('hidden');
      $('excel-file-input').value = '';
      $('import-preview-area').classList.add('hidden');
      await loadAllData(true);
      // Re-plan an already loaded folder-link workbook so "គម្រោងក្នុងជុំនេះ" reflects the new projects
      if (state.folderLinkBuffer) {
        try {
          renderFolderLinkPreview(
            await previewFolderLinkImport(
              state.folderLinkBuffer,
              $('folder-link-campus').value,
              $('folder-link-round').value,
              state.user
            )
          );
        } catch (err) {
          showToast(err.message, 'danger');
        }
      }
      showToast(
        `នាំចូលជោគជ័យ៖ បន្ថែមថ្មី ${res.importedProjects}, ធ្វើបច្ចុប្បន្នភាព ${res.updatedProjects || 0}, បង្កើតគ្រូថ្មី ${res.createdMentors} នាក់ (រំលង ${res.skippedProjects})`,
        'success'
      );
      switchView('projects');
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setImportBusy(false);
    }
  });

  bindFolderLinkImportEvents();

  // ==================== STEP 2: COMMITTEE EVENTS ====================
  document.querySelectorAll('.subtab-btn[data-committee-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.committeeTab = btn.dataset.committeeTab;
      renderCommitteeView();
    });
  });

  $('committee-round').addEventListener('change', renderCommitteeView);
  $('committee-campus')?.addEventListener('change', renderCommitteeView);

  // General and Self-Evaluation committees share the same events; ids of the second one start with "self-"
  const poolSaveTimers = {};
  const persistPool = (module) => {
    clearTimeout(poolSaveTimers[module]);
    poolSaveTimers[module] = setTimeout(async () => {
      try {
        const ids = module === 'self' ? state.selectedSelfEvaluatorIds : state.selectedEvaluatorIds;
        state.committeePools = await saveCommitteePool(module, Array.from(ids), state.user);
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }, 600);
  };
  for (const module of ['general', 'self']) {
    const pfx = module === 'self' ? 'self-' : '';
    const selectedIds = module === 'self' ? state.selectedSelfEvaluatorIds : state.selectedEvaluatorIds;
    $(`${pfx}evaluator-pool-grid`).addEventListener('change', (e) => {
      const cb = e.target.closest('.eval-pool-checkbox');
      if (!cb) return;
      if (cb.checked) selectedIds.add(cb.value);
      else selectedIds.delete(cb.value);
      persistPool(module);
      const campus = $('committee-campus')?.value || '';
      const poolUsers = deduplicateUsersPool(state.users, campus);
      const visibleSelectedCount = poolUsers.filter((u) => selectedIds.has(u.id)).length;
      $(`${pfx}eval-pool-count`).textContent = `គណៈកម្មការ៖ ${toKhmerDigits(visibleSelectedCount)} / ${toKhmerDigits(poolUsers.length)} នាក់`;
    });

    $(`${pfx}eval-select-all-btn`).addEventListener('click', () => {
      const campus = $('committee-campus')?.value || '';
      deduplicateUsersPool(state.users, campus).forEach((u) => selectedIds.add(u.id));
      persistPool(module);
      renderCommitteeView();
    });

    $(`${pfx}eval-clear-all-btn`).addEventListener('click', () => {
      const campus = $('committee-campus')?.value || '';
      if (campus) {
        deduplicateUsersPool(state.users, campus).forEach((u) => selectedIds.delete(u.id));
      } else {
        selectedIds.clear();
      }
      persistPool(module);
      renderCommitteeView();
    });

    $(`${pfx}auto-assign-btn`).addEventListener('click', async () => {
      try {
        const round = $('committee-round').value;
        let skipped = 0;
        const result = await runAutoAssignEvaluators(
          Array.from(selectedIds),
          round,
          state.user,
          {
            module,
            confirmPlan: (plan) => {
              skipped = plan.skipped;
              return confirm(
                `ចាត់តាំងស្វ័យប្រវត្តិ (${round})\n` +
                  `• ចាត់តាំង ${plan.assign} គម្រោង (ក្នុងនោះ ${plan.replace} នឹងប្តូរគណៈកម្មការដែលមានស្រាប់)\n` +
                  `• រំលង ${plan.skipped} គម្រោងដែលមានពិន្ទុរួចហើយ\n` +
                  (plan.warnings.length
                    ? `• ⚠️ ${plan.warnings.length} គម្រោងនឹងមានកន្លែងទទេ (គ្មានគណៈកម្មការមុខវិជ្ជាពាក់ព័ន្ធគ្រប់គ្រាន់)៖\n` +
                      plan.warnings.slice(0, 8).map((w) => `   - ${w.message}`).join('\n') +
                      (plan.warnings.length > 8 ? `\n   ... និង ${plan.warnings.length - 8} ផ្សេងទៀត` : '') + '\n'
                    : '') +
                  'ចុច OK ដើម្បីបន្ត ឬ Cancel ដើម្បីបោះបង់។'
              );
            },
          }
        );
        if (!result) return;
        if (module === 'self') state.selfAssignWarnings = result.warnings;
        else state.assignWarnings = result.warnings;
        await loadAllData(false);
        renderCommitteeView();
        showToast(
          `ចាត់តាំងស្វ័យប្រវត្តិសម្រាប់ ${result.projects.length} គម្រោង (${round}) · រំលង ${skipped} ដែលមានពិន្ទុ` +
            (result.warnings.length ? ` · ⚠️ ${result.warnings.length} គម្រោងមានកន្លែងទទេ` : ''),
          result.warnings.length ? 'warning' : 'success'
        );
      } catch (err) {
        showToast(err.message, 'danger');
      }
    });

    $(`${pfx}committee-projects-tbody`).addEventListener('change', async (e) => {
      const evalStatusSel = e.target.closest('.committee-eval-status-select');
      if (evalStatusSel) {
        try {
          await updateProjectEvalStatus(evalStatusSel.dataset.id, evalStatusSel.value, state.user);
          await loadAllData(false);
          showToast(`បានកែប្រែស្ថានភាពគម្រោងទៅជា "${evalStatusSel.value}"`, 'success');
        } catch (err) {
          showToast(err.message, 'danger');
        }
        return;
      }

      const manualSel = e.target.closest('.manual-eval-select');
      if (manualSel) {
        try {
          if (manualSel.selectedOptions[0]?.dataset.relation === 'unrelated' && manualSel.value) {
            const ok = confirm(
              'គណៈកម្មការនេះមកពីមុខវិជ្ជាមិនពាក់ព័ន្ធនឹងគម្រោង។\nតើអ្នកពិតជាចង់ជ្រើសរើសដោយដៃ (Override) មែនទេ?'
            );
            if (!ok) {
              renderCommitteeView();
              return;
            }
          }
          await manualSwapEvaluator(
            manualSel.dataset.id,
            Number(manualSel.dataset.slot),
            manualSel.value,
            state.user
          );
          await loadAllData(false);
          showToast('បានកែប្រែគណៈកម្មការវាយតម្លៃរួចរាល់!', 'success');
        } catch (err) {
          showToast(err.message, 'danger');
          renderCommitteeView();
        }
      }
    });

  }

  // Support Committee events
  $('support-pool-grid').addEventListener('change', (e) => {
    const cb = e.target.closest('.support-pool-checkbox');
    if (!cb) return;
    if (cb.checked) state.selectedSupportIds.add(cb.value);
    else state.selectedSupportIds.delete(cb.value);
  });

  $('load-bt-support-preset-btn')?.addEventListener('click', async () => {
    try {
      const round = $('committee-round').value;
      const res = await applyBTSupportCommitteePreset(round, state.user);
      const unmatched = res.unmatchedMentorNames;
      await loadAllData(false);
      showToast(
        `ផ្ទុកបញ្ជី BT (២០២៦-២០២៧) រួចរាល់៖ ផ្គូផ្គងបាន ${res.matchedMentors}/${res.totalMentors} គ្រូដឹកនាំ • ធ្វើបច្ចុប្បន្នភាព ${res.updatedProjects} គម្រោង (បង្កើតគណនីគណៈកម្មការថ្មី ${res.createdCommitteeUsers})` +
          (res.skippedSelfMentors.length ? ` • រំលងការគាំទ្រខ្លួនឯង៖ ${res.skippedSelfMentors.join(', ')}` : '') +
          // Active project mentors the preset could not match exactly: they still need a manual Support assignment
          (unmatched.length
            ? ` • ⚠️ រកមិនឃើញ ${toKhmerDigits(unmatched.length)} (ត្រូវចាត់តាំងដោយដៃ)៖ ${unmatched.slice(0, 5).join(', ')}${
                unmatched.length > 5 ? ` +${toKhmerDigits(unmatched.length - 5)} ទៀត` : ''
              }`
            : ''),
        unmatched.length ? 'warning' : 'success',
        unmatched.length ? 12000 : undefined
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  $('auto-balance-support-btn').addEventListener('click', async () => {
    try {
      const round = $('committee-round').value;
      const res = await autoBalanceSupportCommittee(Array.from(state.selectedSupportIds), round, state.user);
      await loadAllData(false);
      const sameSubjTotal = (res.memberSummary || []).reduce((s, m) => s + m.sameSubjectCount, 0);
      const totalClubs = res.updatedProjects?.length || 0;
      showToast(
        `បែងចែកគណៈកម្មការជួយគាំទ្រជោគជ័យ (${totalClubs} ក្លឹប • អាទិភាពមុខវិជ្ជាដូចគ្នា ${sameSubjTotal} ក្លឹប)!`,
        'success'
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  $('support-assign-tbody').addEventListener('change', async (e) => {
    const sel = e.target.closest('.support-member-select');
    if (!sel) return;
    try {
      const round = $('committee-round').value;
      const mentors = groupMentorsForSupport(state.allProjects, state.supportAssignments, round);
      const mentorRec = mentors.find((m) => m.mentorId === sel.dataset.mentorId);
      if (!mentorRec) return;
      await assignSupportCommittee(mentorRec, sel.value, round, state.user);
      await loadAllData(false);
      showToast('បានរក្សាទុកគណៈកម្មការជួយគាំទ្រ!', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  // ==================== STEP 2: SCORING EVENTS ====================
  $('scoring-round').addEventListener('change', renderScoringView);
  $('scoring-search').addEventListener('input', renderScoringView);

  $('scoring-status').addEventListener('change', renderScoringView);
  $('scoring-sub-filter').addEventListener('change', renderScoringView);

  // Stage tabs (1 = preliminary screening, 2 = final scoring), the jump button and the committee switcher
  document.querySelectorAll('[data-scoring-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      scoringStage = btn.dataset.scoringStage;
      scoringStageChosen = true;
      renderScoringView();
    });
  });
  $('scoring-jump-final-btn').addEventListener('click', () => {
    scoringStage = 'final';
    scoringStageChosen = true;
    renderScoringView();
  });
  document.querySelectorAll('[data-scoring-module]').forEach((btn) => {
    btn.addEventListener('click', () => {
      scoringModule = btn.dataset.scoringModule;
      renderScoringView();
    });
  });

  // Stage 1: a row (or its button) opens the screening form
  $('screening-tbody').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-open-screening]');
    if (!row || e.target.closest('a')) return;
    openWithLatestProject(row.dataset.openScreening, openScreeningModal);
  });
  $('screen-penalty-btn').addEventListener('click', () => {
    if (!activeScreeningProject || isScreeningPenaltyLocked(activeScreeningProject)) return;
    screeningPenalty = screeningPenalty === QUICK_PENALTY ? 0 : QUICK_PENALTY;
    renderScreeningPenaltyControls();
  });
  $('screen-note').addEventListener('input', updateScreeningNoteCounter);
  $('screening-form').addEventListener('submit', (e) => {
    e.preventDefault();
    saveScreening();
  });

  // Clicking anywhere on a scorable row (or its button) opens the scoring form
  $('scoring-tbody').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-open-scoring]');
    if (!row || e.target.closest('a')) return;
    const proj = state.allProjects.find((p) => p.id === row.dataset.openScoring);
    if (proj) openWithLatestProject(proj.id, openScoringModal);
  });

  $('score-eval-status').addEventListener('change', (e) => saveScoringEvaluation({ evalStatus: e.target.value }));
  $('score-penalty-20-btn').addEventListener('click', () => {
    saveScoringEvaluation({ penalty: activeScoringProject?.penalty === QUICK_PENALTY ? 0 : QUICK_PENALTY });
  });
  $('score-penalty-input').addEventListener('change', (e) => saveScoringEvaluation({ penalty: e.target.value }));
  // Enter in the penalty box saves the penalty instead of submitting the score form
  $('score-penalty-input').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.target.blur();
  });

  $('score-input-value').addEventListener('input', () => {
    updateScoringLivePreview();
    scheduleScoringDraftSave();
  });
  $('score-book-total')?.addEventListener('input', () => {
    syncRubricTotalsToInputs('category');
    scheduleScoringDraftSave();
  });
  $('score-video-total')?.addEventListener('input', () => {
    syncRubricTotalsToInputs('category');
    scheduleScoringDraftSave();
  });
  $('scoring-form')?.addEventListener('input', (e) => {
    if (e.target.classList.contains('eval3-input')) {
      const { value, max } = e.target;
      if (value !== '' && Number(value) > Number(max)) e.target.value = max;
      if (value !== '' && Number(value) < 0) e.target.value = '0';
      syncThreePartTotals();
      scheduleScoringDraftSave();
      return;
    }
    if (e.target.classList.contains('rubric-item-input')) {
      syncRubricTotalsToInputs('items');
      scheduleScoringDraftSave();
    }
  });
  $('score-comment-input').addEventListener('input', scheduleScoringDraftSave);
  $('score-interview-date').addEventListener('input', scheduleScoringDraftSave);

  $('scoring-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setCloudSyncStatus('saving');
    try {
      const saved = await submitProjectScore(
        {
          projectId: $('score-proj-id').value,
          slot: Number($('score-slot-select').value),
          score: $('score-input-value').value,
          comment: $('score-comment-input').value,
          ...(activeThreePart ? { evalForm: collectEvalFormPayload() } : { rubric: collectScoringRubricPayload() }),
        },
        state.user
      );
      clearTimeout(state.scoringDraftTimer);
      if (state.activeScoringDraftKey) draftManager.clearDraft(state.activeScoringDraftKey);
      state.dirtyKeys.delete('scoring');
      closeModal('scoring-modal');
      await loadAllData(false);
      setCloudSyncStatus('saved');
      showToast(
        `បានរក្សាទុកពិន្ទុគម្រោង ${saved.code} (ពិន្ទុចុងក្រោយ៖ ${saved.finalScore ?? '-'} • ${saved.result || EVAL_PENDING})`,
        'success'
      );
    } catch (err) {
      setCloudSyncStatus('error');
      showToast(err.message, 'danger');
    }
  });

  // Layer 2: Unsaved changes browser warning & online/offline status listener
  window.onbeforeunload = (e) => {
    if (!hasAnyUnsavedChanges()) return undefined;
    e.preventDefault();
    e.returnValue = '';
    return '';
  };
  dbAdapter.onSyncChange(({ error }) => {
    if (error) {
      showToast(`Cloud បានបដិសេធការរក្សាទុកដែលរង់ចាំ (${error.code || error.message}) — សូម Refresh ហើយពិនិត្យទិន្នន័យ។`, 'danger');
      setCloudSyncStatus('error');
    } else {
      setCloudSyncStatus(hasAnyUnsavedChanges() ? 'unsaved' : 'saved');
    }
  });
  window.addEventListener('offline', () => {
    setCloudSyncStatus('offline');
    showToast('គ្មានអ៊ីនធឺណិត — ការកែប្រែនឹងត្រូវរក្សាទុកក្នុង Offline Queue ដោយស្វ័យប្រវត្តិ', 'warning');
  });
  window.addEventListener('online', () => {
    setCloudSyncStatus(hasAnyUnsavedChanges() ? 'unsaved' : 'saved');
    showToast('អ៊ីនធឺណិតបានភ្ជាប់ឡើងវិញ — ប្រព័ន្ធកំពុងធ្វើសមកាលកម្មជាមួយ Cloud!', 'success');
  });

  // ==================== STEP 3: OFFICIAL REPORTS & EXCEL EXPORT ====================
  const applyAutoKhmerDate = (isoDate) => {
    if (!isoDate) return;
    const kh = formatKhmerDate(isoDate);
    if ($('rep-date-picker')) $('rep-date-picker').value = kh.isoDate;
    if ($('rep-lunar-date')) $('rep-lunar-date').value = kh.lunarDate;
    if ($('rep-solar-date')) $('rep-solar-date').value = kh.solarDate;
    state.reportSettings = storeReportSettings({
      ...state.reportSettings,
      printDate: kh.isoDate,
      lunarDate: kh.lunarDate,
      solarDate: kh.solarDate,
    });
    renderReportsPreviewOnly();
  };

  $('rep-date-picker')?.addEventListener('change', (e) => applyAutoKhmerDate(e.target.value));
  $('rep-today-btn')?.addEventListener('click', () => applyAutoKhmerDate(getTodayIsoDate()));

  const reportSettingInputs = [
    'rep-campus', 'rep-round', 'rep-committee', 'rep-project-type', 'rep-year', 'rep-lunar-date',
    'rep-solar-date', 'rep-chair-name', 'rep-logo-left', 'rep-logo-right',
  ];
  reportSettingInputs.forEach((id) => {
    const el = $(id);
    if (!el) return;
    const onUpdate = () => {
      state.reportSettings = storeReportSettings({
        campus: $('rep-campus').value,
        round: $('rep-round').value,
        committee: $('rep-committee')?.value === 'self' ? 'self' : 'general',
        projectType: $('rep-project-type').value,
        academicYear: $('rep-year').value,
        printDate: $('rep-date-picker')?.value || state.reportSettings.printDate,
        lunarDate: $('rep-lunar-date').value,
        solarDate: $('rep-solar-date').value,
        chairName: $('rep-chair-name').value,
        showLeftLogo: $('rep-logo-left').checked,
        showRightLogo: $('rep-logo-right').checked,
      });
      renderReportsPreviewOnly();
    };
    el.addEventListener('input', onUpdate);
    el.addEventListener('change', onUpdate);
  });

  document.querySelectorAll('.subtab-btn[data-report-template]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeReportTemplate = btn.dataset.reportTemplate;
      document.querySelectorAll('.subtab-btn[data-report-template]').forEach((b) => {
        b.classList.toggle('active', b.dataset.reportTemplate === state.activeReportTemplate);
      });
      renderReportsPreviewOnly();
    });
  });

  $('print-report-btn')?.addEventListener('click', () => {
    const orientation = getTemplateOrientation(state.activeReportTemplate);
    let styleEl = document.getElementById('dynamic-page-orientation');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-page-orientation';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: A4 ${orientation}; margin: 10mm 10mm; } }`;
    window.print();
  });

  $('export-excel-btn')?.addEventListener('click', () => {
    try {
      const filename = exportFullExcelWorkbook(
        state.allProjects,
        state.users,
        state.supportAssignments,
        getReportSettingsWithObservers()
      );
      showToast(`បានទាញយកឯកសារ ${filename} រួចរាល់!`, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  // ==================== BULK ROW SELECTION & TWO-STEP DATA CLEANUP ====================
  $('projects-select-all')?.addEventListener('change', (e) => {
    if (!canBulkManageProjects(state.user)) return;
    const list = getFilteredProjects();
    if (e.target.checked) list.forEach((p) => state.selectedProjectIds.add(p.id));
    else list.forEach((p) => state.selectedProjectIds.delete(p.id));
    renderProjectsView();
  });

  $('projects-tbody').addEventListener('change', (e) => {
    const cb = e.target.closest('.proj-row-checkbox');
    if (!cb || !canBulkManageProjects(state.user)) return;
    if (cb.checked) state.selectedProjectIds.add(cb.dataset.id);
    else state.selectedProjectIds.delete(cb.dataset.id);
    updateProjectsBulkBar();
  });

  $('bulk-clear-selection-btn')?.addEventListener('click', () => {
    state.selectedProjectIds.clear();
    renderProjectsView();
  });

  $('bulk-apply-btn')?.addEventListener('click', async () => {
    if (!canBulkManageProjects(state.user)) return;
    const ids = Array.from(state.selectedProjectIds);
    const choice = $('bulk-eval-status-select').value;
    const penalty = choice === 'penalty-20' ? QUICK_PENALTY : choice === 'penalty-0' ? 0 : undefined;
    const evalStatus = penalty === undefined ? choice : '';
    const round = $('bulk-round-select').value;
    if (!ids.length) return showToast('សូមជ្រើសរើសគម្រោងយ៉ាងតិច ១ ជួរ។', 'warning');
    if (!choice && !round) return showToast('សូមជ្រើសរើសការងារគម្រោង ឬជុំដែលត្រូវប្តូរ។', 'warning');
    try {
      const updatedCount = await bulkUpdateSelectedProjects(ids, { evalStatus, penalty, round }, state.user);
      state.selectedProjectIds.clear();
      $('bulk-eval-status-select').value = '';
      $('bulk-round-select').value = '';
      await loadAllData(false);
      showToast(`បានកែប្រែគម្រោងចំនួន ${updatedCount} រួចរាល់!`, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  const updateCleanupModalUI = () => {
    const scope = $('cleanup-scope').value;
    const showFilters = scope === 'scores' || scope === 'all';
    $('cleanup-filter-row').classList.toggle('hidden', !showFilters);

    const preview = previewDataCleanup(
      {
        scope,
        selectedIds: Array.from(state.selectedProjectIds),
        campus: showFilters ? $('cleanup-campus').value : '',
        round: showFilters ? $('cleanup-round').value : '',
      },
      state.allProjects,
      state.users,
      state.user?.id || ''
    );

    const codesText =
      preview.codes.length > 0
        ? `<div class="small" style="margin-top:4px;"><strong>លេខកូដ៖</strong> ${escapeHtml(preview.codes.slice(0, 15).join(', '))}${preview.codes.length > 15 ? ` ... (+${preview.codes.length - 15})` : ''}</div>`
        : '';

    const detailLine =
      scope === 'demo'
        ? `នឹងលុបគម្រោងសាកល្បង <strong>${preview.projectCount}</strong> និងគណនីសាកល្បង <strong>${preview.userCount}</strong> (រក្សាទិន្នន័យពិតទាំងអស់)`
        : scope === 'scores'
        ? `នឹងសម្អាតពិន្ទុ និងការចាត់តាំងគណៈកម្មការលើគម្រោងចំនួន <strong>${preview.projectCount}</strong> (រក្សាគម្រោង និងគ្រូដឹកនាំ)`
        : `នឹងលុបគម្រោងចំនួន <strong>${preview.projectCount}</strong> ជាអចិន្ត្រៃយ៍ (មិនអាចត្រឡប់ក្រោយវិញបានទេ)`;

    const emptyHint =
      preview.totalCount === 0
        ? `<div class="small" style="margin-top:6px;"><strong>⚠️ មិនមានទិន្នន័យត្រូវលុបទេ។</strong> បើចង់លុបគម្រោងពិត/ដែលបាននាំចូល សូមប្តូរវិសាលភាពទៅ <strong>ឃ) លុបគម្រោងទាំងអស់</strong>។</div>`
        : '';

    $('cleanup-preview-box').innerHTML = `<div><strong>${escapeHtml(preview.label)}</strong></div><div>${detailLine}</div>${codesText}${emptyHint}`;
    syncCleanupExecuteBtn(preview.totalCount);
  };

  const syncCleanupExecuteBtn = (targetCount = null) => {
    const checked = $('cleanup-confirm-check').checked;
    const typed = normalizeText($('cleanup-confirm-text').value).toLowerCase();
    const countOk = targetCount === null ? true : targetCount > 0;
    $('cleanup-execute-btn').disabled = !(checked && typed === RESET_CONFIRM_PHRASE && countOk);
  };

  const openCleanupModal = (defaultScope = 'demo') => {
    if (!canResetData(state.user)) return;
    $('cleanup-form').reset();
    $('cleanup-scope').value = defaultScope;
    $('cleanup-confirm-check').checked = false;
    $('cleanup-confirm-text').value = '';
    updateCleanupModalUI();
    openModal('cleanup-modal');
  };

  $('open-cleanup-modal-btn')?.addEventListener('click', () => openCleanupModal('demo'));
  $('bulk-delete-selected-btn')?.addEventListener('click', () => openCleanupModal('selected'));
  $('cleanup-scope')?.addEventListener('change', updateCleanupModalUI);
  $('cleanup-campus')?.addEventListener('change', updateCleanupModalUI);
  $('cleanup-round')?.addEventListener('change', updateCleanupModalUI);
  $('cleanup-confirm-check')?.addEventListener('change', () => updateCleanupModalUI());
  $('cleanup-confirm-text')?.addEventListener('input', () => updateCleanupModalUI());

  $('cleanup-backup-btn')?.addEventListener('click', async () => {
    try {
      const res = await exportFullBackupJson(state.user);
      showToast(`បានទាញយកឯកសារ Backup (${res.filename}) រួចរាល់!`, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  $('cleanup-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const scope = $('cleanup-scope').value;
    const showFilters = scope === 'scores' || scope === 'all';
    const execBtn = $('cleanup-execute-btn');
    const execLabel = execBtn.textContent;
    execBtn.disabled = true;
    execBtn.textContent = '⏳ កំពុងលុបទិន្នន័យ...';
    try {
      const res = await executeDataCleanup(
        {
          scope,
          selectedIds: Array.from(state.selectedProjectIds),
          campus: showFilters ? $('cleanup-campus').value : '',
          round: showFilters ? $('cleanup-round').value : '',
          confirmChecked: $('cleanup-confirm-check').checked,
          confirmText: $('cleanup-confirm-text').value,
          confirmBackup: confirmBackupSaved,
        },
        state.user
      );
      state.selectedProjectIds.clear();
      closeModal('cleanup-modal');
      await loadAllData(true);
      if (res.clearedScores > 0) {
        showToast(`បានសម្អាតពិន្ទុ និងការចាត់តាំងលើ ${res.clearedScores} គម្រោងរួចរាល់!`, 'success');
      } else {
        showToast(`បានលុបគម្រោង ${res.deletedProjects} និងគណនី ${res.deletedUsers} រួចរាល់!`, 'success');
      }
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      execBtn.textContent = execLabel;
      syncCleanupExecuteBtn();
    }
  });

  // Generic modal close buttons
  document.querySelectorAll('.modal-close').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal').forEach((modal) => {
    // A text selection dragged out of the dialog must not count as a backdrop click
    let pressedOnBackdrop = false;
    modal.addEventListener('mousedown', (e) => {
      pressedOnBackdrop = e.target === modal;
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal && pressedOnBackdrop) requestCloseModal(modal.id);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat || e.isComposing) return;
    const top = Array.from(document.querySelectorAll('.modal:not(.hidden)')).pop();
    if (!top) return;
    e.preventDefault();
    requestCloseModal(top.id);
  });
}

function renderReportsView() {
  const s = state.reportSettings || loadReportSettings();
  if ($('rep-campus')) $('rep-campus').value = s.campus;
  if ($('rep-round')) $('rep-round').value = s.round;
  if ($('rep-committee')) $('rep-committee').value = s.committee === 'self' ? 'self' : 'general';
  if ($('rep-project-type')) $('rep-project-type').value = matchModuleFromType(s.projectType);
  if ($('rep-year')) $('rep-year').value = s.academicYear;
  if ($('rep-date-picker')) $('rep-date-picker').value = s.printDate || '2026-12-01';
  if ($('rep-lunar-date')) $('rep-lunar-date').value = s.lunarDate;
  if ($('rep-solar-date')) $('rep-solar-date').value = s.solarDate;
  if ($('rep-chair-name')) $('rep-chair-name').value = s.chairName;
  if ($('rep-logo-left')) $('rep-logo-left').checked = Boolean(s.showLeftLogo);
  if ($('rep-logo-right')) $('rep-logo-right').checked = Boolean(s.showRightLogo);
  renderReportsPreviewOnly();
}

/** Report settings plus the (unstored) Self-Evaluation observers shown in the signature block / Excel. */
function getReportSettingsWithObservers() {
  return { ...state.reportSettings, selfObservers: state.committeePools?.self?.observers };
}

/** The committee choice only applies to Report 1; Reports 2-9 combine both committees. Its value is kept while disabled. */
function syncReportCommitteeSelect() {
  const el = $('rep-committee');
  if (el) el.disabled = state.activeReportTemplate !== 'report1';
}

function renderReportsPreviewOnly() {
  syncReportCommitteeSelect();
  const container = $('report-preview-container');
  if (!container) return;
  container.innerHTML = renderOfficialReportHtml(
    state.activeReportTemplate,
    state.allProjects,
    state.users,
    state.supportAssignments,
    getReportSettingsWithObservers()
  );
  paginateReport(container);
}

// Report 2 and 9 page breaks depend on row heights, so measure again once late web fonts arrive
document.fonts?.addEventListener('loadingdone', () => {
  if (state.activeView === 'reports' && ['report2', 'report9'].includes(state.activeReportTemplate)) {
    renderReportsPreviewOnly();
  }
});

// ==================== PHASE 2: MONTHLY MENTOR REPORT ====================
function getActiveMentorReportProject() {
  const id = $('mr-project-select')?.value;
  return state.projects.find((p) => p.id === id) || state.allProjects.find((p) => p.id === id) || null;
}

function collectMentorReportFromForm() {
  const project = getActiveMentorReportProject();
  const month = $('mr-month')?.value || '2026-12';
  const rows = document.querySelectorAll('#mr-weeks-tbody tr[data-week]');
  const weeks = Array.from(rows).map((tr, i) => ({
    weekNo: i + 1,
    dateRange: tr.querySelector('.mr-week-date')?.value.trim() || '',
    progress: tr.querySelector('.mr-week-progress')?.value.trim() || '',
    activities: tr.querySelector('.mr-week-activities')?.value.trim() || '',
    photos: [...(mentorReportPhotos[i] || [])],
  }));
  return {
    id: project ? `mr_${project.id}_${month}` : '',
    projectId: project?.id || '',
    campus: project?.campus || 'BT',
    month,
    academicYear: $('mr-academic-year')?.value.trim() || '២០២៦-២០២៧',
    weeks: weeks.length === 4 ? weeks : createDefaultMentorReport(project, month).weeks,
    notes: $('mr-notes')?.value.trim() || '',
    mentorId: project?.mentorId || state.user?.id || '',
    mentorNameKm: project?.mentorNameKm || state.user?.nameKm || '',
    updatedAt: new Date().toISOString(),
  };
}

// Photos per week live here (data URLs are too large to keep in DOM attributes).
const MR_MAX_PHOTOS_PER_WEEK = 3;
const MR_PHOTO_MAX_DATA_URL_LENGTH = 70000; // ≈52 KB binary; 4 weeks × 3 photos ≈ 840 KB worst case
const MR_MAX_DOC_BYTES = 920 * 1024; // guard below Firestore's 1 MiB document limit
let mentorReportPhotos = [[], [], [], []];

function isSafeMentorPhotoUrl(url) {
  return typeof url === 'string' && /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/\S+)$/.test(url);
}

/** Resize to max width 640px (keeping aspect ratio) and re-encode as JPEG until it fits the size cap. */
async function compressMentorReportPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('សូមជ្រើសរើសឯកសាររូបភាព។');
  if (file.size > MAX_PHOTO_FILE_BYTES) throw new Error('រូបភាពធំពេក (អតិបរមា ១០MB)។');
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const canvas = document.createElement('canvas');
    for (const [maxW, quality] of [[640, 0.7], [640, 0.55], [480, 0.55], [360, 0.5], [320, 0.45]]) {
      const scale = Math.min(1, maxW / img.naturalWidth);
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MR_PHOTO_MAX_DATA_URL_LENGTH) return dataUrl;
    }
    throw new Error('មិនអាចបង្រួមរូបភាពនេះបានទេ។ សូមជ្រើសរើសរូបភាពផ្សេង។');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function renderMentorReportPhotoThumbs(idx) {
  const box = document.querySelector(`#mr-weeks-tbody tr[data-week="${idx + 1}"] .mr-photo-thumbs`);
  if (!box) return;
  box.innerHTML = (mentorReportPhotos[idx] || [])
    .map(
      (src, pi) => `
        <span class="mr-photo-thumb">
          <img src="${escapeHtml(src)}" alt="រូបភាព ${pi + 1}" />
          <button type="button" class="mr-photo-remove" data-week-idx="${idx}" data-photo-idx="${pi}" title="លុបរូបភាព" aria-label="លុបរូបភាព">×</button>
        </span>`
    )
    .join('');
}

function renderMentorReportWeeksEditor(weeks = []) {
  const tbody = $('mr-weeks-tbody');
  if (!tbody) return;
  mentorReportPhotos = [0, 1, 2, 3].map((i) =>
    (Array.isArray(weeks[i]?.photos) ? weeks[i].photos : []).filter(isSafeMentorPhotoUrl).slice(0, MR_MAX_PHOTOS_PER_WEEK)
  );
  tbody.innerHTML = [1, 2, 3, 4]
    .map((n, idx) => {
      const w = weeks[idx] || { weekNo: n, dateRange: '', progress: '', activities: '' };
      return `
        <tr data-week="${n}">
          <td style="text-align:center;font-weight:700;">សប្តាហ៍ទី ${n}</td>
          <td><input type="text" class="input-control mr-week-date" placeholder="ឧ. ០១-០៧ ធ្នូ" value="${escapeHtml(w.dateRange || '')}" /></td>
          <td><textarea class="input-control mr-week-progress" rows="2" placeholder="វឌ្ឍនភាពការងារ...">${escapeHtml(w.progress || '')}</textarea></td>
          <td>
            <textarea class="input-control mr-week-activities" rows="2" placeholder="សកម្មភាព ឬតំណភ្ជាប់រូបភាព...">${escapeHtml(w.activities || '')}</textarea>
            <div class="mr-photo-thumbs"></div>
            <label class="btn btn-secondary btn-sm mr-photo-add">📷 បន្ថែមរូបភាព (អតិបរមា ${MR_MAX_PHOTOS_PER_WEEK})
              <input type="file" class="mr-week-photo-input" accept="image/*" multiple hidden />
            </label>
          </td>
        </tr>`;
    })
    .join('');
  [0, 1, 2, 3].forEach(renderMentorReportPhotoThumbs);
}

async function handleMentorReportPhotoFiles(input) {
  const tr = input.closest('tr[data-week]');
  const idx = Number(tr?.dataset.week) - 1;
  const files = Array.from(input.files || []);
  input.value = '';
  if (!(idx >= 0 && idx < 4) || !files.length) return;
  const room = MR_MAX_PHOTOS_PER_WEEK - mentorReportPhotos[idx].length;
  if (room <= 0) return showToast(`រូបភាពអតិបរមា ${MR_MAX_PHOTOS_PER_WEEK} សម្រាប់មួយសប្តាហ៍។`, 'warning');
  if (files.length > room) showToast(`បន្ថែមបានតែ ${room} រូបទៀតប៉ុណ្ណោះ។`, 'warning');
  let added = 0;
  for (const file of files.slice(0, room)) {
    try {
      mentorReportPhotos[idx].push(await compressMentorReportPhoto(file));
      added += 1;
    } catch (err) {
      showToast(err.message || 'មិនអាចបន្ថែមរូបភាពបានទេ', 'danger');
    }
  }
  if (added) {
    renderMentorReportPhotoThumbs(idx);
    scheduleMentorReportDraftSave();
  }
}

function renderMentorReportPreviewOnly() {
  const container = $('mentor-report-preview');
  if (!container) return;
  const project = getActiveMentorReportProject();
  const data = collectMentorReportFromForm();
  container.innerHTML = renderMonthlyMentorReportHtml(project, data, state.reportSettings);
}

function scheduleMentorReportDraftSave() {
  renderMentorReportPreviewOnly();
  if (!state.activeMentorReportDraftKey) return;
  markUnsavedChanges(true, 'mentorReport');
  clearTimeout(state.mentorReportDraftTimer);
  state.mentorReportDraftTimer = setTimeout(() => {
    const saved = draftManager.saveDraft(state.activeMentorReportDraftKey, collectMentorReportFromForm());
    if (saved) {
      renderDraftStatusBanner(
        'mentor-report-draft-status',
        `💾 បានរក្សាទុកព្រាងរបាយការណ៍ស្វ័យប្រវត្តិ (Auto-Draft ${formatSyncTime(saved.updatedAt)})`,
        'draft-saved'
      );
    } else {
      renderDraftFailedBanner('mentor-report-draft-status');
    }
  }, 1000);
}

function loadMentorReportFormForSelection(skipDraftCheck = false) {
  const project = getActiveMentorReportProject();
  const month = $('mr-month')?.value || '2026-12';
  clearTimeout(state.mentorReportDraftTimer);
  state.dirtyKeys.delete('mentorReport');
  renderDraftStatusBanner('mentor-report-draft-status', '');

  const folderLink = project ? renderDriveLink(project, '📁 បើក Folder', 'btn btn-primary btn-sm') : '';
  $('mr-folder-bar').classList.toggle('hidden', !folderLink);
  $('mr-folder-bar').innerHTML = folderLink ? `<strong>របាយការណ៍ & វីដេអូ:</strong> ${folderLink}` : '';

  if (!project) {
    state.activeMentorReportDraftKey = null;
    renderMentorReportWeeksEditor([]);
    if ($('mr-notes')) $('mr-notes').value = '';
    renderMentorReportPreviewOnly();
    return;
  }

  state.activeMentorReportDraftKey = `mentor_report_${project.id}_${month}`;
  const docId = `mr_${project.id}_${month}`;
  const savedDoc = state.mentorReports.find((r) => r.id === docId || (r.projectId === project.id && r.month === month));
  let source = savedDoc || createDefaultMentorReport(project, month);

  if (!skipDraftCheck) {
    const draft = draftManager.loadDraft(state.activeMentorReportDraftKey);
    if (draft?.data) {
      source = { ...source, ...draft.data };
      markUnsavedChanges(true, 'mentorReport');
      renderDraftStatusBanner(
        'mentor-report-draft-status',
        `♻️ បានស្តារព្រាងរបាយការណ៍ស្វ័យប្រវត្តិពីម៉ោង ${formatSyncTime(draft.updatedAt)} — សូមចុច "រក្សាទុកទិន្នន័យ (Save)"`,
        'draft-recovered',
        () => {
          draftManager.clearDraft(state.activeMentorReportDraftKey);
          state.dirtyKeys.delete('mentorReport');
          loadMentorReportFormForSelection(true);
          showIdleSyncStatus();
          showToast('បានលុបព្រាងរបាយការណ៍រួចរាល់!', 'info');
        }
      );
    }
  }

  if ($('mr-academic-year')) $('mr-academic-year').value = source.academicYear || state.reportSettings?.academicYear || '២០២៦-២០២៧';
  if ($('mr-notes')) $('mr-notes').value = source.notes || '';
  renderMentorReportWeeksEditor(source.weeks);
  renderMentorReportPreviewOnly();
}

async function ensureMentorReports() {
  if (state.mentorReportsLoaded) return true;
  try {
    state.mentorReports = (await dbAdapter.getCollection('mentorReports', false)) || [];
    state.mentorReportsLoaded = true;
    return true;
  } catch (err) {
    showToast(err.message || 'មិនអាចទាញរបាយការណ៍បានទេ', 'danger');
    return false;
  }
}

async function renderMentorReportView() {
  const sel = $('mr-project-select');
  if (!sel) return;
  if (!state.mentorReportsLoaded) {
    // No saving until the stored reports are here: a blank form must never overwrite a saved one
    const buttons = [$('save-mentor-report-btn'), $('print-mentor-report-btn')].filter(Boolean);
    buttons.forEach((b) => (b.disabled = true));
    const preview = $('mentor-report-preview');
    if (preview) preview.innerHTML = '<p class="text-muted" style="padding:20px;">⏳ កំពុងទាញរបាយការណ៍...</p>';
    if (!(await ensureMentorReports())) {
      if (preview) preview.innerHTML = '<p class="text-muted" style="padding:20px;">មិនអាចទាញរបាយការណ៍បានទេ — សូមបើកទំព័រនេះម្តងទៀត។</p>';
      return;
    }
    buttons.forEach((b) => (b.disabled = false));
    if (state.activeView !== 'mentor-report') return;
  }
  const prevVal = sel.value;
  const list = state.projects;
  if (list.length === 0) {
    sel.innerHTML = '<option value="">-- មិនទាន់មានគម្រោងទេ --</option>';
  } else {
    sel.innerHTML = list
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.code)} — ${escapeHtml(p.topicKm || p.topicEn || '-')} (${escapeHtml(p.campus)})</option>`
      )
      .join('');
    if (prevVal && list.some((p) => p.id === prevVal)) sel.value = prevVal;
  }
  loadMentorReportFormForSelection(false);
}

function bindMentorReportEvents() {
  $('mr-project-select')?.addEventListener('change', () => loadMentorReportFormForSelection(false));
  $('mr-month')?.addEventListener('change', () => loadMentorReportFormForSelection(false));
  $('mentor-report-form')?.addEventListener('input', (e) => {
    if (e.target.classList?.contains('mr-week-photo-input')) return; // handled on change
    scheduleMentorReportDraftSave();
  });
  $('mr-weeks-tbody')?.addEventListener('change', (e) => {
    if (e.target.classList?.contains('mr-week-photo-input')) handleMentorReportPhotoFiles(e.target);
  });
  $('mr-weeks-tbody')?.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.mr-photo-remove');
    if (!btn) return;
    const wi = Number(btn.dataset.weekIdx);
    mentorReportPhotos[wi]?.splice(Number(btn.dataset.photoIdx), 1);
    renderMentorReportPhotoThumbs(wi);
    scheduleMentorReportDraftSave();
  });

  $('save-mentor-report-btn')?.addEventListener('click', async () => {
    const project = getActiveMentorReportProject();
    if (!project) return showToast('សូមជ្រើសរើសគម្រោងជាមុនសិន។', 'warning');
    setCloudSyncStatus('saving');
    try {
      // Checked against the latest copy: the project may have been reassigned since the page loaded
      if (!canSaveMentorReport(state.user, await dbAdapter.getDocFresh('projects', project.id))) {
        throw new Error('អ្នកអាចរក្សាទុករបាយការណ៍បានតែសម្រាប់គម្រោងដែលអ្នកដឹកនាំប៉ុណ្ណោះ។');
      }
      const record = collectMentorReportFromForm();
      if (new Blob([JSON.stringify(record)]).size > MR_MAX_DOC_BYTES) {
        throw new Error('របាយការណ៍មានទំហំធំពេក (រូបភាពច្រើន ឬធំ)។ សូមលុប ឬជំនួសរូបភាពធំៗ រួចរក្សាទុកម្តងទៀត។');
      }
      await dbAdapter.saveDoc('mentorReports', record);
      clearTimeout(state.mentorReportDraftTimer);
      if (state.activeMentorReportDraftKey) draftManager.clearDraft(state.activeMentorReportDraftKey);
      state.dirtyKeys.delete('mentorReport');
      renderDraftStatusBanner('mentor-report-draft-status', '');
      state.mentorReports = await dbAdapter.getCollection('mentorReports', false);
      setCloudSyncStatus('saved');
      showToast(`បានរក្សាទុករបាយការណ៍ប្រចាំខែ (${project.code}) លើ Cloud រួចរាល់!`, 'success');
    } catch (err) {
      setCloudSyncStatus('error');
      showToast(err.message || 'មិនអាចរក្សាទុករបាយការណ៍បានទេ', 'danger');
    }
  });

  $('print-mentor-report-btn')?.addEventListener('click', () => {
    const project = getActiveMentorReportProject();
    if (!project) return showToast('សូមជ្រើសរើសគម្រោងជាមុនសិន។', 'warning');
    renderMentorReportPreviewOnly();
    let styleEl = document.getElementById('dynamic-page-orientation');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-page-orientation';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = '@media print { @page { size: A4 portrait; margin: 10mm 10mm; } }';
    document.body.classList.add('printing-mentor-report');
    const cleanup = () => document.body.classList.remove('printing-mentor-report');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
    setTimeout(cleanup, 1200);
  });
}

// ==================== USER ACCOUNT SETTING (PHOTO & PASSWORD) ====================
const MAX_PHOTO_FILE_BYTES = 10 * 1024 * 1024;
let pendingPhoto = ''; // photo that passed the live preview and is ready to save
let photoRequestId = 0; // discards slow previews that finish after a newer choice

function renderAvatar(el, user, photo = user?.photoURL) {
  if (!el) return;
  const initial = (user?.nameEn || user?.nameKm || 'U')[0].toUpperCase();
  const src = toSafePhotoUrl(photo);
  el.textContent = initial;
  if (!src) return;
  const img = document.createElement('img');
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.onerror = () => {
    el.textContent = initial;
  };
  img.src = src;
  el.replaceChildren(img);
}

function setSettingsMessage(id, message = '', type = 'error') {
  const el = $(id);
  el.textContent = message;
  el.className = message ? `form-${type}` : 'hidden';
}

function resetPhotoChoice() {
  photoRequestId++;
  pendingPhoto = '';
  $('settings-photo-save-btn').disabled = true;
  setSettingsMessage('settings-photo-message');
  renderAvatar($('settings-avatar-preview'), state.user);
}

function resetPasswordForm() {
  $('change-password-form').reset();
  setPasswordVisibility(false);
  setSettingsMessage('settings-password-message');
}

function setPasswordVisibility(show) {
  ['settings-current-password', 'settings-new-password', 'settings-confirm-password'].forEach((id) => {
    $(id).type = show ? 'text' : 'password';
  });
}

function openUserSettings() {
  if (!state.user) return;
  closeMobileSidebar();
  $('profile-photo-form').reset();
  resetPhotoChoice();
  resetPasswordForm();
  $('settings-user-name').textContent = state.user.nameKm || state.user.nameEn;
  $('settings-user-email').textContent = state.user.email || '';
  $('settings-user-role').textContent = formatUserRoleTitleBadge(state.user);
  $('settings-username').value = state.user.email || '';
  $('settings-photo-remove-btn').disabled = !state.user.photoURL;
  openModal('user-settings-modal');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('មិនអាចបើករូបភាពនេះបានទេ។ សូមជ្រើសរើសរូបភាព ឬតំណផ្សេង។'));
    img.src = src;
  });
}

/** Center-crop to a square and re-encode as JPEG until the data URL fits the size limit. */
async function compressImageFile(file) {
  if (!file.type.startsWith('image/')) throw new Error('សូមជ្រើសរើសឯកសាររូបភាព។');
  if (file.size > MAX_PHOTO_FILE_BYTES) throw new Error('រូបភាពធំពេក (អតិបរមា ១០MB)។');

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    for (const [size, quality] of [[320, 0.85], [256, 0.8], [192, 0.7], [128, 0.6]]) {
      canvas.width = canvas.height = Math.min(size, side);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; // JPEG has no transparency
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        canvas.width,
        canvas.height
      );
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_PHOTO_DATA_URL_LENGTH) return dataUrl;
    }
    throw new Error('មិនអាចបង្រួមរូបភាពនេះបានទេ។ សូមជ្រើសរើសរូបភាពផ្សេង។');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function previewPhoto(getPhoto) {
  resetPhotoChoice();
  const requestId = photoRequestId;
  try {
    const photo = await getPhoto();
    if (requestId !== photoRequestId) return;
    pendingPhoto = photo;
    renderAvatar($('settings-avatar-preview'), state.user, photo);
    $('settings-photo-save-btn').disabled = false;
    setSettingsMessage('settings-photo-message', 'នេះជារូបភាពមើលជាមុន។ ចុច "រក្សាទុករូបថត" ដើម្បីអនុវត្ត។', 'success');
  } catch (err) {
    if (requestId !== photoRequestId) return;
    setSettingsMessage('settings-photo-message', err.message);
  }
}

async function saveProfilePhoto(photo) {
  const saveBtn = $('settings-photo-save-btn');
  const removeBtn = $('settings-photo-remove-btn');
  saveBtn.disabled = true;
  removeBtn.disabled = true;
  setCloudSyncStatus('saving');
  try {
    state.user = await updateOwnProfilePhoto(photo);
    state.users = state.users.map((u) => (u.id === state.user.id ? { ...u, photoURL: state.user.photoURL } : u));
    renderAvatar($('sidebar-user-avatar'), state.user);
    $('profile-photo-form').reset();
    resetPhotoChoice();
    setCloudSyncStatus(hasAnyUnsavedChanges() ? 'unsaved' : 'saved');
    const done = photo ? 'បានរក្សាទុករូបថតប្រវត្តិរូបរួចរាល់!' : 'បានលុបរូបថតប្រវត្តិរូបរួចរាល់!';
    setSettingsMessage('settings-photo-message', done, 'success');
    showToast(done, 'success');
  } catch (err) {
    setCloudSyncStatus('error');
    setSettingsMessage('settings-photo-message', err.message || 'មិនអាចរក្សាទុករូបថតបានទេ។');
    saveBtn.disabled = !pendingPhoto;
  } finally {
    removeBtn.disabled = !state.user?.photoURL;
  }
}

function bindUserSettingsEvents() {
  $('user-settings-btn').addEventListener('click', openUserSettings);
  $('settings-photo-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    $('settings-photo-url').value = '';
    if (!file) return resetPhotoChoice();
    previewPhoto(() => compressImageFile(file));
  });

  $('settings-photo-url').addEventListener('input', (e) => {
    const raw = e.target.value.trim();
    $('settings-photo-file').value = '';
    if (!raw) return resetPhotoChoice();
    previewPhoto(async () => {
      const url = /^https?:/i.test(raw) ? toSafePhotoUrl(raw) : '';
      if (!url) throw new Error('សូមបញ្ចូលតំណរូបភាពដែលចាប់ផ្តើមដោយ https://');
      await loadImage(url);
      return url;
    });
  });

  $('profile-photo-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (pendingPhoto) saveProfilePhoto(pendingPhoto);
  });
  $('settings-photo-remove-btn').addEventListener('click', () => saveProfilePhoto(''));

  $('settings-show-password').addEventListener('change', (e) => setPasswordVisibility(e.target.checked));

  $('change-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('settings-password-save-btn');
    btn.disabled = true;
    setSettingsMessage('settings-password-message');
    try {
      await changeOwnPassword({
        currentPassword: $('settings-current-password').value,
        newPassword: $('settings-new-password').value,
        confirmPassword: $('settings-confirm-password').value,
      });
      resetPasswordForm();
      const done = 'បានប្តូរពាក្យសម្ងាត់ដោយជោគជ័យ!';
      setSettingsMessage('settings-password-message', done, 'success');
      showToast(done, 'success');
    } catch (err) {
      setSettingsMessage('settings-password-message', err.message || 'មិនអាចប្តូរពាក្យសម្ងាត់បានទេ។');
    } finally {
      btn.disabled = false;
    }
  });
}

// ==================== BOOTSTRAP ====================
async function init() {
  populateDropdowns();
  applyDesktopSidebarPreference();
  bindEvents();
  bindMentorReportEvents();
  bindUserSettingsEvents();
  updateModeBadges();
  // Load the Firebase SDK early so the Google popup opens directly from the click (popup blockers)
  dbAdapter.getFirebaseAuth().catch(() => {});

  const existingSession = getCurrentUser();
  if (existingSession) {
    await enterApp(existingSession);
  }
}

init();
