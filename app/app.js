/* DELTA — browser client. Renders the screens from a role-scoped snapshot served by
   /api/state; every change goes through POST /api/act/:name, where the server enforces
   the rules. Shared rules (charts, statuses) come from /shared/domain.js. */
'use strict';

const DAY = 864e5;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uniq = a => [...new Set(a)];
const { addMonths, positionOf, statusOf, rangeSummary, evaluate, STAGES, stageOf, stageLabel } = Domain;
let S = null, fetchedAt = 0, chatLog = [], lastError = '';

/* ───────────────────────── time & money ───────────────────────── */
const now = () => S.now + (Date.now() - fetchedAt);
const fmtDate = t => t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const fmtDT = t => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const money = n => '$' + Number(n).toFixed(2).replace(/\.00$/, '');
const todayKey = () => new Date(now()).toISOString().slice(0, 10);

/* ───────────────────────── server ───────────────────────── */
async function load() {
  const r = await fetch('/api/state', { credentials: 'same-origin' });
  if (!r.ok) throw new Error('Could not load DELTA (' + r.status + ')');
  S = await r.json(); fetchedAt = Date.now();
}
/* Calls a server action, then refreshes the snapshot and re-renders (unless told not to). */
async function act(name, body = {}, { refresh = true } = {}) {
  let out;
  try {
    const r = await fetch('/api/act/' + encodeURIComponent(name), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Delta': '1' }, body: JSON.stringify(body) });
    out = await r.json().catch(() => ({ error: 'Unexpected response from server' }));
    if (!r.ok) { lastError = out.error || 'Something went wrong.'; if (!document.querySelector('form.busy .form-error')) toast(lastError); return null; }
  } catch { lastError = 'Network problem — please check your connection.'; toast(lastError); return null; }
  if (out.redirect && !out.redirect.startsWith('#')) { location.href = out.redirect; return out; } // e.g. Stripe Checkout
  if (refresh && !out.quiet) await load();
  if (out.toast) toast(out.toast);
  if (out.download) download(out.download.name, out.download.text);
  if (out.open) window.open(out.open, '_blank', 'noopener');
  const target = out.go || (out.redirect && out.redirect.slice(1));
  if (target) go(target); else if (refresh && !out.quiet) render();
  return out;
}
const fileToB64 = f => new Promise((res, rej) => { if (!f || !f.size) return res(null); const r = new FileReader(); r.onload = () => res({ name: f.name, mime: f.type, b64: String(r.result).split(',')[1] }); r.onerror = rej; r.readAsDataURL(f); });

/* ───────────────────────── state helpers ───────────────────────── */
const user = id => S.users.find(u => u.id === id);
const me = () => S.session ? user(S.session) : null;
const members = () => S.users.filter(u => u.role === 'member');
const latestTest = u => u.tests[u.tests.length - 1] || null;
const reviewTest = u => u.tests.find(t => t.status === 'safety_review') || latestTest(u);
const publishedTests = u => u.tests.filter(t => t.status === 'published');
const memberStatus = u => Domain.memberStatus(u, now(), S.settings);
const hasAccess = u => Domain.hasAccess(u, now(), S.settings);
const STATUS_BADGE = { active: ['Active', 'b-ok'], renewal_due: ['Renewal due', 'b-warn'], expired: ['Paused — expired', 'b-bad'], none: ['Not joined', 'b-mute'] };
const badge = st => { const [t, c] = STATUS_BADGE[st] || [st, 'b-mute']; return `<span class="badge ${c}">${t}</span>`; };
function pipelineHTML(u, t) {
  const st = stageOf(u, t);
  const idx = STAGES.findIndex(s => s[0] === st);
  return `<div class="pipeline" aria-label="Progress">${STAGES.map(([k, l], i) => {
    if (k === 'validation_needed' && st !== k) return '';
    if (k === 'safety_review' && st !== k && !(t && t.wasReviewed)) return '';
    return `<span class="${i < idx ? 'done' : i === idx ? 'now' : ''}">${l}</span>`;
  }).join('')}</div>`;
}
const GOOGLE_ICON = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.5 24c0-1.59.28-3.14.76-4.59l-7.98-6.19A23.94 23.94 0 0 0 0 24c0 3.77.9 7.35 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const APPLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M16.37 12.62c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.82-.81-3-.79-1.54.02-2.96.9-3.76 2.27-1.6 2.78-.41 6.9 1.15 9.16.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.77-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.65zM14.1 5.86c.63-.77 1.06-1.83.94-2.89-.91.04-2.01.61-2.66 1.37-.58.67-1.09 1.75-.96 2.79 1.02.08 2.05-.52 2.68-1.27z"/></svg>';
const MICROSOFT_ICON = '<svg viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>';
const PROVIDER = { google: 'Google', microsoft: 'Microsoft', apple: 'Apple', email: 'Email' };
/* Google / Microsoft / Apple buttons. Unconfigured providers are hidden in production and explained in demo mode. */
function socialButtons(next = '') {
  const list = [['google', 'Continue with Google', GOOGLE_ICON], ['microsoft', 'Continue with Microsoft', MICROSOFT_ICON], ['apple', 'Continue with Apple', APPLE_ICON]];
  const html = list.map(([k, l, ic]) => S.oauth?.[k]
    ? `<a class="btn social ${k}" href="/auth/${k}/start${next ? '?next=' + encodeURIComponent(next) : ''}">${ic}<span>${l}</span></a>`
    : S.demo ? `<button type="button" class="btn social ${k}" data-act="social-off" data-p="${PROVIDER[k]}">${ic}<span>${l}</span></button>` : '').join('');
  return html ? `<div class="stack">${html}</div>` : '';
}
const maxDob = () => { const d = new Date(now()); d.setUTCFullYear(d.getUTCFullYear() - (S.settings.minAge || 18)); return d.toISOString().slice(0, 10); };
/* Phone, nationality and date of birth — used at registration, checkout, intake and in Account. */
/* Phone: tap to choose the country code (flag + dialling code), then type the number. */
const flagOf = iso => iso.replace(/./g, ch => String.fromCodePoint(127397 + ch.charCodeAt(0)));
function guessDial(u) {
  const C = DeltaCountries.COUNTRIES, ph = String(u?.phone || '').replace(/[^\d+]/g, '');
  if (ph.startsWith('+')) { const m = C.filter(([, , c]) => ph.slice(1).startsWith(c)).sort((a, b) => b[2].length - a[2].length)[0]; if (m) return [m[1], ph.slice(1 + m[2].length)]; }
  const region = (navigator.language || '').split('-')[1]; const r = region && C.find(([, iso]) => iso === region.toUpperCase());
  return [r ? r[1] : 'GB', u?.phone || ''];
}
function phoneField(u = {}, name = 'phone', label = 'Mobile phone', required = true) {
  const [iso, num] = guessDial(u);
  return `<div class="f"><span>${label}</span><div class="phone-row"><select name="${name}Code" class="phone-cc" aria-label="Country code">${DeltaCountries.COUNTRIES.map(([n, i, c]) => `<option value="${c}" data-iso="${i}" ${i === iso ? 'selected' : ''}>${flagOf(i)} +${c} ${esc(n)}</option>`).join('')}</select>
    <input type="tel" name="${name}" ${required ? 'required' : ''} autocomplete="tel-national" inputmode="tel" placeholder="7700 900123" value="${esc(num)}" aria-label="${label} number"></div></div>`;
}
function profileFields(u = {}) {
  return `${phoneField(u)}<span class="hint" style="margin-top:-.4rem">Tap the flag to choose your country code. Used for report-ready and renewal texts if you allow them.</span>
    <label class="f"><span>Nationality</span><select name="nationality" required><option value="">Choose…</option>${DeltaCountries.NATIONALITIES.map(n => `<option ${u.nationality === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    <label class="f"><span>Date of birth</span><input type="date" name="dob" required max="${maxDob()}" min="1900-01-01" value="${esc(u.dob || '')}" autocomplete="bday"><span class="hint">DELTA is for adults aged ${S.settings.minAge || 18}+. Your age also helps us screen supplement guidance safely.</span></label>`;
}
const ageOf = u => Domain.ageOn(u?.dob, now());
/* Instant browser demo (static build): the server runs inside the page. */
const STATIC = !!window.DELTA_STATIC;
/* YouTube thumbnails/players work everywhere except the sandboxed claude.ai preview. */
const EMBEDS = !STATIC || document.documentElement.dataset.embeds === '1';
const fileHref = fid => STATIC ? DELTA_STATIC.fileUrl(fid) : `/api/files/${encodeURIComponent(fid)}`;
const fileLink = (fid, label) => fid ? `<a href="${esc(fileHref(fid))}" class="sm" target="_blank" rel="noopener">${esc(label)}</a>` : '';

/* ───────────────────────── charts (port of Grok/Recharts charts to SVG) ───────────────────────── */
function rangeChart(ms, title) {
  const data = ms.filter(m => m.value != null).map(m => ({ ...m, position: positionOf(m), status: statusOf(m) }));
  const pos = data.map(d => d.position);
  const lo = Math.floor(Math.min(0, ...pos) - 15), hi = Math.ceil(Math.max(100, ...pos) + 15);
  const W = innerWidth < 600 ? 380 : 640, H = innerWidth < 600 ? 240 : 270, L = 40, B = 26, T = 8, R = 8, ih = H - B - T, iw = W - L - R;
  const y = v => T + ih - (v - lo) / (hi - lo) * ih;
  const bw = Math.min(42, iw / data.length * .55);
  const ticks = []; const step = (hi - lo) > 160 ? 50 : 25; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const bars = data.map((d, i) => {
    const cx = L + iw / data.length * (i + .5), y0 = y(0), y1 = y(d.position);
    const top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
    const col = d.status === 'Inside range' ? 'var(--gold-soft)' : d.status === 'Below range' ? '#8fb3ff' : 'var(--bad)';
    return `<g><title>${esc(`${d.label}: result ${d.value} ${d.unit}. Laboratory band ${d.low}–${d.high} ${d.unit}. ${d.status}. Drawn at ${d.position} on a scale where 0 is the low end and 100 the high end.`)}</title>
      <rect class="bar ${d.position >= 0 ? 'up' : 'down'}" style="--i:${i}" x="${cx - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="4" fill="${col}"/>
      <text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--muted)">${esc(d.name)}</text>
      <text x="${cx}" y="${(d.position >= 0 ? top : top + h) + (d.position >= 0 ? -5 : 13)}" text-anchor="middle" font-size="10.5" fill="var(--fg)" class="lbl">${d.value}</text></g>`;
  }).join('');
  return `<figure class="card p4 chart" role="group" aria-label="${esc(title || 'Mineral range chart')}">
    <figcaption><h3 class="gold">${esc(title || 'Where each mineral sits in its lab range')}</h3><p class="sm muted mt1">${esc(rangeSummary(ms.filter(m => m.value != null)))}</p></figcaption>
    <svg viewBox="0 0 ${W} ${H}" class="mt4" role="img" aria-label="Bar chart of each mineral's position within its laboratory band">
      ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}</text>`).join('')}
      <rect x="${L}" y="${y(100)}" width="${iw}" height="${y(0) - y(100)}" fill="var(--gold)" fill-opacity=".14"/>
      ${bars}
    </svg>
    <div class="legend"><span><i class="sw" style="background:rgba(212,175,55,.3)"></i>Shaded band = laboratory range (0 low end, 100 high end)</span><span><i class="sw" style="background:var(--gold-soft)"></i>Inside</span><span><i class="sw" style="background:#8fb3ff"></i>Below</span><span><i class="sw" style="background:var(--bad)"></i>Above</span></div>
    <p class="xs muted mt2">Read the shaded band first. A bar inside it is within the laboratory range for that mineral. A bar under the band is lower than the range; a bar over it is higher. Minerals use different units, so the axis compares position in range, not raw milligrams. Hover or tap a bar for the actual number.</p>
  </figure>`;
}
/* Progress over time: every published test placed on a real timeline (by day, month or year), all minerals as
   position-in-range, or one mineral in its own units with its laboratory band. With one test it shows the start
   point and when the retest is due. */
let progView = { unit: 'month', min: 'all' };
const RETEST_DAYS = 120; // the Mineral Method suggests a retest every 4–5 months
function progressChart(snaps, opts = {}) {
  snaps = snaps.filter(s => s.minerals && s.minerals.length).map((s, i) => ({ ...s, date: s.date || (Date.now() - (snaps.length - 1 - i) * 90 * 864e5) }));
  if (!snaps.length) return '';
  const names = snaps[snaps.length - 1].minerals.map(m => m.name), info = Object.fromEntries(snaps.flatMap(s => s.minerals).map(m => [m.name, m]));
  const one = progView.min !== 'all' && names.includes(progView.min) ? progView.min : null;
  const val = (s, n) => { const m = s.minerals.find(x => x.name === n); return m && m.value != null ? (one ? m.value : positionOf(m)) : null; };
  const last = snaps[snaps.length - 1].date, due = last + RETEST_DAYS * 864e5;
  const t0 = snaps[0].date, t1 = Math.max(last, opts.showDue === false ? last : due);
  const span = Math.max(t1 - t0, 30 * 864e5), pad = span * .06, a = t0 - pad, b = t1 + pad;
  const W = innerWidth < 600 ? 380 : 680, H = innerWidth < 600 ? 250 : 290, L = 44, B = 34, T = 12, R = 18, ih = H - B - T, iw = W - L - R;
  const x = t => L + (t - a) / (b - a) * iw;
  let vals = snaps.flatMap(s => (one ? [one] : names).map(n => val(s, n))).filter(v => v != null);
  let lo, hi; if (one) { const m = info[one]; lo = Math.min(m.low, ...vals); hi = Math.max(m.high, ...vals); const pd = (hi - lo) * .2 || 1; lo = Math.max(0, lo - pd); hi += pd; } else { lo = Math.min(0, Math.floor(Math.min(...vals) / 10) * 10 - 10); hi = Math.max(120, Math.ceil(Math.max(...vals) / 10) * 10 + 10); }
  const y = v => T + ih - (v - lo) / (hi - lo) * ih;
  const yt = []; { const st = one ? (hi - lo) / 4 : 20; for (let v = one ? lo : Math.ceil(lo / 20) * 20; v <= hi + 1e-9; v += st) yt.push(v); }
  const fmtY = v => one ? (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)) : Math.round(v);
  /* time ticks for the chosen scale */
  const ticks = []; const d0 = new Date(a), unit = progView.unit;
  if (unit === 'day') snaps.forEach(s => ticks.push([s.date, new Date(s.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })]));
  else if (unit === 'year') { for (let yv = d0.getFullYear(); yv <= new Date(b).getFullYear() + 1; yv++) { const t = Date.UTC(yv, 0, 1); if (t >= a && t <= b) ticks.push([t, String(yv)]); } if (!ticks.length) ticks.push([snaps[0].date, String(new Date(snaps[0].date).getFullYear())]); }
  else { const months = Math.ceil((b - a) / (30.4 * 864e5)), step = Math.max(1, Math.ceil(months / (innerWidth < 600 ? 5 : 8))); const d = new Date(Date.UTC(d0.getFullYear(), d0.getMonth() + 1, 1)); for (; d.getTime() <= b; d.setUTCMonth(d.getUTCMonth() + step)) ticks.push([d.getTime(), d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })]); }
  const cols = ['#e6bc6c', '#8fb3ff', '#f5f2ed', '#7fd1a8', '#e8846f', '#c9a2ff', '#ffd98a', '#9be3e0'];
  const series = (one ? [one] : names).map((n, k) => { const pts = snaps.map(s => [s.date, val(s, n), s]).filter(p => p[1] != null); const c = one ? '#e6bc6c' : cols[k % cols.length];
    return `<g class="pg-line"><title>${esc(info[n].label || n)}</title>${pts.length > 1 ? `<polyline fill="none" stroke="${c}" stroke-width="${one ? 3 : 2}" class="draw" pathLength="1" style="--i:${k}" points="${pts.map(p => `${x(p[0])},${y(p[1])}`).join(' ')}"/>` : ''}
      ${pts.map(p => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="${one ? 5 : 3.5}" fill="${c}"><title>${esc(`${p[2].label} · ${fmtDate(p[0])} — ${info[n].label || n}: ${one ? p[1] + ' ' + (info[n].unit || '') : 'position ' + p[1]}`)}</title></circle>${one ? `<text x="${x(p[0])}" y="${y(p[1]) - 10}" text-anchor="middle" font-size="12" fill="var(--fg)">${p[1]}</text>` : ''}`).join('')}</g>`; }).join('');
  const band = one ? [info[one].low, info[one].high] : [0, 100];
  const dueX = x(due), showDue = opts.showDue !== false;
  /* change summary: first test → latest test, per mineral */
  const first = snaps[0], latest = snaps[snaps.length - 1];
  const change = snaps.length > 1 ? names.map(n => { const m0 = first.minerals.find(m => m.name === n), m1 = latest.minerals.find(m => m.name === n); if (!m0 || !m1 || m0.value == null || m1.value == null) return '';
      const s0 = statusOf(m0), s1 = statusOf(m1), into = s1 === 'Inside range' && s0 !== 'Inside range', out = s0 === 'Inside range' && s1 !== 'Inside range', d = Math.round((m1.value - m0.value) * 100) / 100;
      return `<li><b>${esc(m1.label || n)}</b><span>${m0.value} → ${m1.value} ${esc(m1.unit || '')}</span><span class="pg-ch ${into ? 'good' : out ? 'warn' : ''}">${d === 0 ? '= no change' : (d > 0 ? '▲ +' : '▼ ') + d}${into ? ' · now in range ✓' : out ? ' · now out of range' : ''}</span></li>`; }).join('') : '';
  const months = Math.round((last - t0) / (30.4 * 864e5));
  return `<figure class="card p4 chart pg" id="progress"><figcaption><h3 class="gold">${esc(opts.title || 'My progress')}</h3>
      <p class="sm muted mt1">${snaps.length > 1 ? `${snaps.length} tests over ${months < 1 ? 'less than a month' : months === 1 ? '1 month' : months + ' months'} — from ${fmtDate(t0)} to ${fmtDate(last)}.` : `Your first test, ${fmtDate(t0)}. Your retest is due around ${fmtDate(due)} — it adds the next point to this graph.`}</p></figcaption>
    <div class="pg-controls mt3"><div class="seg-mini" role="group" aria-label="Time scale">${[['day', 'Days'], ['month', 'Months'], ['year', 'Years']].map(([k, l]) => `<button class="${progView.unit === k ? 'on' : ''}" data-act="prog-unit" data-v="${k}" aria-pressed="${progView.unit === k}">${l}</button>`).join('')}</div>
      <select class="mini" data-act="prog-min" aria-label="Mineral"><option value="all">All minerals (position in range)</option>${names.map(n => `<option value="${n}" ${one === n ? 'selected' : ''}>${esc(info[n].label || n)} (${esc(info[n].unit || '')})</option>`).join('')}</select></div>
    <svg viewBox="0 0 ${W} ${H}" class="mt3" role="img" aria-label="Line chart of mineral results over time">
      ${yt.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${fmtY(v)}</text>`).join('')}
      <rect x="${L}" y="${y(band[1])}" width="${iw}" height="${y(band[0]) - y(band[1])}" fill="var(--gold)" fill-opacity=".12"/>
      ${ticks.map(([t, l]) => `<line x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${T + ih}" stroke="var(--border)" stroke-dasharray="2 4"/><text x="${x(t)}" y="${H - 12}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(l)}</text>`).join('')}
      ${showDue ? `<line x1="${dueX}" x2="${dueX}" y1="${T}" y2="${T + ih}" stroke="var(--gold)" stroke-dasharray="5 4"/><text x="${dueX - 4}" y="${T + 12}" text-anchor="end" font-size="11" fill="var(--gold)">Next test due</text>` : ''}
      ${series}
    </svg>
    ${one ? '' : `<div class="legend">${names.map((n, k) => `<span><i class="sw" style="background:${cols[k % cols.length]}"></i>${esc(info[n].label || n)}</span>`).join('')}</div>`}
    <p class="xs muted mt2">${one ? `The shaded band is the laboratory range for ${esc(info[one].label || one)} (${band[0]}–${band[1]} ${esc(info[one].unit || '')}). Each dot is one test, placed on the date of that test.` : 'Each line is one mineral and each dot is one test, placed on its date. The shaded band is the laboratory range (0 = low end, 100 = high end). Choose one mineral to see its real numbers.'} Switch between days, months and years to change the time scale.</p>
    ${change ? `<h4 class="sm gold mt4">Since your first test</h4><ul class="pg-change mt2">${change}</ul>` : ''}</figure>`;
}
const testDate = t => t.receivedAt || t.publishedAt || t.at;
const snapsOf = u => publishedTests(u).map((t, i) => ({ label: `Test ${i + 1}`, date: testDate(t), minerals: t.minerals }));

