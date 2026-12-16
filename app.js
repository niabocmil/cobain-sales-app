'use strict';

const PIN_KEY = 'cc-sales-pin';
const TIP_KEY = 'cc-sales-tip-hidden';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const SVG = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);

const S = { daily: [], monthly: [], month: null, updated: null };

// ---------------------------------------------------------------- unlock
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function unlock(pin) {
  const res = await fetch('data.enc.json', { cache: 'no-store' }).catch(() => caches.match('data.enc.json'));
  if (!res || !res.ok) throw new Error('offline');
  const box = await res.json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64(box.salt), iterations: box.iter },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, key, b64(box.data));
  } catch (e) {
    throw new Error('wrong-pin');
  }
  return JSON.parse(new TextDecoder().decode(plain));
}

function showLock(msg) {
  $('app').hidden = true;
  $('lock').hidden = false;
  $('lock-msg').textContent = msg || '';
  $('pin').value = '';
  $('unlock').disabled = false;
  $('pin').focus();
}

async function tryOpen(pin, fromForm) {
  $('unlock').disabled = true;
  $('lock-msg').textContent = fromForm ? 'Opening…' : '';
  try {
    const data = await unlock(pin);
    localStorage.setItem(PIN_KEY, pin);
    start(data);
  } catch (e) {
    if (e.message === 'wrong-pin') {
      localStorage.removeItem(PIN_KEY);
      showLock(fromForm ? 'That PIN is not right. Try again.' : 'The PIN has changed. Enter the new PIN.');
    } else {
      showLock('Could not load the sales data. Check the internet connection and try again.');
    }
  }
}

$('lock-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const pin = $('pin').value.trim();
  if (pin) tryOpen(pin, true);
});
$('forget').addEventListener('click', () => {
  localStorage.removeItem(PIN_KEY);
  location.reload();
});

