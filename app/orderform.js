/* DELTA · the printable HTMA order form with the hair sampling instructions, as on the DELTA order form.
   Signed-in clients get Part 2 filled in from their health form; anyone can print a blank copy.
   Print or "Save as PDF" from the button — the page prints alone, on one A4 landscape sheet. */
'use strict';
const ORDER_PRACTITIONER = { account: '94499', name: 'Will Houghton', city: 'LONDON', email: 'will@nutritional-balancing.co.uk' };

function orderPatient(u) {
  const i = u?.intake || {}, out = { last: '', first: '', age: '', ft: '', inch: '', lbs: '', sex: '', preg: '', occ: '' };
  if (!u || u.role !== 'member') return out;
  const parts = u.name.trim().split(/\s+/); out.first = parts.shift() || ''; out.last = parts.join(' ');
  const age = ageOf(u); out.age = age != null ? String(age) : '';
  if (i.height != null) { const inches = i.heightUnit === 'in' ? i.height : i.height / 2.54; out.ft = String(Math.floor(inches / 12)); out.inch = String(Math.round(inches % 12)); if (out.inch === '12') { out.ft = String(+out.ft + 1); out.inch = '0'; } }
  if (i.weight != null) out.lbs = String(Math.round(i.weightUnit === 'lb' ? i.weight : i.weightUnit === 'st' ? i.weight * 14 : i.weight * 2.20462));
  out.sex = i.sex === 'male' ? 'male' : i.sex === 'female' ? 'female' : '';
  out.preg = i.pregnant === 'yes' ? 'yes' : i.pregnant === 'no' ? 'no' : '';
  out.occ = i.occupation || ''; out.hair = i.hairColour || ''; out.spec = i.specimen || '';
  return out;
}