/* ───────────────────────── layout ───────────────────────── */
const logo = (cls = '') => `<img src="brand/logo-delta.svg" alt="DELTA logo" width="100" height="86" class="logo ${cls}">`;
const isStaff = u => u && u.role !== 'member';
function header() {
  const u = me(); const path = location.hash.slice(1) || '/';
  let n = 0;
  const a = (to, label, cls = '') => `<a href="#${to}" style="--i:${n++}" class="${cls} ${path === to || (to !== '/' && path.startsWith(to + '/')) ? 'active' : ''}"${path === to ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<header class="site"><div class="container">
    <a class="brand" href="#/"><span class="logo-live">${logo()}</span><div><div class="t1">DELTA</div><div class="t2">Analysis · Intelligence · Method</div></div></a>
    <button class="menu-btn" data-act="menu" aria-expanded="false" aria-controls="mainnav" aria-label="Open menu"><span></span></button>
    <nav class="main" id="mainnav" aria-label="Main"><div>
      ${u ? (isStaff(u) ? staffMenu(u, path.split('?')[0]) : memberMenu(u, path.split('?')[0]) + '<span class="nav-sp"></span>') : chapterNav(path.split('?')[0]) + '<span class="nav-sp"></span>' + a('/login', 'Sign in') + a('/register', 'Sign up', 'strong')}
    </div></nav></div></header>`;
}
function footer() {
  return `<footer class="site"><div class="cols">
    <div><a class="brand" href="#/"><span class="logo-live">${logo()}</span><div><div class="t1">DELTA</div><div class="t2">Awakening Human Potential</div></div></a><div class="foot-tree" aria-hidden="true">${LIFE.tree()}</div></div>
    ${me() ? '' : footerMap()}
  </div><div class="base">${socialButtons_()}<div class="mb2">${motionButton('xs')}</div>DELTA · Analysis · Intelligence · Method · Awakening Human Potential${window.DELTA_BUILD ? `<br><span class="xs muted build-stamp">Version ${esc(window.DELTA_BUILD.v)} · ${esc(window.DELTA_BUILD.at)}</span>` : ''}<br><a href="#/legal">Privacy, terms & disclaimers</a> · <a href="#/legal">Cookie choices</a> · <a href="#/about">Contact</a><br>DELTA is an educational wellbeing service. Hair Tissue Mineral Analysis is not a standalone diagnostic tool, and nothing here is medical advice, diagnosis or treatment.</div></footer>`;
}
function demobar() {
  if (!S.demo) return '';
  const u = me(), ps = S.personas || [];
  const quick = ['Sam', 'Alex', 'Pat'].map(n => ps.find(p => p.name.startsWith(n))).filter(Boolean);
  const who = u ? `${esc(u.name.split(' ')[0])} · ${u.role === 'member' ? 'member' : u.role}` : 'Visitor';
  /* A discreet floating control: switch who you're viewing as, move the demo clock, open the mailbox, reset. */
  return `<details class="demotools demo-pill"${demoOpen ? ' open' : ''}><summary aria-label="Demo controls"><span class="dp-dot" aria-hidden="true"></span><span class="dp-lbl">Live demo</span><span class="dp-who">${who}</span></summary>
    <div class="panel"><div class="dp-head"><b>Explore the demo</b><span class="xs muted">${fmtDate(now())}${S.clockDays ? ` · +${S.clockDays} days` : ''}</span></div>
      <div class="dp-sec"><span class="dp-t">View as</span><div class="dp-people"><button class="dp-person ${u ? '' : 'on'}" data-act="logout">Visitor</button>${quick.map(p => `<button class="dp-person ${u && u.id === p.id ? 'on' : ''}" data-act="login" data-id="${p.id}">${esc(p.name.split(' ')[0])}<i>${p.role === 'member' ? 'member' : p.role}</i></button>`).join('')}</div><a class="xs" href="#/login">All demo people →</a></div>
      <div class="dp-sec"><span class="dp-t">Time travel</span><div class="dp-row"><button data-act="clock" data-days="30">+30 days</button><button data-act="clock" data-days="90">+90 days</button>${S.clockDays ? '<button data-act="clock" data-days="0">Back to today</button>' : ''}</div></div>
      <div class="dp-sec dp-row">${STATIC ? '<a href="#/dev/mailbox">✉ Demo mailbox</a>' : '<a href="/dev/mailbox" target="_blank" rel="noopener">✉ Demo mailbox</a>'}<button data-act="reset">↺ Reset demo</button></div>
      <p class="xs muted">Payments: ${S.payments === 'stripe' ? 'Stripe' : 'test mode'} · email: ${S.mail === 'smtp' ? 'SMTP' : 'logged'}</p></div></details>`;
}
function subnav(items, counts = {}) {
  const path = location.hash.slice(1);
  return `<nav class="subnav" aria-label="Section"><div class="container">${items.map(([to, l]) => `<a href="#${to}" class="${path === to ? 'active' : ''}">${l}${counts[to] ? `<span class="count">${counts[to]}</span>` : ''}</a>`).join('')}</div></nav>`;
}
/* Member menu: the same row of page options at the top of every member page, starting with the Feed. */
/* How to take the hair sample — one list used on every page that shows it. */
const SAMPLE_STEPS = [
  '<b>Clean, dry hair.</b> Take the sample between 4 and 24 hours after washing. For the best results the hair should not be dyed, bleached or permed. For a retest, take it from the same area as your first sample.',
  '<b>Where to take it.</b> Head hair from the <b>nape of the neck</b> (the back of the head, just above the neck) gives the best sample. Underarm or pubic hair can also be used — but never mix hair from different parts of the body.',
  '<b>What you need.</b> A rat-tail comb and ordinary stainless steel scissors. For short hair, thinning shears help keep from disturbing the hair style. A hair pin or clip is useful for long hair.',
  '<b>Cutting.</b> Comb and lift a section of hair at the nape and pin or clip the rest out of the way. Cut a smaller section <b>as close to the scalp as possible</b>. Hair 1½ inches (4 cm) or shorter: use it all. Longer hair: keep only the 1 to 1½ inches (2.5–4 cm) nearest the scalp — the root end — and discard the rest. Take several small samples from different spots and combine them, so no bald patches show.',
  '<b>Weighing.</b> Use the card weight scale in your kit, following the instructions printed on it. Place the small samples inside the circle on the card until the scale tips — about <b>125 mg</b>, roughly one heaping tablespoon of hair.',
  '<b>Posting.</b> Put the hair into the sampling envelope, enclose it with your completed order form in the order envelope, and post it. We update your portal when the sample arrives and when your results are ready.'];
