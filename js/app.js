import { h } from './dom.js';
import { TYPES, validateQuiz } from './types.js';

// Room codes become PeerJS ids with this prefix. Change it if you fork the site,
// so your rooms never collide with someone else's copy.
const PREFIX = 'quiznight-friends-v1-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1
const PEER_OPTS = { debug: 1 };
const DEFAULT_TIME = 20; // seconds per question when the quiz doesn't say

const app = document.getElementById('app');
const show = (...nodes) => app.replaceChildren(...nodes);

function randomCode(n = 4) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function joinUrl(code) {
  return `${location.origin}${location.pathname}?join=${code}`;
}
function safeSend(conn, msg) {
  try { if (conn && conn.open !== false) conn.send(msg); } catch (e) { console.warn('send failed', e); }
}

/* ================================================================
   Landing
   ================================================================ */
function landing() {
  history.replaceState(null, '', location.pathname);
  show(h('section', { class: 'card center' },
    h('h1', {}, 'Quiz Night'),
    h('p', { class: 'muted' }, 'A quiz with friends: everyone plays on their own device.'),
    h('div', { class: 'stack' },
      h('button', { class: 'btn big', onclick: hostSetup }, 'Host a game'),
      h('button', { class: 'btn big secondary', onclick: () => joinScreen('') }, 'Join a game'))));
}

/* ================================================================
   Player: join + client
   ================================================================ */
function joinScreen(prefill, error) {
  const saved = JSON.parse(localStorage.getItem('qn-player') || '{}');
  const codeIn = h('input', { class: 'input code', maxlength: 6, placeholder: 'CODE', value: (prefill || '').toUpperCase(),
    autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Room code' });
  const nameIn = h('input', { class: 'input', maxlength: 20, placeholder: 'Your name', value: saved.name || '',
    autocomplete: 'nickname', 'aria-label': 'Your name' });
  const err = h('p', { class: 'error', role: 'alert' }, error || '');
  const form = h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    const code = codeIn.value.trim().toUpperCase();
    const name = nameIn.value.trim();
    if (!code || !name) { err.textContent = 'Enter the room code and your name.'; return; }
    localStorage.setItem('qn-player', JSON.stringify({ name }));
    history.replaceState(null, '', `?join=${code}`);
    new Client(code, name).start();
  } },
    h('label', { class: 'label' }, 'Room code', codeIn),
    h('label', { class: 'label' }, 'Name', nameIn),
    err,
    h('button', { class: 'btn big', type: 'submit' }, 'Join'));
  show(h('section', { class: 'card' },
    h('button', { class: 'link back', onclick: landing }, '← Back'),
    h('h2', {}, 'Join a game'), form));
  (prefill ? nameIn : codeIn).focus();
}

class Client {
  constructor(code, name) {
    this.code = code;
    this.name = name;
    const key = `qn-token-${code}`; // same token after a reload = same player, keeps score
    this.token = localStorage.getItem(key) || randomToken();
    localStorage.setItem(key, this.token);
    this.everConnected = false;
    this.failures = 0;
    this.root = h('div');
    this.view = new PlayerView(this.root, (m) => safeSend(this.conn, m));
  }

