// Screens for bracket games (match, result, end). The lobby is shared with quizzes (PlayerView.lobby).
// Used through PlayerView: it hands bracket states to BracketView.render().
import { h } from './dom.js';

export class BracketView {
  constructor(pv) {
    this.pv = pv; // PlayerView: provides body, send, interactive, tick
  }

  render(s) {
    const key = `b:${s.phase}:${s.match?.id ?? ''}`;
    // Same matchup still open: update in place, so votes/ties don't flash the screen.
    if (key === this.pv.key && s.phase === 'match') return this.update(s);
    this.pv.key = key;
    this.stopTimers();
    const node = s.phase === 'match' ? this.matchScreen(s) : s.phase === 'result' ? this.resultScreen(s) : this.endScreen(s);
    this.pv.body.replaceChildren(node);
    if (s.phase === 'match') this.update(s);
    window.scrollTo(0, 0);
  }

  stopTimers() {
    clearInterval(this.pv.tick);
    clearInterval(this.tieTick);
    this.tickingFor = null;
  }

  header(s) {
    return h('div', { class: 'topline' },
      h('span', { class: 'pill strong' }, s.round.name, s.round.of > 1 ? ` · ${s.round.number}/${s.round.of}` : ''),
      h('span', { class: 'pill' }, `Matchup ${s.matchNo} of ${s.totalMatches}`));
  }

  card(item, side, { tag = 'button', extra = null, cls = '' } = {}) {
    const props = { class: `vs-card ${cls}`.trim() };
    if (tag === 'button') {
      props.type = 'button';
      props.disabled = !this.pv.interactive || !this.state?.you;
      props.onclick = () => this.vote(side);
    }
    return h(tag, props,
      item.image ? h('img', { class: 'vs-img', src: item.image, alt: '' }) : h('div', { class: 'vs-noimg' }, item.name.slice(0, 1).toUpperCase()),
      h('span', { class: 'vs-name' }, item.name),
      extra);
  }

  /* ---------- voting ---------- */
  matchScreen(s) {
    this.state = s;
    this.cards = [this.card(s.match.a, 0), this.card(s.match.b, 1)];
    this.countBadges = this.cards.map((c) => { const b = h('span', { class: 'vs-count', hidden: true }); c.append(b); return b; });
    this.timerEl = h('div', { class: 'timer' });
    this.barEl = h('div', { class: 'bar-fill' });
    this.barWrap = h('div', { class: 'bar' }, this.barEl);
    this.statusEl = h('p', { class: 'muted small center' });
    this.tieEl = h('div', { class: 'tie-box', hidden: true });
    return h('section', { class: 'card' },
      this.header(s),
      this.barWrap,
      h('div', { class: 'q-head' }, h('h2', { class: 'q-text' }, 'Which one goes through?'), this.timerEl),
      h('div', { class: 'vs-grid' }, this.cards[0], h('div', { class: 'vs-badge' }, 'VS'), this.cards[1]),
      this.tieEl,
      this.statusEl);
  }

  vote(side) {
    const s = this.state;
    if (!s || s.phase !== 'match') return;
    // Show the pick right away; the host's next state confirms it.
    this.markPick(side);
    this.pv.send({ t: 'vote', matchId: s.match.id, pick: side });
  }

  markPick(pick) {
    this.cards.forEach((c, i) => {
      c.classList.toggle('picked', pick === i);
      c.classList.toggle('dim', pick != null && pick !== i);
    });
  }

