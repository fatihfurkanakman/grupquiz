// Bracket game: a list of options, paired randomly; everyone votes on each matchup,
// the majority advances. Winners are paired randomly again each round until one champion is left.
// A tied vote never advances anyone: voting stays open (votes can change at any time)
// until the tie is broken. The admin has a coin-flip escape hatch for deadlocks.
import { h } from './common.js';
import { Room } from './room.js';
import { shuffled } from './types.js';

export const DEFAULT_VOTE_TIME = 15;
const AUTO_CLOSE_MS = 1500;   // after everyone has voted (they can still switch during this)
const TIE_BREAK_MS = 3000;    // countdown once a tie is broken, cancelled if it becomes a tie again
const MAX_ITEMS = 256;

export const isBracket = (data) => data && typeof data === 'object' && data.mode === 'bracket';

// Items may be plain strings or { name, image }.
export function bracketItems(data) {
  return data.items.map((it) => (typeof it === 'string' ? { name: it.trim() } : { name: String(it.name).trim(), image: it.image || undefined }));
}

export function validateBracket(data) {
  if (!Array.isArray(data.items) || data.items.length < 2) return ['"items" must be a list with at least 2 entries'];
  if (data.items.length > MAX_ITEMS) return [`at most ${MAX_ITEMS} items`];
  const errors = [];
  const seen = new Set();
  data.items.forEach((it, i) => {
    const name = typeof it === 'string' ? it : it && it.name;
    if (typeof name !== 'string' || !name.trim()) return errors.push(`Item ${i + 1}: needs a name (a string, or an object with "name")`);
    if (it.image != null && typeof it.image !== 'string') errors.push(`Item ${i + 1}: "image" must be a path or URL`);
    const key = name.trim().toLowerCase();
    if (seen.has(key)) errors.push(`Item ${i + 1}: "${name}" appears twice`);
    seen.add(key);
  });
  const t = data.settings?.timeLimit;
  if (t != null && !(typeof t === 'number' && t >= 0)) errors.push('settings.timeLimit must be a number of seconds (0 = no timer)');
  return errors;
}

export function roundName(entrants) {
  if (entrants === 2) return 'Final';
  if (entrants === 4) return 'Semi-finals';
  if (entrants === 8) return 'Quarter-finals';
  return `Round of ${entrants}`;
}

// Sizes the admin can pick: powers of two up to the item count, plus "all" if that isn't one.
export function bracketSizes(n) {
  const sizes = [];
  for (let s = 2; s <= n; s *= 2) sizes.push(s);
  if (sizes[sizes.length - 1] !== n) sizes.push(n);
  return sizes;
}

/* ================================================================
   BracketHost
   ================================================================ */
export class BracketHost extends Room {
  // items: [{ name, image }] already picked for this game. opts: { timeLimit, showVotes }
  constructor({ title, items, adminName, playing, timeLimit, showVotes, onExit }) {
    super({ title, adminName, playing, onExit, startLabel: 'Start bracket', endLabel: 'End bracket' });
    this.items = items;
    this.limit = timeLimit;
    this.showVotes = showVotes;
    this.rounds = [];    // { name, matches: [{ a, b, votes: Map, winner, counts, coin }], byes: [itemIndex] }
    this.match = null;   // the match being voted on / just decided
    this.matchId = 0;
    this.played = 0;     // matches decided so far
    this.champion = null;
  }

  initPlayer() {}

  /* ---------- flow ---------- */
  begin() {
    this.newRound(this.items.map((_, i) => i));
    this.next();
  }

  round() { return this.rounds[this.rounds.length - 1]; }

  newRound(entrants) {
    const order = shuffled(entrants); // random pairing every round
    const round = { name: roundName(entrants.length), size: entrants.length, matches: [], byes: [] };
    if (order.length % 2) round.byes.push(order.pop()); // odd number: one random item goes through without a vote
    for (let i = 0; i < order.length; i += 2) round.matches.push({ a: order[i], b: order[i + 1], votes: new Map(), winner: null });
    this.rounds.push(round);
  }

  // Start the next undecided matchup, moving to the next round (or the end) as needed.
  next() {
    this.clearTimers();
    let round = this.round();
    let m = round.matches.find((x) => x.winner == null);
    if (!m) {
      const winners = [...round.matches.map((x) => (x.winner === 0 ? x.a : x.b)), ...round.byes];
      if (winners.length === 1) { this.champion = winners[0]; return this.finish(); }
      this.newRound(winners);
      round = this.round();
      m = round.matches[0];
    }
    this.match = m;
    this.matchId++;
    this.phase = 'match';
    this.tie = false;
    this.resolveAt = null;
    this.matchStart = Date.now();
    if (this.limit > 0) this.timer = setTimeout(() => this.close(), this.limit * 1000 + 500);
    this.broadcast();
  }

  clearTimers() {
    clearTimeout(this.timer);
    clearTimeout(this.autoTimer);
    clearTimeout(this.tieTimer);
  }

  counts() {
    const c = [0, 0];
    for (const pick of this.match.votes.values()) c[pick]++;
    return c;
  }

