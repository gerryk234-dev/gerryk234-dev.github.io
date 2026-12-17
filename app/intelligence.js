/* DELTA Mineral Intelligence — practitioner workspace (draft → edit → approve) and the client's approved report.
   The drafting itself happens on the server (server/mineral-intelligence.js), following Will Houghton's
   DELTA Mineral Method knowledge base. Nothing reaches the client until a practitioner approves it. */
'use strict';

/* Small, safe Markdown renderer for the report: headings, tables, lists, bold/italic, paragraphs. Escapes first. */
function mdToHtml(md) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>');
  const lines = String(md || '').replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { const n = Math.min(m[1].length + 1, 6); out.push(`<h${n} class="mi-h${m[1].length}">${inline(m[2])}</h${n}>`); continue; }
    if (/^\s*\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]); i--;
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const body = rows.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
      out.push(`<div class="tablewrap mt3"><table><thead><tr>${cells(body[0]).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(l)) {
      const items = []; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, '')); i--;
      out.push(`<ul class="mi-list">${items.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`); continue;
    }
    const para = [l]; while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|\s*\||\s*[-*]\s)/.test(lines[i + 1])) para.push(lines[++i]);
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return `<div class="mi-doc">${out.join('')}</div>`;
}

const completeTest = t => (t.minerals || []).length && t.minerals.every(m => m.value != null);

R['/admin/intelligence'] = (q = {}) => {
  const rows = allTests().filter(({ t }) => completeTest(t)).sort((a, b) => (b.t.receivedAt || b.t.created || 0) - (a.t.receivedAt || a.t.created || 0));
  const sel = rows.find(x => x.t.id === q.t) || null;
  const stateOf = t => !t.mi ? ['Not drafted', 'muted'] : t.mi.status === 'approved' ? ['Approved', 'b-ok'] : ['Draft — needs approval', 'gold'];
  if (!sel) return adminNav() + page(`<h1>Mineral Intelligence</h1>
    <p class="muted mt2">Write each client's <b>DELTA Mineral Intelligence</b> assessment from their HTMA results, following the DELTA Mineral Method knowledge base: toxic metals first, the six key ratios second, then mineral findings, a conclusion and the required disclaimer. A first test gives an <b>Initial assessment</b>; a later test is compared with the one before as a <b>Retest assessment</b>.</p>
    <div class="card hl mt4 sm"><b>How it works:</b> 1. Draft · 2. Read and edit (client report and your private review) · 3. Approve. The client sees the report under <b>My report</b> only after you approve it. ${S.miMode === 'claude' ? 'Drafts are written by Claude using the DELTA skill.' : 'Drafts here are prepared from the DELTA rules. With the AI switched on for the live site, Claude writes the full narrative using the same skill.'}</div>
    ${rows.length ? `<div class="tablewrap mt6"><table><thead><tr><th>Client</th><th>Test</th><th>Type</th><th>Assessment</th><th></th></tr></thead><tbody>${rows.map(({ u, t }) => {
      const n = u.tests.filter(completeTest).findIndex(x => x.id === t.id); const [lbl, cls] = stateOf(t);
      return `<tr><td>${esc(u.name)}</td><td class="xs">${fmtDate(t.receivedAt || t.created)} · ${stageLabel(t.status)}</td><td class="xs">${n > 0 ? 'Retest' : 'Initial'}</td><td><span class="badge ${cls}">${lbl}</span></td><td><a class="btn ghost xs" href="#/admin/intelligence?t=${t.id}">${t.mi ? 'Open' : 'Start'}</a></td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="card mt6 muted">No complete results yet. Add results under <a href="#/admin/upload">Lab upload</a>.</div>'}`, 'mid');

  const { u, t } = sel, mi = t.mi;
  const [lbl, cls] = stateOf(t);
  return adminNav() + page(`<p class="xs"><a href="#/admin/intelligence">← All clients</a></p>
    <div class="flex between mt2"><h1>${esc(u.name)}</h1><span class="badge ${cls}">${lbl}</span></div>
    <p class="xs muted mt1">Test ${fmtDate(t.receivedAt || t.created)} · ${stageLabel(t.status)}${mi ? ` · drafted ${fmtDate(mi.at)} by ${esc(mi.by)} (${mi.mode === 'claude' ? 'Claude + DELTA skill' : 'DELTA rules'})` : ''}${mi?.approvedBy ? ` · approved by ${esc(mi.approvedBy)}` : ''}</p>
    <div class="mt4">${rangeChart(t.minerals, 'Results used for this assessment')}</div>
    ${!mi ? `<div class="card mt6 center"><p class="muted">No assessment yet for this test.</p><button class="btn mt4" data-act="mi-draft" data-u="${u.id}" data-t="${t.id}">✦ Draft the DELTA Mineral Intelligence report</button></div>` : `
    ${mi.note ? `<p class="sm b-warn mt4">${esc(mi.note)}</p>` : ''}
    <div class="grid md2 mt6" style="align-items:start">
      <section class="card"><div class="label">Client report — preview</div><div class="mt3 mi-preview">${mdToHtml(mi.client)}</div></section>
      <section class="card hl"><div class="label">Practitioner-only review <span class="xs muted">(never shown to the client)</span></div><div class="mt3 sm">${mdToHtml(mi.review)}</div></section>
    </div>
    <details class="card mt6"${q.edit ? ' open' : ''}><summary><b>Edit the text</b> <span class="xs muted">— Markdown: # headings, | tables |, - lists, **bold**</span></summary>
      <form class="stack mt4" data-form="mi-save" data-u="${u.id}" data-t="${t.id}">
        <label class="f"><span>Client report</span><textarea class="code" name="client" rows="22">${esc(mi.client)}</textarea></label>
        <label class="f"><span>Practitioner-only review</span><textarea class="code" name="review" rows="8">${esc(mi.review)}</textarea></label>
        <button class="btn ghost">Save draft</button></form></details>
    <div class="flex mt6">${mi.status === 'approved' ? '<span class="sm b-ok">✓ Approved — visible to the client under My report' + (t.status === 'published' ? '' : ' once their results are published') + '.</span>' : `<button class="btn" data-act="mi-approve" data-u="${u.id}" data-t="${t.id}">Approve for the client</button>`}
      <button class="btn ghost xs" data-act="mi-draft" data-u="${u.id}" data-t="${t.id}" data-force="1">↻ Re-draft</button></div>`}`, 'wide');
};

Object.assign(A, {
  async 'mi-draft'(el) {
    if (el.dataset.force && !confirm('Replace the current text with a new draft?')) return;
    el.disabled = true; const was = el.textContent; el.textContent = 'Drafting…';
    await act('mi-draft', { userId: el.dataset.u, testId: el.dataset.t, force: !!el.dataset.force });
    el.disabled = false; el.textContent = was;
  },
  'mi-approve'(el) { act('mi-approve', { userId: el.dataset.u, testId: el.dataset.t }); },
});
Object.assign(F, { 'mi-save'(f, d) { return act('mi-save', { userId: f.dataset.u, testId: f.dataset.t, ...obj(d) }); } });

/* Shown on the client's My report page once approved. */
function miClientCard(t) {
  if (!t || !t.mi || !t.mi.client) return '';
  return `<section class="card mt6 mi-client"><div class="flex between"><h2 class="gold">Your DELTA Mineral Intelligence assessment</h2><button class="btn ghost xs" data-act="print">🖨 Print</button></div>
    <p class="xs muted mt1">Written for you and approved by ${esc(t.mi.approvedBy || 'your practitioner')} on ${fmtDate(t.mi.approvedAt)}.</p><div class="mt4">${mdToHtml(t.mi.client)}</div></section>`;
}
