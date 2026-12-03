# CLAUDE.md — Ngs_Project_hub

**These workflow rules are mandatory in every session.**
**ច្បាប់ការងារខាងក្រោមនេះ ត្រូវតែអនុវត្តយ៉ាងតឹងរ៉ឹងគ្រប់ Session។**

## 1. Complete One Step 100% Before Moving On
## ១. បញ្ចប់ជំហានមួយឱ្យបាន ១០០% មុននឹងបន្តទៅជំហានថ្មី

- Never jump to a new step, modify unrelated modules, or add unrequested features until the current step is finished, verified, and **confirmed 100% complete by the user**.
- ហាមលោតទៅជំហានថ្មី កែ module ដែលមិនពាក់ព័ន្ធ ឬបន្ថែមមុខងារដែលមិនបានស្នើ រហូតដល់ជំហានបច្ចុប្បន្នធ្វើរួច ផ្ទៀងផ្ទាត់រួច ហើយ**អ្នកប្រើប្រាស់បញ្ជាក់ថារួចរាល់ ១០០%**។

## 2. Zero Uncommitted / Unreported Changes
## ២. មិនទុកការកែប្រែណាដែលមិនបាន Commit ឬមិនបានរាយការណ៍

- At the end of every task, run `git status`. No modified (`M`) or untracked (`??`) file may be left without explanation.
- Explicitly report which files were **changed**, which were **committed / pushed**, and what remains **uncommitted or pending**.
- នៅចុងបញ្ចប់នៃកិច្ចការនីមួយៗ ត្រូវពិនិត្យ `git status` ហើយរាយការណ៍ឱ្យច្បាស់ថា ឯកសារណាបានកែ ណាបាន commit / push និងអ្វីដែលនៅសល់។

## 3. Always Remind, Inform, and Report
## ៣. ត្រូវរំលឹក ជូនដំណឹង និងរាយការណ៍ជានិច្ច

Before ending a turn or switching steps, summarize:
មុនបញ្ចប់វេន ឬប្តូរជំហាន ត្រូវសង្ខេប៖

- [ ] Exact changes made / ការកែប្រែជាក់លាក់
- [ ] Verification and test results (`node --check js/<file>.js`, etc.) / លទ្ធផលផ្ទៀងផ្ទាត់ និងតេស្ត
- [ ] Risks / ហានិភ័យ
- [ ] Remaining checklist items / ការងារដែលនៅសល់:
  - Browser Print Preview / ពិនិត្យ Print Preview ក្នុង browser
  - Excel export alignment / ពិនិត្យការតម្រឹមក្នុង Excel ដែល export
  - Cache refresh (hard reload) / សម្អាត cache

Never report a check as passed if it was not run. / ហាមរាយការណ៍ថាតេស្តជាប់ បើមិនបានដំណើរការវាទេ។

## 4. Project Standards & Khmer Localization
## ៤. ស្តង់ដារគម្រោង និងភាសាខ្មែរ

- Keep the **vanilla HTML / CSS / JS** codebase lightweight. / រក្សាកូដឱ្យស្រាល ប្រើ vanilla HTML / CSS / JS។
- Preserve **compatibility with existing data**. / រក្សាភាពត្រូវគ្នាជាមួយទិន្នន័យចាស់។
- **Increment `APP_VERSION`** in `index.html` on every change. / ត្រូវបង្កើន `APP_VERSION` រាល់ពេលកែប្រែ។
- Branch BT's Khmer name is always **`បឹងត្របែក (BT)`**. / ឈ្មោះសាខា BT ជាភាសាខ្មែរ ត្រូវតែជា **`បឹងត្របែក (BT)`**។
- Use **`Khmer OS Muol Light`** for official titles and signature roles / names. / ប្រើពុម្ពអក្សរ **`Khmer OS Muol Light`** សម្រាប់ចំណងជើងផ្លូវការ និងតួនាទី / ឈ្មោះអ្នកចុះហត្ថលេខា។

## Project Notes / កំណត់សម្គាល់

- App entry: `index.html`; modules in `js/`; styles in `css/styles.css` and `css/print.css`.
- `APP_VERSION` is added to the `js/` module URLs only. Add any new `js/` module to the `modules` list next to it.
- CSS files are not versioned by `APP_VERSION`, so hard-reload the browser after CSS changes.
