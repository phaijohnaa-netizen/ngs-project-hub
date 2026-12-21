/**
 * NGS Project Hub — Official 3-Part Project Evaluation Rubric (ទម្រង់វាយតម្លៃស្នាដៃគម្រោងសិស្ស)
 * for ផលិតផល, ពិសោធន៍ and ស្រាវជ្រាវ. Each part is worth 100 points.
 * Item ids are saved with the scores: never renumber or reuse them.
 */

import { canonicalSubjectKm, getCommitteeModule, getSelfEvalTypeKey, inferProjectModule } from './constants.js';

const buildItems = (prefix, max, labels) =>
  labels.map((labelKm, i) => ({ id: `${prefix}_${String(i + 1).padStart(2, '0')}`, no: i + 1, labelKm, max }));

/** Part I — shared by all 3 types. 20 questions × 5. */
const REPORT_PART = {
  key: 'part1',
  titleKm: 'ផ្នែកទី I — សៀវភៅរបាយការណ៍',
  items: buildItems('p1', 5, [
    'រចនាក្របសៀវភៅរបាយការណ៍ល្អកម្រិតណា?',
    'សរសេរមូលន័យសង្ខេបបានល្អកម្រិតណា?',
    'រៀបចំមាតិកាបានល្អកម្រិតណា?',
    'សរសេរលំនាំបញ្ហា/សាវតានៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
    'សរសេរគោលបំណងនៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
    'សរសេរសំណួរស្រាវជ្រាវឆ្លើយតបទៅនឹងគោលបំណងកម្រិតណា?',
    'សរសេរសារៈប្រយោជន៍នៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
    'រៀបចំផែនការសកម្មភាព និងផែនការថវិកាបានសមស្របកម្រិតណា?',
    'សំយោគឯកសារ/ ទ្រឹស្តី ពាក់ព័ន្ធនៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
    'សរសេរគម្រោងផែនការនៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
    'ស្រាវជ្រាវនេះបានបង្ហាញសម្ភារៈ/ឧបករណ៍ស្រាវជ្រាវ(ថតផ្ទាល់)ល្អកម្រិតណា?',
    'ស្រាវជ្រាវនេះបានបង្ហាញដំណើរការស្រាវជ្រាវ/វិធីសាស្រ្តប្រមូលទិន្នន័យល្អកម្រិតណា?',
    'បកស្រាយលទ្ធផលស្រាវជ្រាវ (ការបកស្រាយ+រូបភាព) បានល្អកម្រិតណា?',
    'សរសេរសេចក្តីសន្និដ្ឋានលើលទ្ធផល និងផ្តល់អនុសាសន៍នៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
    'សរសេរឯកសារយោង (APA Style) បានល្អកម្រិតណា?',
    'សរសេរអក្ខវិរុទ្ធក្នុងស្រាវជ្រាវនេះបានត្រឹមត្រូវកម្រិតណា?',
    'សរសេររបាយការណ៍ស្រាវជ្រាវនេះមានរបៀបរៀបរយកម្រិតណា?',
    'ប្រើប្រាស់ទំហំអក្សរក្នុងរបាយការណ៍ស្រាវជ្រាវនេះមានភាពសមរម្យកម្រិតណា?',
    'ប្រើប្រាស់ប្រភេទអក្សរក្នុងរបាយការណ៍ស្រាវជ្រាវនេះមានភាពសមរម្យកម្រិតណា?',
    'ស្រាវជ្រាវនេះ បានជួយដោះស្រាយបញ្ហានៅក្នុងជីវភាពរស់នៅបានកម្រិតណា?',
  ]),
};

