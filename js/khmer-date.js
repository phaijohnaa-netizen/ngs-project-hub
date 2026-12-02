/**
 * NGS Project Hub — Offline Cambodian (Khmer) Chhankitek Lunar & Solar Calendar
 *
 * Implements the authentic Suriyayatra (Chhankitek) lunisolar rules:
 * - Adhikamas (leap month: បឋមាសាឍ + ទុតិយាសាឍ) via Bodithey
 * - Adhikavara (extra day in ជេស្ឋ = 30) via Avoman & Kromthupul
 * - Animal Year & Sak transition at Khmer New Year (Chaul Chnam Thmey)
 * - Buddhist Era (ព.ស.) transition at ១រោច ខែពិសាខ (day after Visakha Bochea)
 */

const KHMER_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

const KHMER_WEEKDAYS = [
  'អាទិត្យ',
  'ចន្ទ',
  'អង្គារ',
  'ពុធ',
  'ព្រហស្បតិ៍',
  'សុក្រ',
  'សៅរ៍',
];

const KHMER_SOLAR_MONTHS = [
  'មករា',
  'កុម្ភៈ',
  'មីនា',
  'មេសា',
  'ឧសភា',
  'មិថុនា',
  'កក្កដា',
  'សីហា',
  'កញ្ញា',
  'តុលា',
  'វិច្ឆិកា',
  'ធ្នូ',
];

// 12-year animal cycle indexed by (ceYear - 4) % 12 (0 = ជូត Rat, ..., 5 = ម្សាញ់ Snake, 6 = មមី Horse)
const ANIMAL_YEARS = [
  'ជូត',
  'ឆ្លូវ',
  'ខាល',
  'ថោះ',
  'រោង',
  'ម្សាញ់',
  'មមី',
  'មមែ',
  'វក',
  'រកា',
  'ច',
  'កុរ',
];

// 10-year Sak cycle indexed by (chulasakarat % 10), where Chulasakarat = ceYear - 638
// 2025 -> CS 1387 -> 7 (សប្តស័ក), 2026 -> CS 1388 -> 8 (អដ្ឋស័ក)
const SAK_NAMES = [
  'សំរឹទ្ធិស័ក', // 0
  'ឯកស័ក',       // 1
  'ទោស័ក',       // 2
  'ត្រីស័ក',      // 3
  'ចត្វាស័ក',    // 4
  'បញ្ចស័ក',     // 5
  'ឆស័ក',        // 6
  'សប្តស័ក',      // 7
  'អដ្ឋស័ក',      // 8
  'នព្វស័ក',      // 9
];

export function toKhmerDigits(value) {
  return String(value ?? '').replace(/[0-9]/g, (d) => KHMER_DIGITS[Number(d)]);
}

// ==================== SURIYAYATRA CHHANKITEK RULES ====================
function getAharkun(beYear) {
  return Math.floor((beYear * 292207 + 499) / 800) + 4;
}

function getAharkunMod(beYear) {
  return (beYear * 292207 + 499) % 800;
}

function getKromthupul(beYear) {
  return 800 - getAharkunMod(beYear);
}

function getAvoman(beYear) {
  return (getAharkun(beYear) * 11 + 25) % 692;
}

function getBodithey(beYear) {
  const ahk = getAharkun(beYear);
  return (Math.floor((ahk * 11 + 25) / 692) + ahk + 29) % 30;
}

function isKhmerSolarLeap(beYear) {
  return getKromthupul(beYear) <= 207;
}

function isBoditheyLeap(beYear) {
  const b = getBodithey(beYear);
  const bNext = getBodithey(beYear + 1);
  if (b === 25 && bNext === 5) return false;
  if (b === 24 && bNext === 6) return true;
  return b >= 25 || b <= 5;
}

function isAvomanLeap(beYear) {
  const avo = getAvoman(beYear);
  if (isKhmerSolarLeap(beYear)) return avo <= 126;
  return avo <= 137 && !(avo === 137 && getAvoman(beYear + 1) === 0);
}

/**
 * 0 = regular year (354 days)
 * 1 = Adhikamas / leap month (384 days: បឋមាសាឍ 30 + ទុតិយាសាឍ 30)
 * 2 = Adhikavara / leap day (355 days: ជេស្ឋ 30)
 */
function getYearLeapType(beYear) {
  const m = isBoditheyLeap(beYear);
  const d = isAvomanLeap(beYear);
  if (m) return 1;
  if (d) return 2;
  if (isBoditheyLeap(beYear - 1) && isAvomanLeap(beYear - 1)) return 2;
  return 0;
}

/**
 * Return the ordered list of lunar months for a given Khmer lunar year `beYear`
 * (starting at 1កើត មិគសិរ and ending at 15រោច កត្តិក).
 */
function getMonthsForLunarYear(beYear) {
  const lt = getYearLeapType(beYear);
  const months = [
    { name: 'មិគសិរ', days: 29, idx: 0 },
    { name: 'បុស្ស', days: 30, idx: 1 },
    { name: 'មាឃ', days: 29, idx: 2 },
    { name: 'ផល្គុន', days: 30, idx: 3 },
    { name: 'ចេត្រ', days: 29, idx: 4 },
    { name: 'ពិសាខ', days: 30, idx: 5 },
    { name: 'ជេស្ឋ', days: lt === 2 ? 30 : 29, idx: 6 },
  ];
  if (lt === 1) {
    months.push({ name: 'បឋមាសាឍ', days: 30, idx: 7 });
    months.push({ name: 'ទុតិយាសាឍ', days: 30, idx: 8 });
  } else {
    months.push({ name: 'អាសាឍ', days: 30, idx: 7 });
  }
  months.push(
    { name: 'ស្រាពណ៍', days: 29, idx: 9 },
    { name: 'ភទ្របទ', days: 30, idx: 10 },
    { name: 'អស្សុជ', days: 29, idx: 11 },
    { name: 'កត្តិក', days: 30, idx: 12 }
  );
  return months;
}

