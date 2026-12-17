const { chromium } = require('playwright');
// End-to-end test: plays real games over PeerJS in headless Chromium. See .claude/docs/testing.md.
//   node .claude/tests/e2e.js                      (site served at http://localhost:8765/)
//   BASE=https://fatihfurkanakman.github.io/grupquiz/ node .claude/tests/e2e.js
const path = require('path');
const os = require('os');
const B = (process.env.BASE || 'http://localhost:8765/').replace(/\/?$/, '/');
const SHOT = (process.env.SHOTS || os.tmpdir()) + path.sep;
(async () => {
  const browser = await chromium.launch();
  const mk = async (w=420,h=900) => { const c = await browser.newContext({ viewport:{width:w,height:h} }); await c.grantPermissions(['clipboard-read','clipboard-write']); const p = await c.newPage(); p.on('pageerror', e => console.log('[pageerror]', e.message)); p.on('dialog', d => d.accept()); return p; };

  // Shuffle remap unit check in the browser
  const u = await mk(); await u.goto(B);
  const bad = await u.evaluate(async () => {
    const { prepareQuiz, TYPES } = await import('./js/types.js');
    const quiz = await (await fetch('quizzes/sample.json')).json();
    let bad = 0;
    for (let k = 0; k < 200; k++) {
      const g = prepareQuiz(quiz, { count: 6, shuffleOptions: true, shuffleQuestions: true });
      for (const q of g.questions) if (q.type === 'choice' || q.type === 'multi') {
        const orig = quiz.questions.find(o => o.question === q.question);
        if (TYPES[q.type].correctText(q) !== TYPES[orig.type].correctText({ ...orig, answer: orig.answer }) && q.type === 'choice') bad++;
        if (q.type === 'multi' && [...TYPES.multi.correctText(q).split(', ')].sort().join() !== [...TYPES.multi.correctText(orig).split(', ')].sort().join()) bad++;
      }
      const sub = prepareQuiz(quiz, { count: 3 }); if (sub.questions.length !== 3) bad++;
    }
    return bad;
  });
  if (bad) throw new Error(`prepareQuiz: ${bad} shuffle/subset mismatches`);
  console.log('ok  prepareQuiz shuffle remap + subsets');

  // Admin who plays
  const admin = await mk(900, 1300);
  await admin.goto(B + 'admin.html');
  await admin.click('text=Sample quiz');
  await admin.waitForSelector('text=Use these settings for every question');
  await admin.fill('input[placeholder="e.g. Quizmaster"]', 'Fatih');
  const nums = admin.locator('input[type=number]');
  await nums.nth(0).fill('3');      // questions
  await nums.nth(1).fill('15');     // seconds
  await admin.selectOption('select', 'fixed');
  await nums.nth(2).fill('10');
  await admin.check('text=Use these settings for every question');
  await admin.check('text=Shuffle answer options');
  await admin.uncheck('text=Show everyone\'s answers after each question');
  await admin.screenshot({ path: SHOT+'admin-settings.png', fullPage: true });
  await admin.click('text=Create room');
  await admin.waitForSelector('.room-code', { timeout: 20000 });
  const code = await admin.textContent('.room-code');
  await admin.click('text=Copy invite link');
  const link = await admin.evaluate(() => navigator.clipboard.readText());
  if (link !== `${B}?join=${code}`) throw new Error(`invite link ${link}`);
  console.log('ok  invite link points at the guest page');

  const g = await mk(); await g.goto(link);
  await g.screenshot({ path: SHOT+'guest-join.png' });
  await g.fill('input[placeholder="Your name"]', 'Ayse'); await g.click('button[type=submit]');
  await g.waitForSelector('text=Hosted by Fatih', { timeout: 20000 });
  console.log('ok  guest joined, sees host name');
  await admin.click('text=Start quiz');
  for (let i = 0; i < 3; i++) {
    await g.waitForSelector('.q-text');
    const text = await g.textContent('.q-text');
    const timer = await g.textContent('.timer').catch(() => 'none');
    // answer correctly as guest by looking up the original question
    const q = (await (await fetch(B + 'quizzes/sample.json')).json()).questions.find(x => x.question === text);
    const answerAs = async (p) => {
      if (q.type === 'choice') await p.click(`.opt:has-text("${q.options[q.answer]}")`);
      else if (q.type === 'truefalse') await p.click(`.opt:has-text("${q.answer ? 'True' : 'False'}")`);
      else if (q.type === 'multi') { for (const i of q.answer) await p.click(`.opt:has-text("${q.options[i]}")`); await p.click('button:has-text("Submit")'); }
      else { await p.fill('.answer-form input', String([].concat(q.answer)[0])); await p.press('.answer-form input', 'Enter'); }
    };
    await answerAs(g); await answerAs(admin);
    await g.waitForSelector('.verdict');
    const guestSeesList = await g.locator('text=Who said what').count();
    const adminSeesList = await admin.locator('text=Who said what').count();
    const verdict = await g.textContent('.verdict');
    if (verdict !== 'Correct! +10') throw new Error(`Q${i+1} [${q.type}]: guest verdict "${verdict}", expected "Correct! +10"`);
    if (timer !== '15') throw new Error(`Q${i+1}: timer showed ${timer}, expected 15`);
    if (guestSeesList !== 0 || adminSeesList !== 1) throw new Error(`Q${i+1}: answer list visible to guest=${guestSeesList} admin=${adminSeesList}, expected 0/1`);
    console.log(`ok  Q${i+1} [${q.type}] scored, timer and hidden answers correct`);
    if (i === 0) await g.screenshot({ path: SHOT+'guest-reveal.png', fullPage: true });
    await admin.click(i === 2 ? 'text=Show final results' : 'text=Next question');
  }
  await g.waitForSelector('text=Final results');
  const final = (await g.textContent('.board')).replace(/\s+/g, ' ');
  if (final !== '1Fatih301Ayse30') throw new Error(`final board "${final}", expected both on 30 points`);
  console.log('ok  final results');

  // Admin who only runs the game + End quiz
  const admin2 = await mk(900, 900);
  await admin2.goto(B + 'admin.html');
  await admin2.click('text=Sample quiz');
  await admin2.fill('input[placeholder="e.g. Quizmaster"]', 'Host2');
  await admin2.uncheck('text=I\'m playing too');
  await admin2.click('text=Create room');
  await admin2.waitForSelector('.room-code', { timeout: 20000 });
  const code2 = await admin2.textContent('.room-code');
  const g2 = await mk(); await g2.goto(B + '?join=' + code2);
  await g2.fill('input[placeholder="Your name"]', 'Host2'); await g2.click('button[type=submit]');
  await g2.waitForSelector('text=already called', { timeout: 20000 }); console.log('ok  admin name reserved');
  await g2.fill('input[placeholder="Your name"]', 'Mehmet'); await g2.click('button[type=submit]');
  await g2.waitForSelector('text=Hosted by Host2', { timeout: 20000 });
  await admin2.click('text=Start quiz');
  await g2.waitForSelector('.opt');
  await admin2.screenshot({ path: SHOT+'admin-spectate.png' });
  await admin2.click('text=End quiz');
  await g2.waitForSelector('text=Final results');
  console.log('ok  End quiz');
  console.log('ALL PASSED');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