/** Part II — depends on the project type. 10 questions × 10. */
const TYPE_PARTS = {
  ផលិតផល: {
    key: 'part2',
    titleKm: 'ផ្នែកទី II — ផលិតផល',
    items: buildItems('p2prod', 10, [
      'មានសោភណ្ឌភាពទាក់ទាញ និងភាពច្នៃប្រឌិតកម្រិតណា?',
      'មានគុណភាពកម្រិតណា? (ការដំណើរការ, ភាពរឹងមាំ...)',
      'ចំណាយអស់ប៉ុន្មាន ហើយមានភាពសន្សំសំចៃឬទេ?',
      'មានដំណើរការផលិត និងវាស់វែងច្បាស់លាស់កម្រិតណា? (មាត្រដ្ឋាន ធាតុផ្សំ សមាសធាតុ...)',
      'មានសារៈប្រយោជន៍ក្នុងជីវភាពរស់នៅប្រចាំថ្ងៃកម្រិតណា?',
      'មានគុណភាពយកទៅប្រកួតប្រជែងក្នុងទីផ្សារបានកម្រិតណា?',
      'មានតម្លៃទីផ្សារសមរម្យកម្រិតណា?',
      'អាចអភិវឌ្ឍជាផលិតផលជាក់ស្តែងបានកម្រិតណា ប្រសិនបើមាន/ទទួលបានការវិនិយោគ?',
      'តើការឆ្លើយសំណួរមានភាពជាក់លាក់ ឬទំនុកចិត្តកម្រិតណា?',
      'តើការធ្វើបទបង្ហាញ និងឆ្លើយសំណួរមានការសហការគ្នាបានល្អកម្រិតណា?',
    ]),
  },
  ពិសោធន៍: {
    key: 'part2',
    titleKm: 'ផ្នែកទី II — ពិសោធន៍',
    items: buildItems('p2exp', 10, [
      'បង្ហាញពីបញ្ហាស្រាវជ្រាវបានល្អកម្រិតណា?',
      'បង្ហាញពីគោលបំណងនៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
      'បង្ហាញពីសំណួរនៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
      'ត្រៀមសម្ភារៈ និងធ្វើការពិសោធន៍ជាក់ស្តែងបានល្អកម្រិតណា?',
      'បកស្រាយលទ្ធផលពិសោធន៍ និងពិភាក្សាបានល្អកម្រិតណា?',
      'ធ្វើសេចក្តីសន្និដ្ឋាន និងបានផ្តល់អនុសាសន៍បានល្អកម្រិតណា?',
      'បង្ហាញថាពិសោធន៍នេះមានសារៈប្រយោជន៍ក្នុងជីវភាពរស់នៅប្រចាំថ្ងៃកម្រិតណា?',
      'បង្ហាញការពិសោធន៍នេះមានភាពទាក់ទាញ និងភាពច្នៃប្រឌិតកម្រិតណា?',
      'ឆ្លើយសំណួរមានភាពជាក់លាក់ ឬទំនុកចិត្តកម្រិតណា?',
      'ធ្វើបទបង្ហាញ និងឆ្លើយសំណួរមានការសហការគ្នាបានល្អកម្រិតណា?',
    ]),
  },
  ស្រាវជ្រាវ: {
    key: 'part2',
    titleKm: 'ផ្នែកទី II — ស្រាវជ្រាវ',
    items: buildItems('p2res', 10, [
      'តើសិស្សបានបង្ហាញពីបញ្ហានៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
      'តើសិស្សបានបង្ហាញពីគោលបំណងនៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
      'តើសិស្សបានបង្ហាញពីសំណួរស្រាវជ្រាវបានល្អកម្រិតណា?',
      'តើសិស្សបានបង្ហាញពីសារៈប្រយោជន៍នៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
      'តើសិស្សបានបង្ហាញពីវិធីសាស្រ្តស្រាវជ្រាវបានល្អកម្រិតណា?',
      'តើសិស្សបានបង្ហាញពីលទ្ធផល និងបង្ហាញការពិភាក្សានៃការស្រាវជ្រាវបានល្អកម្រិតណា?',
      'តើសិស្សធ្វើសេចក្តីសន្និដ្ឋាន និងផ្តល់អនុសាសន៍បានល្អកម្រិតណា?',
      'តើការស្រាវជ្រាវនេះមានសារៈប្រយោជន៍ក្នុងជីវភាពរស់នៅប្រចាំថ្ងៃកម្រិតណា?',
      'តើការឆ្លើយសំណួរមានភាពជាក់លាក់ ឬទំនុកចិត្តកម្រិតណា?',
      'តើការធ្វើបទបង្ហាញ និងឆ្លើយសំណួរមានការសហការគ្នាបានល្អកម្រិតណា?',
    ]),
  },
};

