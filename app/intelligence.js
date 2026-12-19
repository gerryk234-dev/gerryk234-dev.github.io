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

/* Sub-pages: ?view=bench|learn|customers|ai, ?run=<test-bench run id>, ?t=<test id>. */
const miTabs = cur => `<nav class="chips mt4" aria-label="Mineral Intelligence">${[['', 'Clients'], ['bench', 'Test bench'], ['learn', 'What the AI has learned'], ...(S.demo ? [['customers', 'Test customers']] : []), ['ai', `AI: ${S.mi?.ai.on ? 'on' : 'off'}`]].map(([v, l]) => `<a class="chip${cur === v ? ' on' : ''}" style="text-decoration:none" href="#/admin/intelligence${v ? `?view=${v}` : ''}">${l}</a>`).join('')}</nav>`;
const miHead = cur => `<h1>Mineral Intelligence</h1><p class="xs muted mt1">DELTA Mineral Method knowledge base ${esc(S.mi?.skillVersion || '')} · practitioner Will Houghton · ${S.mi?.ai.on ? '<span class="b-ok">Claude writes the drafts</span>' : 'rules-only drafts (AI off)'}</p>${miTabs(cur)}`;

function miAiView() {
  const ai = S.mi?.ai || {};
  return `<section class="card mt6"><h2>${ai.on ? '✓ The AI is on' : 'Switch the AI on'}</h2>
    ${ai.browser ? `<p class="sm mt2">This demo runs entirely in your browser — there is no DELTA server yet, so no AI key can be built into a public website (anyone could copy it). To test the real AI now, paste <b>your own Anthropic API key</b> here. It is stored <b>only in this browser</b>, is never saved in DELTA's data or the website's files, and is sent only to Anthropic (api.anthropic.com). Each person (e.g. Will) adds it on their own device. Remove it any time.</p>
    <p class="xs muted mt2">Get a key at console.anthropic.com → API keys. When DELTA goes live on its own server, the key moves to the server and this box disappears.</p>
    <form class="stack mt4" data-form="ai-key"><label class="f"><span>Anthropic API key${ai.keySet ? ' (one is saved — leave empty to keep it)' : ''}</span><input name="key" type="password" autocomplete="off" placeholder="sk-ant-…" ${ai.keySet ? '' : 'required'}></label>
      <label class="chk"><input type="checkbox" name="health" ${ai.health || !ai.keySet ? 'checked' : ''}> Allow test results and intake details to be sent to Claude (needed for report drafts). Use test customers or anonymised reports while testing.</label>
      <div class="flex"><button class="btn">${ai.keySet ? 'Update' : 'Switch the AI on'}</button>${ai.keySet ? '<button type="button" class="btn ghost" data-act="ai-key-clear">Remove the key from this browser</button>' : ''}</div></form>`
    : `<p class="sm mt2">On the live server the AI is set by the administrator: <code>ANTHROPIC_API_KEY</code>, and <code>AI_HEALTH_DATA=1</code> to allow health data to be sent. Currently: key ${ai.keySet ? 'set' : 'not set'}, health data ${ai.health ? 'allowed' : 'not allowed'}.</p>`}
    <div class="card hl mt6 sm"><b>What the AI does once it's on</b><ul class="mi-list mt2"><li>Writes each Mineral Intelligence draft with Claude, following Will's CLAUDE.md instructions and the full DELTA Mineral Method knowledge base, plus the lessons it has learned.</li><li>After Will edits and approves a report, it suggests short lessons from his changes. Will accepts or rejects each one — nothing changes by itself.</li><li>The assistant (✦ button) knows the knowledge base, the lessons and the live queues, and can prepare jobs — draft reports, approve, publish, mark samples, save lessons — for a person to confirm with one tap.</li></ul></div></section>`;
}