R['/order-form'] = () => {
  const u = me(), pt = { hair: '', spec: '', ...orderPatient(u) }, P = ORDER_PRACTITIONER;
  const box = (on, label) => `<span class="of-chk"><i class="${on ? 'on' : ''}">${on ? '✕' : ''}</i>${label}</span>`;
  const fld = (label, val, cls = '') => `<div class="of-f ${cls}"><small>${label}</small><b>${esc(val || '')}</b></div>`;
  const step = (n, t, body) => `<li><span class="of-n">${n}</span><div><b>${t}</b> ${body}</div></li>`;
  return `<main id="main" tabindex="-1" class="page order-page"><div class="wide">
  <div class="of-tools no-print"><div><div class="kicker">Your sample kit</div><h1 class="mt2">Order form &amp; sampling instructions</h1>
    <p class="muted mt2">${u && u.role === 'member' ? 'Your details from the health form are already filled in. Print it, check it, sign it, and post it with your hair sample.' : 'Print this form, fill in your details, and post it with your hair sample.'} It prints on one A4 sheet (landscape).</p></div>
    <div class="flex mt4"><button class="btn" data-act="print">🖨 Print or save as PDF</button>${u ? '<a class="btn ghost" href="#/portal">Back to my progress</a>' : ''}</div></div>
  <article class="order-sheet" aria-label="DELTA HTMA order form">
    <header class="of-head"><div class="of-brand"><span class="of-logo">${logo()}</span><div><b>DELTA</b><small>MINERAL INTELLIGENCE</small></div></div><h2>DELTA HTMA ORDER FORM</h2></header>
    <div class="of-cols">
      <section class="of-panel of-instr"><h3>Instructions for hair sampling</h3>
        <p class="of-lead">The requirements for getting an accurate representation of the present trace mineral levels from a hair analysis include taking a proper sample. These instructions describe the correct procedure to follow:</p>
        <ol class="of-steps">
          ${step(1, 'Sampling:', 'Hair should be clean and dry when it is being sampled. The sample should be taken between four and twenty four hours after washing. For the best quality results the sample should not be dyed, bleached, or permed. Retest samples should be taken from the same area as the original sample if at all possible.')}
          ${step(2, 'Sampling Location:', 'Head hair taken from the nape of the neck (see illustration) will provide the best sample. The growth of the hair here is relatively steady and should give good, consistent results. As an option, axillary hair, pubic hair, or other body hair may be used. The growth pattern here varies and is rather sporadic, but it produces adequate results. <i>Note, however, that samples from the head and different parts of the body should not be mixed together.</i> Sampling axillary or pubic hair is also a very good way to confirm that elevated toxic minerals which have been found in the head hair are present in the whole system.')}
          ${step(3, 'Equipment Needed:', 'A standard rattail comb and a regular stainless steel scissors are all that is basically needed. For short hair, thinning shears may be used to keep from disturbing the hair style as much as possible. With long hair, a hair pin or clip may also be useful.')}
          ${step(4, 'Cutting a Sample:', 'Comb and lift a section of hair at the nape of the neck. Either pin or clip the section or have the patient hold it up out of the way. Separate a smaller section (as shown in Photo A) and cut the hair off as close to the scalp as possible. For short hair—1½" in length, or less—use the entire sample. For long hair—over 1½" in length—cut off and use 1" to 1½" of the hair from the end that was next to the scalp (the root end, as shown in Photo B). Discard the rest. Take several small samples from different spots and combine them. This will help assure an accurate, representative sample on the average, while leaving no noticeable "bald" places in the hair style.')}
          ${step(5, 'Weighing the Samples:', 'Set up the provided card weight scale, following the instructions printed on it. Placing the small samples inside the circle on the card, continue sampling until the scale tips, indicating that there is approximately 125 mgs in the total sample. This should be about one heaping tablespoonful.')}
        </ol>
        <p class="of-lead">Once an adequate sample is accumulated, put the hair into the provided sampling envelope and enclose it and the completed order form in the attached order envelope.</p>
        <div class="of-pics"><figure><img src="brand/sampling-head.jpg" alt="Drawing of a head from the side with the sample area marked at the nape of the neck" width="238" height="171"><figcaption>Sample hair here — the nape of the neck.</figcaption></figure>
          <figure><img src="brand/sampling-photoA.jpg" alt="Photo A: holding the hair up and cutting a sample close to the scalp" width="206" height="132"><figcaption>A. Holding the hair up and cutting a sample.</figcaption></figure>
          <figure><img src="brand/sampling-photoB.jpg" alt="Photo B: cutting the root end off a long-hair sample against a ruler" width="206" height="118"><figcaption>B. Cutting root end off for sample of long hair.</figcaption></figure></div>
      </section>
      <section class="of-panel of-form">
        <p class="of-small"><b>INSTRUCTIONS:</b> Complete all parts of this form and sign it. Post it with your hair sample in the order envelope.</p>
        <h4>PART 1. HEALTH CARE PRACTITIONER INFORMATION</h4>
        <div class="of-grid g3">${fld("Practitioner's account no.", P.account)}${fld('Phone number', 'N/A')}${fld('Ext.', 'N/A')}</div>
        <div class="of-grid g2b">${fld("Practitioner's name", P.name)}${fld('Degree', 'N/A')}</div>
        <div class="of-grid">${fld('Street or mailing address', 'N/A')}</div>
        <div class="of-grid g3">${fld('City', P.city)}${fld('State', '')}${fld('Zip code', 'N/A')}</div>
        <div class="of-grid">${fld("Practitioner's e-mail address", P.email)}</div>
        <h4>PART 2. PATIENT INFORMATION</h4>
        <div class="of-grid g3b">${fld('Last name', pt.last)}${fld('First name', pt.first)}${fld('Intl.', pt.first && pt.last ? (pt.first[0] + pt.last[0]).toUpperCase() : '')}</div>
        <div class="of-grid g4">${fld('Age', pt.age)}${fld('Height', pt.ft ? `${pt.ft} ft ${pt.inch} in` : '')}${fld('Weight', pt.lbs ? pt.lbs + ' lbs' : '')}<div class="of-f"><small>Sex</small><div class="of-opts">${box(pt.sex === 'male', 'Male')}${box(pt.sex === 'female', 'Female')}</div></div></div>
        <div class="of-grid g2c">${fld('Occupation', pt.occ)}<div class="of-f"><small>Pregnant?</small><div class="of-opts">${box(pt.preg === 'yes', 'Yes')}${box(pt.preg === 'no', 'No')}</div></div></div>
        <div class="of-grid g2"><div class="of-f"><small>Colour of hair</small><div class="of-opts">${['Black', 'Brown', 'Blond', 'Red', 'Grey'].map(c => box(pt.hair === c.toLowerCase(), c)).join('')}</div></div><div class="of-f"><small>Type of specimen (do not mix)</small><div class="of-opts">${['Head', 'Pubic', 'Other'].map(c => box(pt.spec === c.toLowerCase(), c)).join('')}</div></div></div>
        <h4>PART 3. TISSUE MINERAL ANALYSIS ORDER</h4>
        <p class="of-line">${box(true, '<b>PROFILE 1.</b> <small>LABORATORY MINERAL TEST ONLY.</small>')}</p>
        <div class="of-note"><b>PROFILES 2, 3, 4 AND 5: NOT ORDERED</b><span>This test is PROFILE 1 only (laboratory mineral test). Interpretation is provided by ${esc(P.name)}.</span></div>
        <h4>PART 4. NOT REQUIRED</h4>
        <div class="of-note"><span>No vitamin or mineral supplements are ordered with this test.</span></div>
        <div class="of-grid g2 of-sign">${fld('Signature', '')}${fld('Date', '')}</div>
      </section>
    </div>
  </article></div></main>`;
};
Object.assign(A, { print() { window.print(); } });