  onGameMsg(token, m) {
    if (m.t !== 'vote' || this.phase !== 'match' || m.matchId !== this.matchId) return;
    if (m.pick !== 0 && m.pick !== 1) return;
    if (!this.players.has(token)) return;
    this.match.votes.set(token, m.pick);
    this.checkProgress();
    this.broadcast();
  }

  onPlayerLeft() { this.checkProgress(); this.broadcast(); }

  // Called after any vote or disconnect; the caller broadcasts afterwards.

  checkProgress() {
    if (this.phase !== 'match') return;
    if (this.tie) {
      const [x, y] = this.counts();
      clearTimeout(this.tieTimer);
      if (x !== y) {
        if (this.resolveAt == null) this.resolveAt = Date.now() + TIE_BREAK_MS;
        this.tieTimer = setTimeout(() => this.close(), Math.max(0, this.resolveAt - Date.now()));
      } else {
        this.resolveAt = null; // tied again: cancel the countdown
      }
      return;
    }
    const active = this.connected();
    clearTimeout(this.autoTimer);
    if (active.length && active.every((p) => this.match.votes.has(p.token))) {
      this.autoTimer = setTimeout(() => this.close(), AUTO_CLOSE_MS);
    }
  }

  // Try to decide the matchup. A tie keeps voting open instead.
  close() {
    if (this.phase !== 'match') return;
    const [x, y] = this.counts();
    if (x === y) {
      this.clearTimers();
      const wasTie = this.tie;
      this.tie = true;
      this.resolveAt = null;
      if (!wasTie) this.broadcast();
      return;
    }
    this.decide(x > y ? 0 : 1, false);
  }

  decide(winner, coin) {
    this.clearTimers();
    const m = this.match;
    m.winner = winner;
    m.counts = this.counts();
    m.coin = coin;
    m.voters = [[], []];
    for (const [token, pick] of m.votes) m.voters[pick].push(this.players.get(token)?.name ?? '?');
    this.played++;
    this.phase = 'result';
    this.tie = false;
    this.broadcast();
  }

  coinFlip() {
    if (this.phase !== 'match') return;
    this.decide(crypto.getRandomValues(new Uint8Array(1))[0] % 2, true);
  }

  finish() {
    this.clearTimers();
    this.phase = 'end';
    window.onbeforeunload = null;
    this.broadcast();
  }

  isLastMatch() {
    const r = this.round();
    return r.matches.length === 1 && r.byes.length === 0;
  }

  /* ---------- state ---------- */
  item(i) { return { name: this.items[i].name, image: this.items[i].image }; }

  gameState(s, p, forAdmin) {
    s.mode = 'bracket';
    s.size = this.items.length;
    s.totalMatches = this.items.length - 1;
    if (this.phase === 'match' || this.phase === 'result') {
      const r = this.round();
      const m = this.match;
      s.round = { name: r.name, number: r.matches.indexOf(m) + 1, of: r.matches.length };
      s.matchNo = this.phase === 'match' ? this.played + 1 : this.played;
      s.match = { id: this.matchId, a: this.item(m.a), b: this.item(m.b) };
    }
    if (this.phase === 'match') {
      const active = this.connected();
      s.votedCount = active.filter((x) => this.match.votes.has(x.token)).length;
      s.playerCount = active.length;
      s.tie = this.tie;
      s.timeLimit = this.limit;
      s.remaining = !this.tie && this.limit > 0 ? Math.max(0, this.matchStart + this.limit * 1000 - Date.now()) : null;
      if (this.tie) {
        s.counts = this.counts();
        s.resolvingIn = this.resolveAt != null ? Math.max(0, this.resolveAt - Date.now()) : null;
      }
      if (p) s.you.pick = this.match.votes.get(p.token) ?? null;
    } else if (this.phase === 'result') {
      const m = this.match;
      s.result = { winner: m.winner, counts: m.counts, coin: m.coin };
      if (this.showVotes || forAdmin) s.result.voters = m.voters;
      s.last = this.isLastMatch();
    } else if (this.phase === 'end') {
      s.champion = this.champion != null ? this.item(this.champion) : null;
      s.history = this.rounds.map((r) => ({
        name: r.name,
        matches: r.matches.filter((m) => m.winner != null).map((m) => ({
          a: this.items[m.a].name, b: this.items[m.b].name, counts: m.counts, winner: m.winner, coin: m.coin,
        })),
        byes: r.byes.map((i) => this.items[i].name),
      })).filter((r) => r.matches.length || r.byes.length);
    }
  }

  /* ---------- admin bar ---------- */
  controls(endBtn) {
    if (this.phase === 'match') {
      if (this.tie) {
        return h('div', { class: 'row' }, endBtn, h('button', { class: 'btn secondary', onclick: () => {
          if (confirm('Settle this tie with a coin flip?')) this.coinFlip();
        } }, 'Coin flip'));
      }
      return h('div', { class: 'row' }, endBtn, h('button', { class: 'btn secondary', onclick: () => this.close() }, 'Close vote'));
    }
    const last = this.isLastMatch();
    return h('div', { class: 'row' }, last ? null : endBtn,
      h('button', { class: 'btn', onclick: () => this.next() }, last ? 'Crown the champion' : 'Next matchup'));
  }
}