  start() {
    show(h('section', { class: 'card center' }, h('p', {}, `Connecting to room ${this.code}…`), h('div', { class: 'spinner' })));
    this.peer = new Peer(undefined, PEER_OPTS);
    this.peer.on('open', () => this.connect());
    this.peer.on('disconnected', () => { if (!this.dead && !this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', (e) => this.onPeerError(e));
  }

  connect() {
    if (this.dead) return;
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
    this.conn = conn;
    const timeout = setTimeout(() => {
      if (conn.open || conn !== this.conn) return;
      if (this.everConnected) return this.lost(conn);
      this.fail('Could not connect to the host. Some networks block direct connections: try switching between Wi-Fi and mobile data.');
    }, 15000);
    conn.on('open', () => {
      clearTimeout(timeout);
      this.failures = 0;
      conn.send({ t: 'join', name: this.name, token: this.token });
    });
    conn.on('data', (m) => this.onData(m));
    conn.on('close', () => this.lost(conn));
    conn.on('error', () => this.lost(conn));
  }

  onData(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'error') return this.fail(m.msg);
    if (m.t === 'state') {
      if (!this.everConnected) { this.everConnected = true; show(this.root); }
      this.view.banner(null);
      this.view.render(m);
    }
  }

  lost(conn) {
    if (this.dead || conn !== this.conn) return;
    this.conn = null;
    if (!this.everConnected) return; // initial failures are handled by onPeerError / timeout
    if (++this.failures > 20) return this.fail('Lost connection to the host. The game may have ended.');
    this.view.banner('Connection lost, reconnecting…');
    setTimeout(() => { if (!this.peer.disconnected) this.connect(); else this.peer.reconnect(); }, 2000);
  }

  onPeerError(e) {
    console.warn('peer error', e.type, e);
    if (e.type === 'peer-unavailable') {
      if (!this.everConnected) return this.fail(`Room ${this.code} was not found. Check the code; the host may have closed the game.`);
      return this.lost(this.conn); // keep retrying while the host comes back
    }
    if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
      if (!this.everConnected) return this.fail('Could not reach the connection server. Check your internet and try again.');
      this.view.banner('Network trouble, retrying…');
      return;
    }
    if (!this.everConnected) this.fail(`Connection error (${e.type}).`);
  }

  fail(msg) {
    if (this.dead) return;
    this.dead = true;
    try { this.peer.destroy(); } catch {}
    joinScreen(this.code, msg);
  }
}

/* ================================================================
   PlayerView: renders game state for one player (or a spectator).
   Used by remote players and by the host's own screen.
   ================================================================ */
class PlayerView {
  constructor(root, send, { interactive = true } = {}) {
    this.root = root;
    this.send = send;
    this.interactive = interactive;
    this.bannerEl = h('div', { class: 'banner', hidden: true });
    this.body = h('div');
    root.replaceChildren(this.bannerEl, this.body);
    this.key = null;
    this.tick = null;
  }

  banner(text) {
    this.bannerEl.hidden = !text;
    this.bannerEl.textContent = text || '';
  }

  render(s) {
    this.state = s;
    const key = `${s.phase}:${s.qIndex}:${s.you?.answered ? 1 : 0}`;
    // Same question still open: only refresh counters, so typing isn't interrupted.
    if (key === this.key && s.phase === 'question') return this.updateCounts(s);
    this.key = key;
    clearInterval(this.tick);
    const fn = { lobby: this.lobby, question: this.question, reveal: this.reveal, end: this.end }[s.phase];
    this.body.replaceChildren(fn.call(this, s));
    window.scrollTo(0, 0);
  }

  header(s) {
    return h('div', { class: 'topline' },
      h('span', { class: 'pill' }, `Question ${s.qIndex + 1} / ${s.total}`),
      s.you ? h('span', { class: 'pill' }, `${s.you.name} · ${s.you.score} pts`) : null);
  }

  lobby(s) {
    return h('section', { class: 'card center' },
      h('h2', {}, s.title),
      s.you ? h('p', {}, 'You\'re in! Waiting for the host to start…') : h('p', { class: 'muted' }, 'Waiting for players…'),
      h('ul', { class: 'chips' }, s.players.map((p) => h('li', { class: p.name === s.you?.name ? 'chip me' : 'chip' }, p.name))),
      h('p', { class: 'muted small' }, `${s.players.length} player${s.players.length === 1 ? '' : 's'}`));
  }