/* Member menu: four tabs, each grouping its pages (shown as a second row under the tabs). Account lives in the ☰ menu. */
const MEMBER_TABS = [
  { id: 'my', ico: '◉', name: 'My DELTA', pages: [['/centre/today', 'Today'], ['/report', 'My report'], ['/portal', 'My progress']] },
  { id: 'community', ico: '♥', name: 'Community', pages: [['/centre/feed', 'Feed'], ['/centre', 'Community Centre'], ['/community', 'Groups']] },
  { id: 'methods', ico: '△', name: 'Methods', pages: [['/learn', 'Learn'], ['/centre/methods', 'Guided methods'], ['/pillars', 'Six pillars']] },
  { id: 'media', ico: '▷', name: 'Our Media', pages: [['/mineral-man', 'Mineral Man'], ['/podcast', 'Podcast'], ['/laughology', 'Laughology']] },
];
const MEMBER_PAGES = MEMBER_TABS.flatMap(t => t.pages.map(([to]) => [to]));
/* Which tab and page is this path in? Deepest match wins (/centre/today before /centre). */
function memberWhere(path) {
  if (path === '/welcome' || path === '/order-form') return { tab: MEMBER_TABS[0], page: null };
  let best = null;
  for (const t of MEMBER_TABS) for (const [to] of t.pages) if ((path === to || path.startsWith(to + '/')) && (!best || to.length > best.page.length)) best = { tab: t, page: to };
  return best;
}
function payGate(u) {
  return page(`<div class="card center paygate" style="padding:2.2rem 1.6rem"><div class="kicker">One last step</div><h1 class="mt3" style="font-size:clamp(2rem,6vw,3rem)">Welcome, ${esc(u.name.split(' ')[0])}</h1>
    <p class="muted mt3">Your account is ready. Complete your DELTA Experience payment to unlock the member portal — your test, your report, the six pillars, the Community and the DELTA Tribe.</p>
    <div class="mt6" style="font:400 3.2rem Georgia,serif;color:var(--gold)">${money(S.settings.price)}</div><p class="xs muted">One payment · six months of full access · no recurring fee</p>
    <a href="#/join" class="btn mt6">Pay &amp; unlock the portal</a><p class="xs mt4"><a href="#/account">My account</a> · <button class="linkbtn xs" data-act="logout">Sign out</button></p></div>`, 'narrow');
}
/* The full general information sheet, for staff (Safety page and Members). */
function intakeSheet(u) {
  const i = u.intake; if (!i || !i.signature) return '';
  const row = (l, x) => x ? `<div class="is-row"><span>${l}</span><p>${esc(x)}</p></div>` : '';
  const sy = Object.entries(i.symptoms || {}), star = sy.filter(([, v]) => v === 2).map(([k]) => k), other = sy.filter(([, v]) => v === 1).map(([k]) => k);
  return `<details class="mt3 is-sheet"><summary class="sm"><b>General information sheet</b> — signed ${esc(i.signature)}, ${fmtDate(i.signedAt)}</summary><div class="is-grid mt3">
    ${row('Sex', i.sex)}${row('Height', i.height != null ? i.height + ' ' + i.heightUnit : '')}${row('Weight', i.weight != null ? i.weight + ' ' + i.weightUnit : '')}${row('Hair colour', i.hairColour)}${row('Sample type', i.specimen)}${row('Address', [i.address, i.postcode, i.country].filter(Boolean).join(', '))}${row('Home phone', i.homePhone)}${row('Referred by', i.referral)}
    ${row('Main health concerns', i.concerns)}${row('Past serious illness', i.pastIllness)}${row('Supplements', i.supplements)}${row('Medications / vaccines (5 yrs)', i.medsRaw)}
    ${row('Breakfast', i.breakfast)}${row('Lunch', i.lunch)}${row('Dinner', i.dinner)}${row('Snacks', i.snacks)}
    ${row('Tobacco', i.tobacco)}${row('Alcohol', i.alcohol)}${row('Sleep & rest', i.sleep)}${row('Exercise', i.exercise)}${row('Relaxes by', i.relax)}${row('Biggest stress', i.stress)}${row('Occupation', i.occupation)}${row('Holds stress in', i.stressBody)}${row('Spiritual beliefs', i.spiritual)}
    ${row('★ Most important symptoms', star.join(', '))}${row('Other symptoms', other.join(', '))}${row('Other comments', i.otherSymptoms)}</div></details>`;
}
const portalNav = () => { const path = location.hash.slice(1).split('?')[0], w = memberWhere(path);
  return `<nav class="member-bar" aria-label="My DELTA"><div class="container mb-tabs">${MEMBER_TABS.map(t => { const on = w && w.tab.id === t.id; return `<a href="#${t.pages[0][0]}" class="${on ? 'active' : ''}"${on ? ' aria-current="true"' : ''}><span class="mb-ico" aria-hidden="true">${t.ico}</span>${t.name}</a>`; }).join('')}</div>
    ${w ? `<div class="container mb-sub">${w.tab.pages.map(([to, l]) => `<a href="#${to}" class="${w.page === to ? 'active' : ''}"${w.page === to ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div>` : ''}</nav>`; };
/* The ☰ menu for signed-in people: the member tabs and their pages, Account, the website and Sign out — not the public website chapters. */
function memberMenu(u, path) {
  const w = memberWhere(path), unread = u.inbox.filter(n => !n.read).length;
  return MEMBER_TABS.map((t, i) => `<div class="nav-item ${w && w.tab.id === t.id ? 'on' : ''}" style="--i:${i}"><a href="#${t.pages[0][0]}" class="nav-top ${w && w.tab.id === t.id ? 'active' : ''}" aria-haspopup="true">${t.ico} ${t.name}<span class="caret" aria-hidden="true">▾</span></a>
    <div class="drop" role="group" aria-label="${esc(t.name)}">${t.pages.map(([to, l]) => `<a href="#${to}" class="${w && w.page === to ? 'active' : ''}">${esc(l)}</a>`).join('')}</div></div>`).join('')
    + `<a href="#/account" style="--i:4" class="${path === '/account' ? 'active' : ''}">⚙ Account${unread ? ` <span class="count">${unread}</span>` : ''}</a>`
    + (STATIC ? `<a href="../" style="--i:5">◁ DELTA website</a>` : '')
    + `<button class="linkbtn nav-out" style="--i:6" data-act="logout">Sign out</button>`;
}
/* Staff (admin / practitioner) menu: only the tools and dashboards they use, grouped. */
const STAFF_GROUPS = [
  ['◉', 'Dashboards', [['/admin', 'Dashboard'], ['/admin/assistant', 'AI Assistant'], ['/admin/audit', 'Audit log']]],
  ['✦', 'Reports', [['/admin/intelligence', 'Mineral Intelligence'], ['/admin/upload', 'Lab upload'], ['/admin/exceptions', 'Exceptions'], ['/admin/safety', 'Safety'], ['/admin/reports', 'Reports'], ['/admin/analyses', 'Client charts'], ['/admin/voice', 'Voice notes']]],
  ['♥', 'Clients', [['/admin/members', 'Members'], ['/admin/intelligence?view=customers', 'Test customers']]],
  ['▷', 'Website content', [['/admin/content', 'News, videos & podcasts'], ['/centre/feed', 'Community feed'], ['/admin/moderation', 'Moderation'], ['/admin/lessons', 'Pillar lessons'], ['/admin/partners', 'Partners']]],
  ['⚙', 'Settings', [['/admin/rules', 'Rules'], ['/admin/settings', 'Settings']]],
];
function staffMenu(u, path) {
  const c = adminCounts(), full = location.hash.slice(1);
  const ok = to => (to.includes('view=customers') ? S.demo && canArea('/admin/intelligence') : to === '/centre/feed' ? canArea('/admin/content') : canArea(to.split('?')[0]));
  const groups = STAFF_GROUPS.map(([ico, name, items]) => [ico, name, items.filter(([to]) => ok(to))]).filter(g => g[2].length);
  const isOn = to => (to.includes('?') ? full === to : path === to && !(to === '/admin/intelligence' && full.includes('view=customers')));
  return groups.map(([ico, name, items], i) => { const on = items.some(([to]) => isOn(to)), n = items.reduce((k, [to]) => k + (c[to] || 0), 0);
    return `<div class="nav-item ${on ? 'on' : ''}" style="--i:${i}"><a href="#${items[0][0]}" class="nav-top ${on ? 'active' : ''}" aria-haspopup="true">${ico} ${name}${n ? ` <span class="count">${n}</span>` : ''}<span class="caret" aria-hidden="true">▾</span></a>
    <div class="drop" role="group" aria-label="${esc(name)}">${items.map(([to, l]) => `<a href="#${to}" class="${isOn(to) ? 'active' : ''}">${esc(l)}${c[to] ? ` <span class="count">${c[to]}</span>` : ''}</a>`).join('')}</div></div>`; }).join('')
    + `<a href="#/account" style="--i:5" class="${path === '/account' ? 'active' : ''}">⚙ Account</a>`
    + (STATIC ? `<a href="../" style="--i:6">◁ DELTA website</a>` : '')
    + `<button class="linkbtn nav-out" style="--i:7" data-act="logout">Sign out</button>`;
}
function adminCounts() {
  const tests = members().flatMap(u => u.tests.map(t => ({ u, t })));
  return {
    '/admin/exceptions': tests.filter(x => x.t.status === 'validation_needed').length,
    '/admin/safety': tests.filter(x => x.t.status === 'safety_review').length,
    '/admin/reports': tests.filter(x => x.t.status === 'ready_to_publish').length,
    '/admin/voice': S.voiceNotes.filter(v => v.status === 'requested').length,
    '/admin/moderation': S.laughs.filter(l => l.status === 'pending').length + S.posts.filter(p => p.reported).length,
  };
}
function adminNav() {
  const c = adminCounts();
  return subnav([['/admin', 'Dashboard'], ['/admin/intelligence', 'Mineral Intelligence'], ['/admin/members', 'Members'], ['/admin/upload', 'Lab upload'], ['/admin/exceptions', 'Exceptions'], ['/admin/safety', 'Safety'], ['/admin/reports', 'Reports'], ['/admin/analyses', 'Client charts'], ['/admin/voice', 'Voice notes'], ['/admin/lessons', 'Lessons'], ['/admin/content', 'News & media'], ['/admin/moderation', 'Moderation'], ['/admin/partners', 'Partners'], ['/admin/rules', 'Rules'], ['/admin/settings', 'Settings'], ['/admin/audit', 'Audit log'], ['/admin/assistant', 'AI Assistant'], ['/portal', 'Member Portal']].filter(([to]) => to === '/portal' || canArea(to)), c);
}
const page = (inner, cls = 'wide') => `<main id="main" tabindex="-1" class="page"><div class="${cls}">${inner}</div></main>`;
const back = (to, l) => `<a href="#${to}" class="sm muted" style="text-decoration:none">← ${l}</a>`;
const lockNote = () => `<span class="xs muted">🔒 Members</span>`;

/* ───────────────────────── public pages ───────────────────────── */
const R = {};
/* R['/'] (the homepage) lives in home.js */

R['/how-it-works'] = () => page(`${back('/', 'Home')}
  <img src="brand/move.jpg" alt="A morning walk" class="rise mt6" style="height:14rem;width:100%;object-fit:cover;border-radius:1rem">
  <h1 class="mt4">How DELTA Works</h1>
  <ol class="steps">${['Purchase the DELTA Experience', 'Complete your intake and safety questions', 'Receive sample preparation instructions', 'Send your hair sample to our laboratory', 'Results are checked, processed and published to your portal', 'Read your Mineral Intelligence summary and proposed programme', 'Explore the six pillars, Awakening content and optional upgrades', 'Retest within six months to renew — early renewals keep every remaining day']
    .map((s, i) => `<li><span class="n">${i + 1}</span><span class="t">${s}</span></li>`).join('')}</ol>
  <div class="card hl mt6 sm"><b>Optional:</b> a practitioner voice note explaining your report or answering a few questions — bought only if you want it. It isn't needed for your standard package.</div>
  <a href="#/join" class="btn mt6">START YOUR DELTA ANALYSIS</a>`, 'narrow');

R['/analysis'] = () => page(`${back('/', 'Home')}<h1 class="mt4">Analysis</h1>
  <p class="lg muted mt4">Hair Tissue Mineral Analysis (HTMA) measures mineral levels in a small sample of hair, taken from close to the scalp.</p>
  <div class="grid md2 mt8"><div class="card"><h2 class="gold">What it measures</h2><p class="sm muted mt2">Nutrient minerals such as calcium, magnesium, sodium, potassium, zinc and copper, some key ratios between them, and selected toxic elements.</p></div>
  <div class="card"><h2 class="gold">Its limits</h2><p class="sm muted mt2">HTMA is not a standalone diagnostic tool. Results can be affected by hair treatments and sampling. We use it for education and as a starting point — not to diagnose or treat any condition.</p></div></div>
  <h2 class="mt8">Taking your sample</h2>
  <ol class="steps">${SAMPLE_STEPS.map((s, i) => `<li><span class="n">${i + 1}</span><span class="t">${s}</span></li>`).join('')}</ol>
  <a href="#/intelligence" class="btn ghost mt4">See an example report</a>`, 'mid');

R['/intelligence'] = () => {
  const ex = MINERALS.map(m => ({ ...m, value: DEMO_RESULT[m.name] }));
  return page(`${back('/', 'Home')}<h1 class="mt4">Intelligence</h1>
  <p class="lg muted mt4">Your results become a chart you can read and a plain-English summary — prepared automatically using DELTA's approved, version-controlled rules, and checked for safety before any personal supplement guidance is shown.</p>
  <div class="mt8">${rangeChart(ex, 'Example — where each mineral sits in its lab range')}</div>
  <div class="card mt6"><h2 class="gold">Example dashboard</h2><div class="grid md2 mt4">
    <div class="inner"><div class="label">Patterns</div><p class="sm muted mt1">${esc(rangeSummary(ex))}</p></div>
    <div class="inner"><div class="label">Next step</div><p class="sm muted mt1">Start with BOOST — Targeted Support & Detox, then BODY lessons on mineral-rich food.</p></div></div>
    <p class="xs muted mt4">Example data only. Reference bands shown are placeholders pending the chosen laboratory's intervals.</p></div>`, 'mid');
};

R['/pillars'] = () => page(`${back('/', 'Home')}
  <h1 class="rise mt6" style="font-size:2.25rem">The Six DELTA Pillars</h1>
  <p class="lg muted mt2">Included with every membership. Educational practices, not a treatment plan.</p>
  <div class="grid md2 mt10">${PILLARS.map((p, i) => `<a href="#/pillars/${p.id}" class="card flush rise d${i % 5 + 1}"><div class="photo" style="height:11rem;border-radius:0"><img src="${p.image}" alt="${esc(p.alt)}" loading="lazy"></div><div class="body"><div class="sm gold" style="font-weight:600">Pillar ${p.n}</div><h2 class="mt1" style="font-size:1.5rem;font-weight:300">${p.name[0] + p.name.slice(1).toLowerCase()}</h2><p class="muted mt2">${p.short}</p></div></a>`).join('')}</div>
  <div class="card hl mt8 center"><p>Plus <a href="#/awakening">Awakening</a> — a dedicated space for consciousness, presence and meaning that runs through all six pillars.</p></div>`);

function pillarPage(id) {
  const p = PILLARS.find(x => x.id === id); if (!p) return notFound();
  const u = me(), access = hasAccess(u) && u;
  const featured = S.lessons.find(l => l.id === id);
  const vids = S.videos.filter(v => v.pillar === id && !v.archived && v.status !== 'review');
  const eps = S.episodes.filter(e => e.topics.some(t => t.toLowerCase() === id) && !e.archived);
  const partners = S.partners.filter(pt => pt.active && ((id === 'body' && pt.cat.startsWith('Supplements')) || (id === 'ground' && pt.cat.startsWith('Grounding')) || (['move', 'rest'].includes(id) && pt.cat.startsWith('Movement')) || (id === 'environment' && pt.cat.startsWith('Grounding'))));
  return page(`${back('/pillars', 'Six Pillars')}
  <div class="photo mt6" style="height:15rem"><img src="${p.image}" alt="${esc(p.alt)}"></div>
  <div class="sm gold mt6" style="font-weight:600">Pillar ${p.n}</div><h1>${p.name} <span class="muted" style="font-size:1.2rem">— ${p.tag}</span></h1>
  <p class="lg muted mt4">${esc(p.summary)}</p>${p.note ? `<p class="sm mt2 gold">${esc(p.note)}</p>` : ''}
  ${featured ? `<div class="card hl mt6"><div class="label">Featured lesson</div><h2 class="mt1">${esc(featured.title)}</h2><p class="sm muted mt2">${esc(featured.body)}</p></div>` : ''}
  <h2 class="mt8">Lessons</h2>
  <div class="stack mt4">${p.lessons.map((l, i) => {
    const done = access && u.lessonsDone.includes(`${id}:${i}`);
    return `<div class="card p4 flex between"><div><div class="xs muted">Lesson ${i + 1} · video · audio guide · notes</div><div>${esc(l)}</div></div>${access ? (done ? '<span class="xs gold">Marked done</span>' : `<button class="btn ghost xs" data-act="lesson-done" data-key="${id}:${i}">Mark done</button>`) : lockNote()}</div>`;
  }).join('')}</div>
  ${id === 'release' ? `<div class="card hl mt6 flex between"><div><h2>LAUGHOLOGY</h2><p class="sm muted mt1">Humour as a way in to RELEASE — jokes, funny videos and stories from members.</p></div><a href="#/laughology" class="btn">Open LAUGHOLOGY</a></div>` : ''}
  ${vids.length ? `<div class="flex between mt8"><h2>Meet Mineral Man videos</h2><a class="sm" href="#/mineral-man?cat=${encodeURIComponent(vids[0].cat)}">See all</a></div><div class="grid md3 mt4">${vids.slice(0, 6).map(videoCard).join('')}</div>` : ''}
  ${eps.length ? `<h2 class="mt8">Related podcast episodes</h2><div class="grid md2 mt4">${eps.map(episodeCard).join('')}</div>` : ''}
  ${(() => { const bk = (S.centre?.books || []).filter(b => b.practice === id || PRACTICES.some(x => x.id === b.practice && x.pillar === id)); return bk.length ? `<h2 class="mt8">Books for this pillar</h2><div class="shelf mt4">${bk.map((b, i) => `<a class="book" href="${bookLink(b)}" target="_blank" rel="noopener" style="--i:${i}"><span class="spine"><b>${esc(b.title)}</b><i>${esc(b.author)}</i></span><span class="b-why">${esc(b.why)}<span class="xs gold">Find this book ↗</span></span></a>`).join('')}</div>` : ''; })()}
  ${partners.length ? `<h2 class="mt8">From the Partner Collective</h2><p class="xs muted mt1">Commercial partners are shown separately from DELTA's teaching and from your personal recommendations.</p><div class="grid md3 mt4">${partners.map(partnerCard).join('')}</div>` : ''}
  <p class="xs muted mt8">Educational material only. It does not treat trauma or any medical condition. Choose the variation that suits you and stop if anything feels wrong.</p>
  ${access ? '' : '<a href="#/join" class="btn mt4">Join to unlock every lesson</a>'}`, 'mid');
}

R['/awakening'] = () => {
  const u = me(), access = hasAccess(u) && u;
  const conv = S.episodes.filter(e => e.topics.includes('Awakening') && !e.archived);
  return `${u ? portalNav() : ''}` + page(`<div class="center"><div class="kicker">Awakening</div><h1 class="mt3">Explore consciousness, presence and meaning</h1>
  <p class="lg muted mt4">Awakening runs through every part of DELTA — it isn't a seventh pillar. It reflects the founder's own journey and invites you to explore at your own pace. It is inclusive and non-denominational, and it doesn't ask you to adopt any belief.</p></div>
  <div class="grid md2 mt10" style="align-items:center"><div class="photo" style="height:16rem"><img src="brand/space.jpg" alt="Light through an open window" loading="lazy"></div>
    <div><h2 style="font-size:1.5rem;font-weight:300">The Founder's Awakening Story</h2><p class="muted mt4" style="white-space:pre-wrap">${esc(S.founderStory)}</p><div class="video mt4" style="max-width:22rem">▶</div><p class="xs muted mt1">Filmed version — placeholder</p></div></div>
  <div class="grid md3 mt10">
    <div class="card"><h2 class="gold">Consciousness & Awareness</h2><p class="sm muted mt2">Short lessons, open questions and differing perspectives.</p>${access ? '<ul class="sm mt3"><li>What is awareness?</li><li>Noticing the observer</li><li>Many traditions, one question</li></ul>' : `<p class="mt3">${lockNote()}</p>`}</div>
    <div class="card"><h2 class="gold">Guided Experiences</h2><p class="sm muted mt2">Reflection, meditation, visualisation, stillness and journalling.</p>${access ? '<ul class="sm mt3"><li>10-minute stillness</li><li>Golden-light visualisation</li><li>Evening reflection journal</li></ul>' : `<p class="mt3">${lockNote()}</p>`}</div>
    <div class="card"><h2 class="gold">Awakening Conversations</h2><p class="sm muted mt2">Podcast episodes, interviews and Meet Mineral Man videos.</p><ul class="sm mt3">${conv.map(e => `<li><a href="#/podcast">${esc(e.title)}</a></li>`).join('')}</ul></div>
  </div>
  ${(() => { const av = S.videos.filter(v => v.awakening && !v.archived && v.status !== 'review'); return av.length ? `<div class="flex between mt10"><h2>Awakening on Meet Mineral Man</h2><a class="sm" href="#/mineral-man?cat=${encodeURIComponent('Awakening & consciousness')}">All ${av.length} videos</a></div><div class="grid md3 mt4">${av.slice(0, 6).map(videoCard).join('')}</div>` : ''; })()}
  <div class="card hl mt6 flex between"><div><h2>Awakening discussion group</h2><p class="sm muted mt1">A moderated, respectful space. Please don't make health claims or share sensitive personal details.</p></div>${access ? '<a class="btn" href="#/community/awakening">Join the discussion</a>' : lockNote()}</div>`);
};

function episodeCard(e) {
  const u = me(), locked = e.access === 'members' && !hasAccess(u);
  return `<article class="card p5"><div class="flex between"><span class="xs muted">Episode ${e.n} · ${fmtDate(new Date(e.date).getTime())} · ${e.mins} min</span>${e.access === 'members' ? '<span class="badge b-gold">Members</span>' : ''}</div>
    <h3 class="mt2">${esc(e.title)}</h3><p class="sm muted mt2">${esc(e.desc)}</p>
    <p class="xs muted mt2">Host: ${esc(e.host)}${e.guest ? ' · Guest: ' + esc(e.guest) : ''} · ${e.topics.map(esc).join(', ')}</p>
    ${locked ? `<p class="mt3">${lockNote()} <a href="#/join" class="xs">Join to listen</a></p>` : `<div class="player"><button data-act="play" aria-label="Play ${esc(e.title)}">▶</button><div class="track"><div></div></div><span class="xs muted">${e.mins}:00</span></div><details class="mt2" style="padding:.4rem .7rem"><summary class="xs">Transcript</summary><p class="xs">Transcript placeholder — supplied by the podcast host's RSS/transcript feed.</p></details>`}</article>`;
}
R['/podcast'] = (q = {}) => {
  const topics = uniq(S.episodes.flatMap(e => e.topics));
  const t = q.topic || '', s = (q.q || '').toLowerCase();
  const list = S.episodes.filter(e => !e.archived && (!t || e.topics.includes(t)) && (!s || (e.title + e.desc + e.guest).toLowerCase().includes(s)));
  const feat = S.episodes.find(e => e.featured && !e.archived) || S.episodes[0];
  return `${me() ? portalNav() : ''}` + page(`<div class="kicker">The DELTA Podcast</div><h1 class="mt3">Conversations from analysis to awakening</h1>
  <p class="lg muted mt4">Mineral education, the six pillars, founder reflections, spiritual awakening, consciousness, humour and real experiences.</p>
  <p class="sm mt4">Listen on: <a href="#/podcast">Apple Podcasts</a> · <a href="#/podcast">Spotify</a> · <a href="#/podcast">RSS</a> <span class="xs muted">(links set in admin)</span></p>
  <div class="card hl mt6"><div class="label">Featured</div>${episodeCard(feat).replace('class="card p5"', 'style="margin-top:.5rem"')}</div>
  <form class="flex mt8" data-form="podcast-search" role="search"><input type="search" name="q" value="${esc(q.q || '')}" placeholder="Search episodes" aria-label="Search episodes" style="max-width:20rem;margin:0"><button class="btn ghost xs">Search</button></form>
  <div class="chips mt4"><button class="chip ${!t ? 'on' : ''}" data-act="nav" data-to="/podcast">All</button>${topics.map(x => `<button class="chip ${t === x ? 'on' : ''}" data-act="nav" data-to="/podcast?topic=${encodeURIComponent(x)}">${esc(x)}</button>`).join('')}</div>
  <div class="grid md2 mt6">${list.map(episodeCard).join('') || '<p class="muted">No episodes match.</p>'}</div>`);
};

/* Mineral Man videos come from the YouTube channel. The player loads only when tapped
   (privacy-enhanced youtube-nocookie embed), so pages stay fast and nothing is sent to YouTube until then. */
const CHANNEL_URL = 'https://www.youtube.com/@mineralman';
function videoCard(v) {
  const locked = v.access === 'members' && !hasAccess(me());
  if (!EMBEDS && v.youtubeId) return `<article class="card flush vcard"><a class="vthumb vstatic" href="https://www.youtube.com/watch?v=${esc(v.youtubeId)}" target="_blank" rel="noopener" aria-label="Watch on YouTube: ${esc(v.title)}">
      <span class="vinitial" aria-hidden="true">${esc((v.cat || 'M')[0])}</span><span class="vplay" aria-hidden="true">▶</span>${v.length ? `<span class="vlen">${esc(v.length)}</span>` : ''}</a>
    <div class="body" style="padding:.9rem 1rem"><div class="xs muted">${esc(v.cat)}${v.year ? ' · ' + esc(v.year) : ''}</div><h3 class="mt1 sm vtitle">${esc(v.title)}</h3><span class="xs muted">Opens on YouTube ↗</span></div></article>`;
  if (!v.youtubeId) return `<article class="card p4"><div class="video" aria-hidden="true">${locked ? '🔒' : '▶'}</div><h3 class="mt2 sm">${esc(v.title)}</h3></article>`;
  return `<article class="card flush vcard"><button class="vthumb" data-act="yt" data-id="${esc(v.youtubeId)}" aria-label="Play: ${esc(v.title)}">
      <img src="https://i.ytimg.com/vi/${esc(v.youtubeId)}/mqdefault.jpg" alt="" loading="lazy" width="320" height="180"><span class="vplay" aria-hidden="true">▶</span>${v.length ? `<span class="vlen">${esc(v.length)}</span>` : ''}</button>
    <div class="body" style="padding:.9rem 1rem"><div class="xs muted">${esc(v.cat)}${v.year ? ' · ' + esc(v.year) : ''}</div><h3 class="mt1 sm vtitle">${esc(v.title)}</h3>
    <a class="xs" href="https://www.youtube.com/watch?v=${esc(v.youtubeId)}" target="_blank" rel="noopener">Watch on YouTube ↗</a></div></article>`;
}
R['/mineral-man'] = (q = {}) => {
  const all = S.videos.filter(v => !v.archived && v.status !== 'review');
  const cats = uniq(all.map(v => v.cat)), c = q.cat || '', term = (q.q || '').toLowerCase(), oldest = q.sort === 'oldest', shown = +q.n || 24;
  let list = all.filter(v => (!c || v.cat === c) && (!term || v.title.toLowerCase().includes(term)));
  list = list.slice().sort((a, b) => oldest ? (a.order || 0) - (b.order || 0) : (b.order || 0) - (a.order || 0));
  const latest = all[0];
  const link = (o) => '/mineral-man?' + new URLSearchParams(Object.entries({ cat: c, q: q.q || '', sort: q.sort || '', ...o }).filter(([, v]) => v)).toString();
  return `${me() ? portalNav() : ''}` + page(`<div class="flex between"><div><div class="kicker">Meet Mineral Man</div><h1 class="mt3">The video library</h1></div><a class="btn ghost" href="${CHANNEL_URL}?sub_confirmation=1" target="_blank" rel="noopener">Subscribe on YouTube ↗</a></div>
  <p class="lg muted mt4">${all.length} founder-led videos on minerals, the six pillars, grounding, emotions and awakening — straight from the Mineral Man channel. Educational only; not medical advice.</p>
  ${latest && !c && !term ? `<div class="card hl mt8"><div class="label">Latest video</div><div class="grid md2 mt3" style="align-items:center">${videoCard(latest).replace('class="card flush vcard"', 'class="vcard"')}<p class="muted">New videos appear here as they are added to the channel and approved.</p></div></div>` : ''}
  <form class="flex mt8" data-form="video-search" role="search"><input type="search" name="q" value="${esc(q.q || '')}" placeholder="Search videos" aria-label="Search videos" style="max-width:20rem;margin:0"><button class="btn ghost xs">Search</button>
    <select class="mini" data-act="video-sort" aria-label="Order"><option value="">Newest first</option><option value="oldest" ${oldest ? 'selected' : ''}>Oldest first</option></select></form>
  <div class="chips mt4"><button class="chip ${!c ? 'on' : ''}" data-act="nav" data-to="${link({ cat: '' })}">All (${all.length})</button>${cats.map(x => `<button class="chip ${c === x ? 'on' : ''}" data-act="nav" data-to="${link({ cat: x })}">${esc(x)} (${all.filter(v => v.cat === x).length})</button>`).join('')}</div>
  <div class="grid md3 mt6">${list.slice(0, shown).map(videoCard).join('') || '<p class="muted">No videos match.</p>'}</div>
  ${list.length > shown ? `<p class="center mt6"><button class="btn ghost" data-act="nav" data-to="${link({ n: shown + 24 })}">Show more (${list.length - shown} more)</button></p>` : ''}`);
};

function partnerCard(p) {
  return `<article class="card p5"><div class="flex between"><span class="xs muted">${esc(p.cat)}</span><span>${p.paid ? '<span class="badge b-warn">Paid placement</span> ' : ''}${p.affiliate ? '<span class="badge b-mute">Affiliate</span>' : ''}</span></div>
  <h3 class="mt2 gold">${esc(p.name)}</h3><p class="sm muted mt2">${esc(p.desc)}</p>
  ${p.code ? `<p class="sm mt2">Code: <b class="gold">${esc(p.code)}</b></p>` : ''}
  <button class="btn ghost xs mt3" data-act="partner-click" data-id="${p.id}">Visit ${esc(p.name)} ↗</button></article>`;
}
R['/partners'] = (q = {}) => {
  const cats = uniq(PARTNERS.map(p => p.cat)), c = q.cat || '';
  const list = S.partners.filter(p => p.active && (!c || p.cat === c));
  return `${me() ? portalNav() : ''}` + page(`<div class="kicker">The Partner Collective</div><h1 class="mt3">Curated brands and resources</h1>
  <p class="lg muted mt4">Third-party companies we think are worth knowing about. Partners handle their own stock, delivery and returns.</p>
  <div class="card hl mt6 sm"><b>Disclosure:</b> some listings are paid placements and some links are affiliate links that may earn DELTA a commission. These never affect your personal Mineral Intelligence recommendations, which are kept entirely separate. No partner product is claimed to treat any disease.</div>
  <div class="chips mt8"><button class="chip ${!c ? 'on' : ''}" data-act="nav" data-to="/partners">All</button>${cats.map(x => `<button class="chip ${c === x ? 'on' : ''}" data-act="nav" data-to="/partners?cat=${encodeURIComponent(x)}">${esc(x)}</button>`).join('')}</div>
  <div class="grid md3 mt6">${list.map(partnerCard).join('')}</div>`);
};

R['/faq'] = () => page(`<h1>FAQs</h1><p class="muted mt2">Practical help. Still stuck? <a href="#/about">Contact us</a>.</p><div class="mt8">${FAQS.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>`, 'mid');
R['/about'] = () => page(`<h1>About DELTA</h1><p class="lg muted mt4">DELTA — Analysis · Intelligence · Method — is a primarily self-service wellbeing education experience built around a hair mineral test and six practical pillars.</p>
  <div class="card mt8"><h2 class="gold">The founder</h2><p class="muted mt2">Founder credentials and biography — placeholder for founder-edited copy.</p><p class="muted mt2" style="white-space:pre-wrap">${esc(S.founderStory)}</p></div>
  <form class="card mt6 stack" data-form="contact"><h2 class="gold">Contact</h2><label class="f"><span>Name</span><input type="text" name="name" required></label><label class="f"><span>Email</span><input type="email" name="email" required></label><label class="f"><span>Message</span><textarea name="msg" rows="4" required></textarea></label><p class="xs muted">Please don't send medical details here. For urgent health concerns contact your GP or NHS 111.</p><button class="btn">Send message</button></form>`, 'mid');
R['/legal'] = () => page(`<h1>Privacy, terms & disclaimers</h1><p class="muted mt2">Draft placeholders — final legal wording is an open decision (brief §19) and needs professional legal advice.</p>
  ${[['Health & claims disclaimer', 'DELTA is educational. Hair Tissue Mineral Analysis is not a standalone diagnostic tool. We do not diagnose, treat, cure or prevent any disease, and nothing on this site replaces advice from a qualified clinician. Content about emotional release, trauma, awakening and grounding is non-coercive and makes no cure or safety claims.'],
    ['Privacy notice (UK GDPR & DPA 2018)', 'Health information is special-category data. We will set out our lawful bases, explicit consent where applicable, processors, international transfers, retention periods and your rights to access, export and delete your data. Identifiable health records are never used to train third-party AI systems.'],
    ['Cookie choices', 'Only essential cookies are used without consent. Analytics and marketing cookies are optional and off by default.'],
    ['Terms of service', 'One purchase includes a qualifying test and six months of access. A qualifying repeat test extends access by six months from the later of your current expiry or your purchase date. Refund policy to be agreed.'],
    ['Affiliate & sponsorship disclosure', 'Partner Collective listings may include paid placements and affiliate links. They are clearly labelled and kept separate from personalised recommendations.'],
    ['Accessibility statement', 'We aim for WCAG 2.2 AA: captions, keyboard navigation, readable contrast and mobile-friendly playback. Tell us about any barrier you meet.']]
    .map(([h, b]) => `<div class="card mt6"><h2 class="gold">${h}</h2><p class="sm muted mt2">${b}</p></div>`).join('')}`, 'mid');

/* ───────────────────────── join / login / intake ───────────────────────── */
R['/join'] = () => {
  const u = me();
  const renew = u && u.purchases.some(p => p.type !== 'voice');
  const st = u && memberStatus(u);
  const newExp = u ? addMonths(Math.max(u.expiresAt || 0, now()), S.settings.accessMonths) : addMonths(now(), S.settings.accessMonths);
  return page(`<div class="center"><h1>${renew ? 'Retest & renew' : 'Join the DELTA Experience'}</h1>
  <p class="muted mt4">One purchase includes your qualifying mineral test and six months of full platform access. After payment you will receive clear instructions to prepare and send your hair sample to our laboratory.</p></div>
  <form class="card mt8 stack" data-form="join"><p class="form-error" role="alert" tabindex="-1" hidden></p>
    <div class="flex between"><span>${renew ? 'Repeat qualifying test' : 'The DELTA Experience'}</span><b style="font-size:1.5rem;font-weight:300">${money(S.settings.price)}</b></div>
    ${u ? `<p class="sm muted">${renew ? `Current access ${st === 'expired' ? 'ended' : 'ends'} ${fmtDate(u.expiresAt)}. ` : ''}Access after this purchase: <b class="gold">until ${fmtDate(newExp)}</b>${renew && st !== 'expired' ? ' — six months added on to your current end date, so you lose no time.' : '.'}</p>`
      : `${socialButtons('/join')}<div class="or">or register with your email</div><label class="f"><span>Full name</span><input type="text" name="name" required autocomplete="name"></label><label class="f"><span>Email</span><input type="email" name="email" required autocomplete="email"></label>${profileFields()}`}
    <label class="chk"><input type="checkbox" name="voice"> Add a practitioner voice note (+${money(S.settings.voicePrice)}) — optional, not required for your package.</label>
    <label class="chk"><input type="checkbox" name="terms" required> I accept the <a href="#/legal">terms</a> and understand DELTA is educational and does not diagnose or treat.</label>
    <label class="chk"><input type="checkbox" name="marketing"> Send me occasional DELTA news (optional).</label>
    <button class="btn block">Complete purchase & continue</button>
    <div class="center">${payBadges()}<p class="xs muted mt2">Pay securely with Apple Pay, Google Pay, credit or debit card, or PayPal.</p></div>
    <p class="xs muted center">${S.payments === 'stripe' ? 'You\'ll pay securely on Stripe. DELTA never sees your card details.' : 'TEST MODE — no real payment is taken.'}</p>
    ${u ? '' : '<p class="xs muted center">Already a member? <a href="#/login">Sign in</a> first to renew.</p>'}
  </form><p class="center mt6"><a href="#/" class="sm muted">Back</a></p>`, 'narrow');
};
R['/login'] = (q = {}) => {
  const u = me();
  return `<main id="main" class="page" style="display:grid;place-items:center"><div class="card" style="width:100%;max-width:30rem;padding:2rem">
    <div class="center">${logo('').replace('class="logo ', 'style="width:5rem;height:5rem;margin:0 auto 1rem" class="logo ')}<h1 style="font-size:1.5rem;font-weight:600">Sign in to DELTA</h1><p class="sm muted mt2">Access your Mineral Intelligence and the six pillars.</p></div>
    ${q.expired ? '<p class="sm b-warn mt4 center">That sign-in link has expired or was already used. Request a new one below.</p>' : ''}
    ${q.error ? `<p class="sm b-warn mt4 center">${{ notconfigured: 'That sign-in option isn\'t connected yet — please use email for now.', cancelled: 'Sign-in was cancelled.', expired: 'That sign-in attempt expired — please try again.', failed: 'We couldn\'t verify that sign-in. Please try again or use email.', link: 'There is already a DELTA account with that email. Please sign in with an email link first — for your security we don\'t merge work or school Microsoft accounts automatically.' }[q.error] || 'Sign-in failed.'}</p>` : ''}
    ${u ? `<p class="sm mt6 center">Signed in as <b>${esc(u.name)}</b>. <a href="#${isStaff(u) ? '/admin' : '/centre/feed'}">Continue</a> · <button class="linkbtn" data-act="logout">Sign out</button></p>` : ''}
    ${loginSent ? `<div class="card hl mt6 sm"><b>Check your email.</b> If <b>${esc(loginSent)}</b> has a DELTA account, a sign-in link is on its way. It works once and expires in 20 minutes.${S.demo ? (STATIC ? ' <a href="#/dev/mailbox">Open the dev mailbox</a>.' : ' <a href="/dev/mailbox" target="_blank" rel="noopener">Open the dev mailbox</a>.') : ''}</div>`
      : `<form class="stack mt6" data-form="login-email"><label class="f"><span>Email address</span><input type="email" name="email" required autocomplete="email"></label><button class="btn block">${S.demo ? 'Sign in' : 'Email me a sign-in link'}</button><p class="xs muted center">${S.demo ? 'Until DELTA goes live, your email is all you need — no password, no link.' : 'No password needed.'} New here? <a href="#/register">Create an account</a>.</p></form>`}
    ${u ? '' : `<div class="or">or continue with</div><div>${socialButtons()}</div>`}
    ${S.demo && S.personas.length ? `<hr class="sep"><p class="xs muted">Demo mode: sign in instantly as a persona to see each stage of the journey.</p>
    <div class="stack mt3">${S.personas.filter(p => p.role === 'member').map(p => `<button class="inner flex between" style="width:100%;background:none;color:var(--fg);cursor:pointer;font:inherit;text-align:left" data-act="login" data-id="${p.id}"><span>${esc(p.name)}</span><span class="xs muted">${esc(p.desc.replace('_', ' '))}</span></button>`).join('')}</div>` : ''}</div></main>`;
};
R['/register'] = () => {
  if (me()) return page(`<div class="card center"><p>You're already signed in as <b>${esc(me().name)}</b>.</p><a href="#/join" class="btn mt4">START YOUR DELTA ANALYSIS</a></div>`, 'narrow');
  return `<main id="main" class="page" style="display:grid;place-items:center"><div class="card" style="width:100%;max-width:32rem;padding:2rem">
    <div class="center">${logo('').replace('class="logo ', 'style="width:4.5rem;height:4.5rem;margin:0 auto 1rem" class="logo ')}<h1 style="font-size:1.5rem;font-weight:600">Create your DELTA account</h1><p class="sm muted mt2">The quickest way: use an account you already have.</p></div>
    <div class="mt6">${socialButtons('/join')}</div>${socialButtons('/join') ? '<p class="xs muted center mt2">One tap — no forms to fill in now. We\'ll only ask for your phone, nationality and date of birth later, before your test.</p><div class="or">or fill in your details</div>' : ''}
    <form class="stack" data-form="register"><p class="form-error" role="alert" tabindex="-1" hidden></p>
      <label class="f"><span>Full name</span><input type="text" name="name" required autocomplete="name" maxlength="80"></label>
      <label class="f"><span>Email</span><input type="email" name="email" required autocomplete="email"></label>
      ${profileFields()}
      <label class="chk"><input type="checkbox" name="terms" required> I accept the <a href="#/legal">terms and privacy notice</a>.</label>
      <label class="chk"><input type="checkbox" name="marketing"> Send me occasional DELTA news (optional).</label>
      <button class="btn block">Create account</button>
      <p class="xs muted center">Already have an account? <a href="#/login">Sign in</a></p>
    </form></div></main>`;
};
R['/dev/mailbox'] = () => STATIC ? page(`<h1>Dev mailbox</h1><p class="sm muted mt2">Demo only — the emails and texts DELTA would send. Sign-in links open right here.</p>
  <div class="stack mt6">${DELTA_STATIC.mailbox().map(m => `<article class="card p4"><b>${esc(m.subject)}</b><div class="xs muted">${fmtDT(m.at)} · ${esc(m.channel)} · to ${esc(m.to_email || m.to_name)}</div>
  <pre class="mono mt2" style="white-space:pre-wrap">${esc(m.body).replace(/\/auth\/verify\?token=([\w-]+)/g, '<a href="#/auth/verify?token=$1">Open sign-in link</a>')}</pre></article>`).join('') || '<p class="muted">No messages yet.</p>'}</div>`, 'mid') : notFound();
R['/auth/verify'] = (q = {}) => { if (STATIC) setTimeout(async () => { const to = DELTA_STATIC.verify(q.token); await load(); go(to); }); return page('<div class="card center"><p class="muted">Signing you in…</p></div>', 'narrow'); };
const PAY_ICONS = {
  applepay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.7c0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.8-1-2.8-4.1zM14 5.3c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z"/></svg>',
  googlepay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.3-.2-1.9H12v3.6h5.4c-.2 1.2-.9 2.3-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.2z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6C4.7 19.8 8.1 22 12 22z"/><path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1C2.4 8.8 2 10.4 2 12s.4 3.2 1.1 4.6L6.4 14z"/><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9C17 2.9 14.7 2 12 2 8.1 2 4.7 4.2 3.1 7.4L6.4 10C7.2 7.7 9.4 5.9 12 5.9z"/></svg>',
  card: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2 10h20" stroke="currentColor" stroke-width="2.4"/><path d="M6 15h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  paypal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#003087" d="M8.3 21.5H4.7c-.3 0-.5-.3-.4-.6L7.1 3c0-.3.3-.5.6-.5h6.6c2.9 0 4.9 1.5 4.4 4.6-.6 3.8-3.1 5.4-6.4 5.4H10c-.3 0-.6.2-.6.5l-1.1 8.5z"/><path fill="#009CDE" d="M19.6 7.7c-.6 3.6-3 5.6-6.6 5.6h-1.6c-.3 0-.5.2-.6.5l-1 6.9c0 .2.1.4.4.4h3c.3 0 .5-.2.5-.4l.5-3.3c0-.3.3-.5.6-.5h.9c3 0 5.2-1.3 5.8-4.7.3-1.6.1-3-.9-3.9z"/></svg>',
};
const PAY_METHODS = [['applepay', 'Apple Pay'], ['googlepay', 'Google Pay'], ['card', 'Credit or debit card'], ['paypal', 'PayPal']];
const payBadges = () => `<div class="pay-badges" aria-label="Accepted payment methods">${PAY_METHODS.map(([k, l]) => `<span class="pb pb-${k}" title="${l}">${PAY_ICONS[k]}<span>${k === 'card' ? 'Card' : l}</span></span>`).join('')}</div>`;
let payMethod = 'applepay';
function payPage(orderId) {
  const u = me(); if (!u) return needLogin();
  const order = (u.orders || []).find(o => o.id === orderId), amount = order ? money(order.amount) : money(S.settings.price);
  const label = PAY_METHODS.find(([k]) => k === payMethod)[1];
  return page(`<div class="card paycard" style="padding:2rem"><div class="flex between"><h1 style="font-size:1.6rem">Checkout</h1><span class="badge b-warn">Test mode</span></div>
    <div class="flex between mt4 pay-total"><span>${esc(order?.desc || 'The DELTA Experience')}</span><b>${amount}</b></div>
    <p class="kicker mt6">Choose how to pay</p>
    <div class="pay-methods mt3" role="radiogroup" aria-label="Payment method">${PAY_METHODS.map(([k, l]) => `<button type="button" role="radio" aria-checked="${payMethod === k}" class="pay-m pm-${k} ${payMethod === k ? 'on' : ''}" data-act="pay-method" data-m="${k}">${PAY_ICONS[k]}<span>${l}</span></button>`).join('')}</div>
    ${payMethod === 'card' ? `<div class="pay-cardform mt4"><label class="f"><span>Card number</span><input value="4242 4242 4242 4242" readonly aria-readonly="true"></label><div class="grid md2"><label class="f"><span>Expiry</span><input value="12 / 30" readonly></label><label class="f"><span>CVC</span><input value="123" readonly></label></div><p class="xs muted">Test card shown — no real card details are entered or stored here.</p></div>` : ''}
    <button class="btn block lg mt6 pay-go pg-${payMethod}" data-act="pay-test" data-id="${esc(orderId)}" data-m="${payMethod}">${payMethod === 'card' ? 'Pay ' + amount : PAY_ICONS[payMethod] + ' Pay with ' + label.replace('Credit or debit card', 'card')}</button>
    <p class="xs muted mt4">Test mode: no money is taken. When Stripe is connected, this becomes Stripe's secure checkout with Apple Pay, Google Pay, cards and PayPal — payment details never touch DELTA.</p>
    <p class="mt3 center"><a href="#/join" class="sm muted">Cancel</a></p></div>`, 'narrow');
}
R['/paid'] = () => page(`<div class="card center"><h1>Confirming your payment…</h1><p class="muted mt4">This takes a moment. You'll be taken to your portal automatically.</p></div>`, 'narrow');
R['/intake'] = () => {
  const u = me(); if (!u) return needLogin();
  const i = u.intake || { pregnant: 'no', medications: '', conditions: '', under18: 'no' };
  return page(`${back('/portal', 'Portal')}<h1 class="mt4">Before your sample</h1>
  <p class="sm muted mt3">These questions are a safety screen, not a diagnosis. If you are pregnant, taking medicines, or note a condition, a guide reviews your file before any personal programme is released. General lessons stay available.</p>
  <form class="mt8 stack" data-form="intake"><p class="form-error" role="alert" tabindex="-1" hidden></p>
    <label class="f"><span>Pregnant, or trying to be</span><select name="pregnant">${[['no', 'No'], ['yes', 'Yes'], ['unspecified', 'Prefer not to say']].map(([v, l]) => `<option value="${v}" ${i.pregnant === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${Domain.profileComplete(u) ? `<p class="sm muted">Age: <b>${ageOf(u)}</b> (from your date of birth — <a href="#/account">change</a>)</p>` : `<fieldset class="stack" style="border:1px solid var(--border);border-radius:.75rem;padding:1rem"><legend class="sm gold">Your details</legend>${profileFields(u)}</fieldset>`}
    <label class="f"><span>Medicines and supplements you already take</span><textarea name="medications" rows="3" placeholder="Leave blank if none">${esc(i.medications)}</textarea></label>
    <label class="f"><span>Anything a guide should know before commenting on your results</span><textarea name="conditions" rows="3">${esc(i.conditions)}</textarea></label>
    <label class="chk"><input type="checkbox" name="edu" required> I understand DELTA is educational. It does not diagnose, prescribe, or replace a clinician.</label>
    <label class="chk"><input type="checkbox" name="consent" required> I give explicit consent for DELTA to process my health information to prepare my report, as set out in the <a href="#/legal">privacy notice</a>.</label>
    <button class="btn block">Save and continue</button></form>`, 'narrow');
};

/* ───────────────────────── member portal ───────────────────────── */
function needLogin() { return page(`<div class="card center"><p class="muted">Please sign in to continue.</p><a href="#/login" class="btn mt4">Sign in</a></div>`, 'narrow'); }
function expiredBanner(u) {
  return `<div class="card hl"><h2>Your access is paused</h2><p class="sm muted mt2">Your six months ended on ${fmtDate(u.expiresAt)}. Member learning, groups and LAUGHOLOGY are paused, but your account and every report are kept under our retention policy. You can still read and export your records.</p><div class="flex mt4"><a href="#/join" class="btn">Renew the DELTA Experience</a><a href="#/report" class="btn ghost">View my reports</a><button class="btn ghost" data-act="export">Export my data</button></div></div>`;
}
const gated = (u, html) => hasAccess(u) ? html : `${expiredBanner(u)}`;
const sect = (title, body) => body ? `<div class="inner"><div class="label">${title}</div><p class="sm muted mt1">${esc(body)}</p></div>` : '';

R['/portal'] = () => {
  const u = me(); if (!u) return needLogin();
  if (isStaff(u) && !u.purchases.length) return portalNav() + page(`<h1>Member Portal</h1><div class="card mt8"><p class="muted">You're signed in as <b>${esc(u.name)}</b> (${u.role}). Staff accounts don't have a membership. <a href="#/login">Switch to a member persona</a> to see the client view, or open the <a href="#/admin">admin area</a>.</p></div>`);
  const st = memberStatus(u), t = latestTest(u), pub = publishedTests(u), rep = pub[pub.length - 1];
  if (!u.purchases.length) return portalNav() + page(`<h1>Your DELTA Experience</h1><div class="card mt8 center" style="padding:2rem"><p class="muted">You have not joined yet.</p><a href="#/join" class="btn mt4">Join now</a></div>`);
  const stage = stageOf(u, t);
  const lessonsAll = PILLARS.flatMap(p => p.lessons.map((_, i) => `${p.id}:${i}`));
  const next = lessonsAll.find(k => !u.lessonsDone.includes(k));
  const nextP = next && PILLARS.find(p => p.id === next.split(':')[0]);
  const dp = u.practice[todayKey()] || [];
  const unread = u.inbox.filter(n => !n.read).length;
  const held = rep && u.intake?.review_status === 'needs_review';
  return portalNav() + page(`<div class="flex between"><h1>Your DELTA Experience</h1>${badge(st)}</div>
  ${st === 'expired' ? `<div class="mt6">${expiredBanner(u)}</div>` : ''}
  ${st === 'renewal_due' ? `<div class="card hl mt6 flex between"><p class="sm">Your access ends <b>${fmtDate(u.expiresAt)}</b>. Order a repeat test now and six months are added on to your end date.</p><a href="#/join" class="btn xs">Retest & renew</a></div>` : ''}
  <div class="grid lg3 mt8" style="align-items:start"><div class="stack6">
    ${u.emailVerified === false ? `<div class="card hl flex between"><p class="sm"><b>Please confirm your email.</b> We sent a link to ${esc(u.email)}.</p><button class="btn ghost xs" data-act="resend-verification">Resend link</button></div>` : ''}
    <div class="card"><h2 class="gold">Membership</h2><p class="sm muted mt2">Status: ${STATUS_BADGE[st][0]}</p><p class="sm muted">Sample: ${stageLabel(stage)}</p><p class="sm muted">Access until: ${fmtDate(u.expiresAt)}</p><div class="mt4">${pipelineHTML(u, t)}</div></div>
    ${!u.intake?.complete ? `<div class="card hl"><h2>Complete your intake</h2><p class="sm muted mt2">Safety questions come before the hair-sample instructions. Personal programme notes stay held if a review is needed.</p><a href="#/intake" class="btn mt4">Start intake</a></div>`
      : stage === 'sample_pending' ? `<div class="card hl"><h2>Send your hair sample</h2><ol class="sm muted mt3 sample-steps" style="padding-left:1.2rem">${SAMPLE_STEPS.map(s => `<li>${s}</li>`).join('')}</ol><a class="btn xs mt4" href="#/order-form">🖨 Print my order form &amp; instructions</a><details class="mt3"><summary class="sm gold">View the printed instruction sheet</summary><a href="brand/hair-sampling-instructions.jpg" target="_blank" rel="noopener"><img class="sample-sheet mt3" src="brand/hair-sampling-instructions.jpg" alt="DELTA instructions for hair sampling: sampling, location at the nape of the neck, equipment, cutting a sample close to the scalp, and weighing about 125 mg on the card scale" loading="lazy" width="498" height="736"></a><p class="xs muted mt1">Tap the picture to open it full size.</p></details><button class="btn ghost xs mt4" data-act="sample-sent">I've posted my sample</button></div>`
      : ''}
    ${u.intake?.complete && ['sample_pending', 'lab_processing'].includes(stage) ? `<form class="card dropzone" data-form="member-upload"><h2>Already have an ARL or Trace Elements HTMA report?</h2><p class="sm muted mt2">We can use both for your DELTA analysis. Upload the PDF or CSV from Analytical Research Labs (ARL) or Trace Elements Inc. and we'll read your results in automatically — a guide checks every value against the original.</p><p class="sm mt2">We will notify you once we have received and processed your DELTA graph, analysis and intelligence report — you can then progress to our DELTA MINERAL METHOD 🙂</p>
      <p class="form-error mt2" role="alert" tabindex="-1" hidden></p>
      <label class="f mt3"><span>ARL or Trace Elements report (PDF or CSV)</span><input type="file" name="file" required></label>
      <div class="flex mt3"><button class="btn xs">Upload and read my report</button>${S.demo ? `<a class="xs" href="samples/lab-report-grace-kim.pdf" target="_blank" rel="noopener">Demo: sample report for Grace Kim</a>` : ''}</div></form>` : ''}
    ${!u.intake?.complete || stage === 'sample_pending' ? '' : ['lab_processing', 'validation_needed', 'ready_to_publish'].includes(stage) ? `<div class="card"><h2>Your sample is with the laboratory</h2><p class="sm muted mt2">${stage === 'validation_needed' ? 'Our team is double-checking your laboratory data before your report is prepared.' : stage === 'ready_to_publish' ? 'Your report is prepared and will be released shortly.' : "We will notify you once we have received and processed your DELTA graph, analysis and intelligence report — you can then progress to our DELTA MINERAL METHOD 🙂"}</p></div>`
      : stage === 'safety_review' ? `<div class="card hl"><h2>A guide is reviewing your file</h2><p class="sm muted mt2">Your results are in. Because of something in your intake or results, a guide reviews your file before your report and any personal programme are released. General lessons stay available.</p></div>` : ''}
    ${rep ? `${rangeChart(rep.minerals)}${progressChart(snapsOf(u))}
      <div class="card"><h2 class="gold">Mineral Intelligence</h2><p class="sm mt2">${esc(rep.sections.notes)}</p>
      <div class="grid md2 mt4">${sect('Patterns', rep.sections.patterns)}${sect('Ratios', rep.sections.ratios)}${sect('Guide note', rep.sections.guide)}${sect('Next step', rep.sections.nextStep)}</div>
      ${held ? '<p class="sm gold mt4">A guide is reviewing your intake. The personal programme stays hidden until that review is cleared. Charts and general lessons stay available.</p>' : `<h3 class="mt4">Proposed programme</h3><ul class="sm muted mt1">${rep.programme.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`}
      <a href="#/report" class="btn ghost xs mt4">Open full report</a></div>`
      : (stage !== 'safety_review' ? `<div class="card sm muted">Your Mineral Intelligence report, including the mineral chart, will appear here once laboratory results have been processed and published.${u.intake?.complete && S.demo ? '<div class="mt4"><button class="btn ghost xs" data-act="simulate">Simulate lab results (demo)</button></div>' : ''}</div>` : '')}
    ${gated(u, `<div class="card"><h2>Next lesson</h2>${nextP ? `<p class="sm muted mt2">${nextP.name}: ${esc(nextP.lessons[+next.split(':')[1]])}</p><a href="#/pillars/${nextP.id}" class="sm mt4" style="display:inline-block">Continue in the six pillars</a>` : '<p class="sm muted mt2">Every current lesson is marked done. <a href="#/learn">Review them</a>.</p>'}
      ${rep?.lessons?.length ? `<p class="xs muted mt4">Suggested from your report: ${rep.lessons.map(id => `<a href="#/pillars/${id}">${PILLARS.find(p => p.id === id).name}</a>`).join(' · ')}</p>` : ''}</div>`)}
    <div class="card"><h2>Next steps</h2><ul class="sm muted mt3"><li>Follow the sample instructions if you have not yet sent your hair.</li><li>Explore the six pillars while you wait.</li><li>Optional: request a practitioner voice note once your report is ready.</li></ul><a href="#/pillars" class="sm mt4" style="display:inline-block">View the six pillars</a></div>
  </div>
  <div class="stack6">
    <div class="card"><h2>Upgrades</h2><div class="stack mt4">
      <div class="inner"><div>Practitioner Voice Note</div><p class="xs muted mt1">Personal audio explanation of your report. ${money(S.settings.voicePrice)} · up to ${S.settings.voiceQuestions} questions.</p><a href="#/account" class="btn ghost xs block mt3">Request</a></div>
      <div class="inner"><div>Retest & renew</div><p class="xs muted mt1">A new qualifying test extends your access by six months.</p><a href="#/join" class="btn ghost xs block mt3">Start retest</a></div></div></div>
    <div class="card"><div class="flex between"><h2>Inbox</h2>${unread ? `<span class="badge b-gold">${unread} new</span>` : ''}</div><div class="mt3">${u.inbox.slice(0, 5).map(n => `<div class="inbox-item"><div class="${n.read ? '' : 'unread'}">${esc(n.title)}</div><div class="xs muted">${fmtDT(n.at)}</div></div>`).join('') || '<p class="sm muted">No messages yet.</p>'}</div><a href="#/account" class="sm mt3" style="display:inline-block">All messages</a></div>
    ${gated(u, `<div class="card"><h2>DELTA Daily Practice</h2><p class="xs muted mt1">Optional. No streaks, no scores — tick what you did if it helps.</p><div class="stack mt3">${['Ten minutes outside', 'A brisk walk', 'Something that made me laugh', 'Evening wind-down'].map((x, i) => `<label class="chk"><input type="checkbox" data-act="practice" data-i="${i}" ${dp.includes(i) ? 'checked' : ''}> ${x}</label>`).join('')}</div></div>
    <a class="card hl" href="#/laughology"><h2>😄 LAUGHOLOGY</h2><p class="sm muted mt1">Joke of the day: ${esc(JOKES[new Date(now()).getDate() % JOKES.length])}</p></a>`)}
  </div></div>`);
};

R['/report'] = (q = {}) => {
  const u = me(); if (!u) return needLogin();
  const pub = publishedTests(u);
  if (!pub.length) return portalNav() + page(`<h1>My report</h1><div class="card mt8 muted">Your report will appear here once your results have been published. <a href="#/portal">Back to overview</a></div>`);
  const idx = q.t != null ? +q.t : pub.length - 1, t = pub[idx] || pub[pub.length - 1];
  const held = u.intake?.review_status === 'needs_review';
  const e = evaluate(t.minerals, t.toxic, t.ruleset);
  return portalNav() + page(`<div class="flex between"><h1>Mineral Intelligence report</h1><div class="chips">${pub.map((x, i) => `<button class="chip ${x === t ? 'on' : ''}" data-act="nav" data-to="/report?t=${i}">Test ${i + 1} · ${fmtDate(x.publishedAt)}</button>`).join('')}</div></div>
  <p class="xs muted mt2">Prepared ${fmtDate(t.generatedAt)} · rule set <span class="mono">${esc(t.ruleset)}</span> · published ${fmtDate(t.publishedAt)}</p>
  ${miClientCard(t)}
  <div class="mt6">${rangeChart(t.minerals)}</div>
  <div class="mt6">${progressChart(snapsOf(u))}</div>
  <div class="card mt6"><h2 class="gold">Your values</h2><div class="tablewrap mt4"><table><thead><tr><th>Mineral</th><th>Result</th><th>Laboratory band</th><th>Reading</th></tr></thead><tbody>
    ${t.minerals.map(m => `<tr><td>${esc(m.label)} (${m.name})</td><td>${m.value} ${m.unit}</td><td>${m.low}–${m.high} ${m.unit}</td><td><span class="badge ${statusOf(m) === 'Inside range' ? 'b-ok' : 'b-warn'}">${statusOf(m)}</span></td></tr>`).join('')}
    ${RATIOS.map(x => `<tr><td>Ratio ${x.id}</td><td>${e.r[x.id] ?? '—'}</td><td>${x.low}–${x.high}</td><td>${e.r[x.id] == null ? '' : `<span class="badge ${e.r[x.id] < x.low || e.r[x.id] > x.high ? 'b-warn' : 'b-ok'}">${e.r[x.id] < x.low ? 'Below' : e.r[x.id] > x.high ? 'Above' : 'Inside'}</span>`}</td></tr>`).join('')}
    ${TOXIC.map(x => `<tr><td>${x.label} (${x.name})</td><td>${t.toxic?.[x.name] ?? '—'} ${x.unit}</td><td>below ${x.high}</td><td>${(t.toxic?.[x.name] ?? 0) > x.high ? '<span class="badge b-bad">Flagged for review</span>' : '<span class="badge b-ok">Below reference</span>'}</td></tr>`).join('')}
  </tbody></table></div><div class="flex mt4"><button class="linkbtn sm" data-act="raw" data-t="${t.id}">View original laboratory data</button>${fileLink(t.pdfFile, "Download original lab report (PDF)")}</div><pre id="raw-${t.id}" class="mono card p4 mt2" hidden>${esc(t.raw || '')}</pre></div>
  <div class="card mt6"><h2 class="gold">What this may mean</h2><div class="stack mt4">${t.findings.length ? t.findings.map(f => `<div class="inner"><div class="label">${esc(f.title)}</div><p class="sm muted mt1">${esc(f.text)}</p></div>`).join('') : '<p class="sm muted">No rules matched — your readings sit close to the bands DELTA uses.</p>'}
    ${sect('Guide note', t.sections.guide)}</div></div>
  <div class="card mt6"><h2 class="gold">Proposed programme</h2>${held ? '<p class="sm gold mt2">A guide is reviewing your intake. The personal programme stays hidden until that review is cleared.</p>' : `<ul class="sm mt3">${t.programme.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
    ${t.findings.some(f => f.supplement) ? '<div class="inner mt4 sm"><div class="label">About supplement templates</div><p class="muted mt1">Supplement templates follow DELTA\'s approved protocol and were released only after your safety screen. Doses and timings in the final service will come from the clinically signed-off protocol. Check with your GP or pharmacist before starting anything new, especially if your medicines change.</p></div>' : ''}`}</div>
  <div class="card mt6"><h2 class="gold">Suggested lessons</h2><div class="chips mt3">${(t.lessons || []).map(id => { const p = PILLARS.find(x => x.id === id); return `<a class="chip" href="#/pillars/${id}" style="text-decoration:none">${p.n}. ${p.name}</a>`; }).join('')}<a class="chip" href="#/mineral-man" style="text-decoration:none">▶ Reading your report (video)</a></div></div>
  <p class="xs muted mt6">Educational interpretation only — not a diagnosis or treatment. HTMA is not a standalone diagnostic tool. If you have health concerns, please speak to your GP.</p>`);
};

R['/learn'] = () => {
  const u = me(); if (!u) return needLogin();
  const all = PILLARS.flatMap(p => p.lessons.map((_, i) => `${p.id}:${i}`));
  const done = u.lessonsDone.filter(k => all.includes(k)).length;
  return portalNav() + page(`<h1>The six pillars</h1><p class="sm muted mt2">${done} of ${all.length} lessons marked done. Educational only — not a treatment plan.</p>
  <div class="progress mt3"><div style="width:${done / all.length * 100}%"></div></div>
  ${!hasAccess(u) ? `<div class="card hl mt6 sm">Membership is not active. <a href="#/join">Join or renew</a> to keep learning.</div>` : ''}
  <div class="stack mt8">${PILLARS.map((p, i) => { const l = S.lessons.find(x => x.id === p.id); const n = p.lessons.filter((_, k) => u.lessonsDone.includes(`${p.id}:${k}`)).length; return `<article class="card flush rise"><img src="${p.image}" alt="" style="height:10rem;width:100%;object-fit:cover"><div class="body"><div class="xs gold">Pillar ${i + 1} · ${p.name}</div><h2 class="mt1" style="font-size:1.25rem">${esc(l.title)}</h2><p class="sm muted mt2">${esc(l.body)}</p><div class="flex between mt3"><span class="xs muted">${n} of ${p.lessons.length} lessons done</span><a href="#/pillars/${p.id}" class="btn ghost xs">Open pillar</a></div></div></article>`; }).join('')}</div>`, 'mid');
};

R['/laughology'] = (q = {}) => {
  const u = me(); if (!u) return needLogin();
  if (!hasAccess(u)) return portalNav() + page(expiredBanner(u), 'mid');
  const ok = S.laughs.filter(l => l.status === 'approved'), cat = q.cat || '';
  const week = ok.filter(l => now() - l.at < 7 * DAY).sort((a, b) => b.loves - a.loves)[0];
  const vid = ok.filter(l => l.type === 'video').sort((a, b) => b.at - a.at)[0];
  const list = ok.filter(l => !cat || l.type === cat).sort((a, b) => q.sort === 'loved' ? b.loves - a.loves : b.at - a.at);
  return portalNav() + page(`<div class="kicker">RELEASE · LAUGHOLOGY</div><h1 class="mt3">Laughter is part of letting go</h1>
  <div class="grid md3 mt8"><div class="card hl"><div class="label">Joke of the Day</div><p class="mt2">${esc(JOKES[new Date(now()).getDate() % JOKES.length])}</p></div>
  <div class="card"><div class="label">Funny Video of the Day</div>${vid ? `<p class="mt2">${esc(vid.text)}</p><a href="${esc(vid.url)}" target="_blank" rel="noopener nofollow" class="sm">Watch ↗</a>` : '<p class="sm muted mt2">None yet.</p>'}</div>
  <div class="card"><div class="label">Laugh of the Week</div>${week ? `<p class="mt2">${esc(week.text)}</p><p class="xs muted mt1">♥ ${week.loves} · ${esc(week.by)}</p>` : '<p class="sm muted mt2">Share one!</p>'}</div></div>
  <div class="grid md2 mt8" style="align-items:start"><div><div class="chips"><button class="chip ${!cat && q.sort !== 'loved' ? 'on' : ''}" data-act="nav" data-to="/laughology">Latest</button><button class="chip ${q.sort === 'loved' ? 'on' : ''}" data-act="nav" data-to="/laughology?sort=loved">Most Loved</button>${['joke', 'video', 'story'].map(c => `<button class="chip ${cat === c ? 'on' : ''}" data-act="nav" data-to="/laughology?cat=${c}">${c[0].toUpperCase() + c.slice(1)}s</button>`).join('')}</div>
    <div class="stack mt4">${list.map(l => `<div class="card p4"><div class="xs muted">${l.type} · ${esc(l.by)} · ${fmtDate(l.at)}</div><p class="mt1">${esc(l.text)}</p>${l.url ? `<a href="${esc(l.url)}" target="_blank" rel="noopener nofollow" class="sm">Open link ↗</a>` : ''}<div class="flex mt2"><button class="btn ghost xs" data-act="love" data-id="${l.id}" ${l.loved ? 'aria-pressed="true" disabled' : ''}>♥ ${l.loves}</button><button class="linkbtn xs" data-act="report-laugh" data-id="${l.id}">Report</button></div></div>`).join('')}</div></div>
  <form class="card stack" data-form="laugh"><h2 class="gold">Share a Laugh</h2>
    <label class="f"><span>Type</span><select name="type"><option value="joke">Joke</option><option value="video">Funny video link</option><option value="story">Short story</option></select></label>
    <label class="f"><span>Your joke, story or video title</span><textarea name="text" rows="3" maxlength="500" required></textarea></label>
    <label class="f"><span>Link (videos only — share links to public videos, don't upload other people's content)</span><input type="url" name="url" placeholder="https://"></label>
    <label class="f"><span>Display name</span><input type="text" name="by" value="${esc(u.name.split(' ')[0])}"></label>
    <label class="chk"><input type="checkbox" name="anon"> Post anonymously</label>
    <p class="xs muted">Everything is checked by our team before it appears. Keep it kind — see the community rules.</p><button class="btn">Submit for review</button></form></div>`);
};

const GROUPS = [...PILLARS.map(p => ({ id: p.id, name: p.name[0] + p.name.slice(1).toLowerCase() })), { id: 'awakening', name: 'Awakening' }, { id: 'general', name: 'Shared learning & encouragement' }];
R['/community'] = (q, parts) => {
  const u = me(); if (!u) return needLogin();
  if (!hasAccess(u)) return portalNav() + page(expiredBanner(u), 'mid');
  const g = parts[1] && GROUPS.find(x => x.id === parts[1]);
  const rules = `<div class="card hl sm"><b>Community rules.</b> Be kind. Peer discussion is not clinical support — please don't give or ask for medical advice, and don't share sensitive health details publicly. If you're worried about your health or safety, contact your GP, NHS 111, or 999 in an emergency. Use <i>Report</i> on anything concerning. DELTA groups are moderated but not monitored 24/7.</div>`;
  if (!g) return portalNav() + page(`<h1>DELTA Community</h1><p class="muted mt2">Moderated groups for the six pillars, Awakening and shared encouragement.</p><div class="mt6">${rules}</div>
    <div class="grid md3 mt6">${GROUPS.map(x => `<a class="card p5" href="#/community/${x.id}"><h3 class="gold">${esc(x.name)}</h3><p class="xs muted mt1">${S.posts.filter(p => p.group === x.id && !p.removed).length} posts</p></a>`).join('')}</div>`);
  const posts = S.posts.filter(p => p.group === g.id && !p.removed && (!q.q || p.text.toLowerCase().includes(q.q.toLowerCase())));
  return portalNav() + page(`${back('/community', 'All groups')}<h1 class="mt4">${esc(g.name)}</h1><div class="mt4">${rules}</div>
  <form class="card stack mt6" data-form="post" data-group="${g.id}"><label class="f"><span>Share with the group</span><textarea name="text" rows="3" maxlength="1000" required></textarea></label><label class="chk"><input type="checkbox" name="anon"> Post as "Anonymous member"</label><button class="btn">Post</button></form>
  <form class="flex mt6" data-form="group-search" data-group="${g.id}" role="search"><input type="search" name="q" value="${esc(q.q || '')}" placeholder="Search this group" style="max-width:20rem;margin:0"><button class="btn ghost xs">Search</button></form>
  <div class="stack mt4">${posts.map(p => `<div class="card p4"><div class="xs muted">${esc(p.by)} · ${fmtDT(p.at)}</div><p class="mt1">${esc(p.text)}</p>
    <div class="flex mt2"><button class="btn ghost xs" data-act="post-love" data-id="${p.id}" ${p.loved ? 'aria-pressed="true" disabled' : ''}>♥ ${p.loves}</button><button class="linkbtn xs" data-act="post-report" data-id="${p.id}">${p.reported ? 'Reported' : 'Report'}</button></div>
    ${p.replies.map(r => `<div class="inner mt2 sm"><span class="xs muted">${esc(r.by)} · ${fmtDT(r.at)}</span><p>${esc(r.text)}</p></div>`).join('')}
    <form class="flex mt2" data-form="reply" data-id="${p.id}"><input type="text" name="text" placeholder="Reply" required style="flex:1;margin:0"><button class="btn ghost xs">Reply</button></form></div>`).join('') || '<p class="muted">No posts yet — start the conversation.</p>'}</div>`, 'mid');
};

R['/account'] = () => {
  const u = me(); if (!u) return needLogin();
  const vns = S.voiceNotes.filter(v => v.userId === u.id);
  const canVoice = publishedTests(u).length > 0;
  return portalNav() + page(`<h1>Account</h1>
  <div class="grid md2 mt8" style="align-items:start"><div class="stack6">
    <div class="card"><h2 class="gold">Membership & billing</h2><p class="sm mt2">${badge(memberStatus(u))} Access until <b>${fmtDate(u.expiresAt)}</b></p><a href="#/join" class="btn xs mt4">Retest & renew</a>
      <h3 class="mt6">Purchases & receipts</h3><div class="tablewrap mt2"><table><thead><tr><th>Date</th><th>Item</th><th>Amount</th></tr></thead><tbody>${u.purchases.slice().reverse().map(p => `<tr><td>${fmtDate(p.at)}</td><td>${esc(p.desc)}</td><td>${money(p.amount)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">None</td></tr>'}</tbody></table></div></div>
    <div class="card"><h2 class="gold">Practitioner voice notes</h2><p class="sm muted mt2">An optional personal audio explanation of your report. Asynchronous — not a live consultation. ${money(S.settings.voicePrice)}, up to ${S.settings.voiceQuestions} questions, typical turnaround ${esc(S.settings.voiceTurnaround)}. If your questions need a different professional service (for example a doctor), we'll tell you.</p>
      ${vns.map(v => `<div class="inner mt3 sm"><div class="flex between"><span>${fmtDate(v.at)}</span><span class="badge ${v.status === 'delivered' ? 'b-ok' : 'b-gold'}">${v.status}</span></div><ul class="muted xs mt1">${v.questions.map(q => `<li>${esc(q)}</li>`).join('') || '<li>General explanation of my report</li>'}</ul>${v.status === 'delivered' ? `${v.audioFile ? `<audio controls preload="none" src="${esc(STATIC ? fileHref(v.audioFile) : `/api/files/${v.audioFile}?inline=1`)}" style="width:100%;margin-top:.6rem"></audio>` : '<p class="xs muted mt2">Written reply — see transcript.</p>'}${v.transcript ? `<details class="mt2" style="padding:.4rem .7rem"><summary class="xs">Transcript</summary><p class="xs">${esc(v.transcript)}</p></details>` : ''}` : ''}</div>`).join('')}
      ${canVoice ? `<form class="stack mt4" data-form="voice">${Array.from({ length: S.settings.voiceQuestions }, (_, i) => `<label class="f"><span>Question ${i + 1} (optional)</span><input type="text" name="q${i}" maxlength="200"></label>`).join('')}<button class="btn ghost">Buy voice note — ${money(S.settings.voicePrice)}</button><p class="xs muted">A task is created for the practitioner only after payment succeeds.${S.payments === "test" ? " (Test mode — no real payment.)" : ""}</p></form>` : '<p class="xs muted mt3">Available once your report is published.</p>'}</div>
  </div><div class="stack6">
    <div class="card"><h2 class="gold">Messages</h2><div class="mt3">${u.inbox.map(n => `<div class="inbox-item"><b class="sm">${esc(n.title)}</b><div class="sm muted">${esc(n.body)}</div><div class="xs muted">${fmtDT(n.at)}</div></div>`).join('') || '<p class="sm muted">No messages.</p>'}</div></div>
    <form class="card stack" id="details" data-form="profile"><h2 class="gold">Your details</h2>
      <p class="sm muted">Email: <b>${esc(u.email)}</b> ${u.emailVerified ? '<span class="badge b-ok">confirmed</span>' : '<span class="badge b-warn">not confirmed</span> <button type="button" class="linkbtn xs" data-act="resend-verification">Resend link</button>'}</p>
      <p class="xs muted">Sign-in methods: ${(u.signIn || ['email']).map(m => m === 'email' ? 'Email link' : (PROVIDER[m] || m)).join(' · ')}</p>
      <label class="f"><span>Full name</span><input type="text" name="name" required maxlength="80" value="${esc(u.name)}"></label>
      ${profileFields(u)}
      <button class="btn ghost">Save details</button></form>
    <div class="card"><h2 class="gold">Communication & consent</h2><div class="stack mt3">
      <label class="chk"><input type="checkbox" data-act="consent" data-k="marketing" ${u.consent.marketing ? 'checked' : ''}> DELTA news and new-episode emails</label>
      <label class="chk"><input type="checkbox" data-act="consent" data-k="sms" ${u.consent.sms ? 'checked' : ''}> SMS for report-ready and renewal reminders</label>
      <p class="xs muted">Essential service emails (receipts, report ready, access changes) are always sent.</p></div></div>
    <div class="card"><h2 class="gold">Your intake</h2><p class="sm muted mt2">${u.intake?.complete ? `Last updated ${fmtDate(u.intake.at)} · review: ${esc(u.intake.review_status.replace(/_/g, ' '))}` : 'Not completed'}</p><a href="#/intake" class="btn ghost xs mt3">Update intake</a></div>
    <div class="card"><h2 class="gold">Your data</h2><p class="sm muted mt2">Download everything we hold about you, including your original lab data and reports.</p><div class="flex mt3"><button class="btn ghost xs" data-act="export">Export my data (JSON)</button><button class="btn danger xs" data-act="delete-request">Request deletion</button></div></div>
    <button class="linkbtn sm" data-act="logout">Sign out</button>
  </div></div>`);
};

/* ───────────────────────── admin ───────────────────────── */
const canArea = area => S.role === 'admin' || (S.perms || []).includes(area);
function adminGuard(path) {
  const u = me();
  if (!u) return needLogin();
  if (!isStaff(u)) return page(`<div class="card center"><p class="muted">The admin area is for DELTA staff.</p></div>`, 'narrow');
  if (!canArea(path)) return adminNav() + page(`<div class="card"><p class="muted">Your role (<b>${u.role}</b>) does not have access to this area.</p></div>`);
  return null;
}
const allTests = () => members().flatMap(u => u.tests.map(t => ({ u, t })));

R['/admin'] = () => {
  const m = members(), tests = allTests();
  const cnt = s => tests.filter(x => x.t.status === s).length;
  const purchases = m.flatMap(u => u.purchases);
  const turn = tests.filter(x => x.t.publishedAt && x.t.receivedAt).map(x => (x.t.publishedAt - x.t.receivedAt) / DAY);
  const auto = tests.filter(x => x.t.receivedAt), autoOk = auto.filter(x => !x.t.wasReviewed && !x.t.hadIssues && x.t.status === 'published');
  const tour = [
    ['/admin/members', 'Members', 'Every client: stage, access dates, role. Try “View as” to see the portal through their eyes.'],
    ['/admin/upload', 'Lab upload', 'Add a lab result. Try “Load sample with problems” to see validation catch errors.'],
    ['/admin/exceptions', 'Exceptions', 'Results that failed checks — fix the values against the lab PDF (example: Pat).'],
    ['/admin/safety', 'Safety', 'Files held before release: medicines (Jo) and a high lead reading (Riya).'],
    ['/admin/reports', 'Reports', 'Edit any report; Morgan’s is ready to publish.'],
    ['/admin/analyses', 'Client charts', 'Change mineral values and watch the chart update live; add a follow-up test.'],
    ['/admin/voice', 'Voice notes', 'Paid requests from Alex and Tom — upload audio or a written reply.'],
    ['/admin/lessons', 'Lessons', 'Edit the six pillar lessons members see.'],
    ['/admin/content', 'Content', 'Podcast, founder story, and the Mineral Man videos (22 awaiting your review).'],
    ['/admin/moderation', 'Moderation', 'Approve LAUGHOLOGY submissions and handle reported posts.'],
    ['/admin/partners', 'Partners', 'Partner Collective listings, disclosures and click counts.'],
    ['/admin/rules', 'Rules', 'The interpretation rules — run the test cases.'],
    ['/admin/settings', 'Settings', 'Prices, reminder days, minimum age, auto-publish.'],
    ['/admin/audit', 'Audit log', 'Everything that happened, who did it, and every email/SMS sent.'],
  ].filter(([to]) => canArea(to));
  return adminNav() + page(`<h1>Admin Dashboard</h1><p class="muted mt2">Manage analyses, run workflows, and review activity.</p>
  ${S.demo ? `<details class="card hl mt6" open><summary><b>Admin tour</b> <span class="sm muted">— everything here is example data; click around freely</span></summary>
    <div class="grid md3 mt4">${tour.map(([to, t, d]) => `<a class="inner" href="#${to}" style="text-decoration:none;color:inherit;display:block"><b class="gold sm">${t} →</b><p class="xs muted mt1">${d}</p></a>`).join('')}</div>
    <p class="xs muted mt4">Tips: use <b>Live demo → +30 days</b> to trigger renewal reminders and expiries · <b>Live demo → View as</b> to sign in as any client · the <b>✦ assistant</b> (bottom right) answers “what’s waiting?” · <b>Reset demo</b> restores all examples.</p></details>` : ''}
  <div class="grid md4 mt8">${[['Members', m.length], ['Active', m.filter(u => hasAccess(u)).length], ['Lab reports', tests.filter(x => x.t.receivedAt).length], ['HTMA analyses', tests.filter(x => x.t.generatedAt).length],
    ['Revenue (demo)', money(purchases.reduce((a, p) => a + p.amount, 0))], ['Renewals due', m.filter(u => memberStatus(u) === 'renewal_due').length], ['Expired', m.filter(u => memberStatus(u) === 'expired').length], ['Avg turnaround', turn.length ? (turn.reduce((a, b) => a + b, 0) / turn.length).toFixed(1) + ' d' : '—'],
    ['Automation success', auto.length ? Math.round(autoOk.length / auto.length * 100) + '%' : '—'], ['Voice-note requests', S.voiceNotes.filter(v => v.status === 'requested').length], ['Partner clicks', S.partners.reduce((a, p) => a + (p.clicks || 0), 0)], ['Lessons completed', m.reduce((a, u) => a + u.lessonsDone.length, 0)]]
    .map(([k, v]) => `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div>
  <div class="grid md4 mt6">${[['Awaiting sample', cnt('sample_pending'), '/admin/members'], ['Lab processing', cnt('lab_processing'), '/admin/upload'], ['Exceptions', cnt('validation_needed'), '/admin/exceptions'], ['Safety review', cnt('safety_review'), '/admin/safety'], ['Ready to publish', cnt('ready_to_publish'), '/admin/reports'], ['Moderation', S.laughs.filter(l => l.status === 'pending').length + S.posts.filter(p => p.reported).length, '/admin/moderation']]
    .map(([k, v, to]) => `<a class="card p4" href="#${to}"><div class="sm muted">${k}</div><div style="font-size:1.6rem;font-weight:300" class="${v ? 'gold' : ''}">${v}</div></a>`).join('')}</div>
  <div class="flex mt8"><a href="#/admin/members" class="btn">Manage members</a><a href="#/admin/analyses" class="btn ghost">Edit analyses</a><a href="#/admin/assistant" class="btn ghost">Open AI Assistant</a></div>
  <div class="card mt10"><h2>Recent activity</h2>${S.audit.length ? `<ul class="sm mt4" style="list-style:none;padding:0">${S.audit.slice(0, 12).map(a => `<li class="flex between" style="border-bottom:1px solid rgba(42,54,76,.4);padding:.5rem 0"><span>${esc(a.action)} — ${esc(a.details)}</span><span class="xs muted">${esc(a.actor)} · ${fmtDT(a.at)}</span></li>`).join('')}</ul>` : '<p class="sm muted mt3">No activity yet.</p>'}<a href="#/admin/audit" class="sm mt3" style="display:inline-block">Full audit log</a></div>`);
};

R['/admin/members'] = () => adminNav() + page(`<h1>Members</h1><p class="muted mt2">Membership status, sample workflow and roles. Every manual change is written to the audit log.</p>
  ${S.role === 'admin' ? `<details class="card mt6"><summary><b class="gold">Import clients from a CSV</b> <span class="sm muted">— create profiles automatically</span></summary>
    <form class="stack mt4" data-form="import-members"><p class="sm muted">Columns: <span class="mono">name, email, phone, nationality, date of birth</span> (any order, header row required). Existing emails are skipped; every row is checked like a normal sign-up.</p>
      <p class="form-error" role="alert" tabindex="-1" hidden></p>
      <label class="f"><span>CSV file</span><input type="file" name="csv" accept=".csv,text/csv" required></label>
      <div class="flex"><button class="btn xs">Import clients</button><a class="xs" href="samples/clients-import-sample.csv" target="_blank" rel="noopener">Download a sample CSV</a></div></form></details>` : ''}
  <div class="tablewrap mt6"><table><thead><tr><th>Member</th><th>Details</th><th>Status</th><th>Sample / workflow</th><th>Role</th><th>Expires</th><th>Tests</th><th>Actions</th></tr></thead><tbody>
  ${S.users.map(u => { const t = latestTest(u); return `<tr><td>${esc(u.name)}<div class="xs muted">${esc(u.email)}</div>${intakeSheet(u)}${suppAdmin(u)}</td><td class="xs muted">${esc(u.phone || '—')}<br>${esc(u.nationality || '—')}${u.dob ? ` · age ${ageOf(u)}` : ''}<br>${(u.signIn || []).filter(m => m !== 'email').map(m => PROVIDER[m] || m).join(', ')}</td><td>${u.role === 'member' ? badge(memberStatus(u)) : '<span class="xs muted">staff</span>'}</td>
    <td>${t ? `<select class="mini" data-act="set-stage" data-id="${u.id}">${STAGES.slice(2).map(([k, l]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${!u.intake?.complete ? '<div class="xs gold">intake pending</div>' : ''}` : '—'}</td>
    <td><select class="mini" data-act="set-role" data-id="${u.id}" ${S.role === 'admin' ? '' : 'disabled'}>${['member', 'practitioner', 'admin'].map(r => `<option ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
    <td>${u.role === 'member' ? `<input type="date" class="mini" data-act="set-expiry" data-id="${u.id}" value="${u.expiresAt ? new Date(u.expiresAt).toISOString().slice(0, 10) : ''}">` : '—'}</td>
    <td class="xs">${u.tests.length}</td>
    <td>${t && t.status === 'sample_pending' && u.intake?.complete ? `<button class="btn ghost xs" data-act="sample-received" data-id="${u.id}">Sample received</button>` : ''} ${u.role === 'member' && S.demo && S.role === 'admin' ? `<button class="linkbtn xs" data-act="impersonate" data-id="${u.id}">View as</button>` : ''}</td></tr>`; }).join('')}
  </tbody></table></div>`);

R['/admin/upload'] = (q = {}) => {
  const ready = allTests().filter(x => ['lab_processing', 'sample_pending'].includes(x.t.status) && x.u.intake?.complete);
  const sel = q.u || ready[0]?.u.id || '';
  return adminNav() + page(`<h1>Lab upload</h1><p class="muted mt2">Upload or import a laboratory result. Values, units, identity and missing fields are checked; anything uncertain goes to the exception queue instead of being guessed. Clean results are interpreted automatically.</p>
  ${ready.length ? `<form class="card stack mt8" data-form="upload">
    <label class="f"><span>Client</span><select name="u">${ready.map(x => `<option value="${x.u.id}" ${x.u.id === sel ? 'selected' : ''}>${esc(x.u.name)} — ${stageLabel(x.t.status)} (ordered ${fmtDate(x.t.created)})</option>`).join('')}</select></label>
    <label class="f"><span>Name as printed on the lab report</span><input type="text" name="name" value="${esc(user(sel)?.name || '')}" required></label>
    <div class="dropzone"><label class="f"><span><b class="gold">Lab report — PDF or CSV</b> · the values and patient name are read in automatically below</span><input type="file" name="pdf" data-act="read-doc"></label>
      <p class="xs muted mt2">Try it: <a href="samples/lab-report-lee-chen.pdf" target="_blank" rel="noopener">sample lab report (PDF)</a> · <a href="samples/lab-results-lee-chen.csv" target="_blank" rel="noopener">sample results (CSV)</a> — both for Lee Chen.</p>
      <div id="doc-summary" class="mt2" aria-live="polite"></div></div>
    <label class="f"><span>Values — one per line: <span class="mono">Symbol, value, unit</span> (filled in from the document; you can correct them)</span><textarea class="code" name="data" rows="10" required>${esc(Domain.demoLab())}</textarea></label>
    <div class="flex"><button type="button" class="btn ghost xs" data-act="fill-lab" data-k="clean">Load clean sample</button><button type="button" class="btn ghost xs" data-act="fill-lab" data-k="issues">Load sample with problems</button><button type="button" class="btn ghost xs" data-act="fill-lab" data-k="toxic">Load sample with toxic flag</button></div>
    <button class="btn">Validate & process</button></form>` : '<div class="card mt8 muted">No clients are waiting for results. Mark a sample as received on the <a href="#/admin/members">Members</a> page.</div>'}`, 'mid');
};

R['/admin/exceptions'] = () => {
  const list = allTests().filter(x => x.t.status === 'validation_needed');
  return adminNav() + page(`<h1>Exception queue</h1><p class="muted mt2">Results the system would not process automatically. Correct each value against the original laboratory report, then re-validate. Nothing is inferred.</p>
  <div class="stack6 mt8">${list.map(({ u, t }) => `<form class="card" data-form="fix" data-u="${u.id}"><div class="flex between"><h2>${esc(u.name)}</h2><span class="xs muted">received ${fmtDT(t.receivedAt)}</span></div>
    <ul class="sm mt3">${t.issues.map(i => `<li class="${i.level === 'error' ? 'b-bad' : 'b-warn'}">${i.level === 'error' ? '✕' : '!'} ${esc(i.msg)}</li>`).join('')}</ul>
    <details class="mt3"><summary class="sm">Original data</summary><pre class="mono">${esc(t.raw)}</pre></details>
    <div class="grid md3 mt3">${MINERALS.map(m => { const v = t.minerals.find(x => x.name === m.name)?.value; return `<label class="f"><span>${m.label} (${m.unit})</span><input type="number" step="any" name="${m.name}" value="${v ?? ''}" placeholder="missing"></label>`; }).join('')}
    ${TOXIC.map(m => `<label class="f"><span>${m.label} (${m.unit})</span><input type="number" step="any" name="${m.name}" value="${t.toxic?.[m.name] ?? ''}" placeholder="not reported"></label>`).join('')}</div>
    <label class="f mt3"><span>Correction note (required, audited)</span><input type="text" name="note" required placeholder="e.g. Na re-keyed from page 2 of lab PDF; unit confirmed mg%"></label>
    <div class="flex mt4"><button class="btn">Re-validate & process</button><button type="button" class="btn danger xs" data-act="reject-lab" data-id="${u.id}">Reject — request new sample</button></div></form>`).join('') || '<div class="card muted">The exception queue is empty.</div>'}</div>`, 'mid');
};

R['/admin/safety'] = () => {
  const intakes = members().filter(u => u.intake?.complete);
  const waiting = intakes.filter(u => u.intake.review_status === 'needs_review');
  const tox = allTests().filter(x => x.t.status === 'safety_review' && x.t.toxicFlags?.length);
  return adminNav() + page(`<h1>Safety review</h1><p class="muted mt2">${waiting.length === 0 ? 'Nothing is waiting.' : `${waiting.length} intake${waiting.length === 1 ? '' : 's'} waiting.`} Personal programme text stays held until you clear the file. This is not a clinical sign-off — escalate to the responsible clinician where criteria are met.</p>
  ${tox.length ? `<div class="card hl mt6"><h2>Toxic-element flags</h2>${tox.map(({ u, t }) => `<p class="sm mt2">${esc(u.name)}: ${t.toxicFlags.join(', ')} above reference.</p>`).join('')}</div>` : ''}
  <div class="stack mt6">${intakes.sort((a, b) => (b.intake.review_status === 'needs_review') - (a.intake.review_status === 'needs_review')).map(u => { const t = reviewTest(u); return `<article class="card p4 sm"><div class="flex between"><span>${esc(u.name)} <span class="mono muted">${u.id}</span></span><span class="xs gold">${u.intake.review_status.replace(/_/g, ' ')}${t ? ' · ' + stageLabel(t.status) : ''}</span></div>
    <p class="muted mt2">Pregnant: ${esc(u.intake.pregnant)} · Under 18: ${esc(u.intake.under18)}</p>${u.intake.medications ? `<p class="mt1">Medicines: ${esc(u.intake.medications)}</p>` : ''}${u.intake.conditions ? `<p class="mt1">Notes: ${esc(u.intake.conditions)}</p>` : ''}${intakeSheet(u)}
    ${t?.toxicFlags?.length ? `<p class="mt1 b-bad">Toxic flags: ${t.toxicFlags.join(', ')}</p>` : ''}
    ${u.intake.review_status === 'needs_review' || t?.status === 'safety_review' ? `<form class="stack mt3" data-form="safety" data-u="${u.id}"><label class="f"><span>Review note (audited)</span><input type="text" name="note" required placeholder="e.g. Checked interactions for levothyroxine; MG-A template acceptable"></label>
      <div class="flex"><button class="btn xs" name="decision" value="clear">Clear for publishing</button><button class="btn ghost xs" name="decision" value="general">Publish chart, withhold supplements</button><button class="btn danger xs" name="decision" value="escalate">Escalate to clinician</button></div></form>` : `${u.intake.review_note ? `<p class="xs muted mt2">Note: ${esc(u.intake.review_note)}</p>` : ''}`}</article>`; }).join('') || '<p class="sm muted">No intakes yet.</p>'}</div>`, 'mid');
};

R['/admin/reports'] = (q = {}) => {
  const list = allTests().filter(x => x.t.generatedAt).sort((a, b) => (b.t.status === 'ready_to_publish') - (a.t.status === 'ready_to_publish') || b.t.generatedAt - a.t.generatedAt);
  return adminNav() + page(`<h1>Lab Reports</h1><p class="muted mt2">View and edit every Mineral Intelligence report. Generated text records the rule-set version; edits are audited.</p>
  <div class="stack mt6">${list.map(({ u, t }) => `<div class="card p4"><div class="flex between sm"><span>${esc(u.name)} <span class="mono muted">${t.id}</span></span><span class="xs ${t.status === 'published' ? 'b-ok' : 'gold'}">${stageLabel(t.status)} · <span class="mono">${esc(t.ruleset)}</span></span></div>
    <div class="mt3">${rangeChart(t.minerals, "This client's result")}</div>
    ${q.edit === t.id ? `<form class="stack mt3" data-form="report-edit" data-u="${u.id}" data-t="${t.id}">${['patterns', 'ratios', 'notes', 'guide', 'nextStep'].map(k => `<label class="f"><span>${{ patterns: 'Patterns', ratios: 'Ratios', notes: 'Mineral Intelligence', guide: 'Guide note', nextStep: 'Next step' }[k]}</span><textarea name="${k}" rows="3">${esc(t.sections[k] || '')}</textarea></label>`).join('')}
      <label class="f"><span>Proposed programme (one item per line)</span><textarea name="programme" rows="4">${esc(t.programme.join('\n'))}</textarea></label>
      <label class="f"><span>Status</span><select name="status">${['ready_to_publish', 'published'].map(s => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${stageLabel(s)}</option>`).join('')}${!['ready_to_publish', 'published'].includes(t.status) ? `<option value="${t.status}" selected>${stageLabel(t.status)}</option>` : ''}</select></label>
      <div class="flex"><button class="btn xs">Save</button><a href="#/admin/reports" class="xs muted">Cancel</a></div></form>`
      : `<p class="sm mt2" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(t.sections.notes)}</p><div class="flex mt2"><a class="xs" href="#/admin/reports?edit=${t.id}">Edit</a>${t.status === 'ready_to_publish' ? `<button class="btn xs" data-act="publish" data-u="${u.id}" data-t="${t.id}">Publish</button>` : ''}</div>`}</div>`).join('') || '<p class="sm muted">No reports yet.</p>'}</div>`, 'mid');
};

R['/admin/analyses'] = (q = {}) => {
  const clients = members().filter(u => publishedTests(u).length || u.tests.some(t => t.minerals?.length && t.minerals.every(m => m.value != null)));
  const cu = user(q.u) || clients[0];
  if (!cu) return adminNav() + page('<h1>Client charts</h1><p class="muted mt4">No clients yet.</p>');
  const tests = cu.tests.filter(t => t.minerals.length && t.minerals.every(m => m.value != null));
  const t = tests[tests.length - 1];
  if (!t) return adminNav() + page('<h1>Client charts</h1><p class="muted mt4">This client has no complete results yet.</p>');
  const draft = chartDraft && chartDraft.u === cu.id ? chartDraft.minerals : t.minerals;
  return adminNav() + page(`<h1>Client charts</h1><p class="muted mt2">One client at a time. The charts explain the range and the change between tests. Each section below is what the guide edits.</p>
  <label class="f mt6" style="max-width:28rem"><span class="xs">Client</span><select data-act="pick-client">${clients.map(u => `<option value="${u.id}" ${u === cu ? 'selected' : ''}>${esc(u.name)} (${u.id})</option>`).join('')}</select></label>
  <div class="stack6 mt6"><div id="live-chart">${rangeChart(draft, `Latest reading for ${cu.name}`)}</div>
  ${progressChart(tests.map((x, i) => ({ label: `Test ${i + 1}`, date: testDate(x), minerals: x.minerals })), { title: 'Progress across tests' })}
  <form data-form="chart" data-u="${cu.id}" data-t="${t.id}" class="stack6">
  <section class="card p4"><h2 class="sm gold">Mineral values</h2><p class="xs muted mt1">The chart above follows these numbers immediately. Low and high are the laboratory band for that mineral.</p>
    <div class="grid mt3 muted" style="grid-template-columns:repeat(4,1fr);gap:.5rem;font-size:11px"><span>Mineral</span><span>Result</span><span>Range low</span><span>Range high</span></div>
    <div class="stack mt2">${draft.map((m, i) => `<div class="grid" style="grid-template-columns:repeat(4,1fr);gap:.5rem;align-items:center"><span class="sm">${esc(m.label)}</span>${['value', 'low', 'high'].map(k => `<input aria-label="${esc(m.label)} ${k}" type="number" step="0.1" name="${i}.${k}" value="${m[k]}" data-act="chart-input" style="margin:0">`).join('')}</div>`).join('')}</div></section>
  ${['patterns', 'ratios', 'guide', 'nextStep'].map(k => `<section class="card p4"><label class="sm gold">${{ patterns: 'Patterns', ratios: 'Ratios', guide: 'Guide note', nextStep: 'Next step' }[k]}<textarea name="${k}" rows="3">${esc(t.sections?.[k] || '')}</textarea></label></section>`).join('')}
  <div class="flex"><button class="btn" name="mode" value="this">Save this test</button><button class="btn ghost" name="mode" value="next">Save as next test</button></div></form></div>`, 'mid');
};

R['/admin/voice'] = () => adminNav() + page(`<h1>Voice notes</h1><p class="muted mt2">Paid requests only. Record on phone or computer and upload; the client is notified privately.</p>
  <div class="stack mt6">${S.voiceNotes.map(v => { const u = user(v.userId); const rep = publishedTests(u).slice(-1)[0]; return `<div class="card p4"><div class="flex between"><b>${esc(u.name)}</b><span class="badge ${v.status === 'delivered' ? 'b-ok' : 'b-gold'}">${v.status}</span></div><p class="xs muted">Requested ${fmtDT(v.at)} · due ${fmtDate(v.at + 7 * DAY)}</p>
    <ul class="sm mt2">${v.questions.map(q => `<li>${esc(q)}</li>`).join('') || '<li class="muted">General explanation of report</li>'}</ul>${rep ? `<a class="xs" href="#/admin/reports?edit=${rep.id}">Open client report</a>` : ''}
    ${v.status === 'requested' ? `<form class="stack mt3" data-form="voice-deliver" data-id="${v.id}"><label class="f"><span>Audio file</span><input type="file" name="audio" accept="audio/*" capture></label><label class="f"><span>Transcript / summary (for accessibility)</span><textarea name="transcript" rows="3"></textarea></label><label class="chk"><input type="checkbox" name="refer"> Questions need a different professional service — include signposting</label><button class="btn xs">Upload & notify client</button></form>` : `<p class="xs muted mt2">Delivered ${fmtDT(v.deliveredAt)} ${fileLink(v.audioFile, '· audio file')}</p>`}</div>`; }).join('') || '<p class="muted">No requests.</p>'}</div>`, 'mid');

R['/admin/lessons'] = () => adminNav() + page(`<h1>Lessons</h1><p class="muted mt2">Edit the six pillar lessons. Members see the saved text on their learning page.</p>
  <div class="stack mt6">${S.lessons.map(l => `<form class="card p4" data-form="lesson" data-id="${l.id}"><div class="xs gold">${esc(l.pillar)}</div><input type="text" name="title" value="${esc(l.title)}"><textarea name="body" rows="4">${esc(l.body)}</textarea><div class="flex mt3"><button class="btn xs">Save lesson</button><label class="f xs" style="display:flex;gap:.4rem;align-items:center"><span>Release on</span><input type="date" name="release" class="mini" value="${l.release || ''}"></label></div></form>`).join('')}</div>`, 'mid');

R['/admin/content'] = () => adminNav() + page(`<h1>News, videos &amp; podcasts</h1><p class="muted mt2">Everything members see on the website — news on the community feed, Mineral Man YouTube videos, podcast episodes and the Community Centre. No developer needed.</p>
  <nav class="chips mt4" aria-label="Jump to">${[['c-news', 'News & feed'], ['c-videos', 'YouTube videos'], ['c-podcast', 'Podcasts'], ['c-centre', 'Community Centre']].map(([id, l]) => `<a class="chip" style="text-decoration:none" href="javascript:void document.getElementById('${id}').scrollIntoView({behavior:'smooth'})">${l}</a>`).join('')}</nav>
  ${(() => { const ups = (S.centre.feed || []).filter(p => p.kind === 'update');
    return `<div class="card mt6" id="c-news"><h2 class="gold">News &amp; community feed</h2><p class="xs muted mt1">Post news as the DELTA team — it appears at the top of the community feed for everyone. Add a YouTube link to show a video with it. <a href="#/centre/feed">Open the feed</a> to see it as members do.</p>
      <form class="stack mt4" data-form="feed-update"><label class="f"><span>Title</span><input type="text" name="title" maxlength="120" required></label><label class="f"><span>Message</span><textarea name="text" rows="3" maxlength="1500" required></textarea></label>
      <label class="f"><span>YouTube video link (optional)</span><input name="video" type="url" placeholder="https://www.youtube.com/watch?v=…"></label><label class="chk"><input type="checkbox" name="pinned"> Pin to the top</label><button class="btn xs">Post news</button></form>
      ${ups.length ? `<div class="tablewrap mt4"><table><tbody>${ups.map(x => `<tr><td>${x.pinned ? '📌 ' : ''}<b>${esc(x.title || '')}</b><div class="xs muted">${fmtDate(x.at)} · ${esc(x.author || x.by || '')}${x.videoId ? ' · with video' : ''}</div></td><td style="white-space:nowrap"><button class="btn ghost xs" data-act="feed-pin" data-id="${x.id}">${x.pinned ? 'Unpin' : 'Pin'}</button> ${canArea('/admin/moderation') ? `<button class="linkbtn xs" data-act="feed-remove" data-id="${x.id}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="xs muted mt3">No news posted yet.</p>'}</div>`; })()}
  ${S.role === 'admin' ? `<form class="card stack mt6" data-form="story"><h2 class="gold">Founder's Awakening Story</h2><textarea name="story" rows="6">${esc(S.founderStory)}</textarea><button class="btn xs">Save story</button></form>` : ''}
  <div class="card mt6" id="c-centre"><h2 class="gold">Community Centre</h2><p class="xs muted mt1">Videos, books and weekly sessions for the practice rooms.</p>
    ${(() => { const c = S.centre, opts = sel => PRACTICES.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${p.name}</option>`).join('');
      return `<details class="mt4"><summary>Videos (${c.videos.length})</summary><form class="grid md2 mt3" data-form="centre-video"><p class="form-error" role="alert" tabindex="-1" hidden style="grid-column:1/-1"></p><label class="f"><span>YouTube link</span><input type="url" name="url" required placeholder="https://www.youtube.com/watch?v=…"></label><label class="f"><span>Room</span><select name="practice">${opts()}</select></label><label class="f"><span>Title (optional — looked up automatically)</span><input type="text" name="title"></label><div style="align-self:end"><button class="btn xs">Add video</button></div></form>
        <div class="tablewrap mt3"><table><tbody>${c.videos.map(v => `<tr><td class="xs">${esc(practiceById(v.practice)?.name || v.practice)}</td><td><a href="https://www.youtube.com/watch?v=${esc(v.youtubeId)}" target="_blank" rel="noopener">${esc(v.title)}</a><div class="xs muted">${esc(v.channel || '')}</div></td><td><button class="linkbtn xs" data-act="centre-remove" data-id="${v.id}">Remove</button></td></tr>`).join('')}</tbody></table></div></details>
      <details><summary>Books (${c.books.length})</summary><form class="grid md2 mt3" data-form="centre-book"><label class="f"><span>Title</span><input type="text" name="title" required></label><label class="f"><span>Author</span><input type="text" name="author" required></label><label class="f"><span>Shelf</span><select name="practice">${opts()}${PILLARS.map(p => `<option value="${p.id}">${p.name} pillar</option>`).join('')}</select></label><label class="f"><span>Why read it (one line)</span><input type="text" name="why"></label><div><button class="btn xs">Add book</button></div></form>
        <div class="tablewrap mt3"><table><tbody>${c.books.map(b => `<tr><td class="xs">${esc(b.practice)}</td><td>${esc(b.title)}<div class="xs muted">${esc(b.author)}</div></td><td><button class="linkbtn xs" data-act="centre-remove" data-id="${b.id}">Remove</button></td></tr>`).join('')}</tbody></table></div></details>
      <details><summary>Weekly sessions (${c.sessions.length})</summary><form class="grid md2 mt3" data-form="centre-session"><label class="f"><span>Title</span><input type="text" name="title" required></label><label class="f"><span>Room</span><select name="practice">${opts()}</select></label><label class="f"><span>Day</span><select name="day">${DAYS.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select></label><label class="f"><span>Time</span><input type="time" name="time" required value="19:00"></label><label class="f"><span>Minutes</span><input type="number" name="mins" value="30" min="5" max="240"></label><label class="f"><span>Where</span><input type="text" name="where" value="Online"></label><div><button class="btn xs">Add session</button></div></form>
        <div class="tablewrap mt3"><table><tbody>${c.sessions.map(x => `<tr><td class="xs">${DAYS[x.day]} ${esc(x.time)}</td><td>${esc(x.title)}<div class="xs muted">${x.going} going</div></td><td><button class="linkbtn xs" data-act="centre-remove" data-id="${x.id}">Remove</button></td></tr>`).join('')}</tbody></table></div></details>`; })()}</div>
  <div class="card mt6" id="c-podcast"><h2 class="gold">Podcast episodes</h2><p class="xs muted mt1">Audio is hosted by your podcast provider; paste its episode/RSS details here.</p><div class="tablewrap mt3"><table><thead><tr><th>#</th><th>Title</th><th>Date</th><th>Access</th><th></th></tr></thead><tbody>${S.episodes.map(e => `<tr style="${e.archived ? 'opacity:.45' : ''}"><td>${e.n}</td><td>${esc(e.title)}${e.featured ? ' <span class="badge b-gold">Featured</span>' : ''}</td><td class="xs">${e.date}</td><td><button class="linkbtn xs" data-act="ep-access" data-id="${e.id}">${e.access}</button></td><td class="xs"><button class="linkbtn xs" data-act="ep-feature" data-id="${e.id}">Feature</button> · <button class="linkbtn xs" data-act="ep-archive" data-id="${e.id}">${e.archived ? 'Restore' : 'Archive'}</button></td></tr>`).join('')}</tbody></table></div>
    <form class="grid md2 mt4" data-form="episode"><label class="f"><span>Title</span><input type="text" name="title" required></label><label class="f"><span>Publish date</span><input type="date" name="date" required></label><label class="f"><span>Topics (comma separated)</span><input type="text" name="topics" placeholder="Minerals, BOOST"></label><label class="f"><span>Guest</span><input type="text" name="guest"></label><label class="f" style="grid-column:1/-1"><span>Description</span><textarea name="desc" rows="2"></textarea></label><label class="f"><span>Access</span><select name="access"><option value="public">public</option><option value="members">members</option></select></label><div style="align-self:end"><button class="btn xs">Add episode</button></div></form></div>
  ${(() => { const vids = S.videos.slice().sort((a, b) => (a.status === 'review') === (b.status === 'review') ? (b.order || 0) - (a.order || 0) : a.status === 'review' ? -1 : 1);
    const held = vids.filter(v => v.status === 'review').length;
    return `<div class="card mt6" id="c-videos"><div class="flex between"><h2 class="gold">Meet Mineral Man videos (${vids.length})</h2><a class="sm" href="${CHANNEL_URL}" target="_blank" rel="noopener">Open the channel ↗</a></div>
    <p class="sm muted mt1">Imported from the YouTube channel. ${held ? `<b class="b-warn">${held} awaiting your review</b> — hidden from the website because they make strong health or product claims (brief §07, §16). Check each one and publish it, or keep it held.` : 'All videos are reviewed.'}</p>
    <form class="grid md2 mt4" data-form="video-youtube"><p class="form-error" role="alert" tabindex="-1" hidden style="grid-column:1/-1"></p>
      <label class="f" style="grid-column:1/-1"><span>Add a video by its YouTube link</span><input type="url" name="url" required placeholder="https://www.youtube.com/watch?v=…"></label>
      <label class="f"><span>Topic</span><select name="cat">${uniq(S.videos.map(v => v.cat)).map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label class="f"><span>Pillar</span><select name="pillar"><option value="">— (Awakening)</option>${PILLARS.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}</select></label>
      <label class="f"><span>Title (optional — looked up automatically)</span><input type="text" name="title"></label><div style="align-self:end"><button class="btn xs">Add video</button></div></form>
    <div class="tablewrap mt4"><table><thead><tr><th></th><th>Title</th><th>Topic · pillar</th><th>Status</th><th></th></tr></thead><tbody>${vids.map(v => `<tr style="${v.archived ? 'opacity:.45' : ''}">
      <td>${v.youtubeId ? `<img src="https://i.ytimg.com/vi/${esc(v.youtubeId)}/default.jpg" alt="" width="64" height="48" loading="lazy" style="border-radius:4px">` : ''}</td>
      <td>${v.youtubeId ? `<a href="https://www.youtube.com/watch?v=${esc(v.youtubeId)}" target="_blank" rel="noopener">${esc(v.title)}</a>` : esc(v.title)}<div class="xs muted">${esc(v.length || '')}${v.year ? ' · ' + esc(v.year) : ''}</div></td>
      <td class="xs">${esc(v.cat)}${v.pillar ? ' · ' + v.pillar.toUpperCase() : ''}</td>
      <td>${v.status === 'review' ? `<span class="badge b-warn">Awaiting review</span><div class="xs muted mt1">${esc(v.reviewNote || '')}</div>` : '<span class="badge b-ok">On website</span>'}</td>
      <td class="xs" style="white-space:nowrap">${v.status === 'review' ? `<button class="btn xs" data-act="vid-publish" data-id="${v.id}">Publish</button>` : `<button class="linkbtn xs" data-act="vid-hold" data-id="${v.id}">Hold</button>`} · <button class="linkbtn xs" data-act="vid-archive" data-id="${v.id}">${v.archived ? 'Restore' : 'Archive'}</button></td></tr>`).join('')}</tbody></table></div></div>`; })()}`);

R['/admin/moderation'] = () => {
  const pend = S.laughs.filter(l => l.status === 'pending'), rep = S.posts.filter(p => p.reported && !p.removed);
  return adminNav() + page(`<h1>Moderation</h1><p class="muted mt2">Nothing from members is published without review. Check links before approving.</p>
  <h2 class="mt8">LAUGHOLOGY submissions (${pend.length})</h2><div class="stack mt3">${pend.map(l => `<div class="card p4"><div class="xs muted">${l.type} · ${esc(l.by)} · ${fmtDT(l.at)}</div><p class="mt1">${esc(l.text)}</p>${l.url ? `<p class="mono mt1">${esc(l.url)}</p>` : ''}${l.flag ? `<p class="xs b-warn mt1">⚠ ${esc(l.flag)}</p>` : ''}<div class="flex mt3"><button class="btn xs" data-act="mod-laugh" data-id="${l.id}" data-v="approved">Approve</button><button class="btn danger xs" data-act="mod-laugh" data-id="${l.id}" data-v="rejected">Reject</button></div></div>`).join('') || '<p class="sm muted">Queue empty.</p>'}</div>
  <h2 class="mt8">Reported community posts (${rep.length})</h2><div class="stack mt3">${rep.map(p => `<div class="card p4"><div class="xs muted">${esc(p.group)} · ${esc(p.by)} · ${fmtDT(p.at)}</div><p class="mt1">${esc(p.text)}</p>${p.reportReason ? `<p class="xs b-warn mt1">Reason: ${esc(p.reportReason)}</p>` : ''}<div class="flex mt3"><button class="btn ghost xs" data-act="mod-post" data-id="${p.id}" data-v="keep">Keep & dismiss report</button><button class="btn ghost xs" data-act="mod-post" data-id="${p.id}" data-v="signpost">Reply with signposting</button><button class="btn danger xs" data-act="mod-post" data-id="${p.id}" data-v="remove">Remove</button></div></div>`).join('') || '<p class="sm muted">No reports.</p>'}</div>`, 'mid');
};

R['/admin/partners'] = () => adminNav() + page(`<h1>Partner Collective</h1><p class="muted mt2">Add, feature, pause and remove partners. Paid and affiliate relationships are always disclosed publicly.</p>
  <div class="tablewrap mt6"><table><thead><tr><th>Partner</th><th>Category</th><th>Disclosure</th><th>Code</th><th>Clicks</th><th>Status</th></tr></thead><tbody>${S.partners.map(p => `<tr><td>${esc(p.name)}</td><td class="xs">${esc(p.cat)}</td><td class="xs">${p.paid ? 'Paid ' : ''}${p.affiliate ? 'Affiliate' : ''}${!p.paid && !p.affiliate ? '—' : ''}</td><td class="mono">${esc(p.code || '—')}</td><td>${p.clicks}</td><td><button class="btn ghost xs" data-act="partner-toggle" data-id="${p.id}">${p.active ? 'Pause' : 'Activate'}</button></td></tr>`).join('')}</tbody></table></div>
  <form class="card grid md2 mt6" data-form="partner"><h2 class="gold" style="grid-column:1/-1">Add partner</h2><label class="f"><span>Name</span><input type="text" name="name" required></label><label class="f"><span>Category</span><select name="cat">${uniq(PARTNERS.map(p => p.cat)).map(c => `<option>${esc(c)}</option>`).join('')}</select></label><label class="f" style="grid-column:1/-1"><span>Description</span><input type="text" name="desc" required></label><label class="f"><span>Discount code</span><input type="text" name="code"></label><div class="stack"><label class="chk"><input type="checkbox" name="paid"> Paid placement</label><label class="chk"><input type="checkbox" name="affiliate"> Affiliate link</label></div><div><button class="btn xs">Add partner</button></div></form>`);

R['/admin/rules'] = () => {
  const rs = RULESETS[S.settings.ruleset];
  return adminNav() + page(`<h1>Interpretation rules</h1><p class="muted mt2">Approved, version-controlled rules turn validated results into explanations, lesson links and programme templates. Every report stores the exact version used.</p>
  <div class="card mt6"><div class="flex between"><h2>Rule set <span class="mono gold">${esc(S.settings.ruleset)}</span></h2><span class="xs muted">Approved by ${esc(rs.approvedBy)} · ${rs.date}</span></div>
  <div class="tablewrap mt4"><table><thead><tr><th>ID</th><th>Rule</th><th>Lessons</th><th>Programme template</th><th>Flags</th></tr></thead><tbody>${rs.rules.map(r => `<tr><td class="mono">${r.id}</td><td>${esc(r.title)}<div class="xs muted mono">${esc(r.when.toString())}</div></td><td class="xs">${r.lessons.join(', ')}</td><td class="xs">${esc(r.prog)}</td><td>${r.supplement ? '<span class="badge b-warn">supplement</span> ' : ''}${r.review ? '<span class="badge b-bad">review</span>' : ''}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="card mt6"><h2>Regression tests</h2><p class="sm muted mt1">Fixed test cases run against the rule set before any new version is approved.</p><button class="btn ghost xs mt3" data-act="run-tests">Run test cases</button><div id="test-out" class="mt3"></div></div>
  <div class="card hl mt6 sm">Thresholds and supplement templates are <b>placeholders</b>. The final protocol, decision rules, professional oversight and escalation criteria are open decisions (brief §19) and need clinical sign-off before launch.</div>`, 'mid');
};

R['/admin/settings'] = () => adminNav() + page(`<h1>Settings</h1><p class="muted mt2">Prices, reminders and automation — editable without a developer.</p>
  <form class="card stack mt6" data-form="settings">
    <div class="grid md2"><label class="f"><span>DELTA Experience price (USD $)</span><input type="number" step="0.01" name="price" value="${S.settings.price}"></label><label class="f"><span>Voice note price (USD $)</span><input type="number" step="0.01" name="voicePrice" value="${S.settings.voicePrice}"></label>
    <label class="f"><span>Voice note question limit</span><input type="number" name="voiceQuestions" min="1" max="10" value="${S.settings.voiceQuestions}"></label><label class="f"><span>Voice note turnaround (shown to clients)</span><input type="text" name="voiceTurnaround" value="${esc(S.settings.voiceTurnaround)}"></label>
    <label class="f"><span>Renewal reminders — days before expiry (comma separated)</span><input type="text" name="reminderDays" value="${S.settings.reminderDays.join(', ')}"></label><label class="f"><span>Access per qualifying test</span><input type="text" value="${S.settings.accessMonths} months" disabled></label>
    <label class="f"><span>Minimum age to register</span><input type="number" name="minAge" min="16" max="99" value="${S.settings.minAge ?? 18}"></label></div>
    <fieldset class="stack" style="border:1px solid var(--border);border-radius:.75rem;padding:1rem"><legend class="sm gold">Social media links (shown as buttons in the footer and Community Centre)</legend>
      ${[['facebook', 'Facebook', 'https://www.facebook.com/yourpage'], ['instagram', 'Instagram', 'https://www.instagram.com/yourname'], ['tiktok', 'TikTok', 'https://www.tiktok.com/@yourname'], ['youtube', 'YouTube', 'https://www.youtube.com/@mineralman']].map(([k, l, ph]) => `<label class="f"><span>${l}</span><input type="url" name="social_${k}" placeholder="${ph}" value="${esc(S.settings.social?.[k] || '')}"></label>`).join('')}</fieldset>
    <label class="chk"><input type="checkbox" name="autoPublish" ${S.settings.autoPublish ? 'checked' : ''}> Auto-publish reports that pass validation and need no safety review</label>
    <button class="btn">Save settings</button></form>`, 'mid');

R['/admin/audit'] = () => adminNav() + page(`<div class="flex between"><h1>Audit log</h1><button class="btn ghost xs" data-act="export-audit">Export CSV</button></div>
  <div class="tablewrap mt6"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>${S.audit.map(a => `<tr><td class="xs">${fmtDT(a.at)}</td><td class="xs">${esc(a.actor)}</td><td>${esc(a.action)}</td><td class="sm muted">${esc(a.details)}</td></tr>`).join('')}</tbody></table></div>
  <h2 class="mt8">Communications sent</h2><div class="tablewrap mt3"><table><thead><tr><th>When</th><th>To</th><th>Channel</th><th>Message</th><th>Status</th></tr></thead><tbody>${S.outbox.slice(0, 60).map(o => `<tr><td class="xs">${fmtDT(o.at)}</td><td>${esc(o.to)}</td><td class="xs">${o.channel}</td><td class="sm">${esc(o.title)}</td><td class="xs">${esc(o.status || '')}</td></tr>`).join('')}</tbody></table></div>`);

R['/admin/assistant'] = () => adminNav() + page(`<h1>AI Assistant</h1><p class="muted mt2">${S.assistant === 'claude' ? 'Powered by Claude. ' : 'Offline mode — add an Anthropic API key on the server to switch on Claude. '}It knows every DELTA page and rule, reads live queues, clients and content, and prepares changes you confirm. It never makes clinical decisions${S.assistant === 'claude' ? ', and client health values are only shared with it if that setting is switched on' : ''}. Every question is logged.</p>
  <div class="card flush chat mt6"><div class="log" id="chatlog">${chatHTML('Try: “What is waiting for me today?”, “Tell me about Jo Rivera”, “Set the voice note price to $50”, “Publish Morgan\'s report”, “Mark Grace\'s sample received”.')}</div>
  <form data-form="assistant"><input type="text" name="q" placeholder="Ask, or tell me what to change…" autocomplete="off"><button class="btn">Send</button></form></div>`, 'mid');


function notFound() { return page(`<h1>Page not found</h1><p class="mt4"><a href="#/">Go home</a></p>`, 'narrow'); }

/* ───────────────────────── router ───────────────────────── */
function render() {
  document.body.classList.remove('menu-open');
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const parts = path.split('/').filter(Boolean);
  /* The platform has no homepage of its own: signed-in people open their portal (the feed); visitors go to the public website (or sign in on the server). */
  if (path === '/') {
    const u = me(); if (u) { location.replace(u.role === 'member' && !u.intake?.complete ? '#/welcome' : '#/centre/feed'); return; }
    if (STATIC) { location.replace('../'); return; }
    location.replace('#/login'); return;
  }
  let html;
  try {
  if (path.startsWith('/admin')) html = adminGuard(path) ?? (R[path] ? R[path](q) : notFound());
  else if (parts[0] === 'pillars' && parts[1]) html = pillarPage(parts[1]);
  else if (parts[0] === 'community') html = R['/community'](q, parts);
  else if (parts[0] === 'centre' && parts[1]) html = R['/centre/' + parts[1]] ? R['/centre/' + parts[1]](q, parts) : centreRoom(parts[1]);
  else if (parts[0] === 'pay') html = payPage(parts[1]);
  else html = R[path] ? R[path](q, parts) : notFound();
  /* Signed-in people always see the member tabs on member pages (e.g. the six pillars, Mineral Man). */
  if (me() && !path.startsWith('/admin') && !html.includes('class="member-bar"') && memberWhere(path)) html = portalNav() + html;
  /* The member portal opens once the DELTA Experience is paid for: a registered member who has never bought it sees the payment step instead. */
  { const u = me(); if (u && u.role === 'member' && !u.purchases.some(p => p.type !== 'voice') && MEMBER_PAGES.some(([to]) => to === path)) html = payGate(u); }
  } catch (e) { console.error(e); html = page(`<div class="card hl"><h1>This page didn’t load</h1><p class="muted mt3">Something went wrong showing this page. The rest of DELTA still works.</p><div class="flex mt6"><a class="btn" href="#/">Go to the homepage</a>${STATIC ? '<button class="btn ghost" data-act="start-fresh">Start the demo fresh</button>' : ''}</div><p class="xs muted mt4">Details: ${esc(e.message)}</p></div>`, 'narrow'); }
  document.body.dataset.route = parts[0] || 'home';
  document.body.classList.toggle('signed-in', !!me());
  document.getElementById('app').innerHTML = responsiveImages(`<a class="skip" href="#main" data-act="skip">Skip to content</a>${demobar()}${header()}${path.startsWith('/admin') || path === '/welcome' || me() ? '' : journeyBar(path)}${html}${footer()}${aiWidget(path)}`);
  document.title = 'DELTA — Awakening Human Potential';
  for (const id of ['chatlog', 'ailog']) { const log = document.getElementById(id); if (log) log.scrollTop = log.scrollHeight; }
  enhance(path);
  onRoute(path, q);
}
/* Photos get a phone-sized version (800px) and load lazily; the hero photo loads first. */
function responsiveImages(markup) {
  let first = true;
  return markup.replace(/<img src="brand\/(space|nourish|ground|move|release|rest)\.jpg"/g, (m, name) => {
    const hero = first && markup.indexOf(m) < markup.indexOf('</section>') && markup.includes('class="hero"'); first = false;
    return `<img src="brand/${name}.jpg" srcset="brand/${name}-800.jpg 800w, brand/${name}.jpg 1400w" sizes="${hero ? '100vw' : '(min-width: 768px) 50vw, 100vw'}" decoding="async" ${hero ? 'fetchpriority="high"' : 'loading="lazy"'}`;
  });
}
/* Assistant chat: light formatting (bold, line breaks, in-app links) on escaped text, plus change cards. */
const fmtChat = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(#\/[\w\-/?=&%]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>');
function chatHTML(emptyText) {
  return chatLog.map((m, i) => `<div class="msg ${m.role === 'user' ? 'user' : 'bot'}">${m.role === 'user' ? esc(m.text) : fmtChat(m.text)}</div>${(m.proposals || []).map((p, j) => `<div class="proposal ${p.state || ''}"><div class="sm"><b>Proposed change:</b> ${esc(p.summary)}</div>${p.state === 'done' ? '<div class="xs b-ok mt1">✓ Done</div>' : p.state === 'cancelled' ? '<div class="xs muted mt1">Cancelled</div>' : p.state === 'failed' ? `<div class="xs b-bad mt1">✕ ${esc(p.error || 'Failed')}</div>` : `<div class="flex mt2"><button class="btn xs" data-act="ai-confirm" data-m="${i}" data-p="${j}">Confirm</button><button class="btn ghost xs" data-act="ai-cancel" data-m="${i}" data-p="${j}">Cancel</button></div>`}</div>`).join('')}`).join('') || `<p class="sm muted">${emptyText}</p>`;
}
const pageContext = () => { const m = document.getElementById('main'); return { path: location.hash.slice(1) || '/', title: m?.querySelector('h1')?.textContent.trim() || '', text: (m?.innerText || '').replace(/\n{2,}/g, '\n').slice(0, 7000) }; };

/* Floating AI assistant, bottom-right on every screen — staff get admin help; members and visitors get answers about DELTA. */
let aiOpen = false;
function aiWidget(path) {
  const u = me();
  if (path === '/admin/assistant') return '';
  const staff = u && isStaff(u);
  const chips = staff ? ['What is waiting for me today?', 'Who is due to renew?', 'Summarise recent activity', 'Explain this page']
    : u ? ['When does my access end?', 'What should I do next?', 'How does renewal work?', 'Explain this page'] : ['How does DELTA work?', 'What is included?', 'Is HTMA a medical test?', 'Explain this page'];
  return `<button class="fab ${aiOpen ? 'on' : ''}" data-act="ai-toggle" aria-expanded="${aiOpen}" aria-controls="ai-drawer" aria-label="${aiOpen ? 'Close' : 'Open'} AI assistant"><span aria-hidden="true">${aiOpen ? '✕' : '✦'}</span></button>
  <section class="ai-drawer ${aiOpen ? 'open' : ''}" id="ai-drawer" aria-label="AI assistant" ${aiOpen ? '' : 'hidden'}>
    <header><b>✦ DELTA assistant</b><span class="xs muted">${S.assistant === 'claude' ? 'Powered by Claude' : 'Offline mode'} · knows every page · ${staff ? 'changes need your Confirm' : 'not medical advice'}</span></header>
    <div class="log" id="ailog">${chatHTML(staff ? 'Hi! Ask about any page or client, see what\'s waiting, or ask me to make a change — e.g. “set the price to $349” or “publish Morgan\'s report”. Nothing changes until you tap Confirm.' : 'Hi! Ask me anything about DELTA — how it works, the six pillars, membership, your report, the podcast and videos.')}</div>
    <div class="chips" style="padding:0 .75rem .5rem">${chips.map(c => `<button class="chip" data-act="ai-ask" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <form data-form="assistant" class="ai-form"><input type="text" name="q" placeholder="Ask the assistant…" autocomplete="off" aria-label="Message"><button class="btn xs">Send</button></form>
  </section>`;
}
/* Progressive enhancement after each render: responsive images, fade-ins, scroll reveals, focus & title. */
/* Motion: follows the device's reduce-motion setting unless the visitor chooses Play or Pause (saved in this browser). */
const deviceCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const motionPref = () => { try { return localStorage.getItem('delta_motion') || ''; } catch { return ''; } };
function applyMotion() { const m = motionPref(), h = document.documentElement; h.classList.toggle('motion-on', m === 'on'); h.classList.toggle('motion-off', m === 'off'); }
applyMotion();
const motionMoving = () => motionPref() === 'on' || (!deviceCalm && motionPref() !== 'off');
function motionButton(cls = '') { const moving = motionMoving(); return `<button class="motion-btn ${cls}" data-act="motion" aria-pressed="${!moving}">${moving ? '⏸ Pause motion' : '▶ Play animations'}</button>`; }
const reduceMotion = deviceCalm && motionPref() !== 'on';
let revealer = null, lastPath = null;
/* Animated titles: every page title rises in word by word; section headings glide in when scrolled to. */
function animateTitles() {
  const h1 = document.querySelector('main h1');
  if (h1 && !h1.dataset.anim && !h1.querySelector('.w, .tw')) {
    let i = 0; const out = [];
    h1.childNodes.forEach(n => {
      if (n.nodeType === 3) n.textContent.split(/(\s+)/).forEach(w => out.push(/^\s*$/.test(w) ? document.createTextNode(w) : Object.assign(document.createElement('span'), { className: 'tw', textContent: w, style: `--i:${i++}` })));
      else { const sp = document.createElement('span'); sp.className = 'tw'; sp.style.setProperty('--i', i++); sp.appendChild(n.cloneNode(true)); out.push(sp); }
    });
    h1.replaceChildren(...out); h1.dataset.anim = '1'; h1.classList.add('title-anim');
  }
  const hs = document.querySelectorAll('main h2:not(.h-anim)');
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('h-in'); io.unobserve(e.target); } }), { threshold: .2 }) : null;
  hs.forEach(h => { h.classList.add('h-anim'); io ? io.observe(h) : h.classList.add('h-in'); });
}
/* Arriving from the public front end with a chosen sign-up route (#/register?via=google|apple|microsoft|email):
   open that provider's sign-in straight away, or put the cursor in the email form. Runs once per arrival. */
function startVia(path) {
  const m = /[?&]via=(google|apple|microsoft|email)\b/.exec(location.hash);
  if (path !== '/register' || !m || me()) return;
  history.replaceState(null, '', location.pathname + location.search + location.hash.replace(/[?&]via=\w+/, ''));
  if (m[1] === 'email') { const n = document.querySelector('form[data-form=register] input[name=name]'); n?.scrollIntoView({ block: 'center' }); n?.focus(); return; }
  document.querySelector(`.btn.social.${m[1]}`)?.click();
}
function enhance(path) {
  animateTitles();
  setTimeout(() => startVia(path), 50);
  const main = document.getElementById('main');
  document.querySelectorAll('main img[srcset], .vthumb img').forEach(img => { if (!img.complete) { img.classList.add('fade'); img.addEventListener('load', () => img.classList.add('loaded'), { once: true }); } });
  if (!reduceMotion && 'IntersectionObserver' in window) {
    revealer?.disconnect();
    revealer = new IntersectionObserver(entries => {
      let n = 0;
      for (const e of entries) if (e.isIntersecting) { e.target.style.setProperty('--d', `${Math.min(n++, 6) * 70}ms`); e.target.classList.add('in'); revealer.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('main .card:not(.rise), main .kpi, main ol.steps li, main details, main section.band > .container > .flex').forEach(el => { el.classList.add('reveal'); revealer.observe(el); });
  }
  const h1 = main?.querySelector('h1');
  document.title = h1 && path !== '/' ? `${h1.textContent.trim()} — DELTA` : 'DELTA — Awakening Human Potential';
  if (lastPath !== null && lastPath !== path && main) { main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); }
  lastPath = path;
}
/* Side effects that belong to arriving on a page. */
let lastRoute = '';
function onRoute(path, q) {
  const key = path + JSON.stringify(q); if (key === lastRoute) return; lastRoute = key;
  if (path === '/account' && me()?.inbox.some(n => !n.read)) act('mark-read', {}, { refresh: false }).then(() => me()?.inbox.forEach(n => n.read = true));
  if (path === '/paid' && q.session_id) act('confirm-stripe', { sessionId: q.session_id });
}
function go(to) { if (location.hash === '#' + to) render(); else location.hash = to; window.scrollTo(0, 0); }
function toast(msg) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 350); }, 4200);
}
/* In-page dialog (native confirm/prompt and downloads are blocked in sandboxed hosts). */
function dialog({ title, body = '', input = null, value = '', ok = 'OK', onOk, wide = false, fields = null }) {
  document.querySelectorAll('[data-dialog]').forEach(x => x.remove());
  const d = document.createElement('div');
  d.dataset.dialog = '1';
  d.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);display:grid;place-items:center;z-index:300;padding:1rem';
  d.innerHTML = `<form class="card stack" style="width:100%;max-width:${wide ? '44rem' : '28rem'}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2 class="gold">${esc(title)}</h2>${body ? `<p class="sm muted">${esc(body)}</p>` : ''}
    ${fields ? fields.map(f => `<label class="f"><span>${esc(f.label)}</span><input type="${f.type || 'text'}" name="${esc(f.name)}" required value="${esc(f.value || '')}"></label>`).join('') : input === 'textarea' ? `<textarea class="code" rows="14" readonly>${esc(value)}</textarea>` : input ? `<input type="text" required value="${esc(value)}" aria-label="${esc(title)}">` : ''}
    <div class="flex">${onOk ? `<button class="btn">${esc(ok)}</button>` : ''}${input === 'textarea' ? '<button type="button" class="btn ghost" data-copy>Copy</button><button type="button" class="btn ghost" data-dl>Download</button>' : ''}<button type="button" class="btn ghost" data-close>${onOk ? 'Cancel' : 'Close'}</button></div></form>`;
  const close = () => d.remove();
  d.querySelector('[data-close]').onclick = close;
  d.addEventListener('click', e => { if (e.target === d) close(); });
  d.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const f = d.querySelector('form');
  f.addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); const i = f.querySelector('input'); close(); onOk && onOk(fields ? Object.fromEntries([...f.querySelectorAll('input')].map(x => [x.name, x.value.trim()])) : i ? i.value.trim() : true); });
  document.body.appendChild(d);
  (f.querySelector('input,textarea,button') || f).focus();
  return d;
}
function download(name, text, type = 'application/json') {
  const d = dialog({ title: name, body: 'Copy the data below, or download it as a file where your browser allows.', input: 'textarea', value: text, wide: true });
  d.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { d.querySelector('textarea').select(); toast('Select all and copy.'); } };
  d.querySelector('[data-dl]').onclick = () => { try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); } catch { toast('Downloads are blocked here — use Copy.'); } };
}

/* ───────────────────────── actions (buttons) ───────────────────────── */
const ds = el => el.dataset;
const A = {
  'prog-unit'(el) { progView.unit = el.dataset.v; const y = scrollY; render(); scrollTo(0, y); },
  'prog-min'(el) { progView.min = el.value; const y = scrollY; render(); scrollTo(0, y); },
  'start-fresh'() { try { Object.keys(localStorage).filter(k => k.startsWith('delta_')).forEach(k => localStorage.removeItem(k)); } catch { /* storage unavailable */ } location.hash = '#/'; location.reload(); },
  motion() { try { localStorage.setItem('delta_motion', motionMoving() ? 'off' : 'on'); } catch { /* storage unavailable */ } applyMotion(); render(); },
  menu(el) { const n = document.getElementById('mainnav'), open = n.classList.toggle('open'); document.body.classList.toggle('menu-open', open); el.setAttribute('aria-expanded', open); el.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); },
  skip(el, ev) { ev.preventDefault(); const m = document.getElementById('main'); m?.focus(); m?.scrollIntoView(); },
  nav(el) { go(el.dataset.to); },
  clock(el) { act('clock', { days: +el.dataset.days }); },
  reset() { dialog({ title: 'Reset demo?', body: 'All demo data goes back to the starting state, and you are signed out.', ok: 'Reset', onOk: () => act('reset') }); },
  login(el) { act('dev-login', { id: el.dataset.id }); },
  impersonate(el) { act('impersonate', { id: el.dataset.id }); },
  logout() { act('logout'); },
  'lesson-done'(el) { act('lesson-done', { key: el.dataset.key }); },
  practice(el) { act('practice', { i: +el.dataset.i, on: el.checked }); },
  'sample-sent'() { act('sample-sent'); },
  simulate() { act('simulate'); },
  play(el) { const bar = el.parentElement.querySelector('.track div'); const on = el.textContent === '▶'; el.textContent = on ? '❚❚' : '▶'; bar.style.transition = on ? 'width 30s linear' : 'none'; bar.style.width = on ? '100%' : getComputedStyle(bar).width; },
  raw(el) { const p = document.getElementById('raw-' + el.dataset.t); p.hidden = !p.hidden; },
  'partner-click'(el) { act('partner-click', { id: el.dataset.id }); },
  love(el) { act('love', { id: el.dataset.id }).then(r => r && load().then(render)); },
  'report-laugh'(el) { act('report-laugh', { id: el.dataset.id }); },
  'post-love'(el) { act('post-love', { id: el.dataset.id }).then(r => r && load().then(render)); },
  'post-report'(el) { dialog({ title: 'Report this post', body: 'Tell our team what concerns you.', input: 'text', ok: 'Report', onOk: reason => act('post-report', { id: el.dataset.id, reason }) }); },
  consent(el) { act('consent', { k: el.dataset.k, v: el.checked }); },
  export() { act('export', {}, { refresh: false }); },
  'delete-request'() { dialog({ title: 'Request deletion?', body: 'Our team will confirm what can be deleted under the retention policy.', ok: 'Send request', onOk: () => act('delete-request') }); },
  'set-role'(el) { act('set-role', { id: el.dataset.id, role: el.value }); },
  'set-stage'(el) { act('set-stage', { id: el.dataset.id, stage: el.value }); },
  'set-expiry'(el) { const u = user(el.dataset.id), date = el.value; if (!date) return; dialog({ title: `Change ${u.name}'s expiry`, body: 'Give a reason — it is written to the audit log.', input: 'text', ok: 'Save', onOk: reason => act('set-expiry', { id: u.id, date, reason }) }); el.value = u.expiresAt ? new Date(u.expiresAt).toISOString().slice(0, 10) : ''; },
  'sample-received'(el) { act('sample-received', { id: el.dataset.id }); },
  'fill-lab'(el) { const ta = document.querySelector('textarea[name=data]'); ta.value = el.dataset.k === 'clean' ? Domain.demoLab() : el.dataset.k === 'toxic' ? Domain.demoLab({ Ca: 50, Mg: 5, Na: 25, K: 8, Zn: 15, Cu: 2 }).replace('Pb, 0.02', 'Pb, 0.31') : 'Ca, 62, mg%\nMg, 3.2, mg%\nNa, 180, ppm\nK, 8, mg%\nZn, sixteen, mg%\nPb, 0.02, mg%'; },
  'reject-lab'(el) { dialog({ title: 'Reject and request a new sample?', body: 'The client is told a replacement kit is on its way.', ok: 'Reject', onOk: () => act('reject-lab', { id: el.dataset.id }) }); },
  publish(el) { act('publish', { userId: el.dataset.u, testId: el.dataset.t }); },
  'pick-client'(el) { chartDraft = null; go('/admin/analyses?u=' + el.value); },
  'chart-input'(el) {
    const f = el.form, u = user(f.dataset.u), t = u.tests.find(x => x.id === f.dataset.t);
    const ms = t.minerals.map((m, i) => ({ ...m, value: +f[`${i}.value`].value, low: +f[`${i}.low`].value, high: +f[`${i}.high`].value }));
    chartDraft = { u: u.id, minerals: ms };
    document.getElementById('live-chart').innerHTML = rangeChart(ms, `Latest reading for ${u.name}`);
  },
  'ep-access'(el) { act('ep-access', { id: el.dataset.id }); },
  'ep-feature'(el) { act('ep-feature', { id: el.dataset.id }); },
  'ep-archive'(el) { act('ep-archive', { id: el.dataset.id }); },
  'centre-remove'(el) { dialog({ title: 'Remove this item?', body: 'It disappears from the Community Centre.', ok: 'Remove', onOk: () => act('centre-remove', { id: el.dataset.id }) }); },
  'vid-publish'(el) { act('vid-publish', { id: el.dataset.id }); },
  'vid-hold'(el) { act('vid-hold', { id: el.dataset.id }); },
  yt(el) {
    const id = el.dataset.id; if (!/^[\w-]{11}$/.test(id)) return;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`;
    f.title = el.getAttribute('aria-label') || 'Video'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true; f.className = 'vframe';
    el.replaceWith(f); f.focus();
  },
  'video-sort'(el) { const [path, qs] = location.hash.slice(1).split('?'); const p = new URLSearchParams(qs || ''); el.value ? p.set('sort', el.value) : p.delete('sort'); p.delete('n'); go(path + (p.toString() ? '?' + p : '')); },
  'vid-access'(el) { act('vid-access', { id: el.dataset.id }); },
  'vid-archive'(el) { act('vid-archive', { id: el.dataset.id }); },
  'mod-laugh'(el) { act('mod-laugh', { id: el.dataset.id, v: el.dataset.v }); },
  'mod-post'(el) { act('mod-post', { id: el.dataset.id, v: el.dataset.v }); },
  'partner-toggle'(el) { act('partner-toggle', { id: el.dataset.id }); },
  async 'run-tests'() {
    const r = await act('run-tests', {}, { refresh: false }); if (!r) return;
    document.getElementById('test-out').innerHTML = r.results.map(c => `<div class="sm ${c.pass ? 'b-ok' : 'b-bad'}">${c.pass ? '✓' : '✕'} ${esc(c.name)} — expected [${c.expect.join(', ')}], got [${c.got.join(', ')}]</div>`).join('');
  },
  'ai-toggle'() { aiOpen = !aiOpen; render(); if (aiOpen) document.querySelector('#ai-drawer input')?.focus(); },
  async 'ai-confirm'(el) {
    const p = chatLog[+el.dataset.m]?.proposals?.[+el.dataset.p]; if (!p || p.state) return;
    el.disabled = true;
    const r = await act(p.action, p.params, { refresh: true });
    p.state = r ? 'done' : 'failed'; if (!r) p.error = lastError;
    render();
  },
  'ai-cancel'(el) { const p = chatLog[+el.dataset.m]?.proposals?.[+el.dataset.p]; if (p) { p.state = 'cancelled'; render(); } },
  'ai-ask'(el) { const f = document.querySelector('#ai-drawer form'); f.q.value = el.dataset.q; f.requestSubmit(); },
  async 'read-doc'(el) {
    const box = document.getElementById('doc-summary'), f = el.files[0]; if (!f) return;
    box.innerHTML = '<p class="sm muted">Reading ' + esc(f.name) + '…</p>';
    const r = await act('read-document', { file: await fileToB64(f) }, { refresh: false });
    if (!r) { box.innerHTML = `<p class="sm b-bad">${esc(lastError || 'Could not read that file.')}</p>`; return; }
    const x = r.extract, form = el.form;
    form.data.value = x.lines || '';
    if (x.name) form.name.value = x.name;
    if (x.name) { const m = [...form.u.options].find(o => o.textContent.toLowerCase().startsWith(x.name.toLowerCase())); if (m) form.u.value = m.value; }
    box.innerHTML = `<div class="inner sm"><b class="gold">Read ${x.found.length} value${x.found.length === 1 ? '' : 's'} from ${esc(f.name)}</b>${x.name ? ` · patient <b>${esc(x.name)}</b>` : ''}
      ${x.missing.length ? `<div class="xs muted mt1">Not found in the document: ${x.missing.map(esc).join(', ')}</div>` : ''}
      ${(x.notes || []).map(n => `<div class="xs b-warn mt1">⚠ ${esc(n)}</div>`).join('')}
      <div class="xs muted mt1">Check the values below, then press <b>Validate & process</b>.</div></div>`;
  },
  'social-off'(el) {
    const p = el.dataset.p, key = p.toLowerCase();
    const sample = { google: ['Jamie Rivers', 'jamie.rivers@gmail.com'], apple: ['Alex Kim', 'alex.kim@icloud.com'], microsoft: ['Sam Lee', 'sam.lee@outlook.com'] }[key];
    dialog({ title: `Continue with ${p} (demo)`, body: `On the live site this opens ${p}'s secure sign-in page, where the person picks their account — no form to fill in. In this demo, choose the ${p} account to use:`,
      fields: [{ name: 'name', label: 'Name on the account', value: sample[0] }, { name: 'email', label: `${p} email`, value: sample[1], type: 'email' }], ok: `Continue with ${p}`,
      onOk: v => act('demo-social', { provider: key, ...v }) });
  },
  'resend-verification'() { act('resend-verification', {}, { refresh: false }); },
  'pay-test'(el) { el.disabled = true; act('pay-test', { orderId: el.dataset.id, method: el.dataset.m }).finally(() => { el.disabled = false; }); },
  'pay-method'(el) { payMethod = el.dataset.m; render(); },
};

