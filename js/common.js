import { h } from './dom.js';
import { TYPES } from './types.js';
import { BracketView } from './bracket-view.js';
export { h };

// Room codes become PeerJS ids with this prefix. Change it if you fork the site,
// so your rooms never collide with someone else's copy.
export const PREFIX = 'quiznight-friends-v1-';
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1
export const PEER_OPTS = { debug: 1 };
export const DEFAULT_TIME = 20; // seconds per question when the quiz doesn't say

export const app = document.getElementById('app');
export const show = (...nodes) => app.replaceChildren(...nodes);

export function randomCode(n = 4) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}
export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function joinUrl(code) {
  // Always points at the guest page (index.html), even when called from admin.html.
  return `${location.origin}${location.pathname.replace(/[^/]*$/, '')}?join=${code}`;
}
export function safeSend(conn, msg) {
  try { if (conn && conn.open !== false) conn.send(msg); } catch (e) { console.warn('send failed', e); }
}

/* ================================================================
   PlayerView: renders game state for one player (or a spectator).
   Used by remote players and by the host's own screen.
   ================================================================ */
export class PlayerView {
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
    if (s.mode === 'bracket' && s.phase !== 'lobby') {
      this.bracket ??= new BracketView(this);
      return this.bracket.render(s);
    }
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
      s.host ? h('p', { class: 'muted small' }, `Hosted by ${s.host}`) : null,
      s.mode === 'bracket' ? h('p', { class: 'muted small' }, `Bracket · ${s.size} options · the group votes on each matchup`) : null,
      s.admin ? h('p', {}, 'Share the room code. Press Start when everyone is in.')
        : h('p', {}, 'You\'re in! Waiting for the host to start…'),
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
      s.results ? h('h3', {}, 'Who said what') : null,
      s.results && h('ul', { class: 'results' }, s.results.map((r) =>
        h('li', { class: r.correct ? 'good' : r.points > 0 ? 'partial' : 'bad' },
          h('span', { class: 'name' }, r.name),
          h('span', { class: 'ans' }, r.answered ? r.answerText : '—'),
          h('span', { class: 'pts' }, r.points ? `+${r.points}` : '')))),
      h('h3', {}, 'Scores'),
      leaderboard(s.leaderboard, s.you?.name),
      s.admin ? null : h('p', { class: 'muted small center' }, 'Waiting for the host…'));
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

export function leaderboard(list, myName) {
  return h('ol', { class: 'board' }, list.map((p, i) =>
    h('li', { class: p.name === myName ? 'me' : '' },
      h('span', { class: 'rank' }, p.rank ?? i + 1),
      h('span', { class: 'name' }, p.name, p.connected === false ? h('span', { class: 'muted small' }, ' (offline)') : null),
      h('span', { class: 'score' }, p.score))));
}

