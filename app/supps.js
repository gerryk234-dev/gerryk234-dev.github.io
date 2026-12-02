/* DELTA · the daily supplement plan — what to take in the morning, at lunch and at dinner. A practitioner sets or
   confirms it (Admin → Members, or the admin AI assistant), a first draft can come automatically from the results,
   and the client can edit their own. Ticks are saved for today. */
'use strict';
const SUPP_SLOTS = [['morning', '🌅', 'Morning'], ['lunch', '☀', 'Lunch'], ['dinner', '🌙', 'Dinner']];
const suppSource = p => !p ? '' : p.by === 'ai' ? `Drafted from your results · ${p.approved ? 'confirmed by your practitioner' : 'waiting for your practitioner to confirm the doses'}`
  : p.by === 'member' ? `Edited by you · ${fmtDate(p.at)}${p.approved ? '' : ' · not yet checked by a practitioner'}` : `Set by ${esc(p.byName || 'your practitioner')} · ${fmtDate(p.at)}`;

/* The editor: existing rows plus three empty ones (blank names are ignored). */
function suppEditor(p, form, extra = '') {
  const rows = [...(p?.items || []), {}, {}, {}];
  return `<form class="stack mt4 supp-edit" data-form="${form}"${extra}><p class="form-error" role="alert" tabindex="-1" hidden></p>
    ${rows.map((r, i) => `<fieldset class="se-row"><legend class="xs gold">${r.name ? esc(r.name) : 'Add a supplement'}</legend>
      <div class="se-grid"><label class="f"><span>Name</span><input name="name_${i}" value="${esc(r.name || '')}" maxlength="80" placeholder="e.g. Magnesium"></label>
      <label class="f"><span>Amount</span><input name="dose_${i}" value="${esc(r.dose || '')}" maxlength="60" placeholder="e.g. 1 capsule"></label></div>
      <div class="se-when">${SUPP_SLOTS.map(([k, ic, l]) => `<label class="chk"><input type="checkbox" name="when_${i}_${k}" ${(r.when || []).includes(k) ? 'checked' : ''}> ${ic} ${l}</label>`).join('')}</div>
      <label class="f"><span>Note (optional)</span><input name="note_${i}" value="${esc(r.note || '')}" maxlength="200" placeholder="e.g. with food"></label></fieldset>`).join('')}
    <button class="btn">Save plan</button></form>`;
}

/* Today: the plan by time of day, with ticks. */
function suppCard(u) {
  if (!u || u.role !== 'member') return '';
  const p = u.supps, done = (u.suppDone || {})[todayKey()] || [];
  const slot = ([k, ic, l]) => { const its = (p?.items || []).filter(i => i.when.includes(k));
    return `<div class="supp-slot"><h3><span aria-hidden="true">${ic}</span> ${l}</h3>${its.length ? its.map(i => `<label class="chk supp-item"><input type="checkbox" data-act="supp-tick" data-key="${i.id}:${k}" ${done.includes(i.id + ':' + k) ? 'checked' : ''}><span><b>${esc(i.name)}</b>${i.dose ? ` · ${esc(i.dose)}` : ''}${i.note ? `<span class="xs muted" style="display:block">${esc(i.note)}</span>` : ''}</span></label>`).join('') : '<p class="xs muted">Nothing at this time.</p>'}</div>`; };
  const total = (p?.items || []).reduce((n, i) => n + i.when.length, 0);
  return `<section class="container centre-sec" id="my-supps"><div class="card supp-card">
    <div class="flex between"><h2 class="lined" style="font-size:1.25rem">💊 My minerals &amp; supplements</h2>${total ? `<span class="pill xs">${done.length} of ${total} today</span>` : ''}</div>
    ${p && p.items.length ? `<p class="xs muted mt2">${suppSource(p)}</p><div class="supp-slots mt4">${SUPP_SLOTS.map(slot).join('')}</div>`
      : `<p class="sm muted mt3">Your daily plan appears here once your results are in and your practitioner has set it. You can also add what you already take.</p>`}
    <details class="mt4"><summary class="sm gold">✎ ${p && p.items.length ? 'Edit my plan' : 'Add what I take'}</summary>${suppEditor(p, 'supps-save')}<p class="xs muted mt2">Changes are shown to your practitioner. Please don’t change doses they set without asking them.</p></details>
    <p class="xs muted mt3">Educational guidance, not a prescription. Check with your GP or pharmacist before starting supplements, especially if you take medicines, are pregnant or have a health condition.</p></div></section>`;
}

/* Admin → Members: the client's plan, confirm a draft, or set it. */
function suppAdmin(u) {
  if (u.role !== 'member') return '';
  const p = u.supps;
  return `<details class="mt3 is-sheet"><summary class="sm"><b>Supplement plan</b> — ${p && p.items.length ? `${p.items.length} item(s) · ${p.by === 'ai' ? 'AI draft' : p.by === 'member' ? 'edited by client' : 'set by ' + esc(p.byName || 'practitioner')}${p.approved ? '' : ' · <span class="gold">needs checking</span>'}` : 'not set'}</summary>
    ${p && !p.approved && p.items.length ? `<button class="btn xs mt3" data-act="supps-approve" data-id="${u.id}">Confirm this plan as it is</button>` : ''}
    ${suppEditor(p, 'admin-supps', ` data-id="${u.id}"`)}</details>`;
}

Object.assign(A, { 'supp-tick'(el) { act('supp-tick', { key: el.dataset.key, on: el.checked }); },
  'supps-approve'(el) { act('supps-approve', { id: el.dataset.id }); } });
Object.assign(F, { 'supps-save'(f, d) { return act('supps-save', obj(d)); }, 'admin-supps'(f, d) { return act('admin-supps', { ...obj(d), id: f.dataset.id }); } });