  question(s) {
    const q = s.question;
    this.timerEl = h('div', { class: 'timer' });
    this.barEl = h('div', { class: 'bar-fill' });
    this.countEl = h('p', { class: 'muted small center' });
    let answerArea;
    if (s.you?.answered) {
      answerArea = h('div', { class: 'locked' }, h('p', {}, 'Answer locked in:'), h('p', { class: 'big-text' }, s.you.answerText), h('p', { class: 'muted' }, 'Waiting for the others…'));
    } else if (this.interactive && s.you) {
      answerArea = TYPES[q.type].input(q, (a) => this.send({ t: 'answer', qIndex: s.qIndex, answer: a }));
    } else {
      answerArea = q.options ? h('div', { class: 'options' }, q.options.map((o, i) =>
        h('div', { class: `opt opt-${i % 8} static` }, h('span', { class: 'opt-letter' }, String.fromCharCode(65 + i)), h('span', {}, o)))) : null;
    }
    this.answerArea = answerArea;
    const node = h('section', { class: 'card' },
      this.header(s),
      s.remaining != null ? h('div', { class: 'bar' }, this.barEl) : null,
      h('div', { class: 'q-head' }, h('h2', { class: 'q-text' }, q.question), s.remaining != null ? this.timerEl : null),
      q.image ? h('img', { class: 'q-img', src: q.image, alt: '' }) : null,
      answerArea,
      this.countEl);
    this.updateCounts(s);
    if (s.remaining != null) {
      const total = s.timeLimit * 1000;
      const deadline = performance.now() + s.remaining;
      const tick = () => {
        const left = Math.max(0, deadline - performance.now());
        this.timerEl.textContent = Math.ceil(left / 1000);
        this.barEl.style.width = `${(left / total) * 100}%`;
        this.timerEl.classList.toggle('urgent', left < 5000);
        if (left <= 0) {
          clearInterval(this.tick);
          if (!s.you?.answered && this.answerArea) this.answerArea.querySelectorAll('button, input').forEach((b) => (b.disabled = true));
        }
      };
      tick();
      this.tick = setInterval(tick, 200);
    }
    return node;
  }

  updateCounts(s) {
    if (this.countEl) this.countEl.textContent = `${s.answeredCount} / ${s.playerCount} answered`;
  }

  reveal(s) {
    const me = s.you?.last;
    let verdict = null;
    if (me) {
      verdict = !me.answered ? h('div', { class: 'verdict none' }, 'No answer')
        : me.correct ? h('div', { class: 'verdict good' }, `Correct! +${me.points}`)
        : me.points > 0 ? h('div', { class: 'verdict partial' }, `Partly right +${me.points}`)
        : h('div', { class: 'verdict bad' }, 'Not quite');
    }
    return h('section', { class: 'card' },
      this.header(s),
      verdict,
      h('h3', { class: 'q-text small' }, s.question.question),
      h('div', { class: 'answer-box' }, h('span', { class: 'muted small' }, 'Answer'), h('strong', {}, s.correctText)),
      s.explanation ? h('p', { class: 'explain' }, s.explanation) : null,
      h('h3', {}, 'Who said what'),
      h('ul', { class: 'results' }, s.results.map((r) =>
        h('li', { class: r.correct ? 'good' : r.points > 0 ? 'partial' : 'bad' },
          h('span', { class: 'name' }, r.name),
          h('span', { class: 'ans' }, r.answered ? r.answerText : '—'),
          h('span', { class: 'pts' }, r.points ? `+${r.points}` : '')))),
      h('h3', {}, 'Scores'),
      leaderboard(s.leaderboard, s.you?.name),
      h('p', { class: 'muted small center' }, s.you ? 'Waiting for the host…' : ''));
  }

  end(s) {
    const top = s.leaderboard.slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];
    return h('section', { class: 'card center' },
      h('h2', {}, 'Final results'),
      h('div', { class: 'podium' }, top.map((p, i) => h('div', { class: `place place-${i + 1}` },
        h('div', { class: 'medal' }, medals[i]), h('div', { class: 'name' }, p.name), h('div', { class: 'muted' }, `${p.score} pts`)))),
      leaderboard(s.leaderboard, s.you?.name),
      h('p', { class: 'muted small' }, 'Thanks for playing!'));
  }
}

function leaderboard(list, myName) {
  return h('ol', { class: 'board' }, list.map((p, i) =>
    h('li', { class: p.name === myName ? 'me' : '' },
      h('span', { class: 'rank' }, p.rank ?? i + 1),
      h('span', { class: 'name' }, p.name, p.connected === false ? h('span', { class: 'muted small' }, ' (offline)') : null),
      h('span', { class: 'score' }, p.score))));
}

/* ================================================================
   Host: pick a quiz
   ================================================================ */