  update(s) {
    this.state = s;
    this.cards.forEach((c) => { c.disabled = !this.pv.interactive || !s.you; });
    this.markPick(s.you?.pick ?? null);
    const voted = `${s.votedCount} / ${s.playerCount} voted`;
    this.statusEl.textContent = !s.you ? voted
      : s.you.pick == null ? `Tap your favourite. You can switch until the vote closes. · ${voted}`
      : `Vote in: you can still switch. · ${voted}`;

    // Timer (not during a tie)
    const timed = s.remaining != null;
    this.timerEl.hidden = !timed;
    this.barWrap.hidden = !timed;
    if (!timed) {
      clearInterval(this.pv.tick);
      this.tickingFor = null;
    } else if (this.tickingFor !== s.match.id) {
      this.tickingFor = s.match.id;
      const total = s.timeLimit * 1000;
      const deadline = performance.now() + s.remaining;
      const tick = () => {
        const left = Math.max(0, deadline - performance.now());
        this.timerEl.textContent = Math.ceil(left / 1000);
        this.barEl.style.width = `${(left / total) * 100}%`;
        this.timerEl.classList.toggle('urgent', left < 5000);
        if (left <= 0) clearInterval(this.pv.tick);
      };
      tick();
      this.pv.tick = setInterval(tick, 200);
    }

    // Tie: show the live counts and wait for someone to switch.
    this.tieEl.hidden = !s.tie;
    this.countBadges.forEach((b, i) => {
      b.hidden = !s.tie;
      if (s.tie) b.textContent = s.counts[i];
    });
    clearInterval(this.tieTick);
    if (s.tie) {
      const [x, y] = s.counts;
      if (s.resolvingIn != null) {
        const until = performance.now() + s.resolvingIn;
        const lead = x > y ? s.match.a.name : s.match.b.name;
        const tick = () => {
          const left = Math.max(0, until - performance.now());
          this.tieEl.replaceChildren(h('strong', {}, 'Tie broken!'), ` ${lead} leads ${Math.max(x, y)}–${Math.min(x, y)}. Deciding in ${Math.ceil(left / 1000)}…`);
        };
        tick();
        this.tieTick = setInterval(tick, 200);
        this.tieEl.classList.add('breaking');
      } else {
        this.tieEl.classList.remove('breaking');
        this.tieEl.replaceChildren(h('strong', {}, `It's a tie, ${x}–${y}!`),
          x + y === 0 ? ' Nobody has voted yet.' : ' Nothing goes through until someone changes their mind.');
      }
    }
  }

  /* ---------- after a matchup ---------- */
  resultScreen(s) {
    const r = s.result;
    const items = [s.match.a, s.match.b];
    const voters = r.voters;
    const side = (i) => this.card(items[i], i, {
      tag: 'div',
      cls: i === r.winner ? 'winner' : 'loser',
      extra: h('span', { class: 'vs-votes' }, `${r.counts[i]} vote${r.counts[i] === 1 ? '' : 's'}`),
    });
    return h('section', { class: 'card' },
      this.header(s),
      h('div', { class: 'verdict good' }, `${items[r.winner].name} goes through!`),
      r.coin ? h('p', { class: 'muted center small' }, `It was a ${r.counts[0]}–${r.counts[1]} tie, settled by a coin flip.`) : null,
      h('div', { class: 'vs-grid' }, side(0), h('div', { class: 'vs-badge' }, 'VS'), side(1)),
      voters ? h('div', { class: 'voters' }, [0, 1].map((i) => h('div', {},
        h('span', { class: 'muted small' }, `For ${items[i].name}`),
        h('p', {}, voters[i].length ? voters[i].join(', ') : '—')))) : null,
      s.admin ? null : h('p', { class: 'muted small center' }, s.last ? 'That was the final! Waiting for the host…' : 'Waiting for the host…'));
  }

  endScreen(s) {
    const c = s.champion;
    return h('section', { class: 'card center' },
      c ? h('div', { class: 'champion' },
        h('div', { class: 'trophy' }, '🏆'),
        c.image ? h('img', { class: 'champion-img', src: c.image, alt: '' }) : null,
        h('h2', {}, c.name),
        h('p', { class: 'muted' }, `Champion of ${s.title}`))
        : h('div', {}, h('h2', {}, 'Bracket ended early'), h('p', { class: 'muted' }, 'No champion this time.')),
      s.history.length ? h('h3', {}, 'How it went') : null,
      h('div', { class: 'history' }, s.history.map(historyRound)));
  }
}

function historyRound(r) {
  const matches = r.matches.map((m) => h('li', {},
    h('span', { class: m.winner === 0 ? 'win' : 'lose' }, m.a),
    h('span', { class: 'score' }, `${m.counts[0]}–${m.counts[1]}${m.coin ? ' 🪙' : ''}`),
    h('span', { class: m.winner === 1 ? 'win' : 'lose' }, m.b)));
  const byes = r.byes.map((name) => h('li', { class: 'bye' },
    h('span', { class: 'win' }, name),
    h('span', { class: 'muted small' }, 'went through without a vote')));
  return h('div', { class: 'history-round' }, h('h4', {}, r.name), h('ul', {}, matches, byes));
}
