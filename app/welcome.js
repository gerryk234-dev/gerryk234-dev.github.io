/* DELTA · the welcome page — the first thing a new member sees once they have paid: the golden DELTA sunrise,
   a personal welcome to the Tribe, the four steps of their journey (with the one to do next lit up) and
   places to explore while they wait. It stays their front door until the health form is done, and thanks
   them when it is. */
'use strict';
R['/welcome'] = () => {
  const u = me(); if (!u) return needLogin();
  if (u.role === 'member' && !u.purchases.some(p => p.type !== 'voice')) return payGate(u);
  const first = esc(u.name.split(' ')[0]), t = latestTest(u), st = stageOf(u, t);
  const formDone = !!u.intake?.complete, sampleOut = formDone && !!t && !['sample_pending', 'intake_pending', 'none'].includes(st), reportOut = st === 'published';
  const steps = [
    ['✦', 'You’re in', 'Welcome to the DELTA Tribe. Six months of full access start today.', true, ''],
    ['✎', 'Tell us about you', 'A short health and lifestyle form — about 10 minutes. It keeps your plan safe and personal.', formDone, '#/intake'],
    ['✂', 'Send your hair sample', 'About 125 mg of hair (one heaping tablespoon), cut close to the scalp at the nape of the neck, posted with your order form.', sampleOut, '#/portal'],
    ['◎', 'Your report & plan', 'Your mineral chart in plain English, with a plan built on the six pillars.', reportOut, '#/report'],
  ];
  const nowI = steps.findIndex(s => !s[3]);
  const cta = nowI === 1 ? ['Start my health form', '#/intake', 'Takes about 10 minutes']
    : nowI === 2 ? ['See how to send my sample', '#/portal', 'Your form is in — thank you']
    : nowI === 3 ? ['Follow my progress', '#/portal', 'Your sample is on its way to the laboratory']
    : ['Open my report', '#/report', 'Your report is ready'];
  const head = nowI === 2 ? `Thank you, <span class="metal">${first}</span>` : `Welcome to the Tribe, <span class="metal">${first}</span>`;
  const sub = nowI === 1 ? 'Your DELTA Experience has begun. Here is your journey — one step at a time, and we walk it with you.'
    : nowI === 2 ? 'We have your health form. Next, your hair sample — then the laboratory does its work.'
    : 'Here is where you are on your journey.';
  const doors = [['♥', 'Community feed', 'Say hello to the Tribe', '#/centre/feed'], ['☀', 'Today', 'Your plan for today', '#/centre/today'], ['△', 'The six pillars', 'Start learning now', '#/pillars'], ['✦', 'Guided methods', 'Breathe, move, relax', '#/centre/methods']];
  return portalNav() + `<main id="main" tabindex="-1" class="welcome"><section class="wl-hero container">
    <figure class="wl-art" aria-hidden="true"><img src="brand/welcome-sunrise.webp" alt="" width="478" height="705" fetchpriority="high"><span class="wl-glow"></span></figure>
    <div class="wl-copy"><div class="kicker">Your DELTA Experience</div>
      <h1 class="wl-title mt3">${head}</h1>
      <p class="lg muted mt4">${sub}</p>
      <div class="wl-cta mt6"><a class="btn lg" href="${cta[1]}">${cta[0]} →</a><span class="xs muted">${cta[2]}</span></div>
    </div></section>
  <section class="container wl-sec"><div class="kicker center">Your journey</div><h2 class="center mt2 big-h">Four steps to <span class="metal">your plan</span></h2>
    <ol class="wl-steps mt8">${steps.map(([ico, title, d, done, to], i) => `<li class="${done ? 'done' : i === nowI ? 'now' : ''}" style="--i:${i}"><span class="wl-dot" aria-hidden="true">${done ? '✓' : ico}</span><div><span class="xs gold">Step ${i + 1}${done ? ' · done' : i === nowI ? ' · next' : ''}</span><b>${title}</b><p class="sm muted">${d}</p>${i === nowI && to ? `<a class="btn xs mt3" href="${to}">${i === 1 ? 'Start' : 'Open'}</a>` : ''}</div></li>`).join('')}</ol></section>
  <section class="container wl-sec"><div class="kicker center">While you wait</div><h2 class="center mt2 big-h">Start exploring <span class="metal">today</span></h2>
    <div class="wl-doors mt8">${doors.map(([ico, l, d, to]) => `<a class="card wl-door" href="${to}"><span class="wl-ico" aria-hidden="true">${ico}</span><b>${l}</b><span class="sm muted">${d}</span></a>`).join('')}</div>
    <p class="center sm muted mt8">Questions? Visit the <a href="#/faq">FAQs</a> or message us from <a href="#/account">your account</a>.</p></section>
</main>`;
};