// ---------------------------------------------------------------- numbers
const fmtNum = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 0 });
const rm = (v) => (v == null || isNaN(v) ? '—' : 'RM ' + fmtNum.format(v));
const pct = (v) => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%');
const change = (a, b) => (b ? ((a - b) / b) * 100 : null);
const monthLabel = (m) => MONTHS[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
const shortLabel = (m) => MONTHS[+m.slice(5) - 1];

function prepare(data) {
  S.updated = data.updated;
  S.daily = data.rows.map(([date, wd, total, bag, clothes]) => ({ date, wd, total, bag, clothes, month: date.slice(0, 7), day: +date.slice(8) }));
  const byMonth = new Map();
  for (const d of S.daily) {
    if (!byMonth.has(d.month)) byMonth.set(d.month, { month: d.month, total: 0, bag: 0, clothes: 0, days: 0 });
    const r = byMonth.get(d.month);
    r.total += d.total; r.bag += d.bag; r.clothes += d.clothes; r.days += 1;
  }
  S.monthly = [...byMonth.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  for (const r of S.monthly) { r.label = monthLabel(r.month); r.perDay = r.total / r.days; }
  const saved = sessionStorage.getItem('cc-month');
  S.month = S.monthly.some((r) => r.month === saved) ? saved : S.monthly[S.monthly.length - 1].month;
}

const findMonth = (m) => S.monthly.find((r) => r.month === m) || null;
const lastYearOf = (m) => findMonth((+m.slice(0, 4) - 1) + m.slice(4));

// ---------------------------------------------------------------- small DOM helpers
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function svgEl(tag, attrs) {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function setChange(node, v, suffix) {
  node.replaceChildren();
  const s = el('span', v > 0 ? 'up' : v < 0 ? 'down' : '', pct(v));
  node.append(s);
  if (suffix) node.append(document.createTextNode(suffix));
}
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
const kLabel = (v) => (v >= 1000 ? (v / 1000).toLocaleString('en', { maximumFractionDigits: 1 }) + 'k' : String(v));

// ---------------------------------------------------------------- charts
function barChart(box, rows, opt) {
  box.replaceChildren();
  const W = Math.max(box.clientWidth, 260), H = 220;
  const m = { t: 10, r: 4, b: 24, l: 0 };
  const val = (r) => (r.clothes || 0) + (r.bag || 0);
  const max = niceMax(Math.max(...rows.map((r) => Math.max(val(r), opt.ghost ? r[opt.ghost] || 0 : 0)), 1));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const svg = svgEl('svg', { width: W, height: H, role: 'img', 'aria-label': opt.aria });
  box.append(svg);
  const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
  const labels = ticks.map((t) => {
    const tx = svgEl('text', { y: y(t), dy: '0.32em', 'text-anchor': 'end' });
    tx.textContent = kLabel(t);
    svg.append(tx);
    return tx;
  });
  const lw = Math.max(...labels.map((t) => t.getComputedTextLength()), 20);
  m.l = lw + 8;
  labels.forEach((t) => t.setAttribute('x', lw));
  for (const t of ticks) svg.prepend(svgEl('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: 'var(--grid)' }));

  const n = rows.length, stepW = (W - m.l - m.r) / n, bw = Math.max(2, stepW * 0.76);
  const xAt = (i) => m.l + i * stepW + (stepW - bw) / 2;
  const on = opt.selected || null;
  const labelEvery = Math.max(1, Math.ceil((opt.labelW * n) / (W - m.l - m.r)));
  rows.forEach((r, i) => {
    const g = svgEl('g', { opacity: on && opt.key(r) !== on ? 0.42 : 1 });
    const c = r.clothes || 0, b = r.bag || 0;
    g.append(svgEl('rect', { x: xAt(i), width: bw, y: y(c), height: y(0) - y(c), fill: 'var(--scale)', rx: 2 }));
    g.append(svgEl('rect', { x: xAt(i), width: bw, y: y(c + b), height: y(c) - y(c + b), fill: 'var(--scale)', 'fill-opacity': 0.4, rx: 2 }));
    svg.append(g);
    if (opt.ghost && r[opt.ghost] != null) {
      svg.append(svgEl('line', { x1: xAt(i) - 2, x2: xAt(i) + bw + 2, y1: y(r[opt.ghost]), y2: y(r[opt.ghost]), stroke: 'var(--ref)', 'stroke-width': 2 }));
    }
    if (i % labelEvery === 0) {
      const tx = svgEl('text', { x: xAt(i) + bw / 2, y: H - 6, 'text-anchor': 'middle', class: on && opt.key(r) === on ? 'on' : '' });
      tx.textContent = opt.tick(r);
      svg.append(tx);
    }
  });

  const tip = el('div', 'tip');
  tip.hidden = true;
  box.append(tip);
  const show = (r, i) => {
    tip.replaceChildren();
    opt.tip(r).forEach((line, k) => tip.append(el(k ? 'span' : 'b', null, line)));
    tip.hidden = false;
    const tw = tip.offsetWidth, cx = xAt(i) + bw / 2;
    tip.style.left = Math.min(Math.max(0, cx - tw / 2), W - tw) + 'px';
  };
  rows.forEach((r, i) => {
    const hit = svgEl('rect', { x: m.l + i * stepW, width: stepW, y: m.t, height: H - m.t - m.b, fill: 'transparent' });
    if (opt.onPick) hit.style.cursor = 'pointer';
    hit.addEventListener('pointerenter', () => show(r, i));
    hit.addEventListener('click', () => { show(r, i); if (opt.onPick) opt.onPick(r); });
    svg.append(hit);
  });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') tip.hidden = true; });
}

function hbars(box, rows, opt) {
  box.replaceChildren();
  const max = Math.max(...rows.map((r) => Math.max(opt.value(r) || 0, opt.marker ? r[opt.marker] || 0 : 0)), 1);
  for (const r of rows) {
    const lab = el('div', 'hl');
    lab.append(el('span', null, opt.main(r)));
    if (opt.sub) lab.append(el('small', null, opt.sub(r)));
    const track = el('div', 'track');
    for (const [part, light] of opt.parts(r)) {
      if (!part) continue;
      const seg = el('span', 'seg' + (light ? ' light' : ''));
      seg.style.width = (part / max) * 100 + '%';
      track.append(seg);
    }
    if (opt.marker && r[opt.marker] != null) {
      const mk = el('span', 'mark');
      mk.style.left = (r[opt.marker] / max) * 100 + '%';
      track.append(mk);
    }
    box.append(lab, track, el('div', 'hv', rm(opt.value(r))));
  }
}

// ---------------------------------------------------------------- render
function pick(month) {
  if (!findMonth(month) || month === S.month) return;
  S.month = month;
  sessionStorage.setItem('cc-month', month);
  render();
}

function render() {
  const i = S.monthly.findIndex((r) => r.month === S.month);
  const cur = S.monthly[i];
  const prev = i > 0 ? S.monthly[i - 1] : null;
  const ly = lastYearOf(cur.month);
  const year = cur.month.slice(0, 4);
  const days = S.daily.filter((d) => d.month === cur.month);

  // Header sentence
  const lede = $('lede');
  lede.replaceChildren();
  const b = (t) => el('b', null, t);
  lede.append('In ', b(cur.label), ' the shop took ', b(rm(cur.total)), ' over ', b(String(cur.days)), ' open days');
  if (prev) {
    const c = change(cur.total, prev.total);
    lede.append(', ', b(c > 0 ? 'up' : c < 0 ? 'down' : 'level'), ' ', b(Math.abs(c).toFixed(1) + '%'), ' on ', b(prev.label));
  }
  lede.append('.');

  // Picker
  const sel = $('month');
  sel.replaceChildren(...[...S.monthly].reverse().map((r) => new Option(r.label, r.month)));
  sel.value = cur.month;
  $('prev').disabled = i <= 0;
  $('next').disabled = i >= S.monthly.length - 1;
  document.querySelectorAll('.sel-label').forEach((n) => { n.textContent = cur.label; });

  // Year
  const yr = S.monthly.filter((r) => r.month.slice(0, 4) === year);
  const yTotal = yr.reduce((s, r) => s + r.total, 0), yDays = yr.reduce((s, r) => s + r.days, 0);
  const range = (list) => (list.length ? shortLabel(list[0].month) + (list.length > 1 ? '–' + shortLabel(list[list.length - 1].month) : '') : '');
  $('y-year').textContent = year;
  $('y-range').textContent = range(yr);
  $('y-total').textContent = rm(yTotal);
  $('y-days').textContent = fmtNum.format(yDays);
  $('y-perday').textContent = rm(yTotal / yDays);
  const pairs = yr.map((r) => [r, lastYearOf(r.month)]).filter((p) => p[1]);
  if (pairs.length) {
    const a = pairs.reduce((s, p) => s + p[0].total, 0), z = pairs.reduce((s, p) => s + p[1].total, 0);
    setChange($('y-cmp'), change(a, z));
    $('y-cmp-sub').textContent = range(pairs.map((p) => p[0])) + ': ' + rm(a) + ' vs ' + rm(z);
  } else {
    $('y-cmp').textContent = '—';
    $('y-cmp-sub').textContent = 'No data for ' + (+year - 1);
  }
  const yearRows = MONTHS.map((n, k) => {
    const mm = year + '-' + String(k + 1).padStart(2, '0');
    const r = findMonth(mm), l = lastYearOf(mm);
    return { month: mm, short: n, label: n + ' ' + year, total: r ? r.total : null, clothes: r ? r.clothes : 0, bag: r ? r.bag : 0, days: r ? r.days : 0, ly: l ? l.total : null };
  });
  barChart($('year-chart'), yearRows, {
    key: (r) => r.month, tick: (r) => r.short, labelW: 30, ghost: 'ly', selected: cur.month,
    onPick: (r) => { if (r.total != null) pick(r.month); },
    tip: (r) => [r.label + (r.days ? ' · ' + r.days + ' open days' : ''),
      r.total == null ? 'No sales data' : 'Total ' + rm(r.total),
      r.total == null ? '' : 'Clothes ' + rm(r.clothes) + ' · Bag ' + rm(r.bag),
      r.ly == null ? '' : 'Last year ' + rm(r.ly)].filter(Boolean),
    aria: 'Sales for each month of ' + year + ' with the same month last year marked',
  });

  // Month
  $('m-label').textContent = cur.label;
  $('m-total').textContent = rm(cur.total);
  if (prev) setChange($('m-total-sub'), change(cur.total, prev.total), ' vs ' + prev.label + ' (' + rm(prev.total) + ')');
  else $('m-total-sub').textContent = 'First month of data';
  $('m-ly').textContent = ly ? rm(ly.total) : '—';
  if (ly) setChange($('m-ly-sub'), change(cur.total, ly.total), ' this year vs ' + ly.label);
  else $('m-ly-sub').textContent = 'No data for ' + monthLabel((+year - 1) + cur.month.slice(4));
  $('m-perday').textContent = rm(cur.perDay);
  if (prev) setChange($('m-perday-sub'), change(cur.perDay, prev.perDay), ' vs ' + prev.label + ' · ' + cur.days + ' open days');
  else $('m-perday-sub').textContent = cur.days + ' open days';
  const cShare = (cur.clothes / cur.total) * 100;
  $('m-clothes').textContent = 'Clothes ' + rm(cur.clothes) + ' (' + Math.round(cShare) + '%)';
  $('m-bag').textContent = 'Bag ' + rm(cur.bag) + ' (' + Math.round(100 - cShare) + '%)';
  const mix = $('m-mix').children;
  mix[0].style.width = cShare + '%';
  mix[1].style.width = 100 - cShare + '%';

  // Weeks (Monday to Sunday, clipped to the month)
  const y = +year, mo = +cur.month.slice(5);
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const monIdx = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
  const weeks = [];
  for (let s = 1 - monIdx; s <= lastDay; s += 7) {
    const from = Math.max(1, s), to = Math.min(lastDay, s + 6);
    weeks.push({ name: 'Week ' + (weeks.length + 1), from, to, total: 0, clothes: 0, bag: 0, days: 0 });
  }
  for (const d of days) {
    const w = weeks.find((x) => d.day >= x.from && d.day <= x.to);
    w.total += d.total; w.clothes += d.clothes; w.bag += d.bag; w.days += 1;
  }
  hbars($('weeks'), weeks, {
    main: (w) => w.name,
    sub: (w) => (w.from === w.to ? w.from : w.from + '–' + w.to) + ' ' + MONTHS[mo - 1] + ' · ' + w.days + (w.days === 1 ? ' day' : ' days'),
    value: (w) => w.total,
    parts: (w) => [[w.clothes, false], [w.bag, true]],
  });

  // Days
  barChart($('day-chart'), days, {
    key: (d) => d.date, tick: (d) => d.day, labelW: 22,
    tip: (d) => [(DAY_NAMES[d.wd] || d.wd) + ' ' + d.day + ' ' + MONTHS[mo - 1], 'Total ' + rm(d.total), 'Clothes ' + rm(d.clothes) + ' · Bag ' + rm(d.bag)],
    aria: 'Sales for each open day of ' + cur.label,
  });
  const best = days.reduce((a, d) => (!a || d.total > a.total ? d : a), null);
  $('best-day').textContent = best ? 'Best day: ' + (DAY_NAMES[best.wd] || best.wd) + ' ' + best.day + ' ' + MONTHS[mo - 1] + ', ' + rm(best.total) + '. Tap a bar for the details.' : '';

  // Day of the week
  const avg = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : null);
  const wk = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => {
    const all = S.daily.filter((d) => d.wd === w), mine = days.filter((d) => d.wd === w);
    return { w, avg: avg(mine.map((d) => d.total)), n: mine.length, all: avg(all.map((d) => d.total)) };
  });
  hbars($('weekdays'), wk, {
    main: (r) => r.w, sub: (r) => r.n + (r.n === 1 ? ' day' : ' days'),
    value: (r) => r.avg, parts: (r) => [[r.avg, false]], marker: 'all',
  });

  // Table
  const tb = $('table');
  tb.replaceChildren();
  for (const r of [...S.monthly].reverse()) {
    const tr = el('tr', r.month === cur.month ? 'on' : '');
    for (const v of [r.label, fmtNum.format(r.total), fmtNum.format(r.clothes), fmtNum.format(r.bag), r.days, fmtNum.format(r.perDay)]) tr.append(el('td', null, String(v)));
    tr.addEventListener('click', () => { pick(r.month); $('month-sec').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    tb.append(tr);
  }

  const last = S.daily[S.daily.length - 1].date;
  $('updated').textContent = 'Sales up to ' + +last.slice(8) + ' ' + monthLabel(last.slice(0, 7)) +
    (S.updated ? ' · updated ' + new Date(S.updated).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
}

function start(data) {
  prepare(data);
  $('lock').hidden = true;
  $('app').hidden = false;
  render();
  installTip();
}

$('month').addEventListener('change', (e) => pick(e.target.value));
$('prev').addEventListener('click', () => { const i = S.monthly.findIndex((r) => r.month === S.month); if (i > 0) pick(S.monthly[i - 1].month); });
$('next').addEventListener('click', () => { const i = S.monthly.findIndex((r) => r.month === S.month); if (i < S.monthly.length - 1) pick(S.monthly[i + 1].month); });
let resizeTimer;
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === lastWidth || !S.month) return;
  lastWidth = window.innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 150);
});

// ---------------------------------------------------------------- home screen tip
function installTip() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || localStorage.getItem(TIP_KEY)) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('install-text').textContent = ios
    ? 'Tip: tap the Share button, then "Add to Home Screen" to keep this as an app.'
    : 'Tip: open the browser menu (⋮), then "Add to Home screen" or "Install app" to keep this as an app.';
  $('install').hidden = false;
  $('install-close').onclick = () => { localStorage.setItem(TIP_KEY, '1'); $('install').hidden = true; };
}

// ---------------------------------------------------------------- go
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (!window.crypto || !crypto.subtle) {
  showLock('This browser cannot open the app. Please update it or use Chrome or Safari.');
} else {
  const saved = localStorage.getItem(PIN_KEY);
  if (saved) tryOpen(saved, false); else showLock('');
}
