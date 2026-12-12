/**
 * NGS Project Hub — UI effects: Khmer numerals, count-up, floating tooltip and
 * dependency-free animated charts. Display only: never use these on values that
 * are saved, exported or parsed back.
 */

const KHMER_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
const COUNT_DURATION_MS = 900;

export function toKhmerNumerals(num) {
  return String(num ?? '').replace(/[0-9]/g, (d) => KHMER_DIGITS[Number(d)]);
}

const escapeAttr = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ==================== COUNT-UP ====================
const counters = new WeakMap(); // element -> { values, format, shown, frame }

function paintCounter(el, c, numbers) {
  c.shown = numbers;
  el.textContent = c.format(...numbers.map(toKhmerNumerals));
}

function runCounter(el, c, from) {
  cancelAnimationFrame(c.frame);
  // Hidden or reduced motion: show the final value (replayCounts animates it later)
  if (!el.getClientRects().length || prefersReducedMotion()) {
    paintCounter(el, c, c.values);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, Math.max(0, (now - start) / COUNT_DURATION_MS));
    const eased = 1 - Math.pow(1 - t, 3);
    paintCounter(el, c, c.values.map((v, i) => Math.round(from[i] + (v - from[i]) * eased)));
    if (t < 1) c.frame = requestAnimationFrame(step);
  };
  paintCounter(el, c, from);
  c.frame = requestAnimationFrame(step);
}

/** Animate an element to one or more integers; format receives them as Khmer strings. */
export function setCount(el, values, format = (n) => n) {
  if (!el) return;
  const list = [].concat(values).map((v) => Number(v) || 0);
  let c = counters.get(el);
  if (!c) {
    c = { shown: null, frame: 0 };
    counters.set(el, c);
  }
  const from = c.shown && c.shown.length === list.length ? c.shown : list.map(() => 0);
  c.values = list;
  c.format = format;
  el.setAttribute('data-count', '');
  runCounter(el, c, from);
}

/** Count up from ០ again for every counter inside a view that has just been shown. */
export function replayCounts(root) {
  root?.querySelectorAll('[data-count]').forEach((el) => {
    const c = counters.get(el);
    if (c) runCounter(el, c, c.values.map(() => 0));
  });
}

// ==================== FLOATING TOOLTIP ====================
export function initTooltips() {
  const tip = document.createElement('div');
  tip.className = 'viz-tooltip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);

  const hide = () => tip.classList.remove('visible');
  const show = (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (!target) return;
    tip.textContent = target.dataset.tip;
    const box = target.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const x = Math.min(window.innerWidth - half - 8, Math.max(half + 8, box.left + box.width / 2));
    const below = box.top - tip.offsetHeight - 10 < 8;
    tip.style.left = `${x}px`;
    tip.style.top = `${below ? box.bottom + 10 : box.top - tip.offsetHeight - 10}px`;
    tip.classList.add('visible');
  };

  document.addEventListener('pointerover', show);
  document.addEventListener('focusin', show);
  document.addEventListener('pointerout', (e) => {
    const from = e.target.closest?.('[data-tip]');
    if (from && !from.contains(e.relatedTarget)) hide();
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('click', hide);
  document.addEventListener('scroll', hide, true);
}

// ==================== CHARTS ====================
/** Whole-number axis: at most ~4 intervals with 1 / 2 / 5 × 10ⁿ steps. */
function niceAxis(max) {
  const raw = Math.max(1, max) / 4;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw));
  const top = step * Math.ceil(Math.max(1, max) / step);
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return { top, ticks };
}

const yAxisHtml = ({ top, ticks }) =>
  `<div class="viz-yaxis" aria-hidden="true">${ticks
    .map((t) => `<span style="bottom:${(t / top) * 100}%">${toKhmerNumerals(t)}</span>`)
    .join('')}</div>`;

const gridHtml = ({ top, ticks }) =>
  `<div class="viz-grid" aria-hidden="true">${ticks.map((t) => `<span style="bottom:${(t / top) * 100}%"></span>`).join('')}</div>`;

const emptyHtml = '<div class="viz-empty">មិនទាន់មានទិន្នន័យសម្រាប់បង្ហាញក្រាបទេ។</div>';