async function hostSetup() {
  const list = h('div', { class: 'quiz-list' }, h('p', { class: 'muted' }, 'Loading quizzes…'));
  const err = h('div', { class: 'error', role: 'alert' });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const f = fileIn.files[0];
    if (!f) return;
    try { pickQuiz(JSON.parse(await f.text())); } catch (e) { err.replaceChildren(`Could not read ${f.name}: ${e.message}`); }
  } });

  function pickQuiz(quiz) {
    const errors = validateQuiz(quiz);
    if (errors.length) {
      err.replaceChildren(h('p', {}, 'This quiz has problems:'), h('ul', {}, errors.map((e) => h('li', {}, e))));
      return;
    }
    hostOptions(quiz);
  }

  show(h('section', { class: 'card' },
    h('button', { class: 'link back', onclick: landing }, '← Back'),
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

function hostOptions(quiz) {
  const saved = JSON.parse(localStorage.getItem('qn-player') || '{}');
  const playIn = h('input', { type: 'checkbox', checked: true });
  const nameIn = h('input', { class: 'input', maxlength: 20, placeholder: 'Your name', value: saved.name || '' });
  const err = h('p', { class: 'error' });
  show(h('section', { class: 'card' },
    h('button', { class: 'link back', onclick: hostSetup }, '← Back'),
    h('h2', {}, quiz.title || 'Untitled quiz'),
    quiz.description ? h('p', { class: 'muted' }, quiz.description) : null,
    h('p', { class: 'muted small' }, `${quiz.questions.length} questions`),
    h('label', { class: 'check' }, playIn, ' I\'m playing too'),
    h('label', { class: 'label' }, 'Your name', nameIn),
    h('p', { class: 'muted small' }, 'The host sees each answer only after the question closes, same as everyone else.'),
    err,
    h('button', { class: 'btn big', onclick: () => {
      const name = nameIn.value.trim();
      if (playIn.checked && !name) { err.textContent = 'Enter your name, or untick "I\'m playing too".'; return; }
      if (name) localStorage.setItem('qn-player', JSON.stringify({ name }));
      new Host(quiz, playIn.checked ? name : null).start();
    } }, 'Create room')));
  playIn.addEventListener('change', () => { nameIn.disabled = !playIn.checked; });
}

/* ================================================================
   Host: runs the game. All scoring happens here.
   ================================================================ */
class Host {
  constructor(quiz, hostName) {
    this.quiz = quiz;
    this.settings = quiz.settings || {};
    this.players = new Map(); // token -> player
    this.phase = 'lobby';
    this.qIndex = -1;
    if (hostName) {
      this.me = { token: 'host', name: hostName, score: 0, answers: [], connected: true, isHost: true };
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
      if ([...this.players.values()].some((x) => x.name.toLowerCase() === name.toLowerCase())) {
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

  stateFor(p) {
    const s = { t: 'state', phase: this.phase, title: this.quiz.title || 'Quiz', qIndex: this.qIndex, total: this.quiz.questions.length };
    if (p) s.you = { name: p.name, score: p.score };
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
      s.results = [...this.players.values()].map((x) => ({ name: x.name, ...x.last }))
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
    this.view.render(this.stateFor(this.me));
    const n = this.connected().length;
    const url = joinUrl(this.code);
    const copyBtn = h('button', { class: 'btn small secondary', onclick: async () => {
      try { await navigator.clipboard.writeText(url); copyBtn.textContent = 'Copied!'; } catch { prompt('Copy this link:', url); }
    } }, 'Copy invite link');
    let controls;
    if (this.phase === 'lobby') {
      controls = h('button', { class: 'btn', disabled: n === 0, onclick: () => this.next() }, 'Start quiz');
    } else if (this.phase === 'question') {
      controls = h('button', { class: 'btn secondary', onclick: () => this.reveal() }, 'Close question');
    } else if (this.phase === 'reveal') {
      const last = this.qIndex + 1 >= this.quiz.questions.length;
      controls = h('button', { class: 'btn', onclick: () => this.next() }, last ? 'Show final results' : 'Next question');
    } else {
      controls = h('button', { class: 'btn secondary', onclick: () => { try { this.peer.destroy(); } catch {} hostSetup(); } }, 'New game');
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
  const code = new URLSearchParams(location.search).get('join');
  code ? joinScreen(code) : landing();
}