function miBenchView(q) {
  const runs = S.mi?.bench || [], run = runs.find(r => r.id === q.run);
  if (run) return `<p class="xs"><a href="#/admin/intelligence?view=bench">← Test bench</a></p>
    <div class="flex between mt2"><h2>${esc(run.label)}</h2><span class="badge ${run.mode === 'claude' ? 'b-ok' : 'muted'}">${run.mode === 'claude' ? 'Claude + DELTA skill' : 'DELTA rules (offline)'}</span></div>
    <p class="xs muted mt1">${fmtDate(run.at)} · by ${esc(run.by)} · values read: ${esc(run.values)}</p>
    ${run.note ? `<p class="sm b-warn mt3">${esc(run.note)}</p>` : ''}${(run.warnings || []).length ? `<p class="xs b-warn mt2">Check: ${run.warnings.map(esc).join(' · ')}</p>` : ''}
    <div class="grid md2 mt6" style="align-items:start"><section class="card"><div class="label">Client report</div><div class="mt3">${mdToHtml(run.client)}</div></section>
      <section class="card hl"><div class="label">Practitioner-only review</div><div class="mt3 sm">${mdToHtml(run.review)}</div></section></div>
    <details class="card mt6"><summary><b>Markdown text</b> (to copy)</summary><textarea class="code mt3" rows="16" readonly>${esc(run.client)}</textarea></details>`;
  return `<section class="card mt6"><h2>Test the report writer on any report</h2>
    <p class="sm muted mt2">Paste a lab report (or the values, one per line like <code>Ca, 48, mg%</code>) or upload the lab's PDF or CSV. Add a previous report to get a <b>Retest</b> assessment. Nothing is saved to any client — use this to try different reports and see how the AI handles them.${S.mi?.ai.on ? ' With the AI on, Claude also reads the full report text, so it can use values the platform doesn\'t chart (e.g. phosphorus, manganese, selenium).' : ' The AI is off, so this uses the rules-only draft. <a href="#/admin/intelligence?view=ai">Switch the AI on</a> to test Claude.'}</p>
    <form class="stack mt4" data-form="mi-bench">
      <div class="grid md3"><label class="f"><span>First name (optional)</span><input name="firstName" maxlength="40" placeholder="Test client"></label><label class="f"><span>Age</span><input name="age" type="number" min="1" max="119"></label><label class="f"><span>Sex</span><select name="sex"><option value="">—</option><option>female</option><option>male</option></select></label></div>
      <fieldset class="card"><legend class="label">Current report</legend><label class="f"><span>Paste text</span><textarea class="code" name="current" rows="8" placeholder="Ca, 48, mg%&#10;Mg, 5.1, mg%&#10;Na, 21, mg%&#10;K, 9, mg%&#10;Zn, 17, mg%&#10;Cu, 2.3, mg%&#10;Pb, 0.03, mg%"></textarea></label>
        <div class="grid md2"><label class="f"><span>…or a file: PDF, CSV or a photo of the report</span><input type="file" name="currentFile"></label><label class="f"><span>Test date</span><input name="currentDate" type="date"></label></div></fieldset>
      <details class="card"><summary class="label">Previous report (for a retest) — optional</summary><label class="f mt3"><span>Paste text</span><textarea class="code" name="previous" rows="6"></textarea></label>
        <div class="grid md2"><label class="f"><span>…or a file: PDF, CSV or a photo of the report</span><input type="file" name="previousFile"></label><label class="f"><span>Test date</span><input name="previousDate" type="date"></label></div></details>
      <label class="f"><span>Notes for the AI (optional — e.g. symptoms, goals, what to focus on)</span><textarea name="notes" rows="3"></textarea></label>
      <div class="flex"><button class="btn">✦ Write the test report</button><button type="button" class="btn ghost xs" data-act="mi-bench-sample">Fill in a sample report</button></div></form></section>
    ${runs.length ? `<h2 class="mt6">Recent test runs</h2><div class="tablewrap mt3"><table><thead><tr><th>Run</th><th>When</th><th>Mode</th><th></th></tr></thead><tbody>${runs.map(r => `<tr><td>${esc(r.label)}</td><td class="xs">${fmtDate(r.at)} · ${esc(r.by)}</td><td class="xs">${r.mode === 'claude' ? 'Claude' : 'Rules'}</td><td><a class="btn ghost xs" href="#/admin/intelligence?view=bench&run=${r.id}">Open</a></td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

function miLearnView() {
  const ls = S.mi?.lessons || [], ex = S.mi?.examples || [];
  const prop = ls.filter(l => l.status === 'proposed'), act = ls.filter(l => l.status === 'active');
  const row = l => `<li class="flex between" style="align-items:flex-start;gap:12px"><span><span class="badge ${l.scope === 'assistant' ? 'muted' : 'gold'}">${l.scope === 'assistant' ? 'Assistant' : 'Reports'}</span> ${esc(l.text)}<br><span class="xs muted">${l.source === 'ai' ? `Suggested by the AI — ${esc(l.from || '')}` : `Added by ${esc(l.by || '')}`} · ${fmtDate(l.at)}</span></span>
    <span class="flex" style="flex:none">${l.status === 'proposed' ? `<button class="btn xs" data-act="ai-lesson-set" data-id="${l.id}" data-s="active">Accept</button><button class="btn ghost xs" data-act="ai-lesson-set" data-id="${l.id}" data-s="rejected">Reject</button>` : `<button class="btn ghost xs" data-act="ai-lesson-set" data-id="${l.id}" data-s="delete">Remove</button>`}</span></li>`;
  return `<section class="card mt6"><h2>How the AI learns from Will</h2>
    <ol class="mi-list mt2 sm"><li>Every report Will approves is kept as an example (first name removed). The AI is shown his most recent edited reports as a guide to tone and wording.</li><li>When Will changes a draft before approving it, the AI suggests short <b>lessons</b> from his edits (AI on). They wait here until Will accepts or rejects them.</li><li>Accepted lessons are followed in every future draft and by the assistant. Will (or Gerry) can also teach it directly below, or tell the assistant "Remember: …".</li><li>The knowledge base itself never changes on its own — that stays Will's decision.</li></ol>
    <p class="xs muted mt3">${ex.length} approved report${ex.length === 1 ? '' : 's'} kept as examples (${ex.filter(e => e.edited).length} edited by the practitioner).</p></section>
    ${prop.length ? `<section class="card hl mt6"><h2>Waiting for your decision</h2><ul class="stack mt3" style="list-style:none;padding:0">${prop.map(row).join('')}</ul></section>` : ''}
    <section class="card mt6"><h2>Lessons the AI follows (${act.length})</h2>${act.length ? `<ul class="stack mt3" style="list-style:none;padding:0">${act.map(row).join('')}</ul>` : '<p class="sm muted mt2">None yet.</p>'}
      <form class="stack mt6" data-form="ai-lesson"><label class="f"><span>Teach the AI something (one clear sentence)</span><input name="text" required maxlength="400" placeholder="e.g. Keep the conclusion to three sentences and end on encouragement."></label>
        <label class="f"><span>Applies to</span><select name="scope"><option value="report">Report drafts</option><option value="assistant">The assistant (how it works with the team)</option></select></label><button class="btn ghost">Save lesson</button></form></section>`;
}

function miCustomersView() {
  const tc = (S.users || []).filter(u => u.role === 'member' && /@(test\.delta\.example|example\.com)$/.test(u.email || ''));
  const kinds = [['new', 'Just signed up', 'No purchase yet — try buying the DELTA Experience'], ['intake', 'Paid, intake not done', 'Try the health questionnaire from the customer side'], ['initial', 'First results in', 'Ready for an Initial Mineral Intelligence draft'], ['retest', 'Two tests (retest)', 'Ready for a Retest assessment'], ['toxic', 'High toxic metals', 'Lead and aluminium above reference'], ['safety', 'Needs safety review', 'Takes a medication — held for the practitioner']];
  return `<section class="card mt6"><h2>Create test customers</h2><p class="sm muted mt2">Fake people with realistic, varied results — for testing from our side (drafting, approving, publishing) and from the customer's side. To see what a customer sees: sign out, then sign in with their email (no link needed until we go live), or use "View as".</p>
    <div class="grid md3 mt4">${kinds.map(([k, l, d]) => `<div class="card"><b>${l}</b><p class="xs muted mt1">${d}</p><div class="flex mt3"><button class="btn xs" data-act="demo-customer" data-k="${k}">+ 1</button><button class="btn ghost xs" data-act="demo-customer" data-k="${k}" data-n="5">+ 5</button></div></div>`).join('')}</div></section>
    <section class="card mt6"><h2>Test customers (${tc.length})</h2><div class="tablewrap mt3"><table><thead><tr><th>Name</th><th>Sign-in email</th><th>Stage</th><th></th></tr></thead><tbody>${tc.map(u => { const t = u.tests[u.tests.length - 1]; return `<tr><td>${esc(u.name)}</td><td class="xs"><code>${esc(u.email)}</code></td><td class="xs">${t ? stageLabel(t.status) : 'no test'}</td><td><button class="btn ghost xs" data-act="login" data-id="${u.id}">View as</button></td></tr>`; }).join('')}</tbody></table></div>
    <p class="xs muted mt3">"View as" signs you in as that customer. To come back, sign out and sign in with your own email.</p></section>`;
}

R['/admin/intelligence'] = (q = {}) => {
  if (q.view === 'ai') return adminNav() + page(miHead('ai') + miAiView(), 'mid');
  if (q.view === 'bench' || q.run) return adminNav() + page(miHead('bench') + miBenchView(q), q.run ? 'wide' : 'mid');
  if (q.view === 'learn') return adminNav() + page(miHead('learn') + miLearnView(), 'mid');
  if (q.view === 'customers' && S.demo) return adminNav() + page(miHead('customers') + miCustomersView(), 'wide');
  const rows = allTests().filter(({ t }) => completeTest(t)).sort((a, b) => (b.t.receivedAt || b.t.created || 0) - (a.t.receivedAt || a.t.created || 0));
  const sel = rows.find(x => x.t.id === q.t) || null;
  const stateOf = t => !t.mi ? ['Not drafted', 'muted'] : t.mi.status === 'approved' ? ['Approved', 'b-ok'] : ['Draft — needs approval', 'gold'];
  if (!sel) return adminNav() + page(`${miHead('')}
    <p class="muted mt4">Write each client's <b>DELTA Mineral Intelligence</b> assessment from their HTMA results, following the DELTA Mineral Method knowledge base: toxic metals first, the six key ratios second, then mineral findings, a conclusion and the required disclaimer. A first test gives an <b>Initial assessment</b>; a later test is compared with the one before as a <b>Retest assessment</b>.</p>
    <div class="card hl mt4 sm"><b>How it works:</b> 1. Draft · 2. Read and edit (client report and your private review) · 3. Approve. The client sees the report under <b>My report</b> only after you approve it. ${S.miMode === 'claude' ? 'Drafts are written by Claude using the DELTA skill and the lessons it has learned from Will.' : 'The AI is off, so drafts are prepared from the DELTA rules. <a href="#/admin/intelligence?view=ai">Switch the AI on</a> to have Claude write the full narrative with the same skill.'}</div>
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
  async 'mi-approve'(el) { el.disabled = true; await act('mi-approve', { userId: el.dataset.u, testId: el.dataset.t }); el.disabled = false; },
  'ai-lesson-set'(el) { if (el.dataset.s === 'delete' && !confirm('Remove this lesson? The AI will stop following it.')) return; act('ai-lesson-set', { id: el.dataset.id, status: el.dataset.s }); },
  'ai-key-clear'() { if (confirm('Remove the AI key from this browser?')) act('ai-key', { clear: true }); },
  async 'demo-customer'(el) { el.disabled = true; await act('demo-customer', { kind: el.dataset.k, count: +(el.dataset.n || 1) }); el.disabled = false; },
  'mi-bench-sample'(el) {
    const f = el.closest('form');
    f.current.value = 'Calcium (Ca), 88, mg%\nMagnesium (Mg), 7.9, mg%\nSodium (Na), 14, mg%\nPotassium (K), 4, mg%\nZinc (Zn), 14, mg%\nCopper (Cu), 3.4, mg%\nPhosphorus (P), 15, mg%\nLead (Pb), 0.14, mg%\nMercury (Hg), 0.02, mg%\nAluminium (Al), 0.9, mg%';
    f.previous.value = 'Ca, 120, mg%\nMg, 9.6, mg%\nNa, 10, mg%\nK, 3, mg%\nZn, 12, mg%\nCu, 4.1, mg%\nPb, 0.05, mg%\nAl, 0.4, mg%';
    f.previous.closest('details').open = true; f.firstName.value = 'Sample'; f.age.value = 42;
  },
});
Object.assign(F, {
  'mi-save'(f, d) { return act('mi-save', { userId: f.dataset.u, testId: f.dataset.t, ...obj(d) }); },
  async 'mi-bench'(f, d) {
    const part = async k => { const f0 = d.get(k + 'File'), file = f0 && /^image\//.test(f0.type) ? await photoToB64(f0) : await fileToB64(f0); const text = String(d.get(k) || ''); return file || text.trim() ? { text, file, date: d.get(k + 'Date') || '' } : null; };
    const btn = f.querySelector('button.btn'); const was = btn.textContent; btn.textContent = S.mi?.ai.on ? 'Claude is writing… (about a minute)' : 'Writing…';
    const r = await act('mi-bench', { current: await part('current'), previous: await part('previous'), firstName: d.get('firstName'), age: d.get('age'), sex: d.get('sex'), notes: d.get('notes') });
    btn.textContent = was; return r;
  },
  'ai-lesson'(f, d) { return act('ai-lesson', obj(d)).then(r => { if (r) f.reset(); return r; }); },
  'ai-key'(f, d) { return act('ai-key', { key: d.get('key'), health: !!d.get('health') }); },
});

/* Phone photos are large: shrink to at most 2000px (plenty to read a lab report) before sending to the AI. */
function photoToB64(f) {
  return new Promise(res => {
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => { const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res({ name: f.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', b64: c.toDataURL('image/jpeg', 0.88).split(',')[1] }); };
    img.onerror = () => { URL.revokeObjectURL(url); fileToB64(f).then(res); };
    img.src = url;
  });
}

/* Shown on the client's My report page once approved. */
function miClientCard(t) {
  if (!t || !t.mi || !t.mi.client) return '';
  return `<section class="card mt6 mi-client"><div class="flex between"><h2 class="gold">Your DELTA Mineral Intelligence assessment</h2><button class="btn ghost xs" data-act="print">🖨 Print</button></div>
    <p class="xs muted mt1">Written for you and approved by ${esc(t.mi.approvedBy || 'your practitioner')} on ${fmtDate(t.mi.approvedAt)}.</p><div class="mt4">${mdToHtml(t.mi.client)}</div></section>`;
}
