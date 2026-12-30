// End-to-end test for bracket games. See .claude/docs/testing.md.
//   node .claude/tests/bracket-e2e.js            (site served at http://localhost:8765/)
//   BASE=https://fatihfurkanakman.github.io/grupquiz/ node .claude/tests/bracket-e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = (process.env.BASE || 'http://localhost:8765/').replace(/\/?$/, '/');
const SHOT = (process.env.SHOTS || os.tmpdir()) + path.sep;
const ok = (msg) => console.log('ok  ' + msg);
const fail = (msg) => { throw new Error(msg); };

(async () => {
  const browser = await chromium.launch();
  const mk = async (w = 420, h = 900) => {
    const c = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await c.newPage();
    p.on('pageerror', (e) => console.log('[pageerror]', e.message));
    p.on('dialog', (d) => d.accept());
    return p;
  };
  const join = async (code, name) => {
    const p = await mk();
    await p.goto(`${B}?join=${code}`);
    await p.fill('input[placeholder="Your name"]', name);
    await p.click('button[type=submit]');
    await p.waitForSelector('text=Bracket ·', { timeout: 20000 });
    return p;
  };
  const cardNames = async (p) => p.$$eval('.vs-grid .vs-name', (els) => els.map((e) => e.textContent));
  const vote = (p, side) => p.locator('button.vs-card').nth(side).click();
  const verdict = async (p) => { await p.waitForSelector('.verdict', { timeout: 20000 }); return p.textContent('.verdict'); };

  /* ---------- 1. Admin votes too, size 4, sample bracket ---------- */
  const admin = await mk(900, 1200);
  await admin.goto(B + 'admin.html');
  await admin.click('text=Sample bracket');
  await admin.waitForSelector('text=Admin · Bracket');
  await admin.fill('input[placeholder="e.g. Quizmaster"]', 'Fatih');
  await admin.selectOption('select', '4');
  if (!(await admin.textContent('body')).includes('3 matchups in total. 4 of the 12 options are picked at random.')) fail('size note wrong');
  await admin.fill('input[type=number]', '0'); // no timer: admin closes votes
  await admin.screenshot({ path: SHOT + 'bracket-settings.png', fullPage: true });
  await admin.click('text=Create room');
  await admin.waitForSelector('.room-code', { timeout: 20000 });
  const code = await admin.textContent('.room-code');
  const a = await join(code, 'Ayse');
  const m = await join(code, 'Mehmet');
  ok('guests joined a bracket lobby');
  await admin.click('text=Start bracket');

  // Match 1: 1-1 tie, then Mehmet breaks it.
  await a.waitForSelector('button.vs-card');
  const [x1] = await cardNames(a);
  if ((await a.textContent('.topline')).indexOf('Semi-finals · 1/2') < 0) fail('round label: ' + await a.textContent('.topline'));
  await vote(admin, 0);
  await vote(a, 1);
  await a.waitForSelector('text=2 / 3 voted');
  await admin.click('text=Close vote');
  await a.waitForSelector('.tie-box:not([hidden])');
  if (!(await a.textContent('.tie-box')).includes("It's a tie, 1–1")) fail('tie text: ' + await a.textContent('.tie-box'));
  if (!(await admin.locator('text=Coin flip').count())) fail('admin has no coin flip during tie');
  await a.screenshot({ path: SHOT + 'bracket-tie.png', fullPage: true });
  ok('tie keeps the vote open with live counts');
  await vote(m, 0);
  await a.waitForSelector('text=Tie broken!');
  await a.screenshot({ path: SHOT + 'bracket-tie-broken.png', fullPage: true });
  const v1 = await verdict(a);
  if (v1 !== `${x1} goes through!`) fail(`match 1 verdict "${v1}", expected ${x1}`);
  ok('a changed vote breaks the tie after a countdown');

  // Match 2: Ayse switches her vote; everyone voted -> closes on its own.
  await admin.click('text=Next matchup');
  await a.waitForSelector('text=Semi-finals · 2/2');
  const [, y2] = await cardNames(a);
  await vote(a, 0);
  await a.waitForSelector('button.vs-card.picked >> nth=0');
  await vote(a, 1);
  await vote(m, 1);
  await vote(admin, 0);
  const v2 = await verdict(m);
  if (v2 !== `${y2} goes through!`) fail(`match 2 verdict "${v2}", expected ${y2}`);
  const votersText = await m.textContent('.voters');
  if (!votersText.includes('Ayse, Mehmet') || !votersText.includes('Fatih')) fail('voters list: ' + votersText);
  await m.screenshot({ path: SHOT + 'bracket-result.png', fullPage: true });
  ok('switching votes works, auto-close when everyone voted, voter names shown');

  // Final: nobody votes -> 0-0 tie -> coin flip.
  await admin.click('text=Next matchup');
  await a.waitForSelector('text=Final');
  await admin.click('text=Close vote');
  await a.waitForSelector('text=Nobody has voted yet');
  await admin.click('text=Coin flip');
  await verdict(a);
  if (!(await a.textContent('body')).includes('settled by a coin flip')) fail('coin flip not shown');
  ok('coin flip settles a deadlock');
  await admin.click('text=Crown the champion');
  await a.waitForSelector('.champion');
  const hist = await a.$$eval('.history-round h4', (els) => els.map((e) => e.textContent));
  if (hist.join() !== 'Semi-finals,Final') fail('history rounds: ' + hist);
  await a.screenshot({ path: SHOT + 'bracket-end.png', fullPage: true });
  ok(`champion crowned: ${await a.textContent('.champion h2')}`);

  /* ---------- 2. Odd size with images, admin only runs it, timer runs into a tie ---------- */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bracket-'));
  const img = (f) => `quizzes/images/superlig-jerseys/${f}.jpg`;
  const file = path.join(dir, 'three.json');
  fs.writeFileSync(file, JSON.stringify({ mode: 'bracket', title: 'Jerseys', settings: { timeLimit: 3, showVotes: false }, items: [
    { name: 'GS 2012', image: img('galatasaray-2012-13') }, { name: 'FB 2006', image: img('fenerbahce-2006-07') }, { name: 'BJK 2016', image: img('besiktas-2016-17') }] }));
  const admin2 = await mk(900, 1000);
  await admin2.goto(B + 'admin.html');
  await admin2.setInputFiles('input[type=file]', file);
  await admin2.waitForSelector('text=Admin · Bracket');
  await admin2.fill('input[placeholder="e.g. Quizmaster"]', 'Host2');
  await admin2.uncheck('text=I\'m voting too');
  await admin2.click('text=Create room');
  await admin2.waitForSelector('.room-code', { timeout: 20000 });
  const g = await join(await admin2.textContent('.room-code'), 'Zeynep');
  await admin2.click('text=Start bracket');
  await g.waitForSelector('button.vs-card img');
  if (!(await g.textContent('.topline')).includes('Round of 3')) fail('round of 3 label');
  await g.screenshot({ path: SHOT + 'bracket-images.png', fullPage: true });
  await vote(g, 0);
  await verdict(g);
  if (await g.locator('.voters').count()) fail('voter names shown although showVotes is false');
  if (!(await admin2.locator('.voters').count())) fail('admin should always see voter names');
  ok('round of 3 with images; voter names hidden from guests only');
  await admin2.click('text=Next matchup');
  await g.waitForSelector('text=Final');
  await g.waitForSelector('.tie-box:not([hidden])', { timeout: 10000 }); // timer ran out with no votes
  ok('timer running out with no votes becomes a tie');
  await vote(g, 1);
  await verdict(g);
  await admin2.click('text=Crown the champion');
  await g.waitForSelector('.champion');
  if (!(await g.textContent('.history')).includes('went through without a vote')) fail('bye missing from history');
  ok('free pass shown in history');

  /* ---------- 3. Validation ---------- */
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ mode: 'bracket', items: ['A', 'a', ''] }));
  const admin3 = await mk();
  await admin3.goto(B + 'admin.html');
  await admin3.setInputFiles('input[type=file]', bad);
  await admin3.waitForSelector('text=appears twice');
  if (!(await admin3.textContent('.error')).includes('Item 3: needs a name')) fail('missing-name error');
  ok('bad bracket files are rejected with item numbers');

  console.log('ALL PASSED');
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message || e); process.exit(1); });