/* ───────────────────────── forms ───────────────────────── */
const obj = d => Object.fromEntries(d.entries());
const F = {
  join(f, d) { const b = obj(d); return act('checkout', { ...b, voice: !!b.voice, terms: !!b.terms, marketing: !!b.marketing }); },
  'login-email'(f, d) { return act('login-request', { email: d.get('email') }, { refresh: false }).then(async r => { if (!r) return; if (r.go) { await load(); go(r.go); return; } loginSent = d.get('email'); render(); }); },
  async 'member-upload'(f, d) { const file = await fileToB64(d.get('file')); return act('member-upload', { file }); },
  async 'import-members'(f, d) {
    const file = d.get('csv'); if (!file || !file.size) return;
    const r = await act('import-members', { csv: await file.text() }, { refresh: true });
    if (r?.report) dialog({ title: 'CSV import results', body: r.report.map(x => `${x.email}: ${x.result}`).join('\n') });
    return r;
  },
  register(f, d) { const b = obj(d); return act('register', { ...b, terms: !!b.terms, marketing: !!b.marketing }); },
  profile(f, d) { return act('profile', obj(d)); },
  intake(f, d) { const b = obj(d); return act('intake', { ...b, edu: !!b.edu, consent: !!b.consent }); },
  laugh(f, d) { const b = obj(d); return act('laugh', { ...b, anon: !!b.anon }); },
  post(f, d) { return act('post', { group: f.dataset.group, text: d.get('text'), anon: !!d.get('anon') }); },
  reply(f, d) { return act('reply', { id: f.dataset.id, text: d.get('text') }); },
  'group-search'(f, d) { go(`/community/${f.dataset.group}?q=${encodeURIComponent(d.get('q'))}`); },
  'podcast-search'(f, d) { go(`/podcast?q=${encodeURIComponent(d.get('q'))}`); },
  contact(f, d) { return act('contact', obj(d), { refresh: false }).then(r => r && f.reset()); },
  voice(f, d) { return act('voice-checkout', { questions: Array.from({ length: S.settings.voiceQuestions }, (_, i) => d.get('q' + i) || '') }); },
  async upload(f, d) { const pdf = await fileToB64(d.get('pdf')); return act('upload', { userId: d.get('u'), name: d.get('name'), data: d.get('data'), pdf }); },
  fix(f, d) { const values = {}; [...MINERALS, ...TOXIC].forEach(m => values[m.name] = d.get(m.name)); return act('fix', { userId: f.dataset.u, values, note: d.get('note') }); },
  safety(f, d, sub) { return act('safety', { userId: f.dataset.u, decision: sub?.value || 'clear', note: d.get('note') }); },
  'report-edit'(f, d) { return act('report-edit', { userId: f.dataset.u, testId: f.dataset.t, ...obj(d) }); },
  chart(f, d, sub) {
    const u = user(f.dataset.u), t = u.tests.find(x => x.id === f.dataset.t);
    const minerals = t.minerals.map((_, i) => ({ value: d.get(`${i}.value`), low: d.get(`${i}.low`), high: d.get(`${i}.high`) }));
    const sections = Object.fromEntries(['patterns', 'ratios', 'guide', 'nextStep'].map(k => [k, d.get(k)]));
    chartDraft = null;
    return act('chart', { userId: u.id, testId: t.id, minerals, sections, mode: sub?.value });
  },
  async 'voice-deliver'(f, d) { const audio = await fileToB64(d.get('audio')); return act('voice-deliver', { id: f.dataset.id, transcript: d.get('transcript'), refer: !!d.get('refer'), audio }); },
  lesson(f, d) { return act('lesson', { id: f.dataset.id, ...obj(d) }); },
  story(f, d) { return act('story', obj(d)); },
  episode(f, d) { return act('episode', obj(d)); },
  video(f, d) { return act('video', obj(d)); },
  'video-youtube'(f, d) { return act('video-youtube', obj(d)).then(r => { if (r) f.reset(); return r; }); },
  'video-search'(f, d) { const [path, qs] = location.hash.slice(1).split('?'); const p = new URLSearchParams(qs || ''); const t = d.get('q'); t ? p.set('q', t) : p.delete('q'); p.delete('n'); go('/mineral-man' + (p.toString() ? '?' + p : '')); },
  partner(f, d) { const b = obj(d); return act('partner', { ...b, paid: !!b.paid, affiliate: !!b.affiliate }); },
  settings(f, d) { const b = obj(d); return act('settings', { ...b, autoPublish: !!b.autoPublish }); },
  async assistant(f, d) {
    const q = (d.get('q') || '').trim(); if (!q) return;
    const history = chatLog.slice(-10).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text }));
    chatLog.push({ role: 'user', text: q }); chatLog.push({ role: 'bot', text: '…' }); render();
    const r = await act('assistant', { q, history, page: pageContext() }, { refresh: false });
    chatLog[chatLog.length - 1] = r ? { role: 'bot', text: r.reply, proposals: r.proposals || [] } : { role: 'bot', text: 'Sorry — that request failed. ' + (lastError || '') };
    render(); document.querySelector('#ai-drawer input, form[data-form=assistant] input')?.focus();
    return r;
  },

};