/** Part III — shared by all 3 types. 10 questions × 10. */
const VIDEO_PART = {
  key: 'part3',
  titleKm: 'ផ្នែកទី III — វីដេអូខ្លី',
  items: buildItems('p3', 10, [
    'បានណែនាំក្រុម គ្រូដឹកនាំ និងប្រធានបទបានច្បាស់លាស់ទេ? រយៈពេល ៣-៥ នាទីតាមការកំណត់ដែរទេ?',
    'មានការរៀបចំបច្ចេកទេសរូបភាព សំឡេង ការសហការ ភាពទាក់ទាញ និងភាពច្នៃប្រឌិតបានល្អកម្រិតណា?',
    'បានបង្ហាញពីបញ្ហានៃការស្រាវជ្រាវបានច្បាស់លាស់កម្រិតណា?',
    'បានបង្ហាញពីគោលបំណងរបស់ខ្លួនបានច្បាស់លាស់ដែរឬទេ?',
    'បានបង្ហាញអំពីសំណួរស្រាវជ្រាវច្បាស់លាស់កម្រិតណា?',
    'បានបង្ហាញអំពីសារៈប្រយោជន៍នៃការស្រាវជ្រាវបានច្បាស់លាស់កម្រិតណា?',
    'បានបង្ហាញពីឧបករណ៍ស្រាវជ្រាវ/សម្ភារៈស្រាវជ្រាវច្បាស់លាស់កម្រិតណា?',
    'បានបង្ហាញពីដំណើរការ និងលទ្ធផលស្រាវជ្រាវច្បាស់លាស់កម្រិតណា?',
    'បានទាញសេចក្តីសន្និដ្ឋានល្អកម្រិតណា?',
    'បានផ្តល់អនុសាសន៍ដល់អ្នកអាន/ភាគីពាក់ព័ន្ធច្បាស់លាស់កម្រិតណា?',
  ]),
};

/**
 * Self-Evaluation rubrics (one per subject), detached from the General 3-part rubric and the legacy
 * Part A/B form. `null` = the official criteria have not been added yet.
 * Expected future shape (same as the General rubric, plus the scale):
 *   { type: 'khmer', normalizeTo: 100, parts: [{ key, titleKm, weight?, items: [{ id, no, labelKm, max }] }] }
 * Item ids must be prefixed per rubric (kh_ / en_ / ba_) and never renumbered once scores are saved.
 * The final score must stay on the 0-100 scale so the -20 penalty and the 50 pass mark keep working.
 */
export const SELF_EVAL_RUBRICS = {
  khmer: null,
  english: null,
  bakery: null,
};

const SELF_EVAL_RUBRIC_KEY_BY_SUBJECT = {
  អក្សរសាស្រ្តខ្មែរ: 'khmer',
  ភាសាអង់គ្លេស: 'english',
  Bakery: 'bakery',
};

/** 'khmer' | 'english' | 'bakery' for a Self-Evaluation project (subject first, then project type), otherwise 'general'. */
export function getRubricKey(project) {
  return SELF_EVAL_RUBRIC_KEY_BY_SUBJECT[canonicalSubjectKm(project?.subjectKm)] || getSelfEvalTypeKey(project) || 'general';
}

/** The Self-Evaluation rubric of a project, or null for General projects / rubrics not added yet. */
export function getSelfEvalRubric(project) {
  const key = getRubricKey(project);
  return key === 'general' ? null : SELF_EVAL_RUBRICS[key] || null;
}

/**
 * The 3-part rubric for a project, or null for project types that still use direct score entry.
 * Self-Evaluation subjects never use it, whatever their project type.
 */
export function getThreePartRubric(project) {
  if (getCommitteeModule(project) === 'self') return null;
  const type = inferProjectModule(project?.module, project?.projectType);
  if (!Object.hasOwn(TYPE_PARTS, type)) return null;
  return { type, parts: [REPORT_PART, TYPE_PARTS[type], VIDEO_PART] };
}
