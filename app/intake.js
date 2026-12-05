/* DELTA · intake — the General Information Sheet and Symptom Sheet, as one guided form.
   Sections follow the sheet: your details, about you (sex, height, weight, address), health, supplements and
   medicines, diet, lifestyle, the symptom sheet (tap once = applies to me, twice = ★ most important), comments,
   disclaimer and signature. Address and home phone are optional. Answers are kept with the member's record. */
'use strict';
const SYMPTOMS = {
  'General & body': ['Joint Pain', 'Joint Stiffness', 'Arthritis', 'Osteoarthritis', 'Rheumatoid Arthritis', 'Muscle Pain', 'Muscle Weakness', 'Muscle Cramps', 'Fractures', 'Osteoporosis', 'Gout', 'Fatigue', 'Cold in Winter', 'Low Body Temp', 'Tend to Gain Weight', 'Tend to Lose Weight', 'Easy Bruising', 'Slow wound healing', 'Water Retention'],
  'Blood sugar & cravings': ['Sweet Cravings', 'Sugar Reactions', 'Irritable before meals', "Can't Skip Meals", 'Other Food Cravings', 'Diabetes', 'Hypoglycemia', 'Crave Starches', 'Fat Cravings', 'Food Allergies', 'Excessive hunger', 'Low Blood Sugar'],
  'Heart & circulation': ['Skipped Heart Beats', 'Rapid heartbeat', 'Heart Palpitations', 'Heart attack', 'Poor circulation', 'Dizziness', 'Low or High Blood pressure', 'Angina', 'Arteriosclerosis', 'High Cholesterol', 'High Triglycerides', 'Anemia'],
  'Breathing, skin & immunity': ['Cough', 'Bronchitis', 'Asthma', 'Post-nasal Drip', 'Sinus Congestion', 'Allergies', 'Emphysema', 'Acne', 'Eczema', 'Fungal infections', 'Candida', 'Psoriasis', 'Hives', 'Hair loss', 'Hair thinning/falling out', 'Nail issues', 'Dry Skin', 'Oily Skin', 'Infections/Viruses', 'Scleroderma', 'Tumors/Cancer'],
  'Head, nerves & mood': ["Meniere's Disease", 'Multiple Sclerosis', "Parkinson's Disease", 'Anger', 'Anxiety', 'Brain Fog', 'Confusion', 'Irritability', 'Mind Races', 'Obsessive/Compulsive', 'Panic Attacks', 'Schizophrenia', 'Trouble Sleeping', 'Attention Deficit', 'Hyperkinesias', 'Seizures', 'Learning Disability', 'Delayed Development', 'Bipolar Disorder', 'Depression', 'Mood Swings', 'Poor Memory', 'Autism', 'Dyslexia', 'Sinus Headaches', 'Tension Headaches', 'Migraine Headaches', 'Neuritis', 'Eye diseases', 'Glaucoma'],
  'Digestion': ['Gum Disease', 'Tooth Decay', 'Excessive Plaque', 'Diarrhea', 'Constipation', 'Intestinal Gas', 'Bloating', 'Heartburn', 'Ulcer', 'Stomach Pain', 'Colitis', 'Gall Stones', 'Fissures', 'Hemorrhoids', 'Cirrhosis Diverticulitis'],
  'Kidneys, bladder & thyroid': ['Kidney Stones', 'Kidney Infections', 'Bladder Infections', 'Painful Urination', 'Trouble Urinating', 'Frequent Urination', 'Hypothyroidism', 'Hyperthyroidism'],
  'Habits': ['Drug Addiction', 'Alcoholism', 'Smoking'],
};
const SYMPTOMS_WOMEN = ['No Menstruation', 'Heavy periods', 'Light/Irregular Periods', 'Ovarian Cysts', 'Fibroid Tumors', 'Abnormal Pap Smear', 'Menopause', 'Fibrocystic Breasts', 'Breast Tumors', 'Yeast Infections', 'Hot Flashes', 'Libido Issues', 'Infertility'];
const SYMPTOMS_MEN = ['Prostate Problems', 'Impotence', 'Infertility'];

let intakeSymptoms = null; // { name: 1 (applies) | 2 (★ most important) }