/* ───────────────────────── wiring ───────────────────────── */
let chartDraft = null, loginSent = '', demoOpen = false;
document.addEventListener('toggle', ev => { if (ev.target.classList?.contains('demotools')) demoOpen = ev.target.open; }, true);
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
  const fn = A[el.dataset.act]; if (fn) { if (el.tagName === 'A') ev.preventDefault(); fn(el, ev); }
});
document.addEventListener('change', ev => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  if (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'date' || el.type === 'file') { const fn = A[el.dataset.act]; if (fn) fn(el, ev); }
});
document.addEventListener('input', ev => { const el = ev.target; if (el.dataset?.act === 'chart-input') A['chart-input'](el); });
document.addEventListener('submit', async ev => {
  const f = ev.target.closest('form[data-form]'); if (!f) return;
  ev.preventDefault();
  const fn = F[f.dataset.form]; if (!fn) return;
  const btns = f.querySelectorAll('button'); btns.forEach(b => b.disabled = true);
  const errBox = f.querySelector('.form-error'); if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
  f.classList.add('busy'); lastError = '';
  try { const r = await fn(f, new FormData(f), ev.submitter); if (r === null && errBox && lastError && document.contains(f)) { errBox.textContent = lastError; errBox.hidden = false; errBox.focus(); } }
  finally { f.classList.remove('busy'); btns.forEach(b => b.disabled = false); }
});
document.addEventListener('error', ev => { if (ev.target.matches?.('.vthumb img')) ev.target.style.visibility = 'hidden'; }, true);
let syTick = false;
/* (the scroll parallax on the starfield was removed: the background is static for speed) */
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
/* start once every script on the page (e.g. centre.js) has run */
const domReady = new Promise(r => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', r, { once: true }) : r()));
Promise.all([load(), domReady]).then(render).catch(e => { console.error(e); document.getElementById('app').innerHTML = `<main class="page"><div class="narrow card"><h1>DELTA didn’t start</h1><p class="muted mt2">This browser couldn’t load DELTA. Tap “Start fresh” — and if that doesn’t help, update the browser or try Chrome or Safari.</p><div class="flex mt6"><button class="btn" data-act="start-fresh">Start fresh</button></div><p class="xs muted mt4">Details: ${esc(e.message)} · ${esc(navigator.userAgent)}</p></div></main>`; });
