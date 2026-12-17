import { h, PREFIX, PEER_OPTS, DEFAULT_TIME, show, randomCode, safeSend, joinUrl, PlayerView } from './common.js';
import { TYPES, validateQuiz, prepareQuiz } from './types.js';

/* ================================================================
   Admin step 1: choose a quiz
   ================================================================ */
async function adminHome(error) {
  const list = h('div', { class: 'quiz-list' }, h('p', { class: 'muted' }, 'Loading quizzes…'));
  const err = h('div', { class: 'error', role: 'alert' }, error || '');
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const f = fileIn.files[0];
    if (!f) return;
    try { pickQuiz(JSON.parse(await f.text())); } catch (e) { err.replaceChildren(`Could not read ${f.name}: ${e.message}`); }
    fileIn.value = '';
  } });

  function pickQuiz(quiz) {
    const errors = validateQuiz(quiz);
    if (errors.length) {
      err.replaceChildren(h('p', {}, 'This quiz has problems:'), h('ul', {}, errors.map((e) => h('li', {}, e))));
      return;
    }
    gameSettings(quiz);
  }

  show(h('section', { class: 'card' },
    h('p', { class: 'eyebrow' }, 'Admin'),
    h('h2', {}, 'Choose a quiz'),
    list, err,
    h('button', { class: 'btn secondary', onclick: () => fileIn.click() }, 'Load a quiz file from this device'),
    fileIn));

  try {
    const res = await fetch('quizzes/index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const entries = await res.json();
    list.replaceChildren(...entries.map((e) => h('button', { class: 'quiz-item', onclick: async () => {
      try {
        const r = await fetch(`quizzes/${e.file}`, { cache: 'no-cache' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        pickQuiz(await r.json());
      } catch (x) { err.replaceChildren(`Could not load ${e.file}: ${x.message}`); }
    } }, h('strong', {}, e.title || e.file), e.description ? h('span', { class: 'muted small' }, e.description) : null)));
    if (!entries.length) list.replaceChildren(h('p', { class: 'muted' }, 'No quizzes listed in quizzes/index.json yet.'));
  } catch (e) {
    list.replaceChildren(h('p', { class: 'error' }, `Could not load quizzes/index.json (${e.message}).`));
  }
}

/* ================================================================
   Admin step 2: name + game settings
   ================================================================ */
const TYPE_NAMES = { choice: 'multiple choice', truefalse: 'true/false', multi: 'select all', text: 'typed answer', number: 'number' };

function gameSettings(quiz) {
  const qs = quiz.questions;
  const def = quiz.settings || {};
  const saved = JSON.parse(localStorage.getItem('qn-admin') || '{}');

  const nameIn = h('input', { class: 'input', maxlength: 20, placeholder: 'e.g. Quizmaster', value: saved.name || '' });
  const playIn = h('input', { type: 'checkbox', checked: saved.play ?? true });
  const countIn = h('input', { class: 'input', type: 'number', min: 1, max: qs.length, value: qs.length });
  const timeIn = h('input', { class: 'input', type: 'number', min: 0, max: 600, value: def.timeLimit ?? DEFAULT_TIME });
  const scoringIn = h('select', { class: 'input' },
    h('option', { value: 'speed' }, 'Speed: faster correct answers score more'),
    h('option', { value: 'fixed' }, 'Fixed: same points for every correct answer'));
  scoringIn.value = def.scoring ?? 'speed';
  const pointsIn = h('input', { class: 'input', type: 'number', min: 1, max: 100000, value: def.points ?? (scoringIn.value === 'speed' ? 1000 : 1) });
  let pointsTouched = def.points != null;
  pointsIn.addEventListener('input', () => { pointsTouched = true; });
  scoringIn.addEventListener('change', () => { if (!pointsTouched) pointsIn.value = scoringIn.value === 'speed' ? 1000 : 1; });
  const shuffleQIn = h('input', { type: 'checkbox' });
  const shuffleOIn = h('input', { type: 'checkbox' });
  const showAnsIn = h('input', { type: 'checkbox', checked: def.showAnswers ?? true });
  const ownSettings = qs.filter((q) => q.timeLimit != null || q.scoring != null || q.points != null).length;
  const overrideIn = h('input', { type: 'checkbox' });
  const err = h('p', { class: 'error', role: 'alert' });

  const types = {};
  qs.forEach((q) => { types[q.type] = (types[q.type] || 0) + 1; });
  const typeSummary = Object.entries(types).map(([t, n]) => `${n} ${TYPE_NAMES[t] || t}`).join(' · ');

  const check = (input, text, hint) => h('label', { class: 'check' }, input, h('span', {}, text, hint ? h('span', { class: 'muted small block' }, hint) : null));

  show(h('section', { class: 'card' },
    h('button', { class: 'link back', onclick: () => adminHome() }, '← Choose another quiz'),
    h('p', { class: 'eyebrow' }, 'Admin'),
    h('h2', {}, quiz.title || 'Untitled quiz'),
    quiz.description ? h('p', { class: 'muted' }, quiz.description) : null,
    h('p', { class: 'muted small' }, `${qs.length} questions: ${typeSummary}`),

    h('h3', {}, 'You'),
    h('label', { class: 'label' }, 'Your name (just for this game)', nameIn),
    check(playIn, 'I\'m playing too', 'Untick to only run the game. You still see the questions and scores.'),

    h('h3', {}, 'Game'),
    h('div', { class: 'grid2' },
      h('label', { class: 'label' }, `Questions (of ${qs.length})`, countIn),
      h('label', { class: 'label' }, 'Seconds per question (0 = no timer)', timeIn)),
    h('div', { class: 'grid2' },
      h('label', { class: 'label' }, 'Scoring', scoringIn),
      h('label', { class: 'label' }, 'Points per correct answer', pointsIn)),
    ownSettings ? check(overrideIn, 'Use these settings for every question',
      `${ownSettings} question${ownSettings === 1 ? ' sets' : 's set'} their own time or points in the quiz file. Tick to ignore that.`) : null,
    check(shuffleQIn, 'Shuffle question order', 'With fewer questions than the quiz has, a random selection is picked either way.'),
    check(shuffleOIn, 'Shuffle answer options'),
    check(showAnsIn, 'Show everyone\'s answers after each question', 'Untick to show players only their own result and the scores.'),
    err,
    h('button', { class: 'btn big', onclick: () => {
      const name = nameIn.value.trim();
      const count = Number(countIn.value);
      const timeLimit = Number(timeIn.value);
      const points = Number(pointsIn.value);
      if (!name) { err.textContent = 'Pick a name for yourself.'; return nameIn.focus(); }
      if (!Number.isInteger(count) || count < 1 || count > qs.length) { err.textContent = `Questions must be between 1 and ${qs.length}.`; return countIn.focus(); }
      if (!(timeLimit >= 0 && timeLimit <= 600)) { err.textContent = 'Seconds per question must be between 0 and 600.'; return timeIn.focus(); }
      if (!(points > 0)) { err.textContent = 'Points must be more than 0.'; return pointsIn.focus(); }
      localStorage.setItem('qn-admin', JSON.stringify({ name, play: playIn.checked }));
      const game = prepareQuiz(quiz, {
        count, timeLimit, points, scoring: scoringIn.value,
        overrideAll: overrideIn.checked, shuffleQuestions: shuffleQIn.checked,
        shuffleOptions: shuffleOIn.checked, showAnswers: showAnsIn.checked,
      });
      new Host(game, name, playIn.checked).start();
    } }, 'Create room')));
}

/* ================================================================
   Host: runs the game. All scoring happens here.
   ================================================================ */
class Host {
  constructor(quiz, adminName, playing) {
    this.adminName = adminName;
    this.quiz = quiz;
    this.settings = quiz.settings || {};
    this.players = new Map(); // token -> player
    this.phase = 'lobby';
    this.qIndex = -1;
    if (playing) {
      this.me = { token: 'host', name: adminName, score: 0, answers: [], connected: true, isHost: true };
      this.me.conn = { open: true, send() {} }; // the host's own screen is redrawn by refresh()
      this.players.set('host', this.me);
    }
  }

  start() {
    show(h('section', { class: 'card center' }, h('p', {}, 'Creating room…'), h('div', { class: 'spinner' })));
    this.code = randomCode();
    this.peer = new Peer(PREFIX + this.code, PEER_OPTS);
    this.peer.on('open', () => this.buildUi());
    this.peer.on('connection', (conn) => {
      conn.on('data', (m) => this.onMsg(conn, m));
      conn.on('close', () => this.onClose(conn));
      conn.on('error', () => this.onClose(conn));
    });
    this.peer.on('disconnected', () => { if (!this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', (e) => {
      console.warn('host peer error', e.type, e);
      if (e.type === 'unavailable-id' && !this.ui) { this.peer.destroy(); return this.start(); } // code taken: pick another
      if (e.type === 'peer-unavailable') return; // harmless
      if (!this.ui) {
        show(h('section', { class: 'card center' }, h('p', { class: 'error' }, `Could not create a room (${e.type}). Check your internet and try again.`),
          h('button', { class: 'btn', onclick: () => this.start() }, 'Retry')));
      }
    });
    window.onbeforeunload = () => 'Leaving will end the game for everyone.';
  }

  /* ---------- messages from players ---------- */
  onMsg(conn, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') this.join(conn, m);
    else if (m.t === 'answer') this.answer(conn.playerToken, m);
  }

  join(conn, m) {
    const name = String(m.name || '').trim().slice(0, 20);
    const token = String(m.token || '').slice(0, 64);
    if (!name || !token || token === 'host') return safeSend(conn, { t: 'error', msg: 'Please enter a valid name.' });
    let p = this.players.get(token);
    if (!p) {
      const taken = [this.adminName, ...[...this.players.values()].map((x) => x.name)];
      if (taken.some((x) => x.toLowerCase() === name.toLowerCase())) {
        safeSend(conn, { t: 'error', msg: `Someone is already called "${name}". Pick another name.` });
        setTimeout(() => conn.close(), 500);
        return;
      }
      p = { token, name, score: 0, answers: [], connected: true };
      this.players.set(token, p);
    } else if (p.conn && p.conn !== conn) {
      try { p.conn.close(); } catch {}
    }
    p.conn = conn;
    p.connected = true;
    conn.playerToken = token;
    this.broadcast();
  }

  onClose(conn) {
    const p = this.players.get(conn.playerToken);
    if (!p || p.conn !== conn) return;
    p.conn = null;
    p.connected = false;
    if (this.phase === 'lobby') this.players.delete(p.token);
    this.broadcast();
    this.maybeAutoReveal();
  }

  answer(token, m) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'question' || m.qIndex !== this.qIndex || p.answers[this.qIndex]) return;
    const q = this.current();
    const at = Date.now() - this.qStart;
    if (this.limit > 0 && at > this.limit * 1000 + 1000) return; // too late
    const value = TYPES[q.type].clean(m.answer, q);
    if (value === undefined) return;
    p.answers[this.qIndex] = { value, at };
    this.broadcast();
    this.maybeAutoReveal();
  }

  /* ---------- game flow ---------- */
  current() { return this.quiz.questions[this.qIndex]; }
  connected() { return [...this.players.values()].filter((p) => p.connected); }

  next() {
    this.qIndex++;
    if (this.qIndex >= this.quiz.questions.length) return this.finish();
    const q = this.current();
    this.phase = 'question';
    this.qStart = Date.now();
    this.limit = q.timeLimit ?? this.settings.timeLimit ?? DEFAULT_TIME; // 0 = no timer
    clearTimeout(this.timer);
    if (this.limit > 0) this.timer = setTimeout(() => this.reveal(), this.limit * 1000 + 500);
    this.broadcast();
  }

  maybeAutoReveal() {
    if (this.phase !== 'question') return;
    const active = this.connected();
    if (active.length && active.every((p) => p.answers[this.qIndex])) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.reveal(), 700);
    }
  }

  reveal() {
    if (this.phase !== 'question') return;
    clearTimeout(this.timer);
    const q = this.current();
    const T = TYPES[q.type];
    const mode = q.scoring ?? this.settings.scoring ?? 'speed';
    const base = q.points ?? this.settings.points ?? (mode === 'speed' ? 1000 : 1);
    const all = [...this.players.values()].map((p) => p.answers[this.qIndex]).filter(Boolean).map((a) => a.value);
    for (const p of this.players.values()) {
      const a = p.answers[this.qIndex];
      if (!a) { p.last = { answered: false, correct: false, points: 0 }; continue; }
      const frac = T.grade(q, a.value, all);
      let pts = frac * base;
      // Speed bonus: answering instantly gives full points, at the buzzer gives half.
      if (mode === 'speed' && this.limit > 0) pts *= 0.5 + 0.5 * Math.max(0, 1 - a.at / (this.limit * 1000));
      pts = Math.round(pts);
      p.score += pts;
      p.last = { answered: true, correct: frac >= 1, points: pts, answerText: T.answerText(q, a.value) };
    }
    this.phase = 'reveal';
    this.broadcast();
  }

  finish() {
    clearTimeout(this.timer);
    this.phase = 'end';
    window.onbeforeunload = null;
    this.broadcast();
  }

  /* ---------- state sent to each player ---------- */
  board() {
    const list = [...this.players.values()].sort((a, b) => b.score - a.score);
    let rank = 0, prev = null;
    return list.map((p, i) => {
      if (p.score !== prev) { rank = i + 1; prev = p.score; }
      return { name: p.name, score: p.score, rank, connected: p.connected };
    });
  }

  stateFor(p, forAdmin = false) {
    const s = { t: 'state', phase: this.phase, title: this.quiz.title || 'Quiz', qIndex: this.qIndex, total: this.quiz.questions.length };
    if (p) s.you = { name: p.name, score: p.score };
    s.host = this.adminName;
    if (forAdmin) s.admin = true;
    if (this.phase === 'lobby') {
      s.players = this.connected().map((x) => ({ name: x.name }));
      return s;
    }
    const q = this.current();
    if (q) s.question = { type: q.type, question: q.question, image: q.image, ...TYPES[q.type].public(q) };
    if (this.phase === 'question') {
      const active = this.connected();
      s.timeLimit = this.limit;
      s.remaining = this.limit > 0 ? Math.max(0, this.qStart + this.limit * 1000 - Date.now()) : null;
      s.answeredCount = active.filter((x) => x.answers[this.qIndex]).length;
      s.playerCount = active.length;
      if (p) {
        const a = p.answers[this.qIndex];
        s.you.answered = !!a;
        if (a) s.you.answerText = TYPES[q.type].answerText(q, a.value);
      }
    } else if (this.phase === 'reveal') {
      s.correctText = TYPES[q.type].correctText(q);
      s.explanation = q.explanation;
      if (this.settings.showAnswers !== false || forAdmin) s.results = [...this.players.values()].map((x) => ({ name: x.name, ...x.last }))
        .sort((a, b) => b.points - a.points);
      s.leaderboard = this.board();
      if (p) s.you.last = p.last;
    } else if (this.phase === 'end') {
      s.leaderboard = this.board();
    }
    return s;
  }

  broadcast() {
    for (const p of this.players.values()) if (p.conn && !p.isHost) safeSend(p.conn, this.stateFor(p));
    this.refresh();
  }

  /* ---------- host screen ---------- */
  buildUi() {
    if (this.ui) return; // peer re-opened after a reconnect
    this.ui = {
      bar: h('div', { class: 'hostbar' }),
      view: h('div'),
    };
    this.view = new PlayerView(this.ui.view, (m) => this.answer('host', m), { interactive: !!this.me });
    show(this.ui.bar, this.ui.view);
    this.refresh();
  }

  refresh() {
    if (!this.ui) return;
    this.view.render(this.stateFor(this.me, true));
    const n = this.connected().length;
    const url = joinUrl(this.code);
    const copyBtn = h('button', { class: 'btn small secondary', onclick: async () => {
      try { await navigator.clipboard.writeText(url); copyBtn.textContent = 'Copied!'; } catch { prompt('Copy this link:', url); }
    } }, 'Copy invite link');
    const endBtn = h('button', { class: 'link small', onclick: () => {
      if (confirm('End the quiz now and show the final results?')) this.finish();
    } }, 'End quiz');
    let controls;
    if (this.phase === 'lobby') {
      controls = h('button', { class: 'btn', disabled: n === 0, onclick: () => this.next() }, 'Start quiz');
    } else if (this.phase === 'question') {
      controls = h('div', { class: 'row' }, endBtn, h('button', { class: 'btn secondary', onclick: () => this.reveal() }, 'Close question'));
    } else if (this.phase === 'reveal') {
      const last = this.qIndex + 1 >= this.quiz.questions.length;
      controls = h('div', { class: 'row' }, last ? null : endBtn,
        h('button', { class: 'btn', onclick: () => this.next() }, last ? 'Show final results' : 'Next question'));
    } else {
      controls = h('button', { class: 'btn secondary', onclick: () => {
        try { this.peer.destroy(); } catch {}
        adminHome();
      } }, 'New game');
    }
    this.ui.bar.replaceChildren(
      h('div', { class: 'hostbar-info' },
        h('span', { class: 'muted small' }, 'Room'),
        h('span', { class: 'room-code' }, this.code),
        this.phase === 'lobby' ? copyBtn : null,
        h('span', { class: 'muted small' }, `${n} online`)),
      controls);
  }
}


/* ================================================================
   Boot
   ================================================================ */
if (typeof Peer === 'undefined') {
  show(h('section', { class: 'card center' }, h('p', { class: 'error' }, 'Could not load PeerJS. Check your internet connection or ad blocker, then reload.')));
} else {
  adminHome();
}
