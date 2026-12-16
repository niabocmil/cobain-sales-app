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
const nearestMonth = (year, mo) => {
  const inYear = S.monthly.filter((r) => r.month.slice(0, 4) === year);
  return inYear.reduce((a, r) => (Math.abs(+r.month.slice(5) - mo) < Math.abs(+a.month.slice(5) - mo) ? r : a)).month;
};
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
  const isOn = opt.isOn || null;
  let lastLabelX = -Infinity;
  rows.forEach((r, i) => {
    const g = svgEl('g', { opacity: isOn && !isOn(r) ? 0.42 : 1 });
    const c = r.clothes || 0, b = r.bag || 0;
    g.append(svgEl('rect', { x: xAt(i), width: bw, y: y(c), height: y(0) - y(c), fill: 'var(--scale)', rx: 2 }));
    g.append(svgEl('rect', { x: xAt(i), width: bw, y: y(c + b), height: y(c) - y(c + b), fill: 'var(--scale)', 'fill-opacity': 0.4, rx: 2 }));
    svg.append(g);
    if (opt.ghost && r[opt.ghost] != null) {
      svg.append(svgEl('line', { x1: xAt(i) - 2, x2: xAt(i) + bw + 2, y1: y(r[opt.ghost]), y2: y(r[opt.ghost]), stroke: 'var(--ref)', 'stroke-width': 2 }));
    }
    // Draw a label only where there is one and it keeps clear of the previous one.
    const label = opt.tick(r), cx = xAt(i) + bw / 2;
    if (label !== '' && label != null && cx - lastLabelX >= opt.labelW) {
      const tx = svgEl('text', { x: cx, y: H - 6, 'text-anchor': 'middle', class: isOn && isOn(r) ? 'on' : '' });
      tx.textContent = label;
      svg.append(tx);
      lastLabelX = cx;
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

  document.querySelectorAll('.sel-label').forEach((n) => { n.textContent = cur.label; });

  // Year
  const yr = S.monthly.filter((r) => r.month.slice(0, 4) === year);
  const yTotal = yr.reduce((s, r) => s + r.total, 0), yDays = yr.reduce((s, r) => s + r.days, 0);
  $('y-year').textContent = year;
  $('y-total').textContent = rm(yTotal);
  $('y-perday').textContent = rm(yTotal / yDays);
  const pairs = yr.map((r) => [r, lastYearOf(r.month)]).filter((p) => p[1]);
  if (pairs.length) {
    const a = pairs.reduce((s, p) => s + p[0].total, 0), z = pairs.reduce((s, p) => s + p[1].total, 0);
    setChange($('y-cmp'), change(a, z));
    const months = pairs.map((p) => p[0].month);
    $('y-cmp-sub').textContent = shortLabel(months[0]) + (months.length > 1 ? '–' + shortLabel(months[months.length - 1]) : '') + ': ' + rm(a) + ' vs ' + rm(z);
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
    key: (r) => r.month, tick: (r) => r.short, labelW: 28, ghost: 'ly', isOn: (r) => r.month === cur.month,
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
  if (prev) setChange($('m-total-sub'), change(cur.total, prev.total), ' vs ' + shortLabel(prev.month));
  else $('m-total-sub').textContent = '';
  $('m-ly').textContent = ly ? rm(ly.total) : '—';
  if (ly) setChange($('m-ly-sub'), change(cur.total, ly.total), ' this year');
  else $('m-ly-sub').textContent = '';
  $('m-perday').textContent = rm(cur.perDay);
  if (prev) setChange($('m-perday-sub'), change(cur.perDay, prev.perDay), ' vs ' + shortLabel(prev.month));
  else $('m-perday-sub').textContent = '';
  const cShare = (cur.clothes / cur.total) * 100;
  $('m-mix-text').textContent = Math.round(cShare) + '% · ' + Math.round(100 - cShare) + '%';
  $('m-mix-sub').textContent = rm(cur.clothes) + ' · ' + rm(cur.bag);
  const mix = $('m-mix').children;
  mix[0].style.width = cShare + '%';
  mix[1].style.width = 100 - cShare + '%';

  // Weeks of the whole year (Monday to Sunday; the first and last weeks are cut at the year's edge)
  const y = +year, mo = +cur.month.slice(5);
  const DAY = 86400000;
  const jan1 = Date.UTC(y, 0, 1), dec31 = Date.UTC(y, 11, 31);
  const dayText = (t) => { const d = new Date(t); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; };
  const weeks = [];
  for (let s = jan1 - ((new Date(jan1).getUTCDay() + 6) % 7) * DAY; s <= dec31; s += 7 * DAY) {
    const from = Math.max(s, jan1), to = Math.min(s + 6 * DAY, dec31);
    const fm = new Date(from).getUTCMonth() + 1, tm = new Date(to).getUTCMonth() + 1;
    const firstOfMonth = new Date(from).getUTCDate() === 1 ? fm : (fm !== tm ? tm : null);
    weeks.push({ n: weeks.length + 1, from, to, fm, tm, firstOfMonth, total: 0, clothes: 0, bag: 0, days: 0 });
  }
  for (const d of S.daily) {
    if (d.date.slice(0, 4) !== year) continue;
    const t = Date.UTC(y, +d.date.slice(5, 7) - 1, d.day);
    const w = weeks[Math.floor((t - (jan1 - ((new Date(jan1).getUTCDay() + 6) % 7) * DAY)) / (7 * DAY))];
    w.total += d.total; w.clothes += d.clothes; w.bag += d.bag; w.days += 1;
  }
  for (const w of weeks) if (!w.days) w.total = null;
  barChart($('week-chart'), weeks, {
    key: (w) => String(w.n),
    tick: (w) => (w.firstOfMonth ? MONTHS[w.firstOfMonth - 1] : ''),
    labelW: 30,
    isOn: (w) => w.fm === mo || w.tm === mo,
    tip: (w) => [
      'Week ' + w.n + ' · ' + (w.from === w.to ? dayText(w.from) : dayText(w.from) + ' – ' + dayText(w.to)),
      w.days ? 'Total ' + rm(w.total) : 'No sales data',
      w.days ? 'Clothes ' + rm(w.clothes) + ' · Bag ' + rm(w.bag) : '',
      w.days ? w.days + (w.days === 1 ? ' open day' : ' open days') : '',
    ].filter(Boolean),
    aria: 'Sales for each week of ' + year + ', with the weeks of ' + cur.label + ' highlighted',
  });
  $('w-title').textContent = 'Week 1–' + weeks.length + ' in ' + year;

  // Year buttons: open the same month in the other year, or the nearest month that has data
  const years = [...new Set(S.monthly.map((r) => r.month.slice(0, 4)))];
  const yi = years.indexOf(year);
  $('prev-year').disabled = yi <= 0;
  $('next-year').disabled = yi >= years.length - 1;
  $('prev-year').onclick = () => yi > 0 && pick(nearestMonth(years[yi - 1], mo));
  $('next-year').onclick = () => yi < years.length - 1 && pick(nearestMonth(years[yi + 1], mo));

  // Days
  barChart($('day-chart'), days, {
    key: (d) => d.date, tick: (d) => d.day, labelW: 22,
    tip: (d) => [(DAY_NAMES[d.wd] || d.wd) + ' ' + d.day + ' ' + MONTHS[mo - 1], 'Total ' + rm(d.total), 'Clothes ' + rm(d.clothes) + ' · Bag ' + rm(d.bag)],
    aria: 'Sales for each open day of ' + cur.label,
  });

  // Day of the week
  const avg = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : null);
  const wk = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => {
    const all = S.daily.filter((d) => d.wd === w), mine = days.filter((d) => d.wd === w);
    return { w, avg: avg(mine.map((d) => d.total)), n: mine.length, all: avg(all.map((d) => d.total)) };
  });
  hbars($('weekdays'), wk, {
    main: (r) => r.w,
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
  $('updated').textContent = 'Up to ' + +last.slice(8) + ' ' + monthLabel(last.slice(0, 7)) + '';
}

function start(data) {
  prepare(data);
  $('lock').hidden = true;
  $('app').hidden = false;
  render();
  installTip();
}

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
    ? 'Share → Add to Home Screen'
    : 'Menu ⋮ → Add to Home screen';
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