R['/intake'] = () => {
  const u = me(); if (!u) return needLogin();
  const i = u.intake || {};
  if (!intakeSymptoms) intakeSymptoms = { ...(i.symptoms || {}) };
  const v = k => esc((k === 'medications' ? i.medsRaw ?? i.medications : i[k]) ?? '');
  const ta = (name, label, hint = '', rows = 3) => `<label class="f"><span>${label}</span><textarea name="${name}" rows="${rows}" ${hint ? `placeholder="${esc(hint)}"` : ''}>${v(name)}</textarea></label>`;
  const tx = (name, label, extra = '') => `<label class="f"><span>${label}</span><input type="text" name="${name}" value="${v(name)}" ${extra}></label>`;
  const chip = (s, grp) => { const st = intakeSymptoms[s] || 0; return `<button type="button" class="sym s${st}" data-act="sym" data-s="${esc(s)}" ${grp ? `data-g="${grp}"` : ''} aria-pressed="${st > 0}">${st === 2 ? '★ ' : ''}${esc(s)}</button>`; };
  const sex = i.sex || '';
  const step = (n, title, sub = '') => `<div class="ik-head"><span class="ik-n">${n}</span><div><h2>${title}</h2>${sub ? `<p class="muted">${sub}</p>` : ''}</div></div>`;
  return page(`${back('/portal', 'My DELTA')}<div class="kicker mt4">General information sheet</div><h1 class="mt2">Before your sample</h1>
  <p class="muted mt3">Please complete every section — it takes about 10 minutes. Your answers help us read your results safely and in context. If you are pregnant, taking medicines or have a health condition, a guide reviews your file before any personal programme is released.</p>
  <form class="intake-form mt8" data-form="intake"><p class="form-error" role="alert" tabindex="-1" hidden></p>
  <input type="hidden" name="symptoms" value="${esc(JSON.stringify(intakeSymptoms))}">

  <section class="ik">${step(1, 'Your details')}
    <p class="muted">Name: <b>${esc(u.name)}</b> · Email: <b>${esc(u.email)}</b> · Date: <b>${fmtDate(now())}</b></p>
    ${Domain.profileComplete(u) ? `<p class="muted">Date of birth: <b>${esc(u.dob)}</b> (age ${ageOf(u)}) · Mobile: <b>${esc(u.phone)}</b> · <a href="#/account">change</a></p>` : profileFields(u)}
    <div class="f"><span>Sex</span><div class="seg" role="radiogroup">${[['female', 'Female'], ['male', 'Male'], ['other', 'Prefer not to say']].map(([k, l]) => `<label class="seg-o"><input type="radio" name="sex" value="${k}" ${sex === k ? 'checked' : ''} required><span>${l}</span></label>`).join('')}</div></div>
    <div class="grid md2">
      <div class="f"><span>Height</span><div class="unit-row"><input type="number" name="height" min="50" max="250" step="0.1" inputmode="decimal" value="${v('height')}" required placeholder="170"><select name="heightUnit">${['cm', 'in'].map(x => `<option ${i.heightUnit === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
      <div class="f"><span>Weight</span><div class="unit-row"><input type="number" name="weight" min="20" max="400" step="0.1" inputmode="decimal" value="${v('weight')}" required placeholder="70"><select name="weightUnit">${['kg', 'lb', 'st'].map(x => `<option ${i.weightUnit === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
    </div>
    <div class="grid md2">
      <div class="f"><span>Colour of hair</span><div class="seg" role="radiogroup" aria-label="Colour of hair">${[['black', 'Black'], ['brown', 'Brown'], ['blond', 'Blond'], ['red', 'Red'], ['grey', 'Grey']].map(([k, l]) => `<label class="seg-o"><input type="radio" name="hairColour" value="${k}" ${i.hairColour === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      <div class="f"><span>Type of hair sample <span class="muted">(do not mix)</span></span><div class="seg" role="radiogroup" aria-label="Type of hair sample">${[['head', 'Head'], ['pubic', 'Pubic'], ['other', 'Other']].map(([k, l]) => `<label class="seg-o"><input type="radio" name="specimen" value="${k}" ${(i.specimen || 'head') === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
    </div>
    <details class="ik-opt" ${i.address || i.postcode || i.homePhone ? 'open' : ''}><summary>Address and home phone <span class="muted">(optional)</span></summary>
      ${tx('address', 'Address', 'autocomplete="street-address"')}
      <div class="grid md2"><label class="f"><span>Country</span><select name="country"><option value="">Choose…</option>${DeltaCountries.COUNTRIES.map(([n]) => `<option ${i.country === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>${tx('postcode', 'Post code', 'autocomplete="postal-code"')}</div>
      ${phoneField({ phone: i.homePhone }, 'homePhone', 'Home phone', false)}
    </details>
    ${tx('referral', 'How were you referred?', 'placeholder="A friend, Instagram, a practitioner…"')}
  </section>

  <section class="ik">${step(2, 'Your health')}
    <label class="f"><span>Pregnant, or trying to be</span><select name="pregnant">${[['no', 'No'], ['yes', 'Yes'], ['unspecified', 'Prefer not to say']].map(([x, l]) => `<option value="${x}" ${(i.pregnant || 'no') === x ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${ta('concerns', 'What are your main health concerns or conditions?')}
    ${ta('pastIllness', 'Have you previously suffered from any serious physical or mental illness?')}
    ${ta('supplements', 'Please list food supplements you are currently taking', 'Leave blank if none')}
    ${ta('medications', 'Please list any vaccines or regular medications you have taken in the last 5 years', 'Leave blank if none')}
  </section>

  <section class="ik">${step(3, 'Diet', 'Typical examples, including drinks.')}
    ${ta('breakfast', 'What are typical breakfasts for you, including beverages?', '', 2)}
    ${ta('lunch', 'What are typical lunches for you, including beverages?', '', 2)}
    ${ta('dinner', 'What are typical dinners for you, including beverages?', '', 2)}
    ${ta('snacks', 'What kind of snacks do you have during the day and evening?', '', 2)}
  </section>

  <section class="ik">${step(4, 'Lifestyle')}
    <div class="grid md2">${tx('tobacco', 'Do you use tobacco? If so, how much?')}${tx('alcohol', 'Do you drink alcohol? If so, how much?')}</div>
    <div class="grid md2">${tx('sleep', 'How much sleep and rest do you get each day?')}${tx('occupation', 'What is your occupation?')}</div>
    ${ta('exercise', 'How often, and what kind of exercise do you take?', '', 2)}
    ${ta('relax', 'How do you relax?', '', 2)}
    ${ta('stress', 'What stresses you out the most?', '', 2)}
    ${tx('stressBody', 'Where in your body do you hold stress (tummy, chest etc.)?')}
    ${ta('spiritual', 'Briefly, what are your spiritual beliefs, if any?', '', 2)}
  </section>

  <section class="ik">${step(5, 'Symptom sheet', 'Tap any conditions or symptoms that describe you now. Tap again to mark ★ the ones most important to you. Tap a third time to clear.')}
    ${Object.entries(SYMPTOMS).map(([g, list]) => `<div class="sym-group"><div class="sym-g">${g}</div><div class="sym-list">${list.map(s => chip(s)).join('')}</div></div>`).join('')}
    <div class="sym-group" data-for-sex="female" ${sex === 'male' ? 'hidden' : ''}><div class="sym-g">Women</div><div class="sym-list">${SYMPTOMS_WOMEN.map(s => chip(s, 'w')).join('')}</div></div>
    <div class="sym-group" data-for-sex="male" ${sex === 'female' ? 'hidden' : ''}><div class="sym-g">Men</div><div class="sym-list">${SYMPTOMS_MEN.map(s => chip(s, 'm')).join('')}</div></div>
    <p class="sym-count muted">${Object.values(intakeSymptoms).filter(Boolean).length} selected · ${Object.values(intakeSymptoms).filter(x => x === 2).length} marked ★</p>
    ${ta('otherSymptoms', 'Other symptoms or comments you want to add')}
  </section>

  <section class="ik">${step(6, 'Disclaimer and signature')}
    <div class="ik-disc">DELTA HTMA Analysis and Intelligence and the DELTA Method are educational. They are not intended as a diagnosis, treatment or cure for any disease and are not a substitute for standard medical care. All information provided is for educational purposes only.</div>
    <label class="chk"><input type="checkbox" name="edu" required> I have read and understood the disclaimer above.</label>
    <label class="chk"><input type="checkbox" name="consent" required> I give explicit consent for DELTA to process my health information to prepare my report, as set out in the <a href="#/legal">privacy notice</a>.</label>
    <div class="grid md2"><label class="f"><span>Signed — type your full name</span><input type="text" name="signature" required autocomplete="name" value="${esc(i.signature || '')}" placeholder="${esc(u.name)}"></label>
      <div class="f"><span>Date</span><input type="text" value="${fmtDate(now())}" readonly></div></div>
  </section>
  <button class="btn block lg">Save and continue</button></form>`, 'mid');
};

Object.assign(A, {
  sym(el) {
    const s = el.dataset.s, st = ((intakeSymptoms[s] || 0) + 1) % 3;
    if (st) intakeSymptoms[s] = st; else delete intakeSymptoms[s];
    el.className = `sym s${st}`; el.setAttribute('aria-pressed', st > 0); el.textContent = (st === 2 ? '★ ' : '') + s;
    const f = el.closest('form'); f.symptoms.value = JSON.stringify(intakeSymptoms);
    f.querySelector('.sym-count').textContent = `${Object.values(intakeSymptoms).filter(Boolean).length} selected · ${Object.values(intakeSymptoms).filter(x => x === 2).length} marked ★`;
  },
});
F.intake = (f, d) => { const b = obj(d); return act('intake', { ...b, edu: !!b.edu, consent: !!b.consent }).then(r => { if (r) intakeSymptoms = null; return r; }); };
document.addEventListener('change', e => { if (e.target.name === 'sex' && e.target.closest('form[data-form=intake]')) document.querySelectorAll('[data-for-sex]').forEach(g => (g.hidden = e.target.value !== 'other' && g.dataset.forSex !== e.target.value)); });