/** items: [{ label, value }] */
export function columnChart(items, { unit = '' } = {}) {
  if (!items.some((i) => i.value > 0)) return emptyHtml;
  const axis = niceAxis(Math.max(...items.map((i) => i.value)));
  const columns = items
    .map((item, i) => {
      const text = `${item.label}៖ ${toKhmerNumerals(item.value)} ${unit}`.trim();
      return `<div class="viz-col" tabindex="0" data-tip="${escapeAttr(text)}" aria-label="${escapeAttr(text)}">
        <div class="viz-col-track">
          <div class="viz-col-bar" style="height:${(item.value / axis.top) * 100}%;animation-delay:${i * 60}ms">
            <span class="viz-col-value">${toKhmerNumerals(item.value)}</span>
          </div>
        </div>
        <div class="viz-col-label">${escapeAttr(item.label)}</div>
      </div>`;
    })
    .join('');
  return `<div class="viz-chart">${yAxisHtml(axis)}<div class="viz-scroll"><div class="viz-plot viz-columns">${gridHtml(axis)}${columns}</div></div></div>`;
}

/** points: [{ label, value }] drawn as a line with a gradient area. */
export function areaLineChart(points, { unit = '', tipLabel = '' } = {}) {
  if (!points.some((p) => p.value > 0)) return emptyHtml;
  const axis = niceAxis(Math.max(...points.map((p) => p.value)));
  const xPct = (i) => ((i + 0.5) / points.length) * 100;
  const yPct = (v) => (v / axis.top) * 100;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${xPct(i) * 10},${200 - yPct(p.value) * 2}`).join(' ');
  const area = `${line} L${xPct(points.length - 1) * 10},200 L${xPct(0) * 10},200 Z`;
  const dots = points
    .map((p, i) => {
      const text = `${tipLabel} ${p.label}៖ ${toKhmerNumerals(p.value)} ${unit}`.trim();
      return `<span class="viz-dot" tabindex="0" style="left:${xPct(i)}%;bottom:${yPct(p.value)}%;animation-delay:${200 + i * 100}ms" data-tip="${escapeAttr(text)}" aria-label="${escapeAttr(text)}"></span>`;
    })
    .join('');
  const labels = points.map((p) => `<span>${escapeAttr(p.label)}</span>`).join('');
  return `<div class="viz-chart">${yAxisHtml(axis)}<div class="viz-scroll"><div class="viz-line-wrap">
    <div class="viz-plot viz-line">${gridHtml(axis)}
      <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="viz-area-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#2f5bd3" stop-opacity="0.38" />
          <stop offset="1" stop-color="#2f5bd3" stop-opacity="0.02" />
        </linearGradient></defs>
        <path d="${area}" fill="url(#viz-area-fill)" />
        <path d="${line}" fill="none" stroke="#2f5bd3" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      </svg>${dots}
    </div>
    <div class="viz-xlabels">${labels}</div>
  </div></div></div>`;
}

/**
 * segments: [{ label, value, color, colorEnd, attr }] — attr is added to the legend
 * button (e.g. a data-* hook for click-through).
 */
export function donutChart(segments, { unit = '', centerLabel = '' } = {}) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (!total) return emptyHtml;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 2 : 0;
  const pct = (v) => toKhmerNumerals(Math.round((v / total) * 100));
  const describe = (s) => `${s.label}៖ ${toKhmerNumerals(s.value)} ${unit} (${pct(s.value)}%)`;

  let offset = 0;
  const rings = segments
    .map((s, i) => {
      if (!s.value) return '';
      const share = (s.value / total) * circumference;
      const ring = `<circle class="viz-ring" cx="70" cy="70" r="${radius}" fill="none" stroke="url(#viz-donut-${i})" stroke-width="18"
        stroke-dasharray="${Math.max(0.5, share - gap)} ${circumference}" stroke-dashoffset="${-offset}" data-tip="${escapeAttr(describe(s))}" />`;
      offset += share;
      return ring;
    })
    .join('');
  const gradients = segments
    .map((s, i) => `<linearGradient id="viz-donut-${i}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${s.colorEnd || s.color}" /><stop offset="1" stop-color="${s.color}" /></linearGradient>`)
    .join('');
  const legend = segments
    .map((s) => `<button type="button" class="viz-legend-item" ${s.attr || ''} data-tip="${escapeAttr(describe(s))}">
      <span class="viz-swatch" style="background:${s.color}"></span>
      <span>${escapeAttr(s.label)}</span>
      <strong>${toKhmerNumerals(s.value)} (${pct(s.value)}%)</strong>
    </button>`)
    .join('');

  return `<div class="viz-donut-wrap">
    <div class="viz-donut">
      <svg viewBox="0 0 140 140" role="img" aria-label="${escapeAttr(segments.map(describe).join(', '))}">
        <defs>${gradients}</defs>
        <g transform="rotate(-90 70 70)">${rings}</g>
      </svg>
      <div class="viz-donut-center"><strong>${pct(segments[0].value)}%</strong><small>${escapeAttr(centerLabel)}</small></div>
    </div>
    <div class="viz-legend">${legend}</div>
  </div>`;
}