function getLunarYearLength(beYear) {
  const lt = getYearLeapType(beYear);
  if (lt === 1) return 384;
  if (lt === 2) return 355;
  return 354;
}

/**
 * Verified anchor:
 * 2025-11-21 (UTC day 0) = 1កើត ខែមិគសិរ of lunar year BE 2570
 * (so 2026-03-19 = 1កើត ខែចេត្រ, 2026-03-24 = 6កើត ខែចេត្រ,
 *  2026-04-17 = 1កើត ខែពិសាខ, 2026-05-02 = 1រោច ខែពិសាខ -> BE 2570 begins,
 *  2026-11-10 = 1កើត ខែកត្តិក, 2026-12-01 = 7រោច ខែកត្តិក).
 */
const ANCHOR_UTC_MS = Date.UTC(2025, 10, 21); // 2025-11-21
const ANCHOR_LUNAR_YEAR_BE = 2570;
const MS_PER_DAY = 86400000;

/**
 * Parse a Date or 'YYYY-MM-DD' string safely into { year, month (1..12), day (1..31), weekday (0..6), utcMs }.
 */
function parseInputDate(input) {
  let y, m, d;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}/.test(input.trim())) {
    const parts = input.trim().slice(0, 10).split('-').map(Number);
    [y, m, d] = parts;
  } else {
    const dt = input instanceof Date ? input : new Date(input || Date.now());
    y = dt.getFullYear();
    m = dt.getMonth() + 1;
    d = dt.getDate();
  }
  const utcMs = Date.UTC(y, m - 1, d);
  const weekday = new Date(utcMs).getUTCDay();
  return { year: y, month: m, day: d, weekday, utcMs };
}

/**
 * Approximate Khmer New Year (Chaul Chnam Thmey) day in April (14 April, or 13 April on leap-aligned years).
 */
function getKhmerNewYearUtcMs(ceYear) {
  // Official Cambodian New Year falls on April 14 in 2026 (April 13-14 range across centuries)
  const day = ceYear % 4 === 0 ? 13 : 14;
  return Date.UTC(ceYear, 3, day);
}

/**
 * Convert any JS Date or 'YYYY-MM-DD' string into official Cambodian Lunar & Solar date strings.
 */
export function formatKhmerDate(input) {
  const { year, month, day, weekday, utcMs } = parseInputDate(input);

  // Walk from verified anchor to find exact lunar year & day offset
  let lunarYearBE = ANCHOR_LUNAR_YEAR_BE;
  let deltaDays = Math.round((utcMs - ANCHOR_UTC_MS) / MS_PER_DAY);

  while (deltaDays < 0) {
    lunarYearBE -= 1;
    deltaDays += getLunarYearLength(lunarYearBE);
  }
  while (deltaDays >= getLunarYearLength(lunarYearBE)) {
    deltaDays -= getLunarYearLength(lunarYearBE);
    lunarYearBE += 1;
  }

  const months = getMonthsForLunarYear(lunarYearBE);
  let chosenMonth = months[0];
  let dayOfMonth = deltaDays + 1; // 1..30

  for (const mObj of months) {
    if (dayOfMonth <= mObj.days) {
      chosenMonth = mObj;
      break;
    }
    dayOfMonth -= mObj.days;
  }

  const isWaxing = dayOfMonth <= 15;
  const lunarDayNum = isWaxing ? dayOfMonth : dayOfMonth - 15;
  const phaseLabel = isWaxing ? 'កើត' : 'រោច';

  // Buddhist Era (ព.ស.) increments on ១រោច ខែពិសាខ (index 5, dayOfMonth >= 16)
  const isAfterVisakha = chosenMonth.idx > 5 || (chosenMonth.idx === 5 && dayOfMonth >= 16);
  const displayBE = isAfterVisakha ? lunarYearBE : lunarYearBE - 1;

  // Animal Year & Sak increment on Khmer New Year (Chaul Chnam Thmey, ~April 14)
  const effectiveAnimalCeYear = utcMs >= getKhmerNewYearUtcMs(year) ? year : year - 1;
  const animalName = ANIMAL_YEARS[((effectiveAnimalCeYear - 4) % 12 + 12) % 12];
  const sakName = SAK_NAMES[((effectiveAnimalCeYear - 638) % 10 + 10) % 10];

  const weekdayName = KHMER_WEEKDAYS[weekday];
  const lunarDate = `ថ្ងៃ${weekdayName} ${toKhmerDigits(lunarDayNum)}${phaseLabel} ខែ${chosenMonth.name} ឆ្នាំ${animalName} ${sakName} ព.ស. ${toKhmerDigits(displayBE)}`;
  const solarDate = `ថ្ងៃទី${toKhmerDigits(day)} ខែ${KHMER_SOLAR_MONTHS[month - 1]} ឆ្នាំ${toKhmerDigits(year)}`;

  return {
    isoDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    lunarDate,
    solarDate,
    details: {
      weekdayName,
      lunarDayNum,
      phaseLabel,
      lunarMonth: chosenMonth.name,
      animalName,
      sakName,
      buddhistEra: displayBE,
    },
  };
}

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
